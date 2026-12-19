import test from "node:test";
import assert from "node:assert/strict";
import { NATIONAL_DEPOSITOR, strainSummary, renderStrainsPage } from "../public/field/strains.mjs";

const record=(kind,data)=>({kind,id:crypto.randomUUID(),data});
const point=record("point",{code:"P1",lat:27.7,lng:117.8});
const sample=record("sample",{code:"1",pointId:point.id,sampleStatus:"已采集",season:"干季"});
function strain(code="S1",extra={}) {
  return record("strain",{code,sourceSampleId:sample.id,strainKingdom:"细菌",species:"QA菌种",idStatus:"已确认",sequenceId:"SEQ-"+code,sequenceLink:"https://data.example/"+code+".fasta",
    functionClass:"生态循环菌",functionStatus:"实验证实",functionEvidence:"合成QA功能测定报告",coreStrain:"是",genomeStatus:"质控通过",genomeAccession:"WGS-"+code,genomeLink:"https://data.example/"+code+"-genome.fna",
    nationalDepositStatus:"已保藏",nationalCenter:"QA国家级中心",nationalAccession:"DEP-"+code,nationalDepositor:NATIONAL_DEPOSITOR,nationalProof:"https://evidence.example/"+code+".pdf",
    localDepositStatus:"已入库",localInstitution:"QA实施单位",localStorage:"QA冰箱1盒2",localProof:"https://evidence.example/local-"+code+".pdf",
    nationalAddress:"QA甲地1号",localAddress:"QA乙地2号",backupReview:"已核对异地双备份",maxSimilarity:96.99,similarityMethod:"QA指定比较方法",comparisonSet:"CORE-80",similarityProof:"https://evidence.example/matrix.pdf",files:[],...extra});
}
const summarize=(...strains)=>strainSummary([point,sample,...strains]);

test("sourced, identified, functional core strain requires all linked records and evidence",()=>{
  const s=summarize(strain());
  assert.equal(s.total,1);assert.equal(s.sourced,1);assert.equal(s.identified,1);assert.equal(s.functionCharacterized,1);
  assert.equal(s.completeStrains,1);assert.equal(s.genomes,1);assert.equal(s.nationalDeposits,1);assert.equal(s.dualBackups,1);assert.equal(s.largestComparisonSet,1);assert.equal(s.coreComplete,1);
  assert.equal(s.remaining,4999);
});

test("missing or planned source samples cannot fill source or strain completion goals",()=>{
  for (const rows of [[point,strain()],[sample,strain()],[point,{...sample,data:{...sample.data,sampleStatus:"计划采样"}},strain()]]) {
    const s=strainSummary(rows);
    assert.equal(s.sourced,0);assert.equal(s.completeStrains,0);assert.equal(s.genomes,0);assert.equal(s.nationalDeposits,0);assert.equal(s.similarityEvidence,0);
  }
  const noCoordinates={...point,data:{code:"P1"}};
  const s=strainSummary([noCoordinates,sample,strain()]);
  assert.equal(s.sourced,1);
  assert.ok(!renderStrainsPage({rows:[noCoordinates,sample,strain()],filters:{},page:0}).includes('data-action="map-point"'));
});

test("unknown identification, ordinary PDF and gene inference cannot satisfy sequence or function evidence",()=>{
  assert.equal(summarize(strain("S1",{sequenceLink:"",files:[{id:"pdf",name:"保藏证明.pdf"}]})).identified,0);
  assert.equal(summarize(strain("S1",{sequenceLink:"",files:[{id:"seq",name:"S1.fasta"}]})).identified,1);
  assert.equal(summarize(strain("S1",{sequenceLink:"javascript:alert(1)"})).identified,0);
  assert.equal(summarize(strain("S1",{sequenceLink:"https://user:password@example.test/"})).identified,0);
  for (const functionStatus of ["待核实","基因或文献推测","待测定"]) assert.equal(summarize(strain("S1",{functionStatus})).functionCharacterized,0);
  assert.equal(summarize(strain("S1",{functionEvidence:"待核实"})).functionCharacterized,0);
  assert.equal(summarize(strain("S1",{idStatus:"初步鉴定"})).identified,0);
  for (const extra of [{species:"",latin:""},{species:"待核实",latin:"待核实"}]) {
    const incomplete=summarize(strain("S1",extra));
    assert.equal(incomplete.identified,0);assert.equal(incomplete.completeStrains,0);
  }
  assert.equal(summarize(strain("S1",{species:"",latin:"Bacillus sp."})).identified,1);
});

test("national proof must match an attachment or safe URL and the mandated depositor name",()=>{
  assert.equal(summarize(strain("S1",{nationalProof:"声称已有证明"})).nationalDeposits,0);
  assert.equal(summarize(strain("S1",{nationalProof:"certificate.pdf",files:[{id:"proof",name:"certificate.pdf"}]})).nationalDeposits,1);
  assert.equal(summarize(strain("S1",{nationalProof:"proof",files:[{id:"proof",name:"certificate.pdf"}]})).nationalDeposits,1);
  assert.equal(summarize(strain("S1",{nationalDepositor:"项目负责人"})).nationalDeposits,0);
  assert.equal(summarize(strain("S1",{nationalDepositor:" 武夷山国家公园 福建科研监测中心 "})).nationalDeposits,1);
  assert.equal(summarize(strain("S1",{nationalDepositStatus:"已提交"})).nationalDeposits,0);
});

test("marker identification FASTA never substitutes for an explicitly linked whole genome",()=>{
  const marker={id:"marker",name:"16S-marker.fasta"};
  assert.equal(summarize(strain("S1",{genomeLink:"",files:[marker]})).identified,1);
  assert.equal(summarize(strain("S1",{genomeLink:"",files:[marker]})).genomes,0);
  const genome={id:"genome",name:"S1-genome.fna"};
  assert.equal(summarize(strain("S1",{genomeLink:"",files:[marker,genome]})).genomes,0);
  assert.equal(summarize(strain("S1",{genomeLink:"",genomeProof:"S1-genome.fna",files:[marker,genome]})).genomes,1);
  assert.equal(summarize(strain("S1",{genomeLink:"",genomeProof:"genome",files:[marker,genome]})).genomes,1);
  assert.equal(summarize(strain("S1",{genomeLink:"",genomeProof:"not-found.fna",files:[marker,genome]})).genomes,0);
  assert.equal(summarize(strain("S1",{genomeLink:"",genomeProof:"assembly-report.pdf",files:[{id:"pdf",name:"assembly-report.pdf"}]})).genomes,0);
});

test("dual backups need two institutions and addresses plus explicit off-site review",()=>{
  for (const extra of [{localProof:""},{localStorage:""},{backupReview:"待核实"},{nationalAddress:""},{localAddress:"QA甲地1号"},{localInstitution:"QA国家级中心"}]) {
    assert.equal(summarize(strain("S1",extra)).dualBackups,0);
  }
});

test("97 percent boundary, missing method and unrelated comparison groups are not combined",()=>{
  for (const maxSimilarity of [97,97.01,-1,NaN,undefined]) assert.equal(summarize(strain("S1",{maxSimilarity})).similarityEvidence,0);
  assert.equal(summarize(strain("S1",{similarityMethod:""})).similarityEvidence,0);
  assert.equal(summarize(strain("S1",{similarityProof:"未附矩阵"})).similarityEvidence,0);
  const first=Array.from({length:20},(_,i)=>strain("A"+i,{comparisonSet:"SET-A"}));
  const second=Array.from({length:60},(_,i)=>strain("B"+i,{comparisonSet:"SET-B"}));
  const s=summarize(...first,...second);
  assert.equal(s.similarityEvidence,80);assert.equal(s.largestComparisonSet,60);assert.equal(s.coreComplete,60);
  assert.equal(summarize(strain("A"),strain("B",{similarityMethod:"另一指标"})).largestComparisonSet,1);
  assert.equal(summarize(strain("A"),strain("B",{similarityProof:"https://another.example/matrix.pdf"})).largestComparisonSet,1);
});

test("normalised duplicate strain codes and shared accession numbers cannot inflate core goals",()=>{
  const repeated=summarize(strain("Ｓ１"),strain(" s1 "));
  assert.equal(repeated.total,1);assert.equal(repeated.duplicateCodes,1);assert.equal(repeated.completeStrains,0);
  const a=strain("A"),b=strain("B",{genomeAccession:a.data.genomeAccession,nationalAccession:a.data.nationalAccession});
  const s=summarize(a,b);
  assert.equal(s.genomes,1);assert.equal(s.nationalDeposits,1);assert.equal(s.dualBackups,1);assert.equal(s.coreComplete,0);
  assert.equal(s.duplicateGenomeAccessions,1);assert.equal(s.duplicateNationalAccessions,1);
  assert.equal(summarize(strain("")).total,0);
});

test("5000 individually numbered source strains and 80 complete core strains remain bounded in UI",()=>{
  const many=Array.from({length:5000},(_,i)=>strain(String(i+1),{coreStrain:i<80?"是":"否"}));
  const s=summarize(...many);
  assert.equal(s.total,5000);assert.equal(s.completeStrains,5000);assert.equal(s.remaining,0);assert.equal(s.genomes,80);assert.equal(s.nationalDeposits,80);assert.equal(s.coreComplete,80);
  const html=renderStrainsPage({rows:[point,sample,...many],filters:{},page:0});
  assert.equal((html.match(/>编辑资料</g)||[]).length,25);
  assert.ok(html.includes("第 1 / 200 页"));
});

test("search traverses actual source links and escapes user text",()=>{
  const row=strain('<img src=x onerror=alert(1)>',{functionEvidence:"测试"});
  const ctx={rows:[point,sample,row],filters:{q:"P1"},page:0};
  const html=renderStrainsPage(ctx);
  assert.ok(html.includes("&lt;img"));assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes('data-action="map-point"'));assert.ok(html.includes('data-kind="sample"'));assert.ok(html.includes('data-kind="point"'));
});
