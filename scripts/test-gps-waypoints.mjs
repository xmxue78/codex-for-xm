import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import * as XLSX from "../public/field/vendor/xlsx.mjs";
import {gpsCandidate,gpsTime,gpsCoordinateSystem,gpsTablesToCandidates,gpsXMLToCandidates,parseGPSWaypointFile} from "../public/field/gps-waypoint-import.mjs";
import {validateGPSRecord} from "../public/field/gps-waypoints-schema.mjs";
test("unknown CRS, ambiguous time, altitude units and HDOP remain distinct instead of inventing standard positions",()=>{
  const c=gpsCandidate({waypointName:"raw",lat:"27.7",lng:"117.6",elevation:"500",time:"11/12/2026",hdop:"1.2"});assert.equal(c.data.lat,null);assert.equal(c.data.elevation,null);assert.equal(c.data.accuracy,null);assert.equal(c.data.hdop,1.2);assert.equal(c.data.rawLat,"27.7");assert.equal(c.data.fixTime,"");assert.equal(gpsCoordinateSystem("GCJ-02"),"GCJ-02");assert.equal(gpsTime("2026-02-30T00:00:00Z").fixTime,"");
});
test("real CSV bytes retain original fields, zero coordinates and original-file SHA",async()=>{
  const file=new File(["name,latitude,longitude,海拔(m),time,hdop\nQA,0,0,0,2026-11-29T08:00:00+08:00,0"],"qa.csv"),parsed=await parseGPSWaypointFile(file,{coordinateSystem:"WGS84"}),c=parsed.candidates[0].data;
  assert.equal(parsed.hash,createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex"));assert.equal(c.lat,0);assert.equal(c.lng,0);assert.equal(c.elevation,0);assert.equal(c.hdop,0);assert.equal(c.accuracy,null);assert.equal(c.sourceRow,2);assert.equal(c.fixTime,"2026-11-29T00:00:00.000Z");assert.equal(c.pointId,"");
});
test("real XLSX parse keeps exact displayed waypoint and source sheet without matching the source point automatically",async()=>{
  const sheet=XLSX.utils.aoa_to_sheet([["name","latitude","longitude","原位点编号"],["0001",27.7,117.6,"1"]]),book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,"GPS原表");const file=new File([XLSX.writeXLSX(book,{type:"array",bookType:"xlsx"})],"qa.xlsx"),result=await parseGPSWaypointFile(file,{coordinateSystem:"WGS84"});assert.equal(result.candidates[0].data.waypointName,"0001");assert.equal(result.candidates[0].data.sourceSheet,"GPS原表");assert.equal(result.candidates[0].pointCode,"1");assert.equal(result.candidates[0].data.pointId,"");
});
test("invalid XML entities, oversized batches and fake Excel files fail before partial saving",async()=>{
  assert.throws(()=>gpsXMLToCandidates('<!DOCTYPE gpx [<!ENTITY x "x">]><gpx/>',"GPX"),/DTD/);assert.throws(()=>gpsTablesToCandidates([{sheet:"",rows:[{line:1,cells:["name"]},...Array.from({length:500},(_,i)=>({line:i+2,cells:["QA"+i]}))]}]),/499/);await assert.rejects(parseGPSWaypointFile(new File(["not an xlsx"],"bad.xlsx")),/扩展名/);
});
test("names can be recorded before coordinates while confirmed GPS requires actual coordinates, person and point",()=>{
  const value={code:"GPS-QA",waypointName:"待回传名称",coordinateSystem:"未记录",positionSource:"手工登记",matchStatus:"待补坐标",timePrecision:"未记录",accuracyUnit:"",files:[]};assert.equal(validateGPSRecord("gpsWaypoint",value).lat,null);assert.throws(()=>validateGPSRecord("gpsWaypoint",{...value,matchStatus:"已人工确认"}),/人工确认/);
});
