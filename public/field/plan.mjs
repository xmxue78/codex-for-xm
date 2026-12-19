import { PLANNED_POINTS, PLAN_INFO, PREVIOUS_PLAN } from "./planned-points.mjs";
import { planStoredCode } from "./plan-identities.mjs";

const seeds = new Map(PLANNED_POINTS.map(p => [p.id, p.data]));
const storedCode = p => planStoredCode(p.code);

// Only retire the previous site's own seeds. Record IDs, samples and files stay intact.
export function isPreviousPlan(row) {
  return row?.kind === "point" && Object.hasOwn(PREVIOUS_PLAN, row.id)
    && row.data.plannedId === PREVIOUS_PLAN[row.id];
}

export function planPointLabel(row) {
  if (!row) return "";
  return isPreviousPlan(row) ? "采样时的记录" : displayPlanRecord(row).data.code;
}

// Use the UUID and the source ID together, never a reusable display code.
// A known retired UUID with a missing parent is also unavailable for selection
// while a device is downloading the rest of its ledger.
export const hasPreviousIdentity = id => !!id && Object.hasOwn(PREVIOUS_PLAN, id);
export function isPreviousPointId(rows, id) {
  if (!hasPreviousIdentity(id)) return false;
  const point = rows.find(row => row.kind === "point" && row.id === id);
  return !point || isPreviousPlan(point);
}

// Only for interactive views and selectors. History, sync, validation and
// backups always use the full ledger, including historical parent records.
export function currentFieldRows(rows) {
  const hidden = new Set(Object.keys(PREVIOUS_PLAN));
  for (const row of rows) if (row.kind === "point" && !isPreviousPlan(row)) hidden.delete(row.id);
  return rows.filter(row => !hidden.has(row.kind === "point" ? row.id : row.data.pointId));
}

export function currentPointChoices(rows = []) {
  const points = currentPlanPoints(rows), local = new Map(points.map(p => [p.id, p]));
  return [...PLANNED_POINTS.map(p => local.get(p.id) || p), ...points.filter(p => !seeds.has(p.id))];
}

export function planPointName(row) {
  const code = planPointLabel(row), alias = row?.data.fungalCode;
  return alias && alias !== code && !isPreviousPlan(row) ? code + " / " + alias : code;
}

export function activeDraft(rows, draft) {
  if (!draft) return {entries:{}};
  const event = draft.eventId && rows.find(row => row.kind === "samplingEvent" && row.id === draft.eventId);
  if (event && isPreviousPointId(rows, event.data.pointId)) return {entries:{}};
  if (isPreviousPointId(rows, draft.pointChoice)) {
    return event ? {...draft, pointChoice:event.data.pointId} : {entries:{}};
  }
  return draft;
}

// Current-plan lists and full historical lookup deliberately use different scopes.
// Never remove a retired point, its samples, pending operations or original files.
export function currentPlanPoints(rows) {
  const order = new Map(PLANNED_POINTS.map((p, i) => [p.id, i]));
  return rows.filter(row => row.kind === "point" && !isPreviousPlan(row)).map(displayPlanRecord)
    .sort((a, b) => (order.get(a.id) ?? 10000) - (order.get(b.id) ?? 10000)
      || a.data.code.localeCompare(b.data.code, "zh-CN", {numeric: true}));
}

export function findPlanPoint(rows, id) {
  const found = rows.find(row => row.kind === "point" && row.id === id);
  return found ? displayPlanRecord(found) : PLANNED_POINTS.find(row => row.id === id);
}

// Point codes are unique in both IndexedDB and cloud sync. Use the same key
// on every device, even when a device does not yet hold the earlier plan.
export function toStoredPlanData(kind, id, data) {
  const seed = kind === "point" && seeds.get(id);
  if (!seed || !data || data.plannedId !== seed.plannedId || data.code !== seed.code) return data;
  return {...data, code: storedCode(seed)};
}
export function displayPlanRecord(row) {
  const seed = row.kind === "point" && seeds.get(row.id);
  if (!seed || row.data.plannedId !== seed.plannedId || row.data.code !== storedCode(seed)) return row;
  return {...row, data: {...row.data, code: seed.code}};
}

export function preparePlannedPoints(rows) {
  const existing = new Map(rows.filter(r => r.kind === "point").map(r => [r.id, r.data]));
  const records = [], warnings = [];
  for (const point of PLANNED_POINTS) {
    const data = existing.get(point.id), goal = point.data;
    if (!data) {
      records.push(structuredClone(point));
    } else if (data.plannedId !== goal.plannedId ||
      (data.coordSource === "采样方案导入" && (data.lng !== goal.lng || data.lat !== goal.lat))) {
      warnings.push("方案位点 " + goal.code + " 的标识或坐标有变化，已保留现场记录，请核对。");
    }
  }
  return {records, warnings};
}

export function renderPlanSource() {
  const map = new URL("./planned-map.png", import.meta.url).href;
  return '<section class="card card-pad"><h2>武夷山 163 个 WGS 84 计划位点</h2>'
    + '<p>数据取自《' + PLAN_INFO.fileName + '》的“位点总表”，采用 WGS 84 经纬度。111 个独立网格点、39 个独立样线点、13 个共用点，涵盖 124 个网格编号和 52 个样线编号。</p>'
    + '<a href="' + map + '" target="_blank" rel="noopener"><img class="planned-map" src="' + map + '" alt="武夷山 163 个计划位点分布图，含 13 个网格与样线共用点" loading="lazy"></a>'
    + '<p class="fine muted">44 处优先核界，其余 119 处待核界。出发前请核实园界、路线和准入许可。图示为计划点，实际进度见待采位点提醒。历史样品保留采样时的位置。</p></section>';
}
