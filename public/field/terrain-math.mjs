const terrainFinite=value=>typeof value==="number"&&Number.isFinite(value);
export const terrainBearing=value=>(value%360+360)%360;
export function terrainDirection(degrees){return ["北","东北","东","东南","南","西南","西","西北"][Math.floor((terrainBearing(degrees)+22.5)/45)%8];}
export function terrainGravitySlope(gravity){
  if(!gravity||![gravity.x,gravity.y,gravity.z].every(terrainFinite))return null;
  const strength=Math.hypot(gravity.x,gravity.y,gravity.z);if(strength<7.5||strength>11.8)return null;
  return Math.atan2(Math.hypot(gravity.x,gravity.y),Math.abs(gravity.z))*180/Math.PI;
}
export function terrainOrientationSlope(event){
  if(!terrainFinite(event?.beta)||!terrainFinite(event?.gamma))return null;
  const normal=Math.cos(event.beta*Math.PI/180)*Math.cos(event.gamma*Math.PI/180);
  return Math.acos(Math.min(1,Math.abs(normal)))*180/Math.PI;
}
export function terrainCompass(event,screenAngle=0){
  if(terrainBearing(screenAngle)!==0)return {error:"测坡向时请转为竖屏正向，屏幕上边朝下坡。"};
  const tilt=terrainOrientationSlope(event);if(tilt===null||tilt>15||Math.abs(event.beta)>15||Math.abs(event.gamma)>15)return {error:"测坡向时请屏幕朝上水平持机；测坡度的倾斜姿势不能直接用于坡向。"};
  if(terrainFinite(event.webkitCompassHeading)&&event.webkitCompassHeading>=0&&event.webkitCompassHeading<=360){
    const accuracy=terrainFinite(event.webkitCompassAccuracy)?event.webkitCompassAccuracy:null;
    if(accuracy!==null&&(accuracy<0||accuracy>25))return {error:"罗盘未校准或设备报告误差较大，请远离磁性物体后重试。"};
    return {value:terrainBearing(event.webkitCompassHeading),method:"手机罗盘",reference:"设备北向（未核定）",accuracy};
  }
  if((event.absolute===true||event.type==="deviceorientationabsolute")&&terrainFinite(event.alpha))return {value:terrainBearing(360-event.alpha),method:"浏览器绝对方向",reference:"设备北向（未核定）",accuracy:null};
  return {error:"尚无绝对罗盘读数；相对旋转角不能作为坡向。"};
}
export function terrainSummary(samples,{circular=false,now=Date.now()}={}){
  const values=samples.filter(sample=>now-sample.at<=2000&&sample.at<=now),last=values.at(-1);
  if(!last)return {value:null,ready:false,reason:"等待读数"};
  const mean=circular?terrainBearing(Math.atan2(values.reduce((n,s)=>n+Math.sin(s.value*Math.PI/180),0),values.reduce((n,s)=>n+Math.cos(s.value*Math.PI/180),0))*180/Math.PI):[...values].sort((a,b)=>a.value-b.value)[Math.floor(values.length/2)].value;
  const spread=Math.max(...values.map(sample=>circular?Math.abs((sample.value-mean+540)%360-180):Math.abs(sample.value-mean))),fresh=now-last.at<=1200,ready=fresh&&values.length>=8&&last.at-values[0].at>=700&&spread<=(circular?8:1.5);
  return {value:Math.round(mean*10)/10%360,spread:Math.round(spread*10)/10,count:values.length,ready,reason:!fresh?"读数已过期，请重新测量":ready?"读数已稳定":"保持静止，等待读数稳定",method:last.method,reference:last.reference,accuracy:last.accuracy};
}
export function terrainMotionIsMoving(event){
  const motion=event.acceleration,rotation=event.rotationRate;
  return !!(motion&&[motion.x,motion.y,motion.z].every(terrainFinite)&&Math.hypot(motion.x,motion.y,motion.z)>1.2||rotation&&[rotation.alpha,rotation.beta,rotation.gamma].every(terrainFinite)&&Math.hypot(rotation.alpha,rotation.beta,rotation.gamma)>8);
}
