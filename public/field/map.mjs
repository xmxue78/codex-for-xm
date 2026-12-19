import { coordinate, shown } from "./model.mjs";
import { planPointName } from "./plan.mjs";
import { PARK_BOUNDS } from "./park-reference.mjs";

const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
const radians = Math.PI / 180;
const reference = [(PARK_BOUNDS.south+PARK_BOUNDS.north)/2,(PARK_BOUNDS.west+PARK_BOUNDS.east)/2];
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;" }[c]));

function mercator(lat,lng) {
  return [(lng+180)/360, (1-Math.asinh(Math.tan(clamp(lat,-85.0511,85.0511)*radians))/Math.PI)/2];
}

function geographic(x,y) {
  return [Math.atan(Math.sinh(Math.PI*(1-2*y)))/radians,x*360-180];
}

export function distance(a,b) {
  const dv = (b[0]-a[0])*radians;
  const dh = (b[1]-a[1])*radians;
  const z = Math.sin(dv/2)**2 + Math.cos(a[0]*radians)*Math.cos(b[0]*radians)*Math.sin(dh/2)**2;
  return 12742000 * Math.asin(Math.sqrt(clamp(z,0,1)));
}

export function pathLength(segments) {
  return segments.reduce((length,section) => length + section.reduce((m,p,i) => m + (i ? distance(section[i-1],p) : 0),0),0);
}

export function reverseSegments(segments) {
  return segments.slice().reverse().map(segment => segment.slice().reverse().map(p => [p[0],p[1],p[2], "",p[4]]));
}

export function createGPX(name,segments) {
  const points = segments.map(segment => "<trkseg>" + segment.map(p =>
    '<trkpt lat="' + p[0] + '" lon="' + p[1] + '">' + (p[2] == null ? "" : "<ele>" + p[2] + "</ele>") +
    (p[3] ? "<time>" + new Date(p[3]).toISOString() + "</time>" : "") + "</trkpt>"
  ).join("") + "</trkseg>").join("");
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="武夷山野外调查" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>' + esc(name) + "</name>" + points + "</trk></gpx>";
}

export function locationError(error) {
  if (error.code === 1) return "定位权限未开启，请在浏览器或系统设置中允许定位，也可手工输入坐标。";
  if (error.code === 3) return "定位超时，可重试或手工输入已有坐标。";
  return "设备定位暂不可用，请核实坐标来源。";
}

export function mountMap(container, config) {
  const canvas = container.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const tiles = container.querySelector(".tile-layer");
  const pinLayer = container.querySelector(".pin-layer");
  const points = config.points.filter(p => coordinate(p.data));
  const segments = config.segments || [];
  let center = mercator(...reference);
  let zoom = 10;
  let w = 0;
  let h = 0;
  let pending = 0;
  let movement;
  const pins = new Map();
  const mapTiles = new Map();
  const color = config.reverse ? "#a05d19" : "#196b58";

  for (const point of points) {
    const pin = document.createElement("button");
    pin.type = "button";
    const progress=config.pointStates?.get(point.id);
    pin.className = "map-pin"+(point.kind==="standardBody"?" standard-body":progress?.status==="已完成"||progress?.status==="已登记待核"?" complete":progress?.status==="进行中"?" in-progress":progress?.status==="信息待补"?" needs-review":" not-started")+(progress?.boundaryReview?" boundary-review":"") + (config.selected === point.id ? " active" : "");
    if(["gpsWaypoint","samplingBody"].includes(point.kind))pin.classList.add("actual-position");
    const label = point.kind==="point" ? planPointName(point) : shown(point.data.waypointName || point.data.code);
    if (point.kind==="point") {
      const tag=document.createElement("span");
      tag.textContent=label;
      tag.className="map-tag";
      pin.append(tag);
    }
    pin.setAttribute("aria-label",(point.kind==="gpsWaypoint"?"查看实际航点 ":point.kind==="samplingBody"?"查看实际子实体 ":"查看样点 ") + label+(progress?" · "+progress.status:""));
    pin.title = label+(progress?" · "+progress.status:"");
    pin.addEventListener("click", () => config.onPoint(point.id));
    pinLayer.append(pin);
    pins.set(point.id,pin);
  }

  const px = (lat,lng) => {
    const [x,y] = mercator(lat,lng);
    const scale = 256*2**zoom;
    let dx = x-center[0];
    if (Math.abs(dx) > .5) dx -= Math.sign(dx);
    return [w/2+dx*scale,h/2+(y-center[1])*scale];
  };

  function drawTiles() {
    if (!config.online || !navigator.onLine) return;
    const tileZoom = Math.min(19,Math.max(0,Math.round(zoom)));
    const count = 2**tileZoom;
    const tileSize = 256*2**(zoom-tileZoom);
    const left = center[0]*count-w/2/tileSize;
    const top = center[1]*count-h/2/tileSize;
    const visible = new Set();
    for (let y = Math.floor(top); y <= top+h/tileSize && y < count; y++) {
      if (y < 0) continue;
      for (let x = Math.floor(left); x <= left+w/tileSize; x++) {
        const key = tileZoom + "/" + x + "/" + y;
        visible.add(key);
        let img = mapTiles.get(key);
        if (!img) {
          img = new Image();
          img.alt = "";
          img.decoding = "async";
          img.src = "https://tile.openstreetmap.org/" + tileZoom + "/" + ((x%count+count)%count) + "/" + y + ".png";
          img.addEventListener("error",() => { img.hidden = true; const status = container.querySelector("[data-tile-warning]"); if (status) status.hidden = false; });
          tiles.append(img);
          mapTiles.set(key,img);
        }
        const side = Math.ceil(tileSize);
        img.style.cssText = "left:"+Math.round((x-left)*tileSize)+"px;top:"+Math.round((y-top)*tileSize)+"px;width:"+side+"px;height:"+side+"px";
      }
    }
    for (const [key,img] of mapTiles) if (!visible.has(key)) { img.remove(); mapTiles.delete(key); }
  }

  function dot(p,fill,size) {
    const [x,y] = px(p[0],p[1]);
    ctx.beginPath();
    ctx.arc(x,y,size,0,2*Math.PI);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
    return [x,y];
  }

  function draw() {
    pending = 0;
    if (!w || !h) return;
    drawTiles();
    ctx.clearRect(0,0,w,h);
    const scale = 256*2**zoom;
    const [lowLat,leftLon] = geographic(center[0]-w/2/scale,center[1]+h/2/scale);
    const [highLat,rightLon] = geographic(center[0]+w/2/scale,center[1]-h/2/scale);
    const target = (rightLon-leftLon)/Math.max(3,Math.floor(w/94));
    const power = 10**Math.floor(Math.log10(Math.max(target,1e-10)));
    const step = (target/power < 2 ? 2 : target/power < 5 ? 5 : 10)*power;
    const precision = clamp(Math.ceil(-Math.log10(step)),0,5);
    ctx.font = "12px system-ui";
    ctx.lineWidth = 1;
    ctx.strokeStyle = config.online ? "#718a795d" : "#bcd1c0";
    ctx.fillStyle = "#44665d";
    for (let lon = Math.ceil(leftLon/step)*step; lon < rightLon && lon <= 180; lon+=step) {
      if (lon < -180) continue;
      const [x] = px(0,lon);
      ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke();
      ctx.fillText(Math.abs(lon).toFixed(precision)+(lon<0 ? "°W":"°E"),x+3,16);
    }
    for (let lat = Math.ceil(lowLat/step)*step; lat < highLat; lat+=step) {
      const [,y] = px(lat,0);
      ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke();
      if (y > 28) ctx.fillText(Math.abs(lat).toFixed(precision)+(lat<0 ? "°S":"°N"),6,y-3);
    }
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const segment of segments) {
      if (segment.length < 2) { dot(segment[0],color,4); continue; }
      ctx.beginPath();
      for (const [i,p] of segment.entries()) {
        const xy = px(p[0],p[1]);
        if (i === 0) ctx.moveTo(...xy); else ctx.lineTo(...xy);
      }
      ctx.strokeStyle = "#f6fbf7"; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.stroke();
    }
    if (segments.length) {
      const start = dot(segments[0][0],config.reverse ? "#a05d19":"#24715a",6);
      const end = dot(segments.at(-1).at(-1),config.reverse ? "#24715a":"#a05d19",6);
      ctx.font = "600 13px system-ui";
      ctx.fillStyle = "#244d3d";
      ctx.strokeStyle = "#f4fbf6";
      ctx.lineWidth = 3;
      const labels = config.reverse ? ["返航起点","原起点"] : ["起点","终点"];
      if (Math.hypot(start[0]-end[0],start[1]-end[1]) > 12) for (const [i,xy] of [start,end].entries()) {
        ctx.strokeText(labels[i],xy[0]+10,xy[1]-5); ctx.fillText(labels[i],xy[0]+10,xy[1]-5);
      }
    }
    if (config.current) {
      const [x,y] = dot(config.current,"#2373a5",7);
      const accuracy = config.current[4];
      if (Number.isFinite(accuracy)) {
        const mpp = 40075017*Math.cos(config.current[0]*radians)/scale;
        ctx.beginPath();
        ctx.arc(x,y,clamp(accuracy/mpp,8,10000),0,2*Math.PI);
        ctx.fillStyle = "#2c7cad20"; ctx.fill();
      }
    }
    pinLayer.classList.toggle("far",zoom<12.5 && points.length>30);
    pinLayer.classList.toggle("show-tags",zoom>=14 || points.length<=2);
    for (const p of points) {
      const [x,y] = px(p.data.lat,p.data.lng);
      const pin = pins.get(p.id);
      pin.hidden = x < -15 || x > w+15 || y < -15 || y > h+15;
      pin.style.left = x + "px";
      pin.style.top = y + "px";
    }
  }

  function redraw() {
    if (!pending) pending = requestAnimationFrame(draw);
  }

  function fitCloud(cloud) {
    let left=1,right=0,top=1,bottom=0;
    for (const [x,y] of cloud) { left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y); }
    center = [(left+right)/2,(top+bottom)/2];
    zoom = clamp(Math.min(Math.log2(Math.max(50,w-90)/(256*Math.max(right-left,1e-10))),Math.log2(Math.max(50,h-90)/(256*Math.max(bottom-top,1e-10)))),1,17.7);
    redraw();
  }

  function fitPark() {fitCloud([mercator(PARK_BOUNDS.south,PARK_BOUNDS.west),mercator(PARK_BOUNDS.north,PARK_BOUNDS.east)]);}
  function fit() {
    const cloud = [...points.map(p => mercator(p.data.lat,p.data.lng))];
    for (const section of segments) for (const p of section) cloud.push(mercator(p[0],p[1]));
    if (config.current) cloud.push(mercator(config.current[0],config.current[1]));
    if (!cloud.length) {fitPark();return;}
    fitCloud(cloud);
  }

  function size() {
    w = container.clientWidth;
    h = container.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1,2);
    canvas.width = w*ratio;
    canvas.height = h*ratio;
    ctx.setTransform(ratio,0,0,ratio,0,0);
  }

  function shift(dx,dy) {
    const scale = 256*2**zoom;
    center = [(center[0]-dx/scale+1)%1,clamp(center[1]-dy/scale,0,1)];
    redraw();
  }

  function zoomBy(amount) { zoom = clamp(zoom+amount,1,19); redraw(); }
  canvas.addEventListener("pointerdown",event => {
    movement = [event.clientX,event.clientY];
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove",event => {
    if (!movement) return;
    shift(event.clientX-movement[0],event.clientY-movement[1]);
    movement = [event.clientX,event.clientY];
  });
  for (const action of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(action,() => movement=null);
  canvas.addEventListener("keydown",event => {
    const key = event.key;
    if (key === "+" || key === "=" || key === "-") zoomBy(key === "-" ? -1 : 1);
    else if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(key)) shift(key === "ArrowLeft" ? 45 : key === "ArrowRight" ? -45 : 0,key === "ArrowUp" ? 45 : key === "ArrowDown" ? -45 : 0);
    else return;
    event.preventDefault();
  });
  container.querySelector("[data-zoom-in]").onclick = () => zoomBy(1);
  container.querySelector("[data-zoom-out]").onclick = () => zoomBy(-1);
  container.querySelector("[data-fit]").onclick = fit;
  container.querySelector("[data-park-fit]").onclick = fitPark;
  const observer = new ResizeObserver(() => { size(); redraw(); });
  size(); fit(); observer.observe(container);

  return {
    destroy() { observer.disconnect(); if (pending) cancelAnimationFrame(pending); },
    focus(point) {
      if (!coordinate(point.data)) return;
      center=mercator(point.data.lat,point.data.lng);
      zoom=Math.max(15,zoom);
      for (const [id,pin] of pins) pin.classList.toggle("active",id===point.id);
      redraw();
    }
  };
}
