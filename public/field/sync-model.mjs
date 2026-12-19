import {fieldNumberCode} from "./numbering.mjs";
export function matchesRemoteRecord(operation,record) {
  if (!record || record.kind!==operation.kind || record.id!==operation.id || !Number.isInteger(record.revision) || record.revision<1 || !record.data || !operation.data) return false;
  const keys=new Set([...Object.keys(operation.data),...Object.keys(record.data)]);
  return [...keys].every(key=>JSON.stringify(operation.data[key])===JSON.stringify(record.data[key]));
}

// Only these fields are assigned by the server's business-code allocator.
// Physical sample numbers, scientific measurements and links remain exact.
export function matchesAcknowledgedRecord(operation,record){
  if(!record||record.kind!==operation.kind||record.id!==operation.id||!Number.isInteger(record.revision)||record.revision<operation.base+1||!record.data||!operation.data)return false;
  const data={...record.data},original=operation.data;
  if(["samplingGroup","pairingGroup","samplingBody"].includes(operation.kind)&&/^TEMP-/i.test(original.code||"")&&typeof data.code==="string"&&data.code.trim()&&!/^TEMP-/i.test(data.code))data.code=original.code;
  if(operation.kind==="sample"&&original.samplingGroupId){if(Object.hasOwn(original,"groupCode"))data.groupCode=original.groupCode;else delete data.groupCode;}
  if(operation.kind==="sample"&&!Object.hasOwn(original,"fieldLabel")&&data.fieldLabel&&fieldNumberCode(data.fieldLabel)===original.code)delete data.fieldLabel;
  return matchesRemoteRecord(operation,{...record,data});
}
