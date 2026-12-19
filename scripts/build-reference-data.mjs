import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const input=JSON.parse(await readFile("data/reference-source-records.json","utf8"));
const assets=JSON.parse(await readFile("data/reference-asset-audit.json","utf8"));
if (!input.audit.frozen) throw new Error("Reference source audit must be completed before import.");
const digest=value=>createHash("sha256").update(typeof value==="string"?value:JSON.stringify(value)).digest("hex").slice(0,16);
const sources=new Map(input.sources.map(source=>[source.id,source]));
const macroLabels={pileus:"菌盖综合描述",stipe:"菌柄",colorChange:"伤变颜色",hymenophore:"子实层综合描述",annulus:"菌环",volva:"菌托",sporePrint:"孢子印颜色",latex:"乳汁"};
const microLabels={basidiospores:"孢子形态与大小",cheilocystidia:"褶缘囊状体",lamellarEdge:"褶缘"};
const relabel=(value,labels)=>Object.fromEntries(Object.entries(value||{}).map(([key,item])=>[labels[key]||key,item]));
const entries=input.species.map(species=>{
  const source=sources.get(species.sourceId);
  if (!source || !species.scientificName || species.trainingEligible!==false) throw new Error("Reference provenance or review boundary is missing.");
  const images=assets.assets.filter(asset=>asset.scientificName===species.scientificName && asset.containsOtherSpecies===false).map(asset=>({
    ...asset,sourceId:source.id,creator:asset.credit,caption:asset.panels,
    originalUrl:asset.originalUrl,trainingEligible:false
  }));
  const entry={
    id:"ref-"+digest(species.scientificName.normalize("NFKC").toLowerCase()),
    ...(species.referenceGroup==="地衣"?{referenceGroup:"地衣"}:{}),
    scientificName:species.scientificName,chineseName:species.chineseName||null,synonyms:species.synonyms||[],locator:species.locator,
    taxonomy:{kingdom:species.kingdom||null,phylum:species.phylum||null,class:species.class||null,order:species.order||null,family:species.family||null,genus:species.genus||null,species:species.scientificName,authority:species.authority||null},
    morphology:relabel(species.macro,macroLabels),microscopy:relabel(species.micro,microLabels),ecology:species.ecology||{},
    diagnosis:species.diagnostic||null,confusable:species.confusable||[],toxicity:species.toxicity||null,
    regionEvidence:species.distributionEvidence?.locality||null,distributionEvidence:species.distributionEvidence||null,
    molecular:(species.molecular||[]).map(record=>({...record,gene:record.marker||record.gene,sequence:record.sequence||null})),
    images,sourceImages:species.images||[],
    sources:[{...source,pages:source.pages+"；定位："+species.locator,accessedAt:source.accessedAt||input.retrievedAt}],
    nomenclature:{paperMycoBankNumber:species.mycoBankNumberFromPaper||null,status:"论文原用名，尚未实时核对命名数据库"},
    missingFields:species.missingFields||[],sourceCautions:[...(species.sourceCautions||[]),...(species.scopeNote?[species.scopeNote]:[])],
    expertReview:"pending",trainingEligible:false,projectObservation:false,
    evidenceLevel:species.evidenceLevel,translation:"中文特征为原文事实摘要；未替代原始描述。尺寸主要范围不代表全部极值。"
  };
  return {...entry,version:digest(entry)};
}).sort((a,b)=>a.scientificName.localeCompare(b.scientificName));
if (new Set(entries.map(entry=>entry.id)).size!==entries.length) throw new Error("Duplicate reference species.");
const library={version:digest(entries),retrievedAt:input.retrievedAt,scope:input.scope,entries,audit:{...input.audit,storedImages:entries.reduce((n,entry)=>n+entry.images.length,0),assetFailures:assets.failures?.length||0}};
await writeFile("public/field/reference-data.mjs","// Derived from audited primary publications. Regenerate with node scripts/build-reference-data.mjs.\nexport const REFERENCE_LIBRARY = "+JSON.stringify(library)+";\n");
console.log(JSON.stringify({species:entries.length,sources:input.sources.length,images:library.audit.storedImages,version:library.version}));
