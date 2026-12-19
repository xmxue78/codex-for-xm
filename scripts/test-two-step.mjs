import test from "node:test";
import assert from "node:assert/strict";
import {DOMParser} from "@xmldom/xmldom";
import {planGroup,planFile,positionCheck,splitPosition,buildStepPosition,readStepFile,readStepTracks} from "../public/field/two-step-data.mjs";
import {PLANNED_POINTS as rows} from "../public/field/planned-points.mjs";
import {planPointName} from "../public/field/plan.mjs";
import {renderView} from "../public/field/views.mjs";
import {wxResolveContext} from "../public/field/weather-core.mjs";
globalThis.DOMParser??=DOMParser;
const scope={pointId:rows[0].id}, values={person:"测试组",confirmed:"on",lng:"117.5101",lat:"27.536",time:"2024-02-29T05:12"};
const context=(view,extras={})=>({view,rows,filters:{},onlineLayer:false,queue:[],events:[],labels:[],find:(kind,id)=>rows.find(r=>r.kind===kind&&r.id===id),...extras});
const gp='<wpt lat="27.536" lon="117.5101"><ele>421</ele><time>2026-05-10T20:12:16Z</time><name>实采甲</name></wpt>';
const tr='<trk><name>徒步</name><trkseg><trkpt lat="27.536" lon="117.5101"/><trkpt lat="27.537" lon="117.511"/></trkseg></trk>';
const gpx=s=>new File(['<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">'+s+'</gpx>'],"标注.gpx");

test("two-step exports only the 163 WGS84 physical point markers, with exact names and coordinates by layer",async()=>{
  for(const [layer,count] of Object.entries({"":163,grid:124,L1:20,L2:15,L3:5,L4:2,L5:10})){
    const points=planGroup(layer);assert.equal(points.length,count);
    for(const format of ["kml","gpx"]){
      const file=planFile(format,layer),kml=format==="kml";
      const doc=new DOMParser().parseFromString(file.text,"application/xml");
      assert.equal(file.count,count);assert.doesNotMatch(file.text,/<(?:LineString|trk|rte|Polygon|gx:Track)\b/);
      const markers=Array.from(doc.getElementsByTagName(kml?"Placemark":"wpt"));
      assert.equal(markers.length,count);
      assert.deepEqual(markers.map(m=>[m.getElementsByTagName("name")[0].textContent,...(kml?m.getElementsByTagName("coordinates")[0].textContent.split(",").map(Number):["lon","lat"].map(k=>Number(m.getAttribute(k))))]),points.map(p=>[planPointName(p),p.data.lng,p.data.lat]));
      if(!layer){
        assert.equal(new Set(markers.map(m=>m.getElementsByTagName("name")[0].textContent)).size,163);
        assert.match(file.text,/G001 \/ L2-13/);
        const exported=new File([file.text],file.name);
        await assert.rejects(readStepFile(exported),/计划点/);
        await assert.rejects(readStepTracks(exported),/没有轨迹线/);
      }
    }
  }
});

test("two-step paste recognises axis labels and unambiguous order, rejects partial or ambiguous input",()=>{
  const pair={lng:values.lng,lat:values.lat};
  for(const text of ["117.5101, 27.536","27.536 117.5101","纬度：27.536，经度：117.5101","117.5101\n27.536"])assert.deepEqual(splitPosition(text),pair);
  for(const text of ["27,28","117.6","http://example.com/?position=117.5101,27.536","117.5101,27.536,2","177,180","经度：117，东经：28"])assert.equal(splitPosition(text),null);
  assert.deepEqual(splitPosition("纬度:27,经度:28"),{lng:"28",lat:"27"});
});

test("two-step requires named confirmation and additional review for plan matches or distant marks",()=>{
  const make=patch=>buildStepPosition({rows,scope,values:{...values,...patch}});
  for(const patch of [{person:""},{confirmed:""},{lat:""},{lat:"99"},{time:"2026-02-29T12:30"},{elevation:"9001"}])assert.throws(()=>make(patch));
  const {lat,lng}=rows[0].data;
  assert.equal(positionCheck(rows[0],values).warning,"");
  assert.throws(()=>make({lat,lng}),/完全相同/);assert.throws(()=>make({lng:"118"}),/500 米/);
  const r=make({rechecked:"on",lng:"118"});assert.match(r.records[0].data.notes,/500 米/);
  const v=make({}).records[0].data;
  assert.equal(v.positionSource,"两步路");assert.equal(v.elevation,null);assert.equal(v.accuracy,null);
  assert.equal(v.date,"2024-02-29");assert.equal(v.fixTime,"2024-02-28T21:12:00.000Z");
  assert.equal(make({time:""}).records[0].data.fixTime,"");
  const evt={kind:"samplingEvent",id:"test-event",data:{pointId:scope.pointId,startedAt:"2024-02-29T00:00:00Z",gpsWaypointId:r.waypointId}};
  const ctx=wxResolveContext([...rows,evt,...r.records],evt.kind,evt.id);
  assert.equal(ctx.lng,118);assert.equal(ctx.lat,Number(values.lat));assert.equal(ctx.coordinateSource,"两步路实采标注");
});

test("two-step keeps source GPX and index, ignores tracks and reference points, reuses only the verified marker",async()=>{
  const plan=rows[0].data;
  const mixed=gpx('<wpt lat="'+plan.lat+'" lon="'+plan.lng+'"><name>参照点</name></wpt>'+gp+tr);
  const parsed=await readStepFile(mixed);
  assert.equal(parsed.skipped,1);assert.equal(parsed.candidates.length,1);
  const picked={...values,mark:parsed.candidates[0].id};
  assert.throws(()=>buildStepPosition({scope,rows,parsed,values}),/请选择|选择当前/);
  const b=buildStepPosition({scope,rows,parsed,values:picked});
  assert.equal(b.files.length,1);assert.equal(await b.files[0].blob.text(),await mixed.text());
  const [batch,wpt]=b.records;
  assert.equal(wpt.data.importBatchId,batch.id);assert.equal(wpt.data.sourceIndex,2);assert.equal(wpt.data.date,"2026-05-11");
  assert.equal(wpt.data.elevation,421);assert.equal(wpt.data.waypointName,"实采甲");
  const reused=buildStepPosition({scope,rows:[...rows,...b.records],parsed,values:picked});
  assert.equal(reused.waypointId,b.waypointId);assert.equal(reused.records.length+reused.files.length,0);
  assert.throws(()=>buildStepPosition({scope:{pointId:rows[1].id},rows:[...rows,...b.records],parsed,values:{...picked,rechecked:"on"}}),/已登记/);
  const tracks=await readStepTracks(mixed);assert.deepEqual(tracks.records.map(r=>r.kind),["track"]);
  assert.equal(tracks.records[0].data.segments[0].length,2);
  await assert.rejects(readStepFile(gpx(tr)),/独立wpt/);
});

test("two-step imports KML Point as a marker, never infers elevation from clamped geometry or position from a line",async()=>{
  const parsed=await readStepFile(new File(['<kml><Document><Placemark><name>路</name><LineString><coordinates>117.1,27.2 117.2,27.3</coordinates></LineString></Placemark><Placemark><name>实采乙</name><Point><coordinates>117.5101,27.536,88</coordinates></Point></Placemark></Document></kml>'],"两步路.kml"));
  assert.equal(parsed.candidates.length,1);
  const w=buildStepPosition({rows,scope,parsed,values:{...values,mark:parsed.candidates[0].id}}).records.at(-1);
  assert.equal(w.data.elevation,null);assert.equal(w.data.rawElevation,"88");assert.equal(w.data.waypointName,"实采乙");assert.equal(w.data.fixTime,"");
  assert.deepEqual((await readStepTracks(parsed.file)).records.map(r=>r.kind),["track"]);
});

test("map with no tracks has no empty picker, preserves unsynced drafts and displays existing saved tracks",()=>{
  const map=renderView(context("map",{filters:{mapLayer:"L2"},trackDraft:{segments:[[[27,117]]]}}));
  assert.match(map,/两步路离线地图/);assert.match(map,/L2 · 15 个计划点/);assert.match(map,/保存草稿为轨迹/);
  assert.doesNotMatch(map,/选择轨迹|定位当前位置|记录轨迹|map-locate/);
  const track={id:crypto.randomUUID(),kind:"track",data:{title:"已走路段",segments:[[[27,117]]]}};
  const saved=renderView(context("map",{rows:[...rows,track]}));assert.match(saved,/选择轨迹/);assert.match(saved,/已走路段/);
  const quick=renderView(context("quick",{quick:{pointChoice:scope.pointId,entries:{}}}));
  assert.match(quick,/录入两步路位置/);assert.match(quick,/复制计划坐标/);assert.match(quick,/G001 \/ L2-13/);
  assert.match(quick,/照片|定位原件/);assert.doesNotMatch(quick,/手机定位当前位点|phone-gps/);
});
