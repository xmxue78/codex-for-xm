import test from "node:test";
import assert from "node:assert/strict";
import {REFERENCE_LIBRARY as base} from "../public/field/reference-data.mjs";
import {OBSERVATION_REFERENCES as imported} from "../public/field/reference-observations-data.mjs";
import {REFERENCE_LIBRARY,mergeReferenceCatalog} from "../public/field/reference-catalog.mjs";
import {searchReferences,renderReferenceDetail,librarySummary,referenceExportTable} from "../public/field/reference-library.mjs";

test("80 real observed taxon/photo identities retain separate licenses and never become project or training records",()=>{
  assert.equal(imported.entries.length,80);assert.equal(new Set(imported.entries.map(e=>e.observationReferences[0].taxonId)).size,80);
  const regions=new Set(["中国","日本","韩国","朝鲜","蒙古","台湾地区"]);
  for(const entry of imported.entries){const [record]=entry.observationReferences,[photo]=entry.images;assert.equal(record.rank,"species");assert.equal(record.qualityGrade,"research");assert.ok(regions.has(record.region));assert.ok(["CC0","CC BY","CC BY-SA"].includes(record.observationLicense));assert.ok(["CC0","CC BY","CC BY-SA"].includes(record.photoLicense));assert.equal(photo.scientificName,entry.scientificName);assert.equal(photo.sourceUrl,record.url);assert.ok(photo.url.includes("/photos/"+record.photoId+"/"));assert.equal(entry.projectObservation,false);assert.equal(entry.trainingEligible,false);assert.equal(entry.expertReview,"pending");assert.deepEqual(entry.morphology,{});assert.equal(entry.toxicity,null);assert.equal(record.lat,undefined);}
});
test("original 80 publication records remain unchanged while 80 distinct observation references are added",()=>{
  assert.equal(REFERENCE_LIBRARY.entries.length,160);assert.equal(librarySummary(REFERENCE_LIBRARY.entries).observations,80);assert.equal(librarySummary(REFERENCE_LIBRARY.entries).publications,21);assert.equal(REFERENCE_LIBRARY.entries.filter(e=>e.referenceGroup==="地衣").length,44);
  for(const entry of base.entries)assert.deepEqual(REFERENCE_LIBRARY.entries.find(e=>e.id===entry.id),entry);
  const input=structuredClone(base),extra={...imported,entries:[{...imported.entries[0],scientificName:input.entries[0].scientificName,referenceGroup:input.entries[0].referenceGroup||"大型真菌"}]},merged=mergeReferenceCatalog(input,extra);assert.equal(merged.entries.length,input.entries.length);assert.deepEqual(input,base);assert.ok(merged.entries[0].images.length>input.entries[0].images.length);
});
test("source/region filters expose observations without claiming their missing morphology or species-level Vaginatae group",()=>{
  const selected=searchReferences(REFERENCE_LIBRARY.entries,{referenceSource:"observation",referenceGroup:"地衣",locality:"日本"});assert.ok(selected.length);assert.ok(selected.every(e=>e.observationReferences?.length));
  assert.equal(searchReferences(REFERENCE_LIBRARY.entries,{referenceSource:"observation",completeness:"morphology"}).length,0);
  const entry=imported.entries.find(e=>e.observationReferences[0].vaginataeSection),html=renderReferenceDetail(entry);assert.match(html,/组级，不作为一个种/);assert.match(html,/项目专家尚未确认/);assert.ok(html.includes(entry.observationReferences[0].photoId));assert.equal(REFERENCE_LIBRARY.entries.some(e=>e.scientificName==="Vaginatae"),false);
});
test("observation export retains exact source URLs and includes one row per selected taxon",()=>{
  const rows=referenceExportTable(imported.entries);assert.equal(rows.length,81);assert.ok(rows.slice(1).every(r=>r.length===rows[0].length));assert.ok(rows[1].some(v=>String(v).includes(imported.entries[0].observationReferences[0].url)));
});
