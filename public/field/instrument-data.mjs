// Field definitions are optional recording fields, not a claim that every probe measures them.
const p=(id,label,kinds,units,aliases,measurementKind="未核实",note="")=>({id,label,kinds,units,aliases,measurementKind,note});
export const INSTRUMENT_PARAMETERS=[
  p("soil_temperature","土壤温度",["soil"],["℃","℉","K"],["土壤温度","土温","soil temperature"]),
  p("volumetric_moisture","体积含水率",["soil"],["%"],["体积含水率","土壤体积含水率","VWC","volumetric water content"],"未核实","不能将未注明口径的含水量自动当作体积含水率。"),
  p("ph","pH",["soil","water"],["无量纲"],["pH","pH值","土壤pH","水体pH"]),
  p("ec","电导率（温度补偿口径须核对）",["soil","water"],["μS/cm","mS/cm","dS/m"],["EC","电导率","conductivity","compensated EC"],"未核实","记录参考温度与温度系数；不与绝对电导率合并。"),
  p("ec_absolute","绝对电导率",["water"],["μS/cm","mS/cm"],["absolute EC","abs EC","绝对电导率"],"直接测量"),
  p("orp","氧化还原电位 ORP",["soil","water"],["mV"],["ORP","氧化还原电位","redox"]),
  p("salinity","盐度",["soil","water"],["PSU","ppt","g/L","%"],["salinity","盐度"],"未核实","保留设备实际单位，不把 PSU、ppt 或质量浓度自动互换。"),
  p("potassium_ion","钾离子 K+",["soil"],["mg/L","mmol/L","ppm","mV"],["K+","K⁺","potassium ion","钾离子"],"未核实","离子读数不是全钾；提取液浓度不能直接换算土壤 mg/kg。"),
  p("sodium_ion","钠离子 Na+",["soil"],["mg/L","mmol/L","ppm","mV"],["Na+","Na⁺","sodium ion","钠离子"]),
  p("calcium_ion","钙离子 Ca2+",["soil"],["mg/L","mmol/L","ppm","mV"],["Ca2+","Ca²⁺","calcium ion","钙离子"]),
  p("nitrate","硝酸根 NO3−",["soil","water"],["mg/L","mmol/L","ppm","mV"],["NO3-","NO₃⁻","nitrate","硝酸根"],"未核实","与以 N 计的硝态氮分开；不自动按分子量换算。"),
  p("nitrate_nitrogen","硝态氮 NO3-N",["soil","water"],["mg/L","mg/kg","ppm"],["NO3-N","NO₃-N","nitrate nitrogen","硝态氮","硝酸盐氮"]),
  p("gravimetric_moisture","质量含水率",["soil"],["%"],["质量含水率","重量含水率","gravimetric moisture"],"未核实"),
  p("soil_bulk_density","土壤容重",["soil"],["g/cm³","g/cm3","Mg/m³"],["土壤容重","容重","bulk density"],"未核实"),
  p("soil_organic_matter","土壤有机质",["soil"],["g/kg","mg/kg","%"],["土壤有机质","有机质","organic matter","SOM"],"未核实"),
  p("soil_organic_carbon","土壤有机碳",["soil"],["g/kg","mg/kg","%"],["土壤有机碳","有机碳","soil organic carbon","SOC"],"未核实"),
  p("soil_total_nitrogen","土壤全氮",["soil"],["g/kg","mg/kg","%"],["土壤全氮","全氮","total nitrogen"],"未核实"),
  p("soil_total_phosphorus","土壤全磷",["soil"],["g/kg","mg/kg","%"],["土壤全磷","全磷","total phosphorus"],"未核实"),
  p("soil_total_potassium","土壤全钾",["soil"],["g/kg","mg/kg","%"],["土壤全钾","全钾","total potassium"],"未核实"),
  p("soil_available_phosphorus","土壤有效磷",["soil"],["mg/kg","g/kg"],["土壤有效磷","有效磷","available phosphorus"],"未核实"),
  p("soil_available_potassium","土壤速效钾",["soil"],["mg/kg","g/kg"],["土壤速效钾","速效钾","available potassium"],"未核实"),
  p("soil_color","土壤颜色（标准色卡记录）",["soil"],["文字"],["soil color","土壤颜色","土色"],"人工记录"),
  p("sampling_depth","实际采样深度",["soil"],["cm"],["sampling depth","采样深度"],"人工记录"),
  p("water_temperature","水温",["water"],["℃","℉","K"],["水温","water temperature","temperature","temp"],"直接测量"),
  p("ph_mv","pH 电极电位",["water"],["mV"],["mV pH","pH mV","pH电极电位"],"直接测量","pH 电极电位不同于 ORP。"),
  p("do_saturation","溶解氧饱和度",["water"],["%"],["DO%","DO %","DO saturation","溶解氧饱和度"],"直接测量"),
  p("do_concentration","溶解氧浓度",["water"],["mg/L","ppm"],["DO concentration","溶解氧浓度"],"仪器计算","HI98594 由饱和度、气压及温度计算并作盐度补偿，见手册 §7.2。"),
  p("turbidity","浊度",["water"],["FNU"],["turbidity","浊度"],"直接测量","HI98594 使用 FNU；不能将 NTU 静默改写为 FNU。"),
  p("tds","总溶解固体 TDS",["water"],["mg/L","g/L","ppm","ppt"],["TDS","total dissolved solids","总溶解固体"],"仪器计算","HI98594 手册 §7.3：TDS = 系数 × EC25；系数留原记录。"),
  p("resistivity","电阻率",["water"],["Ω·cm","kΩ·cm","MΩ·cm"],["resistivity","电阻率"],"仪器计算"),
  p("barometric_pressure","气压",["water"],["psi","mmHg","inHg","mbar","atm","kPa"],["barometric pressure","pressure","气压","大气压力"],"直接测量"),
  p("seawater_sigma","海水密度异常 σ",["water"],["σt","σ0","σ15"],["seawater sigma","海水密度异常"],"仪器计算"),
  p("other","其他原始项目（语义待核实）",["soil","water"],[],[],"未核实","只有原始名称和单位，不作为已确认的标准环境因子。")
];
export const instrumentParameter=id=>INSTRUMENT_PARAMETERS.find(item=>item.id===id);
export const INSTRUMENT_SOURCES=[
  {title:"HI98594 官方操作手册",url:"https://www.documentation.hannainst.com/manuals/preview/6967",publisher:"Hanna Instruments",locator:"§3、§7.2–7.3、§11、§12.3、§14.5",checkedAt:"2026-11-28",note:"CSV 导出、Hanna Lab 蓝牙流程、GLP 及参数计算口径已核对；未取得真实设备导出文件。"},
  {title:"HI98594 官方产品页",url:"https://hannainst.com/portable-multiparameter-ph-ec-turbidity-opdo-meter-with-bluetooth.html",publisher:"Hanna Instruments",checkedAt:"2026-11-28",note:"7 个测量参数与 7 个计算参数；Hanna Lab 分享 CSV/PDF；支持 USB-C 导出。"},
  {title:"Hanna Lab 开发者应用说明",url:"https://apps.apple.com/us/app/hanna-lab/id913755813",publisher:"Hanna Instruments",checkedAt:"2026-11-28",note:"iOS 15 或更高、Bluetooth 4.0 或更高；实际安装兼容性按 App Store 与手机确认。"}
];
export const INSTRUMENT_CAPABILITY_NOTE="HI98594：仪器 → Hanna Lab 官方 App（蓝牙）→ CSV → 本网站导入。网站未实现直接连接仪器蓝牙。SOIL-PluS 的确切型号、探头及专有导出格式尚未核实，当前提供通用文件映射和手工原始读数登记。照片 OCR / 云端 AI 未接入。";
