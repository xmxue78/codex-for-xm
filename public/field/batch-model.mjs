import { FIELD_NAMES, RELATIONS, UNKNOWN, UUID, known, validateData } from "./model.mjs";

export const normalizedCode = value => String(value ?? "").normalize("NFKC").trim().toLowerCase();
const has = value => known(value) && !(typeof value === "string" && !value.trim());

function candidateOrder(records) {
  const byKey=new Map(records.map(row=>[row.kind+":"+row.id,row]));
  const visited=new Set(), path=[], ordered=[], cycles=new Set();
  function visit(row) {
    const index=path.indexOf(row);
    if (index!==-1) { path.slice(index).forEach(item=>cycles.add(item)); return; }
    if (visited.has(row)) return;
    path.push(row);
    for (const [field,kind] of Object.entries(RELATIONS)) {
      const dependency=byKey.get(kind+":"+row.data?.[field]);
      if (dependency) visit(dependency);
    }
    path.pop();
    visited.add(row);
    ordered.push(row);
  }
  records.forEach(visit);
  return {ordered,cycles};
}

export function orderCandidates(records) {
  const {ordered,cycles}=candidateOrder(records);
  if (cycles.size) throw new Error("对应样品存在循环关联，请修改或取消关联后保存。");
  if (ordered.length!==records.length) throw new Error("记录重复，请重新核对导入列表。");
  return ordered;
}

export function candidateErrors(records,existing = []) {
  const selected = records.filter(row=>row.selected!==false), errors = new Map();
  const add = (row,message) => errors.set(row.id,[...(errors.get(row.id)||[]),message]);
  const codes = new Map();
  const available = new Set([...existing,...selected].map(row=>row.kind+":"+row.id));
  const existingIds = new Set(existing.map(row=>row.kind+":"+row.id));
  const ids = new Set();
  for (const row of selected) {
    if (!UUID.test(row.id) || ids.has(row.id)) add(row,"记录标识无效或重复，请重新导入。");
    ids.add(row.id);
    if (existingIds.has(row.kind+":"+row.id)) add(row,"该记录已存在，批量导入不会覆盖已有记录。");
    if (["point","sample"].includes(row.kind)) {
      const code = normalizedCode(row.data?.code);
      if (!code || code===normalizedCode(UNKNOWN)) add(row,(row.kind==="point"?"样点":"样品")+"编号待填写。");
      else {
        const key = row.kind+":"+code;
        if (codes.has(key)) { add(row,"编号在本批重复。");add(codes.get(key),"编号在本批重复。"); }
        else codes.set(key,row);
        if (existing.some(item=>item.kind===row.kind && normalizedCode(item.data?.code)===code)) add(row,"编号已存在，请核对后修改或取消选择。");
      }
    } else if (row.kind==="track") {
      if (!has(row.data?.title)) add(row,"轨迹名称待填写。");
    } else add(row,"此类型不支持批量导入。");
    try { validateData(row.kind,row.data); } catch(error) { add(row,error.message); }
    for (const [key,kind] of Object.entries(RELATIONS)) {
      if (!has(row.data?.[key])) continue;
      if (row.kind===kind && row.data[key]===row.id) add(row,FIELD_NAMES[key]+"不能关联本条记录。");
      else if (!available.has(kind+":"+row.data[key])) add(row,FIELD_NAMES[key]+"未选择或不存在，请核对关联记录。");
    }
  }
  for (const row of candidateOrder(selected).cycles) add(row,"对应样品存在循环关联，请修改或取消关联后保存。");
  for (const [id,messages] of errors) errors.set(id,[...new Set(messages)]);
  return errors;
}
