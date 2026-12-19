import { esc,options,btn } from "./ui.mjs";
import { isSoilSample,SOIL_COLOR_OPTIONS } from "./soil-color-schema.mjs";

export const SOIL_COLOR_PDF=new URL("./references/munsell-soil-color.pdf",import.meta.url).pathname;
export function soilColorReferenceLinks(){return '<a href="'+esc(SOIL_COLOR_PDF)+'" target="_blank" rel="noopener">查看孟塞尔色度参照PDF（13页）</a> · <a href="'+esc(SOIL_COLOR_PDF)+'" download="孟塞尔土壤色度参照.pdf">下载PDF</a>';}
export function soilColorEstimateNote(color={}){
  const rgb=/^#[0-9a-f]{6}$/i.test(color.soilColorRGB||"")?'<i class="soil-color-swatch" style="background:'+color.soilColorRGB+'" aria-label="照片取色"></i>':"";
  return (color.soilColorEstimatedCode?'<p class="fine">'+rgb+'照片估测：'+esc(color.soilColorEstimatedCode)+(Number.isFinite(color.soilColorDeltaE)?' · 色差ΔE00 '+esc(color.soilColorDeltaE):'')+'。'+(color.soilMunsellCode&&color.soilMunsellCode!==color.soilColorEstimatedCode?'保留当前人工记录。':'请核对后确认。')+'</p>':"")+(color.estimateError?'<p class="callout warn">原图已保留；'+esc(color.estimateError)+'</p>':"");
}
export function renderQuickSoilColor(slot,sample,draft){
  if(!isSoilSample(slot))return "";
  const id=slot.id,color=sample?{...sample.data,estimateError:draft.soilColors?.[id]?.estimateError}:{...draft.soilColors?.[id]},label='重复'+slot.data.replicate+' · '+slot.data.sampleType+' ';
  const fields=sample?'<p><b>'+esc(color.soilMunsellCode||"色度未记录")+'</b> · '+esc(color.soilColorStatus||"待核对")+'</p>':
    '<label class="field"><span>孟塞尔土壤色度</span><input type="text" maxlength="40" data-quick-soil="soilMunsellCode" data-soil-slot="'+id+'" aria-label="'+esc(label)+'孟塞尔土壤色度" value="'+esc(color.soilMunsellCode||"")+'" placeholder="如10YR 4/3"></label>'+
    '<div class="soil-color-grid"><label class="field"><span>比色时土壤状态</span><select data-quick-soil="soilColorCondition" data-soil-slot="'+id+'" aria-label="'+esc(label)+'比色时土壤状态">'+options(SOIL_COLOR_OPTIONS.soilColorCondition,color.soilColorCondition||"待核实")+'</select></label><label class="field"><span>色度记录方式</span><select data-quick-soil="soilColorStatus" data-soil-slot="'+id+'" aria-label="'+esc(label)+'色度记录方式">'+options(SOIL_COLOR_OPTIONS.soilColorStatus.filter(value=>value!=="照片估测"||color.soilColorEstimatedCode),color.soilColorStatus||"待核实")+'</select></label></div>';
  return '<div class="soil-color-panel"><h4>孟塞尔土壤色度</h4>'+fields+'<p class="fine muted">使用上方“添加此份照片并估测土色”，在采样照片区核对保存后自动估测。</p>'+soilColorEstimateNote(color)+(!sample&&color.soilColorEstimatedCode&&color.soilMunsellCode!==color.soilColorEstimatedCode?btn("采用照片估测","quick-soil-use-estimate",{style:"small",attrs:{"data-id":id}}):"")+'<p class="fine muted">让土壤填满画面中央，避开标签、手和反光。按照片中央50%近似比对PDF扫描色块，未做色彩校准；结果可修改，不自动标为色卡实测。</p><p class="fine">'+soilColorReferenceLinks()+'</p></div>';
}
export function soilColorEditorHelp(data){return '<div class="field full"><label class="field"><span>土壤照片（上传后自动估测孟塞尔色度）</span><input type="file" data-files data-soil-color-photo accept="image/*" capture="environment"></label><div id="editor-soil-color-note" aria-live="polite">'+soilColorEstimateNote(data)+'</div><p class="fine muted">把土壤放在画面中央，避免标签和反光；照片估测受光照影响，请核对。已有人工记录会保留。土壤干湿状态请按现场填写。</p><p class="fine">'+soilColorReferenceLinks()+'</p></div>';}
