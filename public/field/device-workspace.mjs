const result=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const committed=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error("本机数据转入中断。"));tx.onerror=()=>reject(tx.error);});
const stores=["records","outbox","events","blobs","meta"];
export async function workspaceSnapshot(db){const tx=db.transaction(stores),done=committed(tx),values=await Promise.all(stores.map(name=>result(tx.objectStore(name).getAll())));await done;return Object.fromEntries(stores.map((name,index)=>[name,values[index]]));}
const same=(a,b)=>{
  const sorted=value=>value&&typeof value==="object"?Array.isArray(value)?value.map(sorted):Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
  return JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
};
export async function importDeviceWorkspace(source,target){
  const tx=target.transaction(stores,"readwrite"),done=committed(tx);done.catch(()=>{});
  try{
    const [rows,queue,events,blobs,meta]=await Promise.all(stores.map(name=>result(tx.objectStore(name).getAll()))),existing=new Map(rows.map(row=>[row.key,row])),pending=new Set(queue.map(op=>op.key)),operations=new Set([...queue,...events].map(op=>op.operation));
    const sourceQueue=source.outbox.filter(op=>!operations.has(op.operation)),humanKeys=new Set(sourceQueue.filter(op=>!op.bootstrap).map(op=>op.key)),skip=new Set(),conflicts=new Map();
    for(const row of source.records){
      const prior=existing.get(row.key);
      if(!prior){tx.objectStore("records").put(row);continue;}
      if(!humanKeys.has(row.key)&&sourceQueue.some(op=>op.key===row.key&&op.bootstrap)){skip.add(row.key);continue;}
      if(!same(prior.data,row.data)&&sourceQueue.some(op=>op.key===row.key))conflicts.set(row.key,prior);
    }
    for(const op of sourceQueue){
      if(skip.has(op.key))continue;const {seq,...copy}=op,prior=conflicts.get(op.key);
      if(prior||pending.has(op.key))copy.problem={code:"revision",message:"本机离线记录与账号已有版本不同，双方内容已保留，请核对。",record:prior||existing.get(op.key)||null};
      tx.objectStore("outbox").add(copy);
    }
    const existingEvents=new Set(events.map(event=>event.operation));for(const event of source.events)if(!existingEvents.has(event.operation))tx.objectStore("events").put(event);
    const existingBlobs=new Set(blobs.map(blob=>blob.id));for(const blob of source.blobs)if(!existingBlobs.has(blob.id))tx.objectStore("blobs").put(blob);
    const targetMeta=new Map(meta.map(item=>[item.key,item.value])),sourceMeta=new Map(source.meta.map(item=>[item.key,item.value]));
    const weatherKeys=[...new Set([...(targetMeta.get("weatherKeys")||[]),...(sourceMeta.get("weatherKeys")||[])])];if(weatherKeys.length)tx.objectStore("meta").put({key:"weatherKeys",value:weatherKeys});
    const backups=[...(targetMeta.get("alternateQuickDrafts")||[]),...(sourceMeta.get("alternateQuickDrafts")||[])],priorDraft=targetMeta.get("quickSamplingDraft"),deviceDraft=sourceMeta.get("quickSamplingDraft");
    if(deviceDraft){if(priorDraft&&!same(priorDraft,deviceDraft))backups.push(priorDraft);tx.objectStore("meta").put({key:"quickSamplingDraft",value:deviceDraft});}
    if(backups.length)tx.objectStore("meta").put({key:"alternateQuickDrafts",value:backups});
    for(const item of source.meta)if(!["sessionInfo","cursor","lastSync","offlineStorageProbe","localAdoptedBy","quickSamplingDraft","alternateQuickDrafts"].includes(item.key)&&!targetMeta.has(item.key))tx.objectStore("meta").put(item);
    tx.objectStore("meta").put({key:"deviceImport",value:{at:new Date().toISOString(),records:source.records.length,operations:sourceQueue.length,conflicts:conflicts.size,sourceRetained:true}});
    await done;return {conflicts:conflicts.size};
  }catch(error){try{tx.abort();}catch{}throw error;}
}
