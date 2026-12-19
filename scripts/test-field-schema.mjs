import test from "node:test";
import assert from "node:assert/strict";
import { validateData } from "../public/field/model.mjs";

const types=Array.from({length:7},(_,i)=>"QA类型"+(i+1));
test("seasonal sample fields preserve experimental units and reject invalid repeats",()=>{
  const value={code:"1",season:"干季",sampleType:types[0],replicate:1,sampleStatus:"计划采样",organismGroup:"大型真菌",taxonCode:"F1"};
  const data=validateData("sample",value);
  for (const key of Object.keys(value)) assert.equal(data[key],value[key]);
  for (const replicate of [0,4,1.5]) assert.throws(()=>validateData("sample",{...value,replicate}));
  assert.throws(()=>validateData("sample",{...value,season:"夏季"}));
});
test("seven point categories are unique and optional for legacy records",()=>{
  assert.deepEqual(validateData("point",{code:"P1",sampleTypes:types,seasonPlan:"干湿两季"}).sampleTypes,types);
  assert.throws(()=>validateData("point",{sampleTypes:types.slice(0,6)}));
  assert.throws(()=>validateData("point",{sampleTypes:[...types.slice(0,6),types[0]]}));
  assert.throws(()=>validateData("point",{sampleTypes:[...types.slice(0,6)," "]}));
  assert.equal(validateData("sample",{code:"legacy-001",species:"原记录"}).code,"legacy-001");
  assert.equal(validateData("point",{code:"P1"}).code,"P1");
});
