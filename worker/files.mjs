const fileDatabases=new WeakMap();
async function fileIndex(db){
  if(!fileDatabases.has(db))fileDatabases.set(db,Promise.resolve().then(()=>db.prepare(`CREATE TABLE IF NOT EXISTS survey_files (
    account TEXT NOT NULL,id TEXT NOT NULL,sha256 TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT NOT NULL,
    PRIMARY KEY(account,id)
  )`).bind().run()).catch(error=>{fileDatabases.delete(db);throw error;}));
  await fileDatabases.get(db);
}
export async function lookupAttachment(env,account,id,body=false){
  await fileIndex(env.DB);
  const alias=await env.DB.prepare("SELECT * FROM survey_files WHERE account=? AND id=?").bind(account,id).first();
  if(!alias)return body?env.BUCKET.get(account+"/"+id):env.BUCKET.head(account+"/"+id);
  const key=account+"/originals/"+alias.sha256,object=body?await env.BUCKET.get(key):await env.BUCKET.head(key);
  if(!object)return null;
  return {size:object.size,body:body?object.body:undefined,httpMetadata:{contentType:alias.type},customMetadata:{name:alias.name,sha256:alias.sha256}};
}
export async function storeAttachment(env,account,id,bytes,name,type){
  await fileIndex(env.DB);
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
  const key=account+"/originals/"+sha256;
  if(!await env.BUCKET.head(key))await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{sha256},onlyIf:{etagDoesNotMatch:"*"}});
  await env.DB.prepare("INSERT OR IGNORE INTO survey_files (account,id,sha256,name,type,size,created_at) VALUES (?,?,?,?,?,?,?)").bind(account,id,sha256,name,type,bytes.byteLength,new Date().toISOString()).run();
  const saved=await env.DB.prepare("SELECT * FROM survey_files WHERE account=? AND id=?").bind(account,id).first();
  if(saved.sha256!==sha256||saved.name!==name||saved.type!==type)return {error:"附件标识已绑定其他原文件。"};
  return {id,sha256};
}
