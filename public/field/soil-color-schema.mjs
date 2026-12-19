export const SOIL_COLOR_FIELDS=["soilMunsellCode","soilColorCondition","soilColorStatus","soilColorEstimatedCode","soilColorPhotoId","soilColorRGB","soilColorDeltaE","soilColorMethod"];
export const SOIL_COLOR_FIELD_NAMES={soilMunsellCode:"孟塞尔土壤色度",soilColorCondition:"比色时土壤状态",soilColorStatus:"土壤色度记录方式",soilColorEstimatedCode:"照片估测色号",soilColorPhotoId:"色度估测原图附件ID",soilColorRGB:"照片取色RGB",soilColorDeltaE:"与PDF色块的色差ΔE00",soilColorMethod:"土壤色度估测方法"};
export const SOIL_COLOR_OPTIONS={soilColorCondition:["待核实","干","湿","饱和"],soilColorStatus:["待核实","照片估测","人工填写","已对照色卡确认"]};
export const soilColorValues=data=>Object.fromEntries(SOIL_COLOR_FIELDS.filter(key=>data?.[key]!==undefined).map(key=>[key,data[key]]));
export function isSoilSample(row){
  const data=row?.data||row||{},code=data.sampleTypeCode;
  if(["RS","BS","RKS","SHS","MYC"].includes(code))return true;
  if(["WT","LF","BK","RK","DW","CAP","STI","SED"].includes(code))return false;
  if(["FSB","FSC"].includes(code))return /土壤|根际土|非根际土|岸边土|菌际土/.test(data.substrate||"");
  return /土壤|根际土|非根际土|岸边土|菌际土/.test([data.sampleType,data.material].join(" "));
}
export function normalizeSoilMunsell(value){
  if(value==null||value===""||value==="待核实")return "";
  if(typeof value!=="string"||value.length>40)throw new Error("孟塞尔土壤色度格式应为10YR 4/3或N 3/0。");
  const text=value.normalize("NFKC").trim().toUpperCase().replace(/\s+/g,""),match=text.match(/^(N|(?:\d+(?:\.\d+)?)(?:YR|GY|BG|PB|RP|R|Y|G|B|P))(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
  if(!match)throw new Error("孟塞尔土壤色度格式应为10YR 4/3或N 3/0。");
  const [,hue,rawValue,rawChroma]=match,lightness=Number(rawValue),chroma=Number(rawChroma),h=Number.parseFloat(hue);
  if(lightness<0||lightness>10||chroma<0||chroma>20||hue==="N"&&chroma!==0||hue!=="N"&&(!(h>0)||h>10))throw new Error("请核对孟塞尔色调、明度（0–10）和彩度（0–20）；中性色N的彩度为0。");
  return hue+" "+lightness+"/"+chroma;
}
export function validateSoilColor(data){
  if(data.soilMunsellCode)data.soilMunsellCode=normalizeSoilMunsell(data.soilMunsellCode);
  if(data.soilColorEstimatedCode)data.soilColorEstimatedCode=normalizeSoilMunsell(data.soilColorEstimatedCode);
  if(data.soilColorPhotoId&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(data.soilColorPhotoId))throw new Error("土壤色度原图附件标识无效。");
  if(data.soilColorRGB&&!/^#[0-9a-f]{6}$/i.test(data.soilColorRGB))throw new Error("照片取色RGB须为六位十六进制颜色。");
  if(data.soilColorStatus==="已对照色卡确认"&&!data.soilMunsellCode)throw new Error("请先填写孟塞尔土壤色度，再确认色卡比对。");
  if(data.soilColorStatus==="照片估测"&&(!data.soilMunsellCode||!data.soilColorEstimatedCode||!data.soilColorPhotoId))throw new Error("照片估测须保留色号、估测候选和实际原图关联。");
  return data;
}
export function validateSoilColorPhoto(data,rows,{id}={}){
  const photoId=data.soilColorPhotoId;if(!photoId)return;
  if(data.files?.some(file=>file.id===photoId&&file.type.startsWith("image/")))return;
  const photo=rows.find(row=>row.kind==="fieldPhoto"&&row.data.files?.some(file=>file.id===photoId));
  if(!photo||photo.data.pointId!==data.pointId||photo.data.eventId!==data.eventId||!(id&&photo.data.sampleId===id||data.samplingSlotId&&photo.data.samplingSlotId===data.samplingSlotId))throw new Error("土壤色度估测须关联该份样品或该重复位置的实际照片。");
}
