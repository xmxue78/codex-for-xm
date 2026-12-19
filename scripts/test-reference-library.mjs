import assert from "node:assert/strict";
import test from "node:test";
import { librarySummary, referenceExportTable, renderReferenceDetail, renderReferenceLibrary, safeReferenceURL, searchReferences } from "../public/field/reference-library.mjs";

const entry=(changes={})=>({id:"ref-one",scientificName:"Russula testensis",chineseName:"测试红菇",synonyms:["Russula priorname"],taxonomy:{family:"Russulaceae",genus:"Russula"},morphology:{capColor:"红色",gills:"菌褶白色"},microscopy:{spores:"球形"},ecology:{habitat:"阔叶林"},regionEvidence:"福建武夷山的原文标本",diagnosis:"需观察孢子纹饰",images:[],sources:[{id:"paper-one",title:"来源论文",url:"https://example.org/paper",doi:"10.0000/example",year:2026,license:"CC BY 4.0",pages:"5–7",accessedAt:"2026-11-28"}],version:"v1",...changes});

test("reference search matches real fields and synonyms with normalized AND terms",()=>{
  const rows=[entry(),entry({id:"other",scientificName:"Boletus other",chineseName:null,synonyms:[],taxonomy:{family:"Boletaceae"},morphology:{pores:"黄色"},ecology:{habitat:"针叶林"},regionEvidence:"云南"})];
  assert.equal(searchReferences(rows,{q:"ＲＵＳＳＵＬＡ 白色"}).length,1);
  assert.equal(searchReferences(rows,{q:"priorname"})[0].id,"ref-one");
  assert.equal(searchReferences(rows,{q:"红色 黄色"}).length,0);
  assert.equal(searchReferences(rows,{family:"Russulaceae",locality:"武夷山"}).length,1);
  assert.equal(searchReferences(rows,{family:"Russulaceae",locality:"云南"}).length,0);
  assert.equal(searchReferences(rows,{q:"未记录的菌托"}).length,0);
});

test("only licensed usable images contribute to library image filtering",()=>{
  const rows=[entry(),entry({id:"licensed",images:[{url:"/reference-images/0123456789abcdef.webp",license:"CC BY 4.0"}]}),entry({id:"unsafe",images:[{url:"javascript:alert(1)",license:"CC BY 4.0"}]}),entry({id:"unknown",images:[{url:"https://example.org/image.jpg",license:"unknown"}]})];
  assert.deepEqual(searchReferences(rows,{completeness:"images"}).map(row=>row.id),["licensed"]);
  assert.equal(librarySummary(rows).illustrated,1);
  assert.equal(librarySummary(rows).sources,1);
});

test("source links reject active content, credentials and control characters",()=>{
  for (const value of ["javascript:alert(1)","data:text/html,hi","//evil.org/a","https://user:pass@example.org/a","https://example.org/\nx"]) assert.equal(safeReferenceURL(value),"");
  assert.equal(safeReferenceURL("https://example.org/paper"),"https://example.org/paper");
  assert.equal(safeReferenceURL("/reference-images/0123456789abcdef.webp",{image:true}),"/reference-images/0123456789abcdef.webp");
  assert.equal(safeReferenceURL("http://example.org/a.jpg",{image:true}),"");
  const html=renderReferenceDetail(entry({sources:[{title:'<script>alert(1)</script>',url:"javascript:alert(1)"}]}));
  assert.doesNotMatch(html,/<script|href="javascript:/);
  assert.match(html,/&lt;script&gt;/);
});

test("reference details mark absent information without inventing names or toxicity",()=>{
  const html=renderReferenceDetail(entry({chineseName:null,taxonomy:{family:"Russulaceae"},morphology:{gills:"白色"},microscopy:{},ecology:{},molecular:[]}));
  assert.match(html,/中文名称<\/dt><dd>待补充/);
  assert.match(html,/菌托<\/dt><dd>待补充/);
  assert.match(html,/原文未记载毒性不表示可食/);
  assert.match(html,/不是当前样品的鉴定结论/);
  assert.match(html,/原文产地证据/);
  assert.match(html,/5–7/);
  assert.doesNotMatch(html,/准确率|AI已鉴定/);
});

test("only latest review of the current reference version is counted",()=>{
  const e=entry(),reviews=[{updatedAt:"2026-11-27T01:00:00Z",data:{referenceId:e.id,referenceVersion:"v1",status:"可作形态参照"}},{updatedAt:"2026-11-28T01:00:00Z",data:{referenceId:e.id,referenceVersion:"v1",status:"需更正"}}];
  assert.equal(librarySummary([e],reviews).reviewed,0);
  const old=[{data:{referenceId:e.id,referenceVersion:"v0",status:"可作形态参照"}}];
  assert.equal(librarySummary([e],old).reviewed,0);
  assert.match(renderReferenceDetail(e,{referenceReviews:old}),/资料版本已更新/);
  assert.equal(librarySummary([e],[{data:{referenceId:e.id,referenceVersion:"v1",status:"可作形态参照"}}]).reviewed,1);
});

test("library list paginates and keeps reference totals separate from project targets",()=>{
  const rows=Array.from({length:18},(_,i)=>entry({id:"ref-"+i,scientificName:"Russula species"+i}));
  const html=renderReferenceLibrary({referenceEntries:rows,referenceState:"local",filters:{},page:0});
  assert.equal((html.match(/data-action="reference-detail"/g)||[]).length,12);
  assert.match(html,/文献参照物种不计入项目采集的 400 种/);
  assert.match(html,/暂未启用 AI 图像鉴定/);
  assert.match(html,/共 18 个物种 · 第 1 \/ 2 页/);
  assert.match(html,/本机参照资料可检索/);
});

test("export preserves provenance and missing fields explicitly",()=>{
  const rows=referenceExportTable([entry({chineseName:null})]);
  assert.equal(rows[0].length,rows[1].length);
  assert.equal(rows[1][2],"待补充");
  assert.ok(rows[1].includes("10.0000/example"));
  assert.ok(rows[1].some(value=>String(value).includes("https://example.org/paper")));
  assert.ok(rows[1].includes("v1"));
});

test("Chinese source field labels and backend review fields are rendered correctly",()=>{
  const e=entry({morphology:{"菌盖颜色":"红褐色","菌褶":"乳白色"}});
  const html=renderReferenceDetail(e,{rows:[{kind:"referenceReview",data:{referenceId:e.id,referenceVersion:"v1",referenceStatus:"需更正",reviewer:"审核人",notes:"需核对图版",date:"2026-11-28"}}]});
  assert.match(html,/菌盖颜色<\/dt><dd>红褐色/);
  assert.match(html,/菌褶<\/dt><dd>乳白色/);
  assert.match(html,/需核对图版/);
  assert.match(html,/需更正/);
  assert.equal((html.match(/菌盖颜色<\/dt>/g)||[]).length,1);
});

test("only existing fungal samples enable linking to a pending review",()=>{
  const e=entry();
  const absent=renderReferenceDetail(e,{rows:[{kind:"sample",data:{organismGroup:"微生物"}}]});
  assert.match(absent,/采样后可关联样品/);
  assert.doesNotMatch(absent,/data-action="reference-apply"/);
  const present=renderReferenceDetail(e,{rows:[{kind:"sample",data:{organismGroup:"大型真菌"}}]});
  assert.match(present,/data-action="reference-apply" data-id="ref-one"/);
  assert.match(present,/关联到样品待复核/);
  assert.match(present,/不会自动完成物种确认/);
});

test("source contradictions and naming verification limits stay visible",()=>{
  const e=entry({sourceCautions:["原文描述与讨论的锁状联合记载不一致，暂不纳入筛选规则"],missingFields:["异名尚未实时核对"],nomenclature:{paperMycoBankNumber:"123456",status:"论文原用名，尚未实时核对命名数据库"},locator:"Taxonomy 3.1; Figure 4",molecular:[{gene:"ITS",accession:"AB123456",voucher:"原文标本",verification:"仅从论文抄录"}]});
  const detail=renderReferenceDetail(e),list=renderReferenceLibrary({referenceEntries:[e]});
  assert.match(detail,/锁状联合记载不一致/);
  assert.match(list,/锁状联合记载不一致/);
  assert.match(detail,/论文中 MycoBank 编号<\/dt><dd>123456/);
  assert.match(detail,/尚未实时核对命名数据库/);
  assert.match(detail,/5–7；Taxonomy 3.1; Figure 4/);
  assert.match(detail,/基因：ITS；登录号：AB123456；凭证标本：原文标本；核验状态：仅从论文抄录/);
  assert.equal((detail.match(/异名尚未实时核对/g)||[]).length,1);
  const exported=referenceExportTable([e]);
  assert.ok(exported[1].some(value=>String(value).includes("Taxonomy 3.1")));
});
