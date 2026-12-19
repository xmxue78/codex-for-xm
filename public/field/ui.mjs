import { planPointLabel } from "./plan.mjs";
import { UNKNOWN, CODE_LABELS, FIELD_NAMES, DATES, DATETIMES, known, shown } from "./model.mjs";

const shapes = {
  home:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  task:'<rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="5" rx="1"/><path d="m8.5 14 2 2 4-4"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  box:'<path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9m-4-15 8 4.5"/>',
  map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
  lab:'<path d="M8 3h8m-6 0v7L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3m-6 12h8"/><circle cx="10" cy="17.8" r=".4"/>',
  shield:'<path d="M12 22s8-3 8-10V5l-8-3-8 3v7c0 7 8 10 8 10Z"/><path d="m8.5 12 2.3 2.3 4.5-4.5"/>',
  chart:'<path d="M4 4v16h16M8 16v-4m4 4V7m4 9V9"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  down:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  upload:'<path d="M12 16V4M8 8l4-4 4 4M4 16v4h16v-4"/>',
  sync:'<path d="M20 7a8 8 0 0 0-14-1L4 8m0-5v5h5m-5 9a8 8 0 0 0 14 1l2-2m0 5v-5h-5"/>',
  offline:'<path d="M3 9a14 14 0 0 1 4-2m4-.9c3.7-.3 7 1 10 2.9M5 13c2-.95 3.9-1.6 6-1.7m4 .2c1.3.25 2.65.85 4 1.5m-11 4a7 7 0 0 1 6-1m-2 4h.01M3 3l18 18"/>',
  cloud:'<path d="M6 18h12a3.5 3.5 0 0 0 0-7h-.2a6 6 0 0 0-11.7-1A4 4 0 0 0 6 18Z"/>',
  layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  search:'<circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 4.5 4.5"/>',
  filter:'<path d="M4 6h16M7 12h10m-7 6h4"/>',
  check:'<path d="m6 12 4 4 8-8"/>',
  unchecked:'<rect x="4" y="4" width="16" height="16" rx="3"/>',
  cross:'<path d="m6 6 12 12M6 18 18 6"/>',
  warning:'<path d="M10.4 4.7a1.8 1.8 0 0 1 3.2 0l7.1 12.7a1.7 1.7 0 0 1-1.5 2.6H4.8a1.7 1.7 0 0 1-1.5-2.6l7.1-12.7Z"/><path d="M12 9v4m0 3h.01"/>',
  trail:'<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H17a3 3 0 1 0 0-6H7a3 3 0 0 1 0-6h8.5"/>',
  target:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  photo:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4 3 2 4-4 5 5"/>',
  note:'<path d="M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6"/>',
  stock:'<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M7 6V4h10v2M3 12h18m-12 3h6"/>',
  clock:'<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  edit:'<path d="m14 5 5 5M5 19l1-5 10-10a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L10 18l-5 1Z"/>'
};

export function icon(name) {
  return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(shapes[name] || shapes.note)+"</svg>";
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g,c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

export function attrs(values = {}) {
  return Object.entries(values).filter(([,value])=>value !== undefined && value !== null && value !== false)
    .map(([name,value]) => " "+name+(value===true ? "" : '="'+esc(value)+'"')).join("");
}

export const display = value => esc(shown(value));
export const options = (values,selected) => values.map(item => {
  const [value,label] = Array.isArray(item) ? item : [item,item];
  return '<option value="'+esc(value)+'"'+(value===selected ? " selected" : "")+'>'+esc(label)+"</option>";
}).join("");

export function btn(label,action,options = {}) {
  return '<button type="button" class="button '+(options.style || "")+'" data-action="'+esc(action)+'"'+attrs(options.attrs)+'>'+(options.icon ? icon(options.icon) : "")+esc(label)+"</button>";
}

export function textBtn(label,action,options = {}, glyph) {
  return '<button type="button" class="text-button" data-action="'+esc(action)+'"'+attrs(options)+'>'+(glyph ? icon(glyph) : "")+esc(label)+"</button>";
}

export function go(label,view,style = "",glyph = "") {
  return '<a class="button '+style+'" href="#'+view+'">'+(glyph ? icon(glyph) : "")+esc(label)+"</a>";
}

export function badge(value,mode) {
  const text = shown(value);
  const color = mode || (/^已(确认|完成|提取|回传|通过|核实|同步)$/.test(text) ? "ok" :
    /待核实|待补正|需处理|需复核/.test(text) ? "warn" : /中$|已送测/.test(text) ? "info" : "");
  return '<span class="badge '+color+'">'+esc(text)+"</span>";
}

export const idAttrs = (kind,id) => ({ "data-kind":kind,"data-id":id });
export const viewRecord = (row,label) => row ? textBtn(label ?? shown(row.kind==="point"?planPointLabel(row):row.data.code || row.data.title || row.data.analyte),"detail",idAttrs(row.kind,row.id)) : display(null);

export function empty(title,body,action = "",glyph = "box") {
  return '<div class="empty"><div><span class="empty-icon">'+icon(glyph)+'</span><b>'+esc(title)+'</b><p>'+esc(body)+'</p>'+action+'</div></div>';
}

const shortFormat = new Intl.DateTimeFormat("zh-CN",{ timeZone:"Asia/Shanghai", year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23" });
const isoFormat = new Intl.DateTimeFormat("en-CA",{ timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23" });
export function timeLabel(input) {
  return known(input) && !isNaN(Date.parse(input)) ? shortFormat.format(new Date(input)) : UNKNOWN;
}
export function localDateTime(input) {
  if (!known(input) || isNaN(Date.parse(input))) return "";
  const x = Object.fromEntries(isoFormat.formatToParts(new Date(input)).map(p => [p.type,p.value]));
  return x.year+"-"+x.month+"-"+x.day+"T"+x.hour+":"+x.minute;
}
export const today = date => localDateTime(date || new Date().toISOString()).slice(0,10);

export function fieldLabel(kind,key) {
  if (kind === "referenceReview" && ({title:"参照物种",date:"复核日期",reviewer:"复核人员",notes:"复核依据"})[key]) return ({title:"参照物种",date:"复核日期",reviewer:"复核人员",notes:"复核依据"})[key];
  if (key === "code" || key === "title") return CODE_LABELS[kind];
  if (key === "date" && kind !== "point" && kind !== "sample") return ({task:"计划开始日期",issue:"核查日期",track:"记录日期",measurement:"测定日期",strain:"分离登记日期",deliverable:"成果日期"})[kind] || FIELD_NAMES[key];
  return FIELD_NAMES[key] || key;
}

export const dateValue = (key,value) => DATETIMES.has(key) ? localDateTime(value) : DATES.has(key) && !known(value) ? "" : (value ?? "");

export function valuesList(entries) {
  return '<dl class="key-values">'+entries.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+value+'</dd></div>').join("")+"</dl>";
}

export function table(headers,body,caption) {
  return '<div class="table-scroll" tabindex="0" aria-label="'+esc(caption)+'"><table><thead><tr>'+headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join("")+'</tr></thead><tbody>'+body.map(cells=>'<tr>'+cells.map(x=>'<td>'+x+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}

export function download(filename,text,type = "text/plain;charset=utf-8") {
  return downloadBlob(filename,new Blob([text],{type}));
}

export function downloadBlob(filename,blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href=url;
  a.download=filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}

export function csv(rows) {
  return "\uFEFF"+rows.map(row=>row.map(raw=>{
    let value = String(raw ?? UNKNOWN);
    if (/^\s*[=+@-]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value)) value = "'" + value;
    return '"'+value.replace(/"/g,'""')+'"';
  }).join(",")).join("\r\n");
}
