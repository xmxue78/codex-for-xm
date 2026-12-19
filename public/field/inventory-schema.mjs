export const INVENTORY_FIELDS={
  storageBox:["code","lab","freezer","rack","layoutRows","layoutColumns","actualTemperature","notes"],
  inventoryPlacement:["sampleId","boxId","wellCode","placementStatus","quantity","unit","receivedAt","people","releasedAt","releasedBy","releaseReason","notes"],
  coldChain:["sampleId","transferId","actualTemperature","preservative","startedAt","endedAt","transportCondition","exceptionNotes","people","notes","files"]
};
export const INVENTORY_OPTIONS={placementStatus:["在库","已出库"]};
export const INVENTORY_NUMERIC={layoutRows:[1,32,"1"],layoutColumns:[1,32,"1"],actualTemperature:[-300,1000,"any"],quantity:[0,1000000000000,"any"]};
export const INVENTORY_RELATIONS={sampleId:"sample",boxId:"storageBox",transferId:"transfer"};
export const INVENTORY_FIELD_NAMES={lab:"实验室",freezer:"冰箱／保存设备",rack:"层架",layoutRows:"冻存盒行数",layoutColumns:"冻存盒列数",actualTemperature:"实际温度（℃）",boxId:"冻存盒",wellCode:"孔位",placementStatus:"库存状态",quantity:"剩余样品量",unit:"数量单位",receivedAt:"实际接收入库时间",releasedAt:"实际出库时间",releasedBy:"出库操作人员",releaseReason:"出库原因",transferId:"关联交接记录",preservative:"实际保存液",startedAt:"实际保存／运输开始时间",endedAt:"实际保存／运输结束时间",transportCondition:"实际运输条件",exceptionNotes:"实际异常记录"};
export const INVENTORY_DATES=new Set();
export const INVENTORY_DATETIMES=new Set(["receivedAt","releasedAt","startedAt","endedAt"]);
export const INVENTORY_TEXT_AREAS=new Set(["notes","releaseReason","transportCondition","exceptionNotes"]);
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const has=value=>typeof value==="string" && !!value.trim() && !["待核实","待确定","待确认"].includes(value.trim());
const stamp=value=>typeof value==="string" && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) && !isNaN(Date.parse(value)) && new Date(value.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)===value.slice(0,10);
const rowsOf=(rows,kind)=>rows.filter(row=>row.kind===kind && row.data);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fileTypes={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff",pdf:"application/pdf",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",csv:"text/csv",tsv:"text/tab-separated-values",txt:"text/plain",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"};

export function inventoryRowLabel(index) {let n=index+1,label="";while(n>0){n--;label=String.fromCharCode(65+n%26)+label;n=Math.floor(n/26);}return label;}
export function canonicalWellCode(value) {
  const match=/^([A-Z]{1,2})0*([1-9]\d?)$/.exec(String(value||"").normalize("NFKC").trim().toUpperCase());
  if(!match)throw new Error("孔位请填写 A01、H12 等行列编号。");
  return match[1]+String(Number(match[2])).padStart(2,"0");
}
export function inventoryWells(box) {
  const d=box.data||box;
  if(!Number.isInteger(d.layoutRows)||!Number.isInteger(d.layoutColumns)||d.layoutRows<1||d.layoutColumns<1||d.layoutRows>32||d.layoutColumns>32)return [];
  return Array.from({length:d.layoutRows*d.layoutColumns},(_,i)=>inventoryRowLabel(Math.floor(i/d.layoutColumns))+String(i%d.layoutColumns+1).padStart(2,"0"));
}
export function coldChainDurationHours(record) {
  const d=record.data||record;
  return stamp(d.startedAt)&&stamp(d.endedAt)&&Date.parse(d.endedAt)>=Date.parse(d.startedAt)?(Date.parse(d.endedAt)-Date.parse(d.startedAt))/3600000:null;
}
export function inventoryTemperatureNote(parameters) {
  return has(parameters?.pending?.temperature)?"保存标准已登记，须按适用样品类型和正式 SOP 人工核对；此处不自动判定合格。":"保存温度标准待确认；仅记录实际值，不自动判定合格。";
}

export function validateInventoryData(kind,value,previous) {
  if(!Object.hasOwn(INVENTORY_FIELDS,kind)||!value||typeof value!=="object"||Array.isArray(value))throw new Error("库存或冷链记录格式无效。");
  const data={};
  for(const field of INVENTORY_FIELDS[kind]) {
    const item=value[field];
    if(INVENTORY_NUMERIC[field]) {
      const [min,max]=INVENTORY_NUMERIC[field];
      if(item==null||item==="")data[field]=null;
      else {if(!Number.isFinite(item)||item<min||item>max||["layoutRows","layoutColumns"].includes(field)&&!Number.isInteger(item))throw new Error((INVENTORY_FIELD_NAMES[field]||field)+"格式或范围无效。");data[field]=item;}
    } else if(field==="files") {
      if(item!=null&&(!Array.isArray(item)||item.length>16))throw new Error("每条冷链记录最多16个附件。");
      data.files=(item||[]).map(file=>{if(!UUID.test(file?.id||"")||!has(file.name)||file.name.length>230||fileTypes[file.name.split(".").at(-1).toLowerCase()]!==file.type||!Number.isInteger(file.size)||file.size<1||file.size>20*1024*1024)throw new Error("温度记录附件格式或大小无效，最大20 MB。");return {id:file.id,name:file.name,type:file.type,size:file.size};});
    } else {
      if(item!=null&&(typeof item!=="string"||item.length>(INVENTORY_TEXT_AREAS.has(field)?2000:300)))throw new Error("库存或冷链字段格式或长度无效。");
      data[field]=String(item||"").trim();
      if(INVENTORY_RELATIONS[field]&&data[field]&&!UUID.test(data[field]))throw new Error("关联记录编号无效。");
      if(INVENTORY_DATETIMES.has(field)&&data[field]&&!stamp(data[field]))throw new Error("时间须为带时区的有效日期时刻。");
    }
  }
  const prior=previous?.data||previous;
  if(kind==="storageBox") {
    if(!has(data.code)||!has(data.lab))throw new Error("请填写实际冻存盒编号和实验室。");
    if(!Number.isInteger(data.layoutRows)||!Number.isInteger(data.layoutColumns))throw new Error("请选择81孔、96孔或填写实际自定义行列数。");
    if(prior&&data.code!==prior.code)throw new Error("已登记冻存盒编号不可覆盖修改。");
  } else if(kind==="inventoryPlacement") {
    if(!data.sampleId||!data.boxId||!has(data.people)||!stamp(data.receivedAt))throw new Error("请关联真实样品及冻存盒，填写实际接收时间和操作人员。");
    data.wellCode=canonicalWellCode(data.wellCode);
    if(!INVENTORY_OPTIONS.placementStatus.includes(data.placementStatus))throw new Error("库存状态无效。");
    if(data.quantity!==null&&!has(data.unit))throw new Error("填写剩余样品量时须填写单位。");
    if(data.placementStatus==="已出库") {
      if(!prior||!has(data.releasedBy)||!stamp(data.releasedAt)||!has(data.releaseReason))throw new Error("请先登记实际入库；出库须填写操作人、时间及原因。");
      if(Date.parse(data.releasedAt)<Date.parse(data.receivedAt))throw new Error("出库时间不能早于接收入库时间。");
    } else if(data.releasedAt||data.releasedBy||data.releaseReason)throw new Error("在库记录不能提前填写已出库信息。");
    if(prior&&["sampleId","boxId","wellCode","receivedAt"].some(field=>data[field]!==prior[field]))throw new Error("移库须先出库再新建入库记录，不能覆盖原样品、库位或接收时间。");
    if(prior?.placementStatus==="已出库"&&!same(data,prior))throw new Error("已出库历史记录不可覆盖，请另建入库记录。");
  } else {
    if(!data.sampleId&&!data.transferId)throw new Error("请选择真实样品或交接记录。");
    if(!has(data.people))throw new Error("请填写实际记录人员。");
    if(data.startedAt&&data.endedAt&&Date.parse(data.endedAt)<Date.parse(data.startedAt))throw new Error("结束时间不能早于开始时间。");
    if(data.actualTemperature===null&&!has(data.preservative)&&!data.startedAt&&!data.endedAt&&!has(data.transportCondition)&&!has(data.exceptionNotes)&&!data.files.length)throw new Error("请至少登记一项实际温度、保存运输情况或原始附件。");
  }
  return data;
}

// The server must repeat this check and enforce both active-placement unique indexes atomically.
export function validateInventoryCollection(kind,data,rows=[],{id,previous}={}) {
  const clean=validateInventoryData(kind,data,previous),others=rows.filter(row=>row.kind!==kind||row.id!==id),active=rowsOf(others,"inventoryPlacement").filter(row=>row.data.placementStatus==="在库");
  if(kind==="storageBox") {
    if(rowsOf(others,kind).some(row=>row.data.code.normalize("NFKC").toLowerCase()===clean.code.normalize("NFKC").toLowerCase()))throw new Error("冻存盒编号已存在。");
    if(active.some(row=>row.data.boxId===id&&!inventoryWells(clean).includes(row.data.wellCode)))throw new Error("新布局无法容纳已占用孔位；请先逐条出库移位。");
  } else if(kind==="inventoryPlacement") {
    const box=rowsOf(rows,"storageBox").find(row=>row.id===clean.boxId);
    if(!box||!rowsOf(rows,"sample").some(row=>row.id===clean.sampleId))throw new Error("关联样品或冻存盒不存在。");
    if(!inventoryWells(box).includes(clean.wellCode))throw new Error("孔位超出此冻存盒的真实布局。");
    if(clean.placementStatus==="在库") {
      if(active.some(row=>row.data.boxId===clean.boxId&&canonicalWellCode(row.data.wellCode)===clean.wellCode))throw new Error("此孔位已被占用，请刷新后选择其他孔位。");
      if(active.some(row=>row.data.sampleId===clean.sampleId))throw new Error("该样品已在其他孔位，移库须先出库。");
    }
  } else {
    const transfer=clean.transferId?rowsOf(rows,"transfer").find(row=>row.id===clean.transferId):null;
    if(clean.sampleId&&!rowsOf(rows,"sample").some(row=>row.id===clean.sampleId)||clean.transferId&&!transfer)throw new Error("关联样品或交接记录不存在。");
    if(clean.sampleId&&transfer?.data.sampleId&&transfer.data.sampleId!==clean.sampleId)throw new Error("冷链样品与交接记录的样品不一致。");
  }
  return clean;
}

export function inventoryLookup(rows=[],query="") {
  const needle=String(query).normalize("NFKC").trim().toLowerCase();if(!needle)return [];
  return rowsOf(rows,"sample").filter(row=>[row.data.code,row.data.serial,row.id].some(value=>String(value??"").toLowerCase().includes(needle))||/^\d+$/.test(needle)&&Number(row.data.serial)===Number(needle)).map(sample=>({sample,placements:rowsOf(rows,"inventoryPlacement").filter(row=>row.data.sampleId===sample.id),legacyStorage:sample.data.storage||"",coldChains:rowsOf(rows,"coldChain").filter(row=>row.data.sampleId===sample.id||rowsOf(rows,"transfer").some(transfer=>transfer.id===row.data.transferId&&transfer.data.sampleId===sample.id))}));
}
export function inventorySummary(rows=[]) {
  const boxes=rowsOf(rows,"storageBox"),placements=rowsOf(rows,"inventoryPlacement"),active=placements.filter(row=>row.data.placementStatus==="在库"),coldChains=rowsOf(rows,"coldChain");
  return {boxes,placements,active,coldChains,boxCount:boxes.length,registeredSamples:new Set(active.map(row=>row.data.sampleId)).size,occupiedWells:new Set(active.map(row=>row.data.boxId+":"+row.data.wellCode)).size,totalWells:boxes.reduce((n,row)=>n+inventoryWells(row).length,0),coldChainCount:coldChains.length,sampleRecords:rowsOf(rows,"sample").length};
}
