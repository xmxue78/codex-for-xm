export const STANDARD_KINDS=["standardSpecies","standardBody","standardPhoto"];
export const STANDARD_FIELDS={
  standardSpecies:["code","acceptedName","latin","species","taxonomyKey","aliases","organismGroup","standardStatus","representativeBodyId","expert","reviewDate","basis","notes"],
  standardBody:["code","speciesId","pointId","date","people","lat","lng","elevation","sameBodyConfirmed","notes"],
  standardPhoto:["code","speciesId","bodyId","photoRole","roleAdjustment","sha256","pHash","photoStatus","photoQuality","qualityReviewer","qualityDate","qualityNotes","notes","files"]
};
export const STANDARD_OPTIONS={standardStatus:["候选","待审核","正式","停用"],sameBodyConfirmed:["待确认","是","否"],photoRole:["外部形态","产孢结构","完整子实体及基部","生境与基质","类群调整"],photoStatus:["待审核","有效","停用"],photoQuality:["待人工核对","已人工核对","需补拍"]};
export const STANDARD_FIELD_NAMES={acceptedName:"标准接受名",taxonomyKey:"分类学唯一标识符",aliases:"已核实异名",standardStatus:"标准图库状态",representativeBodyId:"代表性子实体",expert:"审核专家",reviewDate:"审核日期",basis:"鉴定及审核依据",speciesId:"关联物种",bodyId:"关联子实体",sameBodyConfirmed:"现场确认同一子实体",photoRole:"标准照片类型",roleAdjustment:"类群照片类型调整依据",sha256:"原图 SHA-256",pHash:"感知哈希",photoStatus:"照片审核状态",photoQuality:"照片质量人工核对",qualityReviewer:"质量核对人",qualityDate:"质量核对日期",qualityNotes:"质量核对依据"};
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const imageTypes=new Set(["image/jpeg","image/png","image/webp","image/gif","image/heic","image/heif","image/tiff"]);
const has=value=>typeof value==="string" && !!value.trim() && !["待确认","待核实","待确定"].includes(value.trim());
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const key=value=>String(value||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const speciesLevel=value=>/^[A-Z][a-zA-Z-]+ [a-z][a-z-]+(?:\s|$)/.test(value||"") && !/\b(?:sp|spp|cf|aff|indet)\b\.?/i.test(value||"");
const nameKey=value=>{const name=key(value),match=/^([a-z][a-z-]+) ([a-z][a-z-]+)(?:\s|$)/.exec(name);return match?match[1]+" "+match[2]:name;};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rowsOf=(rows,kind)=>rows.filter(row=>row.kind===kind && row.data);
export const standardNameKeys=data=>[...new Set([data.taxonomyKey?"id:"+key(data.taxonomyKey):"",...[data.acceptedName,data.latin,...(data.aliases||[])].filter(name=>has(name) && !/\b(?:sp|spp|cf|aff|indet)\b\.?/i.test(name)).map(name=>"name:"+nameKey(name))].filter(Boolean))];
const overlap=(a,b)=>standardNameKeys(a).some(value=>standardNameKeys(b).includes(value));
export const standardPhotoRole=data=>data.photoRole==="类群调整"?"调整:"+key(data.roleAdjustment):data.photoRole;
const activePhotos=(rows,bodyId)=>rowsOf(rows,"standardPhoto").filter(row=>row.data.bodyId===bodyId && row.data.photoStatus!=="停用");

export function validateStandardData(kind,value,previous) {
  if (!STANDARD_KINDS.includes(kind) || !value || typeof value!=="object" || Array.isArray(value)) throw new Error("标准图库记录格式无效。");
  const data={};
  for (const field of STANDARD_FIELDS[kind]) {
    const item=value[field];
    if (field==="aliases") {
      if (item!=null && (!Array.isArray(item) || item.length>30 || item.some(name=>typeof name!=="string" || name.length>300))) throw new Error("异名应为最多30个名称的数组。");
      data.aliases=[...new Set((item||[]).map(name=>name.trim()).filter(has))];
    } else if (field==="files") {
      if (!Array.isArray(item) || item.length!==1) throw new Error("每条标准照片记录必须关联一张原始图片。");
      data.files=item.map(file=>{
        if (!UUID.test(file?.id||"") || !has(file.name) || file.name.length>230 || !imageTypes.has(file.type) || !Number.isInteger(file.size) || file.size<1 || file.size>20*1024*1024) throw new Error("图片附件格式或大小无效，最大20 MB。");
        return {id:file.id,name:file.name,type:file.type,size:file.size};
      });
    } else if (["lat","lng","elevation"].includes(field)) {
      if (item==null || item==="") data[field]=null;
      else {const [min,max]=field==="lat"?[-90,90]:field==="lng"?[-180,180]:[-500,9000]; if (!Number.isFinite(item)||item<min||item>max) throw new Error("经纬度或海拔超出有效范围。");data[field]=item;}
    } else {
      if (item!=null && (typeof item!=="string" || item.length>(["basis","notes","qualityNotes","roleAdjustment"].includes(field)?2000:300))) throw new Error("标准图库字段格式或长度无效。");
      data[field]=String(item||"").trim();
    }
  }
  const permanent=kind==="standardSpecies"?/^FSP-\d{3,}$/:kind==="standardBody"?/^FSP-\d{3,}-B\d{3,}$/:/^FSP-\d{3,}(?:-B\d{3,})?-IMG\d{2,}$/;
  if (!permanent.test(data.code) && !(data.code.startsWith("TEMP-") && UUID.test(data.code.slice(5)))) throw new Error("请使用服务器永久编号或本机预编号。");
  const prior=previous?.data||previous;
  if (prior && data.code!==prior.code) throw new Error("已登记编号不可更改。");
  for (const field of ["speciesId","bodyId","pointId","representativeBodyId"].filter(field=>Object.hasOwn(data,field))) if (data[field] && !UUID.test(data[field])) throw new Error("关联档案编号无效。");
  for (const field of ["date","reviewDate","qualityDate"].filter(field=>has(data[field]))) if (!date(data[field])) throw new Error("记录或审核日期无效。");
  for (const field of Object.keys(STANDARD_OPTIONS).filter(field=>Object.hasOwn(data,field))) if (!STANDARD_OPTIONS[field].includes(data[field])) throw new Error("请选择有效的图库状态或照片类型。");
  if (kind==="standardSpecies") {
    if (!["大型真菌","地衣"].includes(data.organismGroup)) throw new Error("请选择大型真菌或地衣。");
    if (![data.species,data.latin,data.acceptedName].some(has)) throw new Error("请填写物种名称或待鉴定的临时名称。");
    if (data.standardStatus==="正式" && (!speciesLevel(data.acceptedName) || !has(data.expert) || !date(data.reviewDate) || !has(data.basis) || !data.representativeBodyId)) throw new Error("正式物种须有种级标准接受名、代表子实体及具名专家、审核日期和依据。");
  } else if (kind==="standardBody") {
    if (!data.speciesId) throw new Error("请选择关联物种。");
    if ((data.lat===null)!==(data.lng===null)) throw new Error("请同时填写经度和纬度，或同时留空。");
    if (prior && data.speciesId!==prior.speciesId) throw new Error("已登记子实体不可改关联物种。");
  } else {
    if (!data.speciesId || !data.bodyId || !/^[a-f0-9]{64}$/i.test(data.sha256)) throw new Error("请关联真实物种和子实体，并计算原图 SHA-256。");
    data.sha256=data.sha256.toLowerCase();
    if (data.pHash && !/^[a-f0-9]{16}$/i.test(data.pHash)) throw new Error("感知哈希格式无效；未计算时请留空。");
    if (data.photoRole==="类群调整" && !has(data.roleAdjustment)) throw new Error("特殊类群须说明本张照片的部位及调整依据。");
    if (data.photoQuality==="已人工核对" && (!has(data.qualityReviewer) || !date(data.qualityDate) || !has(data.qualityNotes))) throw new Error("请填写照片质量核对人、有效日期和依据。");
    if (data.photoStatus==="有效" && data.photoQuality!=="已人工核对") throw new Error("有效照片须先完成人工质量核对。");
    if (prior && ["speciesId","bodyId","sha256","files"].some(field=>!equal(data[field],prior[field]))) throw new Error("原图和子实体关联不可覆盖替换；请保留原证据，另建同一新子实体的完整照片组。");
  }
  return data;
}

export function standardEligibility(species,rows=[]) {
  const data=species.data||species,body=rowsOf(rows,"standardBody").find(row=>row.id===data.representativeBodyId),photos=body?activePhotos(rows,body.id).filter(row=>row.data.speciesId===species.id || !species.id):[],missing=[];
  if (data.standardStatus!=="正式") missing.push("尚未作为正式物种审核");
  if (!speciesLevel(data.acceptedName) || !has(data.expert) || !date(data.reviewDate) || !has(data.basis)) missing.push("种级接受名或专家审核依据不完整");
  if (!body || (species.id && body.data.speciesId!==species.id)) missing.push("缺少关联的代表子实体");
  else if (body.data.sameBodyConfirmed!=="是") missing.push("尚未现场确认同一子实体");
  if(body && (!Number.isFinite(body.data.lat)||!Number.isFinite(body.data.lng)||!date(body.data.date)||!has(body.data.people)))missing.push("代表子实体的实际坐标、采集日期及调查人员待补充");
  if (photos.length!==4) missing.push("代表子实体须恰好4张非停用照片");
  if (new Set(photos.map(row=>row.data.sha256)).size!==photos.length || photos.some(row=>!/^[a-f0-9]{64}$/i.test(row.data.sha256||""))) missing.push("原图哈希缺失或照片重复");
  if (new Set(photos.map(row=>standardPhotoRole(row.data))).size!==photos.length) missing.push("照片类型重复");
  if (photos.some(row=>row.data.photoStatus!=="有效" || row.data.photoQuality!=="已人工核对" || !has(row.data.qualityReviewer) || !date(row.data.qualityDate) || !has(row.data.qualityNotes))) missing.push("照片质量及审核尚未完成");
  return {eligible:missing.length===0,missing,body,photos};
}

// Run within the same server transaction as the write; browser checks are only early feedback.
export function validateStandardCollection(kind,data,rows=[],{id,previous}={}) {
  const clean=validateStandardData(kind,data,previous),others=rows.filter(row=>!(row.kind===kind && row.id===id));
  if (kind==="standardSpecies") {
    if (clean.standardStatus!=="停用" && rowsOf(others,kind).some(row=>row.data.standardStatus!=="停用" && overlap(clean,row.data))) throw new Error("接受名、已登记异名或分类标识与现有物种重复，请复核原档案。");
    if (clean.standardStatus==="正式") {
      if (rowsOf(others,kind).filter(row=>row.data.standardStatus==="正式").length>=400) throw new Error("正式图库已达400种；新发现可继续登记候选。");
      const check=standardEligibility({id,data:clean},rows);
      if (!check.eligible) throw new Error(check.missing.join("；"));
    }
  } else if (kind==="standardBody") {
    if (!rowsOf(rows,"standardSpecies").some(row=>row.id===clean.speciesId)) throw new Error("关联物种不存在。");
  } else {
    const body=rowsOf(rows,"standardBody").find(row=>row.id===clean.bodyId);
    if (!body || body.data.speciesId!==clean.speciesId) throw new Error("照片的物种与子实体关联不一致。");
    if (rowsOf(others,kind).some(row=>row.data.sha256===clean.sha256)) throw new Error("该原图已经登记，不能重复上传。");
    const active=activePhotos(others,clean.bodyId);
    if (clean.photoStatus!=="停用" && active.length>=4) throw new Error("同一子实体已有4张照片；需替换时保留证据并另建完整子实体组。");
    if (clean.photoStatus!=="停用" && active.some(row=>standardPhotoRole(row.data)===standardPhotoRole(clean))) throw new Error("此子实体已登记相同照片类型，请选择缺少的部位。");
  }
  return clean;
}

export function standardSummary(rows=[],{queue=[]}={}) {
  const species=rowsOf(rows,"standardSpecies"),groups=[];
  for (const row of species.filter(row=>row.data.standardStatus==="正式")) {
    const matching=groups.filter(group=>group.some(other=>overlap(row.data,other.data)));
    if (!matching.length) groups.push([row]);
    else {matching[0].push(row);for (const group of matching.slice(1)) {matching[0].push(...group);groups.splice(groups.indexOf(group),1);}}
  }
  const pending=new Set(queue.filter(op=>STANDARD_KINDS.includes(op.kind)).map(op=>op.id));
  const qualified=groups.map(group=>group.find(row=>{const check=standardEligibility(row,rows);return check.eligible && !pending.has(row.id) && !pending.has(row.data.representativeBodyId) && !check.photos.some(photo=>pending.has(photo.id));})).filter(Boolean),photos=rowsOf(rows,"standardPhoto");
  return {speciesTarget:400,photoTarget:1600,completedSpecies:qualified.length,validPhotos:qualified.length*4,remainingSpecies:Math.max(0,400-qualified.length),remainingPhotos:Math.max(0,1600-qualified.length*4),candidates:species.filter(row=>["候选","待审核"].includes(row.data.standardStatus)).length,pendingPhotos:photos.filter(row=>row.data.photoStatus!=="停用" && row.data.photoQuality!=="已人工核对").length,duplicateSpecies:groups.reduce((n,group)=>n+group.length-1,0),duplicatePhotos:photos.length-new Set(photos.map(row=>row.data.sha256)).size,overLimit:qualified.length>400,qualified,species,photos};
}
