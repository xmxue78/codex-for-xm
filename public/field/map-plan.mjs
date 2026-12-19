import {PLANNED_POINTS} from "./planned-points.mjs";
import {currentFieldRows, currentPlanPoints, planPointName} from "./plan.mjs";
import {btn, esc, viewRecord} from "./ui.mjs";

const seeds = new Map(PLANNED_POINTS.map(point => [point.id, point]));
const lines = [...new Set(PLANNED_POINTS.map(p => p.data.transect).filter(Boolean))].sort();
const grid = p => /^G\d{3}$/.test(p.data.code);
const layers = [
  ["", "全部", PLANNED_POINTS.length],
  ["grid", "网格", PLANNED_POINTS.filter(grid).length],
  ...lines.map(line => [line, line, PLANNED_POINTS.filter(p => p.data.transect === line).length])
];

// The base layer always comes from the packaged WGS84 survey. In particular,
// startup, partial sync and a stale selection must not determine its geometry.
// Real locations and user tracks stay independent of the sampling transects.
export function mapCatalog(ctx) {
  const active = currentFieldRows(ctx.rows), points = currentPlanPoints(active);
  const local = new Map(points.map(p => [p.id, p]));
  const added = points.filter(p => !seeds.has(p.id));
  const groups = added.length ? [...layers, ["added", "现场新增", added.length]] : layers;
  const requested = ctx.filters?.mapLayer || "";
  const layer = groups.some(([key]) => key === requested) ? requested : "";
  const chosen = layer === "added" ? added : PLANNED_POINTS.filter(p =>
    !layer || (layer === "grid" ? grid(p) : p.data.transect === layer)
  ).map(seed => {
    const point = local.get(seed.id);
    if (!point || point.data.plannedId !== seed.data.plannedId) return seed;
    const {code,lat,lng,grid,transect,fungalCode,sourceRole} = seed.data;
    return {...point, data:{...point.data, code,lat,lng,grid,transect,fungalCode,sourceRole}};
  });
  if (lines.includes(layer)) chosen.sort((a,b) => a.data.fungalCode.localeCompare(b.data.fungalCode));
  return {layer, groups, chosen, active};
}

export function renderMapGroups({groups,layer}) {
  return '<div class="map-groups" role="group" aria-label="按网格或样线查看位点">'+
    groups.map(([key,label,count]) => '<button type="button" data-action="map-layer" data-layer="'+esc(key)+
      '" aria-pressed="'+String(layer === key)+'">'+esc(label)+' <span>'+count+'</span></button>').join("")+'</div>';
}

export function renderMapPoint(point, ctx) {
  const seed = seeds.get(point.id), data = point.data;
  const name = planPointName(point);
  const lines = seed?.data.notes.split("\n") || [];
  const start = lines.findIndex(line => line.startsWith("首联 "));
  const end = lines.findIndex(line => line.startsWith("DEM "));
  const approach = start < 0 ? [] : lines.slice(start, end > start ? end : start+2);
  const detail = ctx.find("point",point.id) ? viewRecord(point, name) : esc(name);
  return '<section class="map-point-card" aria-label="位点与接驳">'+
    '<div class="card-head"><h3>'+detail+'</h3>'+
    btn("快速采样","sampling-plan",{style:"small primary",attrs:{"data-id":point.id}})+'</div>'+
    (seed?'<p>'+esc(seed.data.sourceRole)+' · '+esc(seed.data.region)+'</p>':'<p>现场新增点</p>')+
    (Number.isFinite(data.lat)&&Number.isFinite(data.lng)?'<p class="map-coords">WGS 84 · '+data.lat+'° N，'+data.lng+'° E</p>':'')+
    (seed?'<div class="actions">'+btn("复制计划坐标","bulu-copy",{style:"small",attrs:{"data-id":point.id}})+'</div>':"")+
    (approach.length?'<div class="map-access">'+approach.map(line=>'<p>'+esc(line)+'</p>').join("")+'</div>':'')+
    '</section>';
}
