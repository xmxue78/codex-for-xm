export const PARK_BOUNDS={west:117.4041667,east:117.9925,south:27.5225,north:28.0480556};
const plan="https://www.forestry.gov.cn/u/cms/www/202404/12180229zi7w.pdf";

export function renderParkReference() {
  return '<section class="card card-pad park-reference"><h2>离线方案地图</h2><p>方案点位示意图随离线调查资料下载；断网时仍可打开。上方离线经纬网可查看计划位点、实采标注与已导入轨迹；此图不提供道路导航，也不代替官方园界或采样许可。</p><details><summary>查看离线方案点位示意图</summary><a href="'+new URL('./planned-map.png',import.meta.url).pathname+'" target="_blank" rel="noopener"><img class="field-offline-map" src="'+new URL('./planned-map.png',import.meta.url).pathname+'" alt="武夷山调查方案点位示意图" loading="lazy"></a></details></section><section class="card card-pad park-reference"><h2>武夷山国家公园官方地图</h2>'+
    '<p>国家林业和草原局《武夷山国家公园总体规划（2023—2030年）》附图，涵盖福建、江西园区。审图号 GS（2022）2430号。</p>'+
    '<div class="actions"><a class="button small" href="'+plan+'#page=53" target="_blank" rel="noopener noreferrer">打开官方位置图</a><a class="button small" href="'+plan+'#page=54" target="_blank" rel="noopener noreferrer">打开官方管控分区图</a></div>'+
    '<details class="pad-top"><summary>展开官方位置示意图</summary><iframe src="'+plan+'#page=53&amp;view=FitH" title="武夷山国家公园官方位置示意图" loading="lazy" referrerpolicy="no-referrer"></iframe></details>'+
    '<p class="fine muted">官方图从原网站加载，需联网；PDF 第 53 页为位置图，第 54 页为分区图。上方互动地图使用 WGS84 样点坐标；“查看全园”仅调整视野，不代表园界或采样许可范围。</p></section>';
}
