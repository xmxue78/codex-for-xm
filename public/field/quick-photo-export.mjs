import { csv } from "./ui.mjs";
export const QUICK_PHOTO_BATCH_BYTES=24*1024*1024;
export const QUICK_PHOTO_BATCH_COUNT=8;
export function quickPhotoBatches(photos) {
  const batches=[];let current=[],size=0;
  for(const photo of photos){const file=photo.data.files?.[0];if(!file||photo.data.files.length!==1||!Number.isInteger(file.size)||file.size<1||file.size>QUICK_PHOTO_BATCH_BYTES)throw new Error("照片原始文件信息缺失或超过单批大小限制。");if(current.length&&(current.length===QUICK_PHOTO_BATCH_COUNT||size+file.size>QUICK_PHOTO_BATCH_BYTES)){batches.push(current);current=[];size=0;}current.push(photo);size+=file.size;}
  if(current.length)batches.push(current);return batches;
}
export async function createQuickPhotoArchive(photos,readAttachment) {
  if(!photos.length||quickPhotoBatches(photos).length!==1)throw new Error("请分批导出，每批最多8张且原图合计不超过24 MiB。");
  const {CFB}=await import("./vendor/xlsx.mjs"),archive=CFB.utils.cfb_new(),manifest=[["包内文件名","原文件名","照片记录","类别","采样事件","采样组","配对组","待采样位置","样品","SHA256","登记日期"]];
  for(const photo of photos){const file=photo.data.files[0],blob=await readAttachment(file);if(!(blob instanceof Blob)||blob.size!==file.size)throw new Error(file.name+"原图未完整取得，未生成本批ZIP。");const bytes=new Uint8Array(await blob.arrayBuffer()),hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");if(hash!==photo.data.sha256?.toLowerCase())throw new Error(file.name+"原图校验失败，未生成本批ZIP。");
    const extension=file.name.split(".").at(-1).toLowerCase();if(!/^[a-z0-9]{1,6}$/.test(extension)||!/^[a-f0-9-]{36}$/i.test(photo.id))throw new Error("照片文件名或技术标识无效。");const name=photo.id+"."+extension;CFB.utils.cfb_add(archive,name,bytes);manifest.push([name,file.name,photo.data.code,photo.data.photoCategory,photo.data.eventId,photo.data.samplingGroupId,photo.data.pairingGroupId,photo.data.samplingSlotId,photo.data.sampleId,hash,photo.data.date]);}
  CFB.utils.cfb_add(archive,"manifest.csv",new TextEncoder().encode(csv(manifest)));return new Blob([CFB.write(archive,{fileType:"zip",type:"array",compression:false})],{type:"application/zip"});
}
