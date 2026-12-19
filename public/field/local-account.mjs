const REGISTRY="wuyishan-field-local-state",PREFIX="wuyishan-field-v1-";
const result=request=>new Promise((resolve,reject)=>{let finished=false;const timer=setTimeout(()=>{finished=true;reject(new Error("本机存储响应超时，请重新启用本机台账。"));},10000);request.onsuccess=()=>{if(finished){request.result?.close?.();return;}clearTimeout(timer);resolve(request.result);};request.onerror=()=>{clearTimeout(timer);reject(request.error);};request.onblocked=()=>{clearTimeout(timer);finished=true;reject(new Error("本机存储被旧页面占用，请关闭旧页面后重试。"));};});
const committed=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error("本机账户索引保存中断。"));tx.onerror=()=>reject(tx.error);});
async function registry(){const request=indexedDB.open(REGISTRY,1);request.onupgradeneeded=()=>request.result.createObjectStore("state",{keyPath:"key"});return result(request);}
export async function rememberLocalAccount(account){
  if(typeof account!=="string"||!account||account.length>240)return false;
  let db;try{db=await registry();const tx=db.transaction("state","readwrite"),done=committed(tx);tx.objectStore("state").put({key:"lastAccount",account});await done;return (await result(db.transaction("state").objectStore("state").get("lastAccount")))?.account===account;}catch{return false;}finally{db?.close();}
}
export async function recoverLocalAccount(){
  let db;try{db=await registry();const account=(await result(db.transaction("state").objectStore("state").get("lastAccount")))?.account;if(typeof account==="string"&&account)return account;}catch{}finally{db?.close();}
  // Older versions saved only a localStorage pointer. Recover a single existing
  // account ledger if that pointer was unavailable; never guess among accounts.
  if(typeof indexedDB.databases!=="function")return "";
  const candidates=[];
  let timer;const entries=await Promise.race([indexedDB.databases(),new Promise(resolve=>{timer=setTimeout(()=>resolve([]),1500);})]).finally(()=>clearTimeout(timer));
  for(const entry of entries){
    if(!entry.name?.startsWith(PREFIX))continue;
    let ledger;try{
      const request=indexedDB.open(entry.name);request.onupgradeneeded=()=>request.transaction.abort();ledger=await result(request);
      if(!ledger.objectStoreNames.contains("meta"))continue;
      const session=(await result(ledger.transaction("meta").objectStore("meta").get("sessionInfo")))?.value;
      if(session?.localOnly&&(await result(ledger.transaction("meta").objectStore("meta").get("localAdoptedBy")))?.value)continue;
      if(session?.account&&entry.name===PREFIX+session.account)candidates.push(session.account);
    }catch{}finally{ledger?.close();}
  }
  return candidates.length===1?candidates[0]:"";
}
