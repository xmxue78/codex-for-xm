export const FIELD_NUMBER_LIMIT=3600;
export function parseFieldNumber(value){
  const raw=String(value??"").normalize("NFKC").trim();
  const match=/^([A-Za-z0-9_-]*?)(\d{1,8})$/.exec(raw);
  if(!match||raw.length>96)return null;
  const prefix=match[1],serial=Number(match[2]);
  if(prefix&&!/[A-Za-z]/.test(prefix)||!Number.isInteger(serial)||serial<1||serial>FIELD_NUMBER_LIMIT)return null;
  const width=prefix?match[2].length:Math.max(4,match[2].length),code=String(serial).padStart(4,"0");
  return {prefix,serial,width,code,label:prefix+String(serial).padStart(width,"0")};
}
export const fieldNumberCode=value=>parseFieldNumber(value)?.code||null;
export const sampleDisplayCode=sample=>sample?.data?.fieldLabel||sample?.data?.code||"";
export function incrementFieldNumber(value,delta=1){const parsed=parseFieldNumber(value);if(!parsed)return null;const serial=parsed.serial+delta;if(!Number.isInteger(serial)||serial<1||serial>FIELD_NUMBER_LIMIT)return null;return parsed.prefix+String(serial).padStart(parsed.width,"0");}

// A manual cell is never overwritten. An explicit rearrange may replace only
// cells still carrying the exact value that this controller generated.
export function fillGroupNumbers({slots,entries={},automatic={},saved=new Set(),startId,value,rearrange=false}){
  const index=slots.findIndex(s=>s.id===startId),parsed=parseFieldNumber(value);
  if(index<0||!parsed)return {entries:{...entries},automatic:{...automatic},filled:0,overflow:false};
  const next={...entries},auto={...automatic};let filled=0,overflow=false;
  next[startId]=String(value).trim();delete auto[startId];
  for(let i=index+1;i<slots.length;i++){
    const id=slots[i].id;if(saved.has(id))continue;
    const label=incrementFieldNumber(value,i-index);if(!label){overflow=true;break;}
    const raw=String(next[id]??"").trim(),canReplace=!raw||rearrange&&auto[id]?.value===raw;
    if(!canReplace)continue;
    next[id]=label;auto[id]={source:startId,value:label};filled++;
  }
  return {entries:next,automatic:auto,filled,overflow};
}
const snapshotMaximum=new WeakMap();
export function nextGroupNumber(rows,entries={},previous=""){
  // Storage emits a new immutable rows snapshot after a change. Cache its
  // ledger maximum once, rather than parsing 3600 labels for every group.
  let snapshot=snapshotMaximum.get(rows);
  if(!snapshot||snapshot.length!==rows.length){let max=0;for(const row of rows)if(row.kind==="sample")max=Math.max(max,parseFieldNumber(sampleDisplayCode(row))?.serial||0);snapshot={length:rows.length,max};snapshotMaximum.set(rows,snapshot);}
  let maxValue=snapshot.max;for(const value of Object.values(entries))maxValue=Math.max(maxValue,parseFieldNumber(value)?.serial||0);
  const explicit=parseFieldNumber(previous),prior=explicit||(maxValue?parseFieldNumber(String(maxValue)):null);if(!prior)return null;
  return incrementFieldNumber(prior.label,Math.max(maxValue,prior.serial)-prior.serial+1);
}
export function groupNumberGaps(values){
  const numbers=values.map(parseFieldNumber).filter(Boolean);if(numbers.length<2)return [];
  const ids=new Set(numbers.map(p=>p.serial)),min=Math.min(...ids),max=Math.max(...ids),gaps=[];
  for(let n=min;n<=max&&gaps.length<12;n++)if(!ids.has(n))gaps.push(String(n).padStart(4,"0"));
  return gaps;
}

export function allDraftNumberEntries(draft){return Object.assign({},...Object.values(draft.visits||{}).map(v=>v.entries||{}),draft.entries||{});}
