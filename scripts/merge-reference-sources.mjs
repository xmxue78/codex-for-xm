import { readFile, writeFile } from "node:fs/promises";
const path="data/reference-source-records.json";
const base=JSON.parse(await readFile(path,"utf8"));
const seen=new Set(base.species.map(entry=>entry.scientificName.toLowerCase()));
for (const source of base.sources) source.accessedAt ||= base.retrievedAt;
for (const filename of process.argv.slice(2)) {
  const batch=JSON.parse(await readFile(filename,"utf8"));
  if (!batch.audit?.frozen) throw new Error("Unfinished source audit: "+filename);
  const remap=new Map();
  for (const source of batch.sources) {
    const prior=base.sources.find(item=>item.doi===source.doi);
    if (prior) remap.set(source.id,prior.id);
    else {
      if (base.sources.some(item=>item.id===source.id)) throw new Error("Source ID collision: "+source.id);
      base.sources.push({...source,accessedAt:source.accessedAt||batch.retrievedAt});
    }
  }
  for (const species of batch.species) {
    const key=species.scientificName.toLowerCase();
    if (seen.has(key)) throw new Error("Duplicate species needs manual reconciliation: "+species.scientificName);
    if (species.trainingEligible!==false || species.expertReview!=="pending") throw new Error("Unaudited reference trust: "+species.scientificName);
    base.species.push({...species,sourceId:remap.get(species.sourceId)||species.sourceId});seen.add(key);
  }
  (base.audit.expansions||=[]).push({file:filename,retrievedAt:batch.retrievedAt,species:batch.species.length,audit:batch.audit});
  base.retrievedAt=batch.retrievedAt>base.retrievedAt?batch.retrievedAt:base.retrievedAt;
}
base.scope="定向整理中国亚热带大型真菌及地衣原始分类文献，非完整区域名录，非项目实采或专家确认成果";
base.audit.sourceCount=base.sources.length;base.audit.speciesCount=base.species.length;
base.audit.validated={uniqueSpecies:seen.size,uniqueSources:base.sources.length,genera:new Set(base.species.map(entry=>entry.genus)).size,allExpertReviewPending:true,trainingEligibleRecords:0};
await writeFile(path,JSON.stringify(base,null,2)+"\n");
console.log(JSON.stringify({species:base.species.length,sources:base.sources.length,lichens:base.species.filter(entry=>entry.referenceGroup==="地衣").length}));
