import test from "node:test";
import assert from "node:assert/strict";
import { MONITOR_INSTITUTION, OUTPUT_REQUIREMENTS, outputSummary, renderOutputsPage, requirementLabel, safeOutputLink } from "../public/field/outputs.mjs";

const file=()=>({id:crypto.randomUUID(),name:"官方证明.pdf",size:120,type:"application/pdf"});
const row=(requirement,extra={})=>({id:crypto.randomUUID(),kind:"deliverable",data:{title:"成果 "+crypto.randomUUID(),requirement,outputStatus:"已完成",date:"2027-11-01",files:[file()],...extra}});
const paper=(extra={})=>row("papers",{paperStatus:"已录用",journalTier:"SCI",fundingAcknowledged:"已注明",...extra});

test("three databases, five distinct reports and four atlases each require their own completed materials",()=>{
  const records=OUTPUT_REQUIREMENTS.filter(item=>["数据库","报告","图集图谱"].includes(item.category)).map(item=>row(item.key));
  const summary=outputSummary(records);
  assert.equal(summary.databases.count,3); assert.equal(summary.reports.count,5); assert.equal(summary.atlases.count,4);
  const repeated=Array.from({length:5},()=>row("report_2027"));
  assert.equal(outputSummary(repeated).reports.count,1);
  assert.equal(outputSummary(repeated).byRequirement.report_2027.count,1);
  assert.equal(outputSummary(repeated).byRequirement.report_2027.materialCount,5);
});

test("status alone, missing title/date and unsafe links cannot complete material tasks",()=>{
  const records=[row("db_fungi",{files:[]}),row("report_2027",{title:""}),row("report_monitor",{date:"2027-02-30"}),
    row("report_final",{files:[],link:"javascript:alert(1)"}),row("atlas_photos",{outputStatus:"已提交"}),row("db_strains",{files:[{id:"x",name:"empty",size:0}]})];
  const summary=outputSummary(records);
  assert.equal(summary.databases.count,0); assert.equal(summary.reports.count,0); assert.equal(summary.atlases.count,0);
  assert.equal(outputSummary([row("db_fungi",{files:[],link:"https://example.org/database"})]).databases.count,1);
  assert.equal(safeOutputLink("https://user:password@example.org/file"),"");
  assert.equal(safeOutputLink("http://example.org/file"),"");
});

test("patents count documented distinct applications rather than drafts or duplicate application numbers",()=>{
  const a=row("patents",{referenceNo:"CN20270001",patentType:"国家发明专利",patentStatus:"已申请"});
  const duplicate=row("patents",{referenceNo:"cn20270001",patentType:"国家发明专利",patentStatus:"已授权"});
  const b=row("patents",{referenceNo:"CN20270002",patentType:"国家发明专利",patentStatus:"已申请"});
  const draft=row("patents",{referenceNo:"CN20270003",patentType:"国家发明专利",patentStatus:"准备中"});
  const noProof=row("patents",{referenceNo:"CN20270004",patentType:"国家发明专利",patentStatus:"已申请",files:[]});
  const summary=outputSummary([a,duplicate,b,draft,noProof]);
  assert.equal(summary.patents.count,2); assert.equal(summary.patents.remaining,1);
});

test("utility models, designs and unspecified patents cannot satisfy national invention applications",()=>{
  const records=["实用新型","外观设计","待核实",undefined].map((patentType,index)=>row("patents",{referenceNo:"CN20272000000"+index,patentType,patentStatus:"已申请"}));
  const summary=outputSummary(records);
  assert.equal(summary.patents.count,0);
  const html=renderOutputsPage({rows:records,filters:{},page:0});
  assert.match(html,/待补：国家发明专利类型/);
});

test("papers require acceptance/publication, eligible journals, funding acknowledgement and evidence",()=>{
  const a=paper({title:"Paper A",doi:"10.1000/a"}),b=paper({title:"Paper B",paperStatus:"在线发表",journalTier:"中文核心"}),c=paper({title:"Paper C",paperStatus:"正式发表"});
  const invalid=[paper({fundingAcknowledged:"未注明"}),paper({journalTier:"其他"}),paper({paperStatus:"投稿中"}),paper({files:[]})];
  const summary=outputSummary([a,b,c,...invalid]);
  assert.equal(summary.papers.count,3); assert.equal(summary.papers.met,true);
});

test("DOI and normalized titles identify duplicate papers including acceptance and publication records",()=>{
  const a=paper({title:"Paper A",doi:"https://doi.org/10.1000/ABC"});
  const b=paper({title:" Ｐａｐｅｒ　Ａ ",doi:""});
  const c=paper({title:"中文译名",doi:"doi:10.1000/abc"});
  const summary=outputSummary([a,b,c]);
  assert.equal(summary.papers.count,1);
});

test("at least two distinct eligible papers must explicitly name the center as first or corresponding institution",()=>{
  const rows=[paper({title:"A",monitorInstitution:MONITOR_INSTITUTION,monitorRole:"第一作者单位"}),
    paper({title:"B",monitorInstitution:MONITOR_INSTITUTION,monitorRole:"通讯作者单位"}),
    paper({title:"B",monitorInstitution:MONITOR_INSTITUTION,monitorRole:"第一及通讯作者单位"}),
    paper({title:"C",monitorInstitution:"其他单位",monitorRole:"通讯作者单位"}),
    paper({title:"D",monitorInstitution:MONITOR_INSTITUTION,monitorRole:"其他"}),
    paper({title:"E",monitorInstitution:MONITOR_INSTITUTION,monitorRole:"第一作者单位",fundingAcknowledged:"待核实"})];
  const summary=outputSummary(rows);
  assert.equal(summary.monitorPapers.count,2); assert.equal(summary.monitorPapers.met,true);
  assert.equal(summary.papers.count,4);
});

test("official media requires a verified outlet, completed publication date and HTTPS article; tracking variants count once",()=>{
  const base={outlet:"正规官方媒体",officialOutlet:"已核验",link:"https://news.example.org/article?id=1",files:[]};
  const records=[row("media",base),row("media",{...base,link:base.link+"&utm_source=abc#section"}),
    row("media",{...base,link:"https://news.example.org/article?id=2",officialOutlet:"待核实"}),
    row("media",{...base,link:"http://news.example.org/article?id=3"}),
    row("media",{...base,outputStatus:"计划中"}),row("media",{...base,date:""}),row("media",{...base,outlet:""})];
  const summary=outputSummary(records);
  assert.equal(summary.media.count,1); assert.equal(summary.media.max,2); assert.equal(summary.media.withinPlannedRange,true);
});

test("unclassified records remain visible without contributing to targets and rendering escapes user content",()=>{
  const unknown=row("unknown",{title:"<script>bad</script>",link:"javascript:alert(1)"});
  const summary=outputSummary([unknown]);
  assert.equal(summary.unclassified,1); assert.equal(summary.reports.count,0);
  const html=renderOutputsPage({rows:[unknown],filters:{},page:0});
  assert.ok(html.includes("&lt;script&gt;bad&lt;/script&gt;"));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('data-requirement="report_2027"'));
  assert.match(html,/科学内容.*仍需人工核查/);
  assert.equal(requirementLabel("report_2027"),"武夷山国家公园大型真菌及其他微生物年度监测报告（2027年）");
});

test("record pagination is limited to 25 and search matches requirement labels",()=>{
  const rows=Array.from({length:30},(_,i)=>row("report_2027",{title:"QA报告"+i}));
  const html=renderOutputsPage({rows,filters:{q:"2027年"},page:0});
  assert.match(html,/共 30 条 · 第 1 \/ 2 页/);
  assert.equal((html.match(/编辑材料/g)||[]).length,25);
  assert.match(html,/data-page="1"/);
});
