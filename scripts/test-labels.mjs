import assert from "node:assert/strict";
import test from "node:test";
import jsQR from "../public/field/vendor/jsqr.mjs";
import { labelURL,parseLabel,qrMatrix,serialLabel,labelSVG } from "../public/field/labels.mjs";
const origin="https://wuyishan-field-survey.xmxue78.chatgpt.site";
function decode(matrix) {
  const scale=7,border=4,size=(matrix.size+border*2)*scale,pixels=new Uint8ClampedArray(size*size*4);pixels.fill(255);
  for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++)if(matrix.getModule(x,y))for(let yy=0;yy<scale;yy++)for(let xx=0;xx<scale;xx++){
    const at=(((y+border)*scale+yy)*size+(x+border)*scale+xx)*4;pixels[at]=pixels[at+1]=pixels[at+2]=0;
  }
  return jsQR(pixels,size,size)?.data;
}
test("real QR symbols round-trip through an independent decoder",()=>{
  for(let i=0;i<3;i++){const id=crypto.randomUUID(),url=labelURL(id,origin);assert.equal(decode(qrMatrix(url)),url);assert.equal(parseLabel(url,origin),id);assert.match(labelSVG(id,origin),/shape-rendering="crispEdges"/);}
});
test("more than 3600 permanent label payloads are unique without leaking coordinates",()=>{
  const payloads=new Set(Array.from({length:3601},()=>labelURL(crypto.randomUUID(),origin)));
  assert.equal(payloads.size,3601);assert.equal(serialLabel(1),"0001");assert.equal(serialLabel(3601),"3601");
  assert.ok([...payloads].every(value=>!value.includes("lat=")&&!value.includes("key=")));
});
test("scans reject external sites, unrelated paths and malformed identifiers",()=>{
  const id=crypto.randomUUID();for(const value of ["javascript:alert(1)","https://evil.example/#labels/"+id,origin+"/#map/"+id,origin+"/#labels/not-a-uuid"])assert.equal(parseLabel(value,origin),null);
});
