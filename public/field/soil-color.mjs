import { SOIL_COLOR_CHIPS } from "./soil-color-reference.mjs";

export function soilRGBToLab(rgb){
  const [r,g,b]=rgb.map(value=>{const c=value/255;return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;});
  const f=value=>value>216/24389?Math.cbrt(value):(24389/27*value+16)/116;
  const x=f((r*.4124564+g*.3575761+b*.1804375)/.95047),y=f(r*.2126729+g*.7151522+b*.072175),z=f((r*.0193339+g*.119192+b*.9503041)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
const rad=angle=>angle*Math.PI/180,deg=angle=>angle*180/Math.PI;
export function soilDeltaE2000(a,b){
  const [l1,a1,b1]=a,[l2,a2,b2]=b,c1=Math.hypot(a1,b1),c2=Math.hypot(a2,b2),c=(c1+c2)/2,g=.5*(1-Math.sqrt(c**7/(c**7+25**7)));
  const p1=(1+g)*a1,p2=(1+g)*a2,q1=Math.hypot(p1,b1),q2=Math.hypot(p2,b2),h1=(deg(Math.atan2(b1,p1))+360)%360,h2=(deg(Math.atan2(b2,p2))+360)%360;
  const dl=l2-l1,dc=q2-q1,dh=!q1||!q2?0:h2-h1>180?h2-h1-360:h2-h1< -180?h2-h1+360:h2-h1,dH=2*Math.sqrt(q1*q2)*Math.sin(rad(dh/2));
  const lm=(l1+l2)/2,cm=(q1+q2)/2,hm=!q1||!q2?h1+h2:Math.abs(h1-h2)<=180?(h1+h2)/2:h1+h2<360?(h1+h2+360)/2:(h1+h2-360)/2;
  const t=1-.17*Math.cos(rad(hm-30))+.24*Math.cos(rad(2*hm))+.32*Math.cos(rad(3*hm+6))-.2*Math.cos(rad(4*hm-63));
  const sl=1+.015*(lm-50)**2/Math.sqrt(20+(lm-50)**2),sc=1+.045*cm,sh=1+.015*cm*t,rt=-2*Math.sqrt(cm**7/(cm**7+25**7))*Math.sin(rad(60*Math.exp(-(((hm-275)/25)**2))));
  return Math.sqrt((dl/sl)**2+(dc/sc)**2+(dH/sh)**2+rt*(dc/sc)*(dH/sh));
}
const palette=SOIL_COLOR_CHIPS.map(([code,r,g,b,page])=>({code,rgb:[r,g,b],lab:soilRGBToLab([r,g,b]),page}));
export function nearestSoilColor(rgb){
  if(!Array.isArray(rgb)||rgb.length!==3||rgb.some(value=>!Number.isFinite(value)||value<0||value>255))throw new Error("照片取色数据无效。");
  const lab=soilRGBToLab(rgb),best=palette.map(chip=>({...chip,delta:soilDeltaE2000(lab,chip.lab)})).sort((a,b)=>a.delta-b.delta)[0];
  return {code:best.code,rgb:rgb.map(Math.round),delta:Number(best.delta.toFixed(2)),page:best.page};
}
const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)];};
export function estimateSoilPixels({data,width,height}){
  if(!data||width*height<64||data.length!==width*height*4)throw new Error("照片中央区域像素不足，未自动填充色度。");
  const pixels=[],bins=new Map();
  for(let i=0;i<data.length;i+=4){const rgb=[data[i],data[i+1],data[i+2]];if(data[i+3]<200||Math.min(...rgb)>242||Math.max(...rgb)<4)continue;pixels.push(rgb);const key=rgb.map(v=>v>>4).join(","),bin=bins.get(key)||[];bin.push(rgb);bins.set(key,bin);}
  if(pixels.length<Math.max(64,width*height*.15))throw new Error("照片中央大多为反光、纯白或过暗区域，未自动填充；请让土壤填满中央后重拍。");
  const dominant=[...bins.values()].sort((a,b)=>b.length-a.length)[0],center=[0,1,2].map(c=>median(dominant.map(rgb=>rgb[c]))),lab=soilRGBToLab(center);
  const selected=pixels.filter(rgb=>{const v=soilRGBToLab(rgb);return Math.hypot(...v.map((n,i)=>n-lab[i]))<18;});
  const rgb=[0,1,2].map(c=>median(selected.map(pixel=>pixel[c]))),match=nearestSoilColor(rgb);
  return {...match,warning:match.delta>12||selected.length/pixels.length<.35?"照片颜色与参照差异较大或中央颜色不均，请对照PDF人工核对。":"照片受光照和屏幕影响，请对照色卡核对。"};
}
export async function analyzeSoilPhoto(blob){
  let bitmap,url;
  try{
    if(typeof createImageBitmap==="function")try{bitmap=await createImageBitmap(blob,{imageOrientation:"from-image"});}catch{}
    if(!bitmap){url=URL.createObjectURL(blob);bitmap=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("本浏览器不能解码该照片，请改用JPG、PNG或WebP；原图仍可保存。"));image.src=url;});}
    const width=bitmap.width||bitmap.naturalWidth,height=bitmap.height||bitmap.naturalHeight,canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
    const context=canvas.getContext("2d",{willReadFrequently:true});if(!context)throw new Error("本浏览器暂不支持照片取色，请手工填写色号。");
    context.drawImage(bitmap,width*.25,height*.25,width*.5,height*.5,0,0,128,128);
    return estimateSoilPixels(context.getImageData(0,0,128,128));
  }finally{bitmap?.close?.();if(url)URL.revokeObjectURL(url);}
}
export function applySoilPhotoEstimate(previous,estimate,photoId){
  const manual=!!previous.soilMunsellCode&&previous.soilColorStatus!=="照片估测",rgb="#"+estimate.rgb.map(value=>value.toString(16).padStart(2,"0")).join("");
  const {estimateError,...prior}=previous;
  return {...prior,...(manual?{}:{soilMunsellCode:estimate.code,soilColorStatus:"照片估测"}),soilColorEstimatedCode:estimate.code,soilColorPhotoId:photoId,soilColorRGB:rgb,soilColorDeltaE:estimate.delta,soilColorMethod:"PDF扫描色块·照片中央50%·CIELAB/CIEDE2000·未校准"};
}
export function removeSoilPhotoEstimate(data,photoId){
  const next={...data};if(next.soilColorPhotoId!==photoId)return next;
  for(const key of ["soilColorEstimatedCode","soilColorPhotoId","soilColorRGB","soilColorDeltaE","soilColorMethod"])delete next[key];
  if(next.soilColorStatus==="照片估测"){delete next.soilMunsellCode;next.soilColorStatus="待核实";}
  return next;
}
