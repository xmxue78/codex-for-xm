import { REFERENCE_LIBRARY as BASE_REFERENCE_LIBRARY } from "./reference-data.mjs";
import { OBSERVATION_REFERENCES } from "./reference-observations-data.mjs";

export function mergeReferenceCatalog(base,addition) {
  const entries=base.entries.map(entry=>structuredClone(entry));
  const byName=new Map(entries.map(entry=>[entry.scientificName.toLowerCase(),entry]));
  let augmented=0;
  for(const incoming of addition.entries){
    const prior=byName.get(incoming.scientificName.toLowerCase());
    if(!prior){const entry=structuredClone(incoming);entries.push(entry);byName.set(entry.scientificName.toLowerCase(),entry);continue;}
    if(prior.referenceGroup&&prior.referenceGroup!==incoming.referenceGroup)throw new Error("参照类群冲突，须人工核对。");
    prior.images=[...(prior.images||[]),...structuredClone(incoming.images)];
    prior.sources=[...(prior.sources||[]),...structuredClone(incoming.sources)];
    prior.observationReferences=structuredClone(incoming.observationReferences);
    prior.sourceCautions=[...new Set([...(prior.sourceCautions||[]),...incoming.sourceCautions])];
    prior.version=prior.version+"-"+incoming.version;
    augmented++;
  }
  return {...base,version:base.version+"-"+addition.version,retrievedAt:"2026-11-29",entries,
    scope:base.scope+"；新增东亚自然观察照片参照，社区研究级不替代项目专家鉴定。",
    audit:{...base.audit,naturalObservationImport:{...addition.audit,augmentedExisting:augmented,newEntries:addition.entries.length-augmented}}};
}
export const REFERENCE_LIBRARY=mergeReferenceCatalog(BASE_REFERENCE_LIBRARY,OBSERVATION_REFERENCES);
