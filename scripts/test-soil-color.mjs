import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {SOIL_COLOR_CHIPS,SOIL_COLOR_REFERENCE} from "../public/field/soil-color-reference.mjs";
import {isSoilSample,normalizeSoilMunsell,validateSoilColor,validateSoilColorPhoto} from "../public/field/soil-color-schema.mjs";
import {soilRGBToLab,soilDeltaE2000,nearestSoilColor,estimateSoilPixels,analyzeSoilPhoto,applySoilPhotoEstimate,removeSoilPhotoEstimate} from "../public/field/soil-color.mjs";
import {renderQuickSoilColor} from "../public/field/soil-color-ui.mjs";
import {editorForm,newEditor} from "../public/field/editor.mjs";
import {validateData} from "../public/field/model.mjs";
const id="00000000-0000-4000-8000-000000000001";
const chip=SOIL_COLOR_CHIPS.find(row=>row[0]==="10YR 4/3"),rgb=chip.slice(1,4);
const pixels=(color,width=20,height=20)=>({width,height,data:Uint8ClampedArray.from(Array.from({length:width*height},()=>[...color,255]).flat())});

test("the complete user PDF is unchanged and the approximate scan palette identifies its source",async()=>{
  const pdf=await readFile(new URL("../public/field/references/munsell-soil-color.pdf",import.meta.url));assert.equal(pdf.length,984765);assert.equal(createHash("sha256").update(pdf).digest("hex"),SOIL_COLOR_REFERENCE.sha256);assert.equal(SOIL_COLOR_REFERENCE.pages,13);assert.equal(SOIL_COLOR_REFERENCE.calibrated,false);
  assert.equal(SOIL_COLOR_CHIPS.length,389);assert.equal(new Set(SOIL_COLOR_CHIPS.map(row=>row[0])).size,389);for(const [code,r,g,b,page]of SOIL_COLOR_CHIPS){assert.equal(normalizeSoilMunsell(code),code);assert.ok(page>=2&&page<=13);assert.ok([r,g,b].every(n=>Number.isInteger(n)&&n>=0&&n<=255));}
});
test("soil applicability includes soil repetitions and actual soil substrates without assigning color to caps or water",()=>{
  for(const sampleTypeCode of ["RS","BS","RKS","SHS","MYC"])assert.ok(isSoilSample({sampleTypeCode}));
  for(const sampleTypeCode of ["WT","LF","BK","CAP","STI","SED"])assert.equal(isSoilSample({sampleTypeCode,substrate:"土壤"}),false);
  assert.equal(isSoilSample({sampleTypeCode:"FSB",substrate:"土壤"}),true);assert.equal(isSoilSample({sampleTypeCode:"FSC",substrate:"腐木"}),false);assert.ok(isSoilSample({material:"土壤"}));
});
test("Munsell code normalization validates neutral chroma, hue, value and chroma ranges without requiring a new observation",()=>{
  assert.equal(normalizeSoilMunsell("10 yr 4 / 3"),"10YR 4/3");assert.equal(normalizeSoilMunsell("N 2/0"),"N 2/0");assert.equal(normalizeSoilMunsell(""),"");
  for(const code of ["red","N 2/1","15YR 4/3","10YR 11/3","5YR 4/25","10YR <script>"])assert.throws(()=>normalizeSoilMunsell(code));assert.doesNotThrow(()=>validateSoilColor({}));
  assert.throws(()=>validateSoilColor({soilColorStatus:"已对照色卡确认"}),/先填写/);assert.throws(()=>validateSoilColor({soilMunsellCode:"10YR 4/3",soilColorStatus:"照片估测"}),/原图/);
});
test("CIEDE2000 matches published numerical reference pairs and scan-chip matches remain estimates",()=>{
  for(const [a,b,expected]of [[[50,2.6772,-79.7751],[50,0,-82.7485],2.0425],[[50,3.1571,-77.2803],[50,0,-82.7485],2.8615],[[50,2.8361,-74.02],[50,0,-82.7485],3.4412]])assert.ok(Math.abs(soilDeltaE2000(a,b)-expected)<.0001);
  assert.ok(Math.abs(soilRGBToLab([255,255,255])[0]-100)<.001);const match=nearestSoilColor(rgb);assert.equal(match.code,chip[0]);assert.equal(match.delta,0);assert.equal(match.page,7);
});
test("dominant central soil color tolerates white labels and rejects a blank or undecodable color region",()=>{
  const image=pixels(rgb);for(let i=0;i<image.data.length*.2;i+=4)image.data.set([255,255,255,255],i);const estimate=estimateSoilPixels(image);assert.equal(estimate.code,chip[0]);assert.deepEqual(estimate.rgb,rgb);
  assert.throws(()=>estimateSoilPixels(pixels([255,255,255])),/反光|纯白/);assert.throws(()=>estimateSoilPixels(pixels([0,0,0])),/过暗/);assert.throws(()=>estimateSoilPixels({data:[],width:1,height:1}),/像素不足/);
});
test("Safari image-decoding fallback analyzes the central half of the photo and releases its object URL",async t=>{
  const network=t.mock.method(globalThis,"fetch",()=>{throw new Error("offline fixture");});
  const original=new Map(["document","Image","createImageBitmap"].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)])),create=URL.createObjectURL,revoke=URL.revokeObjectURL;let crop,closed=false;
  Object.defineProperty(globalThis,"createImageBitmap",{configurable:true,value:undefined});Object.defineProperty(globalThis,"Image",{configurable:true,value:class{width=400;height=300;set src(value){queueMicrotask(()=>this.onload());}}});
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>({drawImage:(...args)=>{crop=args.slice(1);},getImageData:()=>pixels(rgb)})})}});URL.createObjectURL=()=>"blob:soil-test";URL.revokeObjectURL=value=>{closed=value==="blob:soil-test";};
  t.after(()=>{for(const [key,descriptor]of original)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];URL.createObjectURL=create;URL.revokeObjectURL=revoke;});
  const estimate=await analyzeSoilPhoto(new Blob(["isolated decoder fixture"]));assert.equal(estimate.code,chip[0]);assert.deepEqual(crop,[100,75,200,150,0,0,128,128]);assert.equal(closed,true);assert.equal(network.mock.callCount(),0);
});
test("photo estimates retain provenance and never overwrite a manual or card-confirmed observation",()=>{
  const estimate=nearestSoilColor(rgb),automatic=applySoilPhotoEstimate({},estimate,id);assert.equal(automatic.soilColorStatus,"照片估测");assert.equal(automatic.soilColorPhotoId,id);assert.equal(automatic.soilMunsellCode,chip[0]);assert.doesNotThrow(()=>validateData("sample",{code:"0001",...automatic}));
  for(const soilColorStatus of ["人工填写","已对照色卡确认"]){const manual=applySoilPhotoEstimate({soilMunsellCode:"5YR 3/2",soilColorStatus,soilColorCondition:"湿"},estimate,id);assert.equal(manual.soilMunsellCode,"5YR 3/2");assert.equal(manual.soilColorStatus,soilColorStatus);assert.equal(manual.soilColorEstimatedCode,chip[0]);assert.equal(manual.soilColorCondition,"湿");assert.equal(removeSoilPhotoEstimate(manual,id).soilMunsellCode,"5YR 3/2");}
  assert.equal(removeSoilPhotoEstimate(automatic,id).soilMunsellCode,undefined);
});
test("photo provenance must belong to this physical sample or its pre-bind repetition",()=>{
  const data={pointId:"point",eventId:"event",samplingSlotId:"slot",soilColorPhotoId:id},photo={kind:"fieldPhoto",data:{pointId:"point",eventId:"event",samplingSlotId:"slot",files:[{id,type:"image/jpeg"}]}};
  assert.doesNotThrow(()=>validateSoilColorPhoto(data,[photo]));assert.throws(()=>validateSoilColorPhoto({...data,samplingSlotId:"other"},[photo]),/实际照片/);assert.throws(()=>validateSoilColorPhoto(data,[]),/实际照片/);assert.doesNotThrow(()=>validateSoilColorPhoto({...data,files:[{id,type:"image/jpeg"}]},[]));
});
test("soil repeat and existing sample editors offer editable Munsell, photo upload and PDF; non-soil forms do not",()=>{
  const slot={id,data:{sampleTypeCode:"RS",sampleType:"根际土",replicate:1}},html=renderQuickSoilColor(slot,null,{soilColors:{[id]:{soilMunsellCode:"10YR 4/3"}}});assert.match(html,/添加此份照片并估测土色/);assert.doesNotMatch(html,/<input[^>]+type="file"/);assert.match(html,/value="10YR 4\/3"/);assert.match(html,/references\/munsell-soil-color.pdf/);assert.match(html,/未做色彩校准/);assert.equal(renderQuickSoilColor({...slot,data:{sampleTypeCode:"WT"}},null,{}),"");
  const sample={id,revision:1,kind:"sample",data:{code:"0001",sampleTypeCode:"RS",material:"根际土",files:[]}},editor=newEditor([sample],"sample",sample,{mode:"edit",fieldOnly:true}),form=editorForm(editor,[sample]);assert.match(form,/name="soilMunsellCode"/);assert.match(form,/data-soil-color-photo/);assert.doesNotMatch(editorForm(newEditor([],"sample",null,{mode:"new",prefill:{sampleTypeCode:"WT"}}),[]),/name="soilMunsellCode"/);
});
test("older offline clients cannot erase a saved soil observation by omitting every new field",()=>{
  const prior=validateData("sample",{code:"0001",soilMunsellCode:"10YR 4/3",soilColorStatus:"人工填写",soilColorCondition:"湿"}),legacy=validateData("sample",{code:"0001",notes:"legacy offline edit"},prior);assert.equal(legacy.soilMunsellCode,"10YR 4/3");assert.equal(legacy.soilColorCondition,"湿");const explicit=validateData("sample",{code:"0001",soilMunsellCode:"",soilColorStatus:"待核实"},prior);assert.equal(explicit.soilMunsellCode,"");
});
