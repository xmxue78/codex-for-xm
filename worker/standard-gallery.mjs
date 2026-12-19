import { STANDARD_KINDS, validateStandardCollection, standardNameKeys } from "../public/field/standard-gallery-schema.mjs";
const standardDatabases=new WeakMap();

export async function ensureStandardGallery(db) {
  if(!standardDatabases.has(db))standardDatabases.set(db,(async()=>{
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_standard_codes (
      id TEXT PRIMARY KEY,account TEXT NOT NULL,kind TEXT NOT NULL,parent_id TEXT NOT NULL,ordinal INTEGER NOT NULL,
      UNIQUE(kind,parent_id,ordinal)
    )`).bind().run();
    await db.prepare(`CREATE TABLE IF NOT EXISTS survey_standard_names (
      name_key TEXT PRIMARY KEY,account TEXT NOT NULL,species_id TEXT NOT NULL
    )`).bind().run();
    await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS standard_photo_hash ON survey_records(json_extract(payload,'$.sha256')) WHERE kind='standardPhoto'`).bind().run();
    await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS standard_photo_role ON survey_records(
      json_extract(payload,'$.bodyId'),json_extract(payload,'$.photoRole'),
      CASE WHEN json_extract(payload,'$.photoRole')='类群调整' THEN lower(trim(json_extract(payload,'$.roleAdjustment'))) ELSE '' END
    ) WHERE kind='standardPhoto' AND json_extract(payload,'$.photoStatus')!='停用'`).bind().run();
    for(const event of ["INSERT","UPDATE"]){
      await db.prepare(`CREATE TRIGGER IF NOT EXISTS standard_photo_limit_${event.toLowerCase()}
        BEFORE ${event} ON survey_records WHEN NEW.kind='standardPhoto' AND json_extract(NEW.payload,'$.photoStatus')!='停用'
        BEGIN SELECT CASE WHEN (SELECT COUNT(*) FROM survey_records r WHERE r.kind='standardPhoto' AND r.id!=NEW.id
          AND json_extract(r.payload,'$.bodyId')=json_extract(NEW.payload,'$.bodyId') AND json_extract(r.payload,'$.photoStatus')!='停用')>=4
          THEN RAISE(ABORT,'standard_photo_limit') END; END`).bind().run();
      await db.prepare(`CREATE TRIGGER IF NOT EXISTS standard_formal_guard_${event.toLowerCase()}
        BEFORE ${event} ON survey_records WHEN NEW.kind='standardSpecies' AND json_extract(NEW.payload,'$.standardStatus')='正式'
        BEGIN
          SELECT CASE WHEN (SELECT COUNT(*) FROM survey_records r WHERE r.kind='standardSpecies' AND r.id!=NEW.id AND json_extract(r.payload,'$.standardStatus')='正式')>=400 THEN RAISE(ABORT,'standard_species_limit') END;
          SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM survey_records b WHERE b.account=NEW.account AND b.kind='standardBody'
            AND b.id=json_extract(NEW.payload,'$.representativeBodyId') AND json_extract(b.payload,'$.speciesId')=NEW.id AND json_extract(b.payload,'$.sameBodyConfirmed')='是'
            AND json_type(b.payload,'$.lat') IN ('real','integer') AND json_type(b.payload,'$.lng') IN ('real','integer')
            AND length(json_extract(b.payload,'$.date'))=10 AND length(trim(json_extract(b.payload,'$.people')))>0)
            THEN RAISE(ABORT,'standard_body_required') END;
          SELECT CASE WHEN (SELECT COUNT(*) FROM survey_records p WHERE p.account=NEW.account AND p.kind='standardPhoto'
            AND json_extract(p.payload,'$.speciesId')=NEW.id AND json_extract(p.payload,'$.bodyId')=json_extract(NEW.payload,'$.representativeBodyId')
            AND json_extract(p.payload,'$.photoStatus')!='停用')!=4 THEN RAISE(ABORT,'standard_four_required') END;
          SELECT CASE WHEN (SELECT COUNT(*) FROM survey_records p WHERE p.account=NEW.account AND p.kind='standardPhoto'
            AND json_extract(p.payload,'$.speciesId')=NEW.id AND json_extract(p.payload,'$.bodyId')=json_extract(NEW.payload,'$.representativeBodyId')
            AND json_extract(p.payload,'$.photoStatus')='有效' AND json_extract(p.payload,'$.photoQuality')='已人工核对'
            AND length(trim(json_extract(p.payload,'$.qualityReviewer')))>0 AND length(trim(json_extract(p.payload,'$.qualityNotes')))>0
            AND length(json_extract(p.payload,'$.qualityDate'))=10)!=4 THEN RAISE(ABORT,'standard_review_required') END;
        END`).bind().run();
    }
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS standard_formal_body_protect BEFORE UPDATE ON survey_records
      WHEN OLD.kind='standardBody' AND OLD.payload!=NEW.payload AND EXISTS(SELECT 1 FROM survey_records s WHERE s.kind='standardSpecies'
        AND json_extract(s.payload,'$.standardStatus')='正式' AND json_extract(s.payload,'$.representativeBodyId')=OLD.id)
      BEGIN SELECT RAISE(ABORT,'standard_formal_evidence_protected'); END`).bind().run();
    await db.prepare(`CREATE TRIGGER IF NOT EXISTS standard_formal_photo_protect BEFORE UPDATE ON survey_records
      WHEN OLD.kind='standardPhoto' AND OLD.payload!=NEW.payload AND EXISTS(SELECT 1 FROM survey_records s WHERE s.kind='standardSpecies'
        AND json_extract(s.payload,'$.standardStatus')='正式' AND json_extract(s.payload,'$.representativeBodyId')=json_extract(OLD.payload,'$.bodyId'))
      BEGIN SELECT RAISE(ABORT,'standard_formal_evidence_protected'); END`).bind().run();
  })().catch(error=>{standardDatabases.delete(db);throw error;}));
  await standardDatabases.get(db);
}

export async function prepareStandardMutation(db,account,op,data,previous) {
  if(!STANDARD_KINDS.includes(op.kind))return {data,statements:[]};
  await ensureStandardGallery(db);
  const prior=previous?JSON.parse(previous.payload):null;
  if(prior){
    if(data.code.startsWith("TEMP-") || data.code===prior.code)data={...data,code:prior.code};
    else return {error:"标准图库永久编号不能改变。"};
  }
  const result=await db.prepare("SELECT * FROM survey_records WHERE account=? AND kind IN ('standardSpecies','standardBody','standardPhoto')").bind(account).all();
  const rows=result.results.map(row=>({id:row.id,kind:row.kind,data:JSON.parse(row.payload)}));
  try{validateStandardCollection(op.kind,data,rows,{id:op.id,previous:prior});}catch(error){return {error:error.message};}
  if(!prior){
    const parent=op.kind==="standardSpecies"?"":op.kind==="standardBody"?data.speciesId:data.bodyId;
    await db.prepare(`INSERT OR IGNORE INTO survey_standard_codes (id,account,kind,parent_id,ordinal)
      SELECT ?,?,?,?,COALESCE(MAX(ordinal),0)+1 FROM survey_standard_codes WHERE kind=? AND parent_id=?`
    ).bind(op.id,account,op.kind,parent,op.kind,parent).run();
    const number=await db.prepare("SELECT ordinal,account FROM survey_standard_codes WHERE id=?").bind(op.id).first();
    if(number.account!==account)return {error:"编号不属于当前账号。"};
    let code;
    if(op.kind==="standardSpecies")code="FSP-"+String(number.ordinal).padStart(3,"0");
    else{
      const parentRow=rows.find(row=>row.id===parent);
      if(!parentRow || parentRow.data.code.startsWith("TEMP-"))return {error:"请先同步上级物种或子实体永久编号。"};
      code=parentRow.data.code+(op.kind==="standardBody"?"-B":"-IMG")+String(number.ordinal).padStart(op.kind==="standardBody"?3:2,"0");
    }
    data={...data,code};
  }
  const statements=[];
  if(op.kind==="standardSpecies"){
    statements.push(db.prepare("DELETE FROM survey_standard_names WHERE account=? AND species_id=? AND EXISTS(SELECT 1 FROM survey_records WHERE account=? AND kind='standardSpecies' AND id=? AND last_operation=?)").bind(account,op.id,account,op.id,op.operation));
    if(data.standardStatus!=="停用")for(const key of standardNameKeys(data))statements.push(db.prepare("INSERT INTO survey_standard_names (name_key,account,species_id) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM survey_records WHERE account=? AND kind='standardSpecies' AND id=? AND last_operation=?)").bind(key,account,op.id,account,op.id,op.operation));
  }
  return {data,statements};
}

export function standardStorageError(error){
  const message=String(error);
  if(message.includes("standard_photo_limit"))return "同一子实体最多4张非停用标准照片；替换须另建完整子实体组。";
  if(message.includes("standard_species_limit"))return "正式图库已达到400种；新发现仍可登记候选。";
  if(message.includes("standard_formal_evidence_protected"))return "正式图库证据受保护，请先退回审核，再修改或审核替换整套照片。";
  if(/standard_(?:body|four|review)_required/.test(message))return "正式图库需要同一已确认子实体的4张有效且人工核对的照片。";
  if(/standard_photo_hash/.test(message))return "相同原图已经登记，不能重复储存标准照片。";
  if(/survey_standard_names|standard_photo_role/.test(message))return "物种名称、已核实异名或标准照片类型重复，请核对原档案。";
  return null;
}
