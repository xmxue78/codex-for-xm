import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { PLAN_IDENTITIES } from "../public/field/plan-identities.mjs";

const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".png": "image/png", ".webmanifest": "application/manifest+json; charset=utf-8", ".txt":"text/plain; charset=utf-8", ".pdf":"application/pdf"
};

async function collect(folder, prefix) {
  const list = [];
  for (const item of (await readdir(folder, { withFileTypes:true })).sort((a,b) => a.name.localeCompare(b.name))) {
    const name = prefix + "/" + item.name;
    // Keep the former phone positioning module solely for legacy record tests.
    if (name === "/field/phone-location.mjs") continue;
    if (item.isDirectory()) list.push(...await collect(folder + "/" + item.name, name));
    else {
      const extension = "." + item.name.split(".").at(-1);
      if (types[extension] && !item.name.startsWith("forest-source.")) list.push([name, types[extension], await readFile(folder + "/" + item.name)]);
    }
  }
  return list;
}

const assets = await collect("public", "");
const hash = createHash("sha256");
for (const [name,,bytes] of assets) hash.update(name).update(bytes);
const version = hash.digest("hex").slice(0, 16);
const versionPath = "/field/" + version + "/";
const versioned = name => name.startsWith("/field/") && name !== "/field/index.html" ? versionPath + name.slice(7) : name;
// The shell, executable dependencies and the field soil-color PDF are required offline.
// Include the plan map before marking the field pack ready. Unrelated gallery
// images remain optional; external online basemap tiles are never bulk cached.
const urls = assets.filter(([name,type])=>["/field/index.html","/field/references/munsell-soil-color.pdf","/field/planned-map.png"].includes(name)||name.startsWith("/field/")&&(/javascript|text\/css|manifest\+json|image\/svg/.test(type))).map(([name])=>versioned(name));
const optionalUrls=assets.filter(([name,type])=>type.startsWith("image/")&&!urls.includes(versioned(name))).map(([name])=>versioned(name));
const byName = {};
const aliases = {};
for (const [name,type,bytes] of assets) {
  let body = bytes;
  if (name === "/field-sw.js") body = Buffer.from(bytes.toString().replace('"__VERSION__"', JSON.stringify(version)).replace('["__PRECACHE__"]', JSON.stringify(urls)).replace('["__OPTIONAL__"]',JSON.stringify(optionalUrls)));
  else if (["text/html", "text/css", "application/manifest+json"].some(prefix => type.startsWith(prefix))) {
    body = Buffer.from(bytes.toString().replace(/(["'])\/field\//g, (_,quote) => quote + versionPath).replace("__SITE_BUILD__",version));
  }
  byName[name] = [type, body.toString("base64")];
  if (versioned(name) !== name) aliases[versioned(name)] = name;
}
byName["/field-release.json"]=["application/json; charset=utf-8",Buffer.from(JSON.stringify({build:version})).toString("base64")];
function inlineModule(source) {
  const names=[...source.matchAll(/^export\s+(?:async\s+)?(?:const|function|class)\s+(\w+)/gm)].map(match=>match[1]);
  const body=source.replace(/^import .*;\n/gm,"").replace(/^export\s+/gm,"");
  return "const {"+names.join(",")+"}=(()=>{\n"+body+"\nreturn {"+names.join(",")+"};})();\n";
}
const schemas=(await Promise.all(["weather-core.mjs","weather-schema.mjs","terrain-math.mjs","terrain-schema.mjs","soil-color-schema.mjs","project-parameters-schema.mjs","monitoring-schema.mjs","standard-gallery-schema.mjs","microbe-schema.mjs","inventory-schema.mjs","training-schema.mjs","ecology-analysis-schema.mjs","numbering.mjs","quick-sampling-schema.mjs","instrument-data.mjs","instrument-schema.mjs","gps-waypoints-schema.mjs"].map(name=>readFile("public/field/"+name,"utf8")))).map(inlineModule).join("\n");
const model = inlineModule(await readFile("public/field/model.mjs", "utf8"));
const referenceBase = (await readFile("public/field/reference-data.mjs", "utf8")).replace(/export const REFERENCE_LIBRARY\s*=/,"const BASE_REFERENCE_LIBRARY =");
const referenceData = referenceBase+"\n"+inlineModule(await readFile("public/field/reference-observations-data.mjs","utf8"))+inlineModule(await readFile("public/field/reference-catalog.mjs","utf8"));
const referenceWorker = (await readFile("worker/reference-library.mjs", "utf8")).replace(/^import .*;\n/gm, "");
const labelsWorker = (await readFile("worker/labels.mjs", "utf8")).replace(/^import .*;\n/gm, "");
const standardWorker=inlineModule(await readFile("worker/standard-gallery.mjs","utf8"));
const filesWorker=inlineModule(await readFile("worker/files.mjs","utf8"));
const auditWorker=inlineModule(await readFile("worker/audit.mjs","utf8"));
const businessSource=await readFile("worker/business-codes.mjs","utf8").catch(error=>{if(error.code==="ENOENT")return null;throw error;});
const businessWorker=businessSource?"const PLAN_IDENTITIES="+JSON.stringify(PLAN_IDENTITIES)+";\n"+inlineModule(businessSource):"";
const planBackupWorker=inlineModule(await readFile("worker/plan-update.mjs","utf8"));
const weatherWorker=inlineModule(await readFile("worker/weather.mjs","utf8"));
const worker = (await readFile("worker/index.mjs", "utf8")).replace(/^import .*;\n/gm, "");
const assembled="const ASSETS = " + JSON.stringify(byName) + ";\nfor (const [alias,path] of Object.entries("+JSON.stringify(aliases)+")) ASSETS[alias]=ASSETS[path];\n" + schemas + model + "\n" + referenceData + "\n" + referenceWorker + "\n" + labelsWorker + "\n" + standardWorker + filesWorker + auditWorker + businessWorker + weatherWorker + planBackupWorker + worker;
const compressedBytes=gzipSync(assembled).length;
if(compressedBytes>=10*1024*1024)throw new Error("Site Worker gzip大小已达到10MiB限制，请减少重复静态资源。");
await rm("dist", { recursive:true,force:true });
await mkdir("dist/server", { recursive:true });
await mkdir("dist/.openai", { recursive:true });
await writeFile("dist/server/index.js",assembled);
await copyFile(".openai/hosting.json", "dist/.openai/hosting.json");
console.log("Site Worker assembled with " + assets.length + " assets; gzip " + compressedBytes + " bytes (<10MiB)");
