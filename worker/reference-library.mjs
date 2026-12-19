import { REFERENCE_LIBRARY } from "../public/field/reference-catalog.mjs";

const referenceDatabases = new WeakMap();

export async function ensureReferenceLibrary(db) {
  if (!referenceDatabases.has(db)) {
    const ready = (async () => {
      await db.prepare(`CREATE TABLE IF NOT EXISTS survey_reference_taxa (
        catalog_version TEXT NOT NULL, id TEXT NOT NULL, scientific_name TEXT NOT NULL,
        family TEXT, payload TEXT NOT NULL, imported_at TEXT NOT NULL,
        PRIMARY KEY (catalog_version, id)
      )`).bind().run();
      const existing = await db.prepare("SELECT COUNT(*) AS total FROM survey_reference_taxa WHERE catalog_version=?").bind(REFERENCE_LIBRARY.version).first();
      if (existing.total !== REFERENCE_LIBRARY.entries.length) {
        await db.batch(REFERENCE_LIBRARY.entries.map(entry => db.prepare(`
          INSERT OR IGNORE INTO survey_reference_taxa
          (catalog_version,id,scientific_name,family,payload,imported_at) VALUES (?,?,?,?,?,?)
        `).bind(REFERENCE_LIBRARY.version,entry.id,entry.scientificName,entry.taxonomy.family||"",JSON.stringify(entry),REFERENCE_LIBRARY.retrievedAt)));
      }
    })().catch(error => { referenceDatabases.delete(db); throw error; });
    referenceDatabases.set(db,ready);
  }
  await referenceDatabases.get(db);
}

export async function readReferenceLibrary(db) {
  await ensureReferenceLibrary(db);
  const rows = await db.prepare("SELECT payload FROM survey_reference_taxa WHERE catalog_version=? ORDER BY scientific_name").bind(REFERENCE_LIBRARY.version).all();
  return { ...REFERENCE_LIBRARY, entries:rows.results.map(row=>JSON.parse(row.payload)), storage:"D1", cloudAI:false };
}

export function validReferenceReview(data) {
  return REFERENCE_LIBRARY.entries.some(entry=>entry.id===data.referenceId && entry.version===data.referenceVersion);
}
