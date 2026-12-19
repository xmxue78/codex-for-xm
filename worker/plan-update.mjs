// Additive, exact server-side backup before any records from the new plan sync.
// Old payloads and long weather/reference fields are copied within one transaction.
const planBackupDatabases=new WeakMap();
const PLAN_BACKUP_VERSION="f2a99c87";
export async function ensurePlanUpdateBackup(db) {
  if(!planBackupDatabases.has(db))planBackupDatabases.set(db,(async()=>{
    const names=(await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").bind().all()).results.map(row=>row.name);
    if(names.includes("plan_install_backup")&&await db.prepare("SELECT * FROM plan_install_backup WHERE version=? AND table_name='__complete__'").bind(PLAN_BACKUP_VERSION).first())return;
    await db.prepare("CREATE TABLE IF NOT EXISTS plan_install_backup(version TEXT NOT NULL,table_name TEXT NOT NULL,captured_at TEXT NOT NULL,row_count INTEGER NOT NULL,PRIMARY KEY(version,table_name))").bind().run();
    const allowed=["survey_records","survey_events","survey_record_snapshots","survey_labels","survey_label_actions","survey_label_policies","survey_label_reservations","survey_label_team_ranges","survey_label_tombstones","survey_business_codes","survey_reference_taxa","survey_files","weather_jobs","weather_versions","weather_checks","weather_service_checks","weather_budget"].filter(name=>names.includes(name));
    const at=new Date().toISOString(),statements=[];
    for(const name of allowed){
      const backup="plan_backup_"+PLAN_BACKUP_VERSION+"_"+name;
      statements.push(db.prepare("CREATE TABLE IF NOT EXISTS "+backup+" AS SELECT * FROM "+name).bind(),
        db.prepare("INSERT OR IGNORE INTO plan_install_backup SELECT ?,?,?,COUNT(*) FROM "+name).bind(PLAN_BACKUP_VERSION,name,at));
    }
    statements.push(db.prepare("INSERT OR IGNORE INTO plan_install_backup(version,table_name,captured_at,row_count) VALUES (?,'__complete__',?,?)").bind(PLAN_BACKUP_VERSION,at,allowed.length));
    await db.batch(statements);
  })().catch(error=>{planBackupDatabases.delete(db);throw error;}));
  await planBackupDatabases.get(db);
}
