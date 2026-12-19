import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import worker from "../dist/server/index.js";

export function previewBindings(directory) {
  if (directory) mkdirSync(directory,{recursive:true});
  const database = directory ? resolve(directory,"survey.sqlite") : ":memory:";
  const exists = directory && existsSync(database);
  const sqlite = new DatabaseSync(database);
  if (!exists || !sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='survey_records'").get()) {
    sqlite.exec(readFileSync(new URL("../drizzle/0000_field_records.sql",import.meta.url),"utf8"));
  }
  const memory = new Map();
  const fileRoot=directory && resolve(directory,"attachments");
  async function localFile(key,withBody) {
    try {
      const path=resolve(fileRoot,key);
      const data=JSON.parse(await readFile(path+".json","utf8"));
      if (withBody) data.body=await readFile(path+".bin");
      return data;
    } catch (error) {
      if (error.code==="ENOENT") return null;
      throw error;
    }
  }
  return {
    DB:{
      prepare(sql) {
        const stmt = sqlite.prepare(sql);
        return {
          bind(...params) {
            return {
              first:async()=>stmt.get(...params) || null,
              all:async()=>({results:stmt.all(...params)}),
              run:()=>stmt.run(...params),
              execute:()=>stmt.columns().length?{results:stmt.all(...params)}:{results:[],meta:stmt.run(...params)},
            };
          },
        };
      },
      async batch(statements) {
        sqlite.exec("BEGIN");
        try {const values=statements.map(stmt=>stmt.execute?stmt.execute():stmt.run());sqlite.exec("COMMIT");return values;}
        catch(error){sqlite.exec("ROLLBACK");throw error;}
      },
    },
    BUCKET:{
      async head(key){return fileRoot ? localFile(key,false) : memory.get(key) || null;},
      async get(key){return fileRoot ? localFile(key,true) : memory.get(key) || null;},
      async put(key,body,{httpMetadata,customMetadata}){
        const data={size:body.byteLength,httpMetadata,customMetadata};
        if (!fileRoot) { memory.set(key,{...data,body}); return; }
        const path=resolve(fileRoot,key);
        await mkdir(dirname(path),{recursive:true});
        const temporary=path+"."+crypto.randomUUID()+".json";
        await writeFile(path+".bin",Buffer.from(body));
        await writeFile(temporary,JSON.stringify(data));
        await rename(temporary,path+".json");
      },
    },
  };
}

if (process.argv[1] && import.meta.filename===process.argv[1]) {
  const env=previewBindings(resolve(".wuyi-local"));
  const args=process.argv.slice(2),portFlag=args.indexOf("--port"),hostFlag=args.indexOf("--host");
  const port=Number(portFlag>=0?args[portFlag+1]:process.env.PORT||args.find(arg=>/^\d+$/.test(arg))||4173);
  const host=hostFlag>=0?args[hostFlag+1]:process.env.HOST||"0.0.0.0";
  createServer(async(req,res)=>{
    try {
      const headers=new Headers(req.headers);
      headers.set("oai-authenticated-user-id","local-preview");
      headers.set("oai-authenticated-user-full-name",encodeURIComponent("本机验证人员"));
      headers.set("oai-authenticated-user-full-name-encoding","percent-encoded-utf-8");
      const options={method:req.method,headers};
      if (!["GET","HEAD"].includes(req.method)) {
        options.body=Readable.toWeb(req);
        options.duplex="half";
      }
      const response=await worker.fetch(new Request("http://127.0.0.1:"+port+req.url,options),env);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
    } catch(error) {
      console.error(error.message);
      res.writeHead(500).end("本机预览错误");
    }
  }).listen(port,host,()=>console.log("Local: http://"+host+":"+port+"/"));
}
