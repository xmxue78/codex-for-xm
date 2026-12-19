
import { btn, badge, esc, options, table, valuesList, today, download } from "./ui.mjs";
import { fileDraft } from "./storage.mjs";
import { TRAINING_SAMPLE_TYPES, TRAINING_OPTIONS, validateTrainingData, trainingProgress } from "./training-schema.mjs";
import { currentProjectParameter } from "./project-parameters-schema.mjs";

export const TRAINING_LIBRARY = {
  "schemaVersion": 1,
  "version": "training-draft-2026-11-28",
  "createdAt": "2026-11-28",
  "status": "draft",
  "notice": "九类采样教学草案，尚未获项目专家批准；正式采样须采用核准SOP和项目参数。自报阅读/观看及知识练习不等于现场考核或专家认可。",
  "sources": [
    {
      "id": "jove-soil",
      "title": "Isolation and Analysis of Microbial Communities in Soil, Rhizosphere, and Roots in Perennial Grass Experiments",
      "institution": "University of Nebraska–Lincoln / USDA-ARS；JoVE",
      "url": "https://www.jove.com/v/57932/isolation-analysis-microbial-communities-soil-rhizosphere-roots",
      "doi": "10.3791/57932",
      "verification": "原页面索引与作者机构论文PDF已核对；直接页面有机器人验证，未绕过",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "neon-soil",
      "title": "TOS Protocol and Procedure: Soil Biogeochemical and Microbial Sampling, NEON.DOC.014048 Rev H",
      "institution": "NSF NEON",
      "url": "https://data.neonscience.org/documents/10179/2139401/NEON.DOC.014048vH/bf58c109-6aad-4b40-b73a-bf862f7bfd1c",
      "doi": null,
      "verification": "官方2017 Rev H历史协议；不声称为当前最新版",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "wood-2022",
      "title": "Characterization of Microbial Diversity in Decayed Wood from a Spanish Forest: An Environmental Source of Industrially Relevant Microorganisms",
      "institution": "研究作者；Microorganisms",
      "url": "https://www.mdpi.com/2076-2607/10/6/1249",
      "doi": "10.3390/microorganisms10061249",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "leaf-sterility",
      "title": "Simple methods to remove microbes from leaf surfaces",
      "institution": "研究作者；Journal of Basic Microbiology",
      "url": "https://onlinelibrary.wiley.com/doi/10.1002/jobm.202000035",
      "doi": "10.1002/jobm.202000035",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "leaf-dna",
      "title": "Optimization of the Method for Isolating Bacterial DNA from the Aboveground Part of Lettuce",
      "institution": "研究作者；International Journal of Molecular Sciences",
      "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC11313394/",
      "doi": "10.3390/ijms25158513",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "rock-epa",
      "title": "Rapid Bioassessment Protocols, Chapter 6: Periphyton Protocols",
      "institution": "US EPA",
      "url": "https://archive.epa.gov/water/archive/web/html/ch06main.html",
      "doi": null,
      "verification": "EPA存档规范；针对水下附石群落，陆生岩面需项目验证",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "mushroom-parts",
      "title": "Bacterial community dynamics across developmental stages of fungal fruiting bodies",
      "institution": "Gohar D, Pent M, Põldmaa K, Bahram M；FEMS Microbiology Ecology",
      "url": "https://academic.oup.com/femsec/article/96/10/fiaa175/5894922",
      "doi": "10.1093/femsec/fiaa175",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "laccaria-parts",
      "title": "Endophytic Bacterial Community, Core Taxa, and Functional Variations Within the Fruiting Bodies of Laccaria",
      "institution": "研究作者；Microorganisms",
      "url": "https://www.mdpi.com/2076-2607/12/11/2296",
      "doi": "10.3390/microorganisms12112296",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "mycosphere",
      "title": "Selection of bacterial populations in the mycosphere of Laccaria proxima: is type III secretion involved?",
      "institution": "研究作者；The ISME Journal",
      "url": "https://academic.oup.com/ismej/article/2/8/887/7589984",
      "doi": "10.1038/ismej.2008.41",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "water-usgs",
      "title": "Environmental DNA sampling protocol—filtering water to capture DNA from aquatic organisms",
      "institution": "US Geological Survey",
      "url": "https://www.usgs.gov/publications/environmental-dna-sampling-protocol-filtering-water-capture-dna-aquatic-organisms",
      "doi": "10.3133/tm2A13",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "caledna",
      "title": "NPS eDNA Sampling Protocols",
      "institution": "University of California CALeDNA",
      "url": "https://ucedna.com/edna-sampling",
      "doi": null,
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "leaf-tree-m",
      "title": "From Field to Lab – The Journey of Tree-M Oak Leaf Bacteria",
      "institution": "Philipps-Universität Marburg / Tree-M",
      "url": "https://www.uni-marburg.de/en/fb17/tree-m/highlights/2025/from-field-to-lab-the-journey-of-treem-oak-leaf-bacteria",
      "doi": null,
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "water-dfo",
      "title": "DFO eDNA field sampling guide",
      "institution": "Fisheries and Oceans Canada",
      "url": "https://www.dfo-mpo.gc.ca/videos/edna-sampling-guide-tutoriel-echantillons-adne-eng.html",
      "doi": null,
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "water-usfs",
      "title": "A protocol for collecting environmental DNA samples from streams",
      "institution": "USDA Forest Service / Aldo Leopold Wilderness Research Institute / National Genomics Center",
      "url": "https://research.fs.usda.gov/rmrs/products/multimedia/videos/protocol-collecting-environmental-dna-samples-streams",
      "doi": null,
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    },
    {
      "id": "edna-society",
      "title": "Environmental DNA Sampling and Experiment Manual: supplemental videos",
      "institution": "The eDNA Society / 北海道大学荒木研究室",
      "url": "https://ednasociety.org/en/manuals/",
      "doi": "10.1002/edn3.121",
      "verification": "已核对公开原始页面或原文方法段落",
      "checkedAt": "2026-11-28",
      "scope": "方法参照；文献参数不自动成为本项目参数"
    }
  ],
  "videos": [
    {
      "id": "jove-57932",
      "title": "Isolation and Analysis of Microbial Communities in Soil, Rhizosphere, and Roots in Perennial Grass Experiments",
      "institution": "University of Nebraska–Lincoln / USDA-ARS；JoVE",
      "url": "https://www.jove.com/v/57932/isolation-analysis-microbial-communities-soil-rhizosphere-roots",
      "sourceId": "jove-soil",
      "language": "English",
      "durationSeconds": 631,
      "timestamps": [
        {
          "seconds": 36,
          "label": "挖取、松土去除、背景土"
        },
        {
          "seconds": 106,
          "label": "根与根际采集"
        },
        {
          "seconds": 164,
          "label": "根表处理，仅对应内生分区"
        },
        {
          "seconds": 234,
          "label": "根际样处理"
        },
        {
          "seconds": 302,
          "label": "DNA提取与土壤分析准备"
        }
      ],
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：先看挖根及背景土，再看根际分离；根表处理针对根内分区，不能用于原始根际群落。禾草方法用于森林植物前需验证。",
      "access": "JoVE直接页面本次触发机器人验证；公开索引可读，视频可能需机构订阅，播放待实测。",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可"
    },
    {
      "id": "caledna-soil",
      "title": "CALeDNA soil or sediment sampling",
      "institution": "University of California CALeDNA",
      "url": "https://ucedna.com/edna-sampling",
      "sourceId": "caledna",
      "language": "English",
      "durationSeconds": null,
      "timestamps": null,
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：土壤/沉积物采集和元数据登记；不是根际分离教学。",
      "access": "机构页列出Vimeo视频；播放器抓取失败，播放及时长待实测。",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可",
      "playerPage": "https://player.vimeo.com/video/911932055"
    },
    {
      "id": "tree-m-leaf",
      "title": "From Field to Lab – The Journey of Tree-M Oak Leaf Bacteria",
      "institution": "Philipps-Universität Marburg / Tree-M；影片Ramona Zülch",
      "url": "https://www.uni-marburg.de/en/fb17/tree-m/highlights/2025/from-field-to-lab-the-journey-of-treem-oak-leaf-bacteria",
      "sourceId": "leaf-tree-m",
      "language": "待播放核实",
      "durationSeconds": null,
      "timestamps": null,
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：橡树叶片野外采集到细菌分离库的研究流程导览；不能替代完整定量SOP。",
      "access": "大学页提供YouTube影片及显示同意操作；播放、语言、时长待实测。",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可"
    },
    {
      "id": "usfs-stream",
      "title": "A protocol for collecting environmental DNA samples from streams",
      "institution": "USDA Forest Service / Aldo Leopold Wilderness Research Institute / National Genomics Center",
      "url": "https://research.fs.usda.gov/rmrs/products/multimedia/videos/protocol-collecting-environmental-dna-samples-streams",
      "sourceId": "water-usfs",
      "language": "English",
      "durationSeconds": null,
      "timestamps": null,
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：溪流水样过滤及防污染；设备、保存法须与本项目检测目标匹配。",
      "access": "外部平台需联网；大陆可达性、登录或付费要求待本地实测",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可",
      "originalPlayerUrl": "https://www.youtube.com/watch?v=o4VCtjIBI0Q"
    },
    {
      "id": "dfo-water",
      "title": "DFO eDNA field sampling guide",
      "institution": "Fisheries and Oceans Canada",
      "url": "https://www.dfo-mpo.gc.ca/videos/edna-sampling-guide-tutoriel-echantillons-adne-eng.html",
      "sourceId": "water-dfo",
      "language": "English",
      "durationSeconds": null,
      "timestamps": null,
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：背包取水器、清洁区/污染区、空白与重复滤样；连续过滤不自动证明空间独立。",
      "access": "官方页及完整文字稿可读；播放器、时长和大陆可达性待实测。",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可"
    },
    {
      "id": "edna-syringe",
      "title": "ろ過・シリンジ（北大農・荒木研）／注射器过滤",
      "institution": "The eDNA Society / 北海道大学荒木研究室",
      "url": "https://vimeo.com/449986928",
      "sourceId": "edna-society",
      "language": "日本語",
      "durationSeconds": null,
      "timestamps": null,
      "verification": "页面元数据已核对，播放待实测",
      "checkedAt": "2026-11-28",
      "summary": "中文导读：注射器过滤连接操作参照；滤材、体积及保存条件不直接照搬。",
      "access": "外部平台需联网；大陆可达性、登录或付费要求待本地实测",
      "embedding": "未核实内嵌许可及可用性，提供原始入口",
      "offlineCacheAllowed": false,
      "license": "未获得离线复制许可",
      "durationLabel": "发布方标注约3分钟；精确时长待实测"
    }
  ],
  "sops": [
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-RS",
      "sampleType": "RS",
      "name": "根际土采集",
      "purpose": "比较根系紧密影响土壤的微生物群落。",
      "definition": "去除松散土后仍紧贴目标根系的候选土壤；根表、根内另分区。",
      "scope": "森林宿主及根系归属需现场确认。",
      "tools": [
        "无菌挖取工具、镊子",
        "预标签容器",
        "宿主照片工具"
      ],
      "steps": [
        "记录宿主、根系来源及原位，防止邻株根系混入。",
        "轻取根土系统，先分开松散背景土，不把所有土重新混回。",
        "按项目确认方法取紧密附着土；根表洗脱与根内另编号。",
        "不同来源分别分装，记录实际采量及方法。"
      ],
      "replicateUnit": "3个独立植物或有来源说明的根土单元；同株三条根不自动等于独立重复。",
      "dnaNotes": [
        "记录洗脱、缓冲液及分区；宿主DNA与提取抑制需质控。"
      ],
      "pitfalls": [
        "混同背景土、根表和根内",
        "同一根团3管冒充生物学重复"
      ],
      "referenceIds": [
        "jove-soil"
      ],
      "videoIds": [
        "jove-57932"
      ],
      "quiz": {
        "question": "同一根团分成3管，是3个独立生物学重复吗？",
        "choices": [
          "是，标签不同即可",
          "否，是同一来源的技术分装"
        ],
        "answer": 1,
        "explanation": "独立性由来源决定。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-BS",
      "sampleType": "BS",
      "name": "非根际土采集",
      "purpose": "提供与根际/菌际可比较的背景土及环境因子。",
      "definition": "按项目规定尽量避开明确根际或菌丝影响的背景土；边界待确认。",
      "scope": "同位点同批次背景土，土层及微环境需可比。",
      "tools": [
        "清洁采土器",
        "微生物样容器",
        "独立理化样容器、尺度尺"
      ],
      "steps": [
        "拍照记录覆盖物、土层及候选背景位置。",
        "按确认深度分层采集，遇明显根团或真菌基部另记。",
        "微生物、RNA和理化检测分别标识及处理。",
        "获准混样时记录子样构成，不同重复不得混合。"
      ],
      "replicateUnit": "3个独立位置或设计空间单元；一份混合土的3次提取为技术重复。",
      "dnaNotes": [
        "保留土层、混样构成与提取批次；腐殖质抑制需验证质控。"
      ],
      "pitfalls": [
        "原样微生物/RNA材料先风干",
        "不记深度或将同一混合样计作3次采集"
      ],
      "referenceIds": [
        "neon-soil",
        "jove-soil"
      ],
      "videoIds": [
        "jove-57932",
        "caledna-soil"
      ],
      "quiz": {
        "question": "同一土样需微生物和理化检测，应怎样处理？",
        "choices": [
          "统一风干后再分",
          "按目标分别分样、标识及保存"
        ],
        "answer": 1,
        "explanation": "各目标的前处理及保存要求分别确认。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-DW",
      "sampleType": "DW",
      "name": "腐木采集",
      "purpose": "比较木材来源和腐朽状态相关群落。",
      "definition": "树皮、形成层、内部木质与表面附生层须明确分区。",
      "scope": "自然腐木，依授权取样。",
      "tools": [
        "无菌刀镊或经验证钻具",
        "来源与腐朽等级表",
        "分区容器"
      ],
      "steps": [
        "拍整体及位置，记树种鉴定程度、径级、腐朽及接地状态。",
        "先明确表面/内部目标，分区更换或处理工具。",
        "按核准切取/钻取方式取样，保留来源木段标识。",
        "如获准同木段混样，记录组成；不同重复不混。"
      ],
      "replicateUnit": "3个独立来源腐木单元；同木段3碎片通常不是3个独立木段。",
      "dnaNotes": [
        "研磨、木质抑制物与裂解会影响回收，保留研磨/提取及空白记录。"
      ],
      "pitfalls": [
        "忽略树皮/内部差异",
        "木段间工具未处理",
        "培养菌株等同完整群落"
      ],
      "referenceIds": [
        "wood-2022"
      ],
      "videoIds": [],
      "quiz": {
        "question": "树皮与内部木质能否不说明分区直接混合？",
        "choices": [
          "不能，需明确分区/混样规则",
          "可以，都是腐木"
        ],
        "answer": 0,
        "explanation": "来源分区决定比较对象。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-LF",
      "sampleType": "LF",
      "name": "叶片采集",
      "purpose": "区分叶表/叶内群落，保留宿主叶位。",
      "definition": "叶表材料与经验证前处理的叶内样分开；原叶不直接称纯内生样。",
      "scope": "宿主、健康/病斑状态分别记录。",
      "tools": [
        "无菌剪镊、容器",
        "宿主与叶位表",
        "叶面积记录工具"
      ],
      "steps": [
        "记宿主、叶龄叶位、病斑及上下表面目标。",
        "清洁采叶，避免接触容器内壁，按来源分装。",
        "叶表保留目标表面；叶内按验证流程单独处理并留检验记录。",
        "记叶数、面积/质量、混样及采后时间。"
      ],
      "replicateUnit": "3株独立宿主或设计单元；同株不同叶片为株内子样。",
      "dnaNotes": [
        "表面处理效果及组织损伤需验证；不能仅凭末次冲洗阴性断言完全无菌。评估宿主DNA。"
      ],
      "pitfalls": [
        "采后清洗却仍称原始叶表样",
        "无来源混宿主",
        "消毒后即断言纯内生群落"
      ],
      "referenceIds": [
        "leaf-sterility",
        "leaf-dna"
      ],
      "videoIds": [
        "tree-m-leaf"
      ],
      "quiz": {
        "question": "研究叶表群落前先消毒叶片可能怎样？",
        "choices": [
          "完整保留原始叶表群落",
          "去除/改变目标群落"
        ],
        "answer": 1,
        "explanation": "叶表与叶内目标不能混用前处理。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-RK",
      "sampleType": "RK",
      "name": "岩石表面采集",
      "purpose": "在可追溯面积上采集附石群落。",
      "definition": "岩面附生层与岩内材料分开。",
      "scope": "陆生/水下岩面区分；EPA水下附石规范不能直接当陆生标准。",
      "tools": [
        "面积模板、尺度尺",
        "无菌拭子或刮具",
        "无菌容器"
      ],
      "steps": [
        "拍岩面尺度，记岩性鉴定程度、朝向、湿润/浸水及地衣覆盖。",
        "按确认面积布模板，注明拭取或刮取。",
        "逐样独立工具覆盖区域，记面积及岩屑带入。",
        "配套现场/工具空白，不同面积不能视同等强度。"
      ],
      "replicateUnit": "3个设计独立岩面/空间单元；同一区重复擦拭是技术子样。",
      "dnaNotes": [
        "低生物量重视空白；区分表面、裂隙与岩屑。"
      ],
      "pitfalls": [
        "无面积记录",
        "深刮与拭子无说明合并",
        "照搬藻类固定液保存DNA/RNA"
      ],
      "referenceIds": [
        "rock-epa"
      ],
      "videoIds": [],
      "quiz": {
        "question": "同时间擦拭不同面积，是相同采样强度吗？",
        "choices": [
          "不是，需记面积和方法",
          "是，时间相同即可"
        ],
        "answer": 0,
        "explanation": "实际面积、材料和方法均需追溯。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-CAP",
      "sampleType": "CAP",
      "name": "大型真菌菌盖采集",
      "purpose": "在同一子实体下配对菌盖、菌柄、菌际样。",
      "definition": "菌盖表面、产孢面与内部组织分区。",
      "scope": "有菌盖对象；特殊形态登记不适用原因。",
      "tools": [
        "拍照与尺度工具",
        "无菌刀镊",
        "CAP/STI/MYC分别容器"
      ],
      "steps": [
        "切取前拍整体、上下表面、基部生境，绑定子实体号与位置。",
        "记表面/内部目标及取样区域、表面处理。",
        "清洁工具分区切取，避免土、产孢面与手套污染非目标区。",
        "与同子实体STI/MYC成套，不同子实体不混。"
      ],
      "replicateUnit": "同物种、位点及批次3个相对独立子实体；各自关联CAP/STI/MYC，不等于已证明基因型独立。",
      "dnaNotes": [
        "记录组织分区及前处理，关注宿主DNA比例；引用论文混部位方法不直接替代本项目分部位设计。"
      ],
      "pitfalls": [
        "未拍完整形态即切取",
        "菌盖/菌柄计作两个子实体"
      ],
      "referenceIds": [
        "mushroom-parts",
        "laccaria-parts"
      ],
      "videoIds": [],
      "quiz": {
        "question": "同一子实体菌盖和菌柄属于几个独立子实体？",
        "choices": [
          "两个",
          "一个，应保留配对"
        ],
        "answer": 1,
        "explanation": "部位样不增加子实体数。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-STI",
      "sampleType": "STI",
      "name": "大型真菌菌柄采集",
      "purpose": "保存菌柄部位差异与同源配对。",
      "definition": "表面/内部、中段/基部明确；沾土基部不称清洁内部。",
      "scope": "有菌柄对象；缺失材料登记不适用。",
      "tools": [
        "无菌切取工具",
        "菌柄容器",
        "子实体/配对标签"
      ],
      "steps": [
        "核对子实体号，拍完整菌柄及基部。",
        "记表面/内部与具体位置，区分土壤材料。",
        "按核准流程无菌切取，沾土部位与内部勿连续混用工具。",
        "核对同套CAP/MYC，缺失保留原因，不借其他来源补齐。"
      ],
      "replicateUnit": "对应3个来源子实体分别取目标菌柄分区，保留一一关联。",
      "dnaNotes": [
        "记录宿主DNA、外表污染、组织位置与表面处理验证。"
      ],
      "pitfalls": [
        "未记菌柄部位",
        "借另一子实体材料补齐配对"
      ],
      "referenceIds": [
        "mushroom-parts",
        "laccaria-parts"
      ],
      "videoIds": [],
      "quiz": {
        "question": "子实体无菌柄时应如何记录？",
        "choices": [
          "借别的菌柄补齐",
          "标不适用及原因，交技术审核"
        ],
        "answer": 1,
        "explanation": "保留真实缺失，不能制造同源配对。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null,
        "mycosphereDefinition": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-MYC",
      "sampleType": "MYC",
      "name": "大型真菌菌际土采集",
      "purpose": "记录真菌基部/菌丝直接关联土壤与背景对照。",
      "definition": "操作定义待确认；紧贴基部、菌索或可见菌丝影响的候选土须留证据，附近土不自动是菌际。",
      "scope": "土生真菌；无适宜菌际土记录不适用。",
      "tools": [
        "清洁挖取/刮具",
        "无菌容器",
        "基部照片与尺度工具"
      ],
      "steps": [
        "拍原位基部、菌索/菌丝与周围土壤，绑定子实体。",
        "按确认定义识别目标，记去除无关松土的操作。",
        "记实际离体距离、深度及菌丝证据；边界不明标待技术确认。",
        "关联同套CAP/STI，背景土另号并记选择依据。"
      ],
      "replicateUnit": "3个对应子实体来源单元；同一菌丝团3份土不自动独立。",
      "dnaNotes": [
        "记录腐殖质抑制与宿主菌丝；DNA结果不能反证任意附近土为菌际土。"
      ],
      "pitfalls": [
        "附近土直接命名菌际",
        "文献距离/深度自动当项目标准",
        "无土仍虚构MYC"
      ],
      "referenceIds": [
        "mycosphere"
      ],
      "videoIds": [],
      "quiz": {
        "question": "附近土无真菌关联记录，能直接认定已确认菌际土吗？",
        "choices": [
          "不能，需核对操作定义",
          "可以，附近就是菌际"
        ],
        "answer": 0,
        "explanation": "菌际定义有可追溯边界。"
      }
    },
    {
      "version": "DRAFT-2026-11-28",
      "status": "draft",
      "review": {
        "status": "待项目专家审核",
        "reviewedBy": null,
        "reviewDate": null,
        "approvalEvidence": null
      },
      "projectParameters": {
        "samplingAmount": null,
        "samplingDepth": null,
        "samplingDistance": null,
        "samplingArea": null,
        "preservative": null,
        "temperature": null,
        "transport": null,
        "containers": null,
        "blankControls": null,
        "pretreatment": null
      },
      "preparation": [
        "核对入山/采样授权、位点、批次、人员与样品编号。",
        "与实验室确认检测目的及已发布项目参数；未确定的量、深度、距离和保存条件保持待确认。",
        "准备清洁区、污染器材回收区及预标签，逐样更换接触耗材或按经验证方法处理。"
      ],
      "replicates": {
        "count": 3,
        "rule": "每组3个相对独立生物学来源单元；同一材料分3管是技术分装。独立性须记录来源，不由编号证明。"
      },
      "contamination": [
        "手套、工具及容器接触面保持清洁；换样时更换耗材或采用项目验证的处理法。",
        "记录采集顺序、工具处理、暴露及污染嫌疑，异常不得删除掩盖。"
      ],
      "blankControls": "空白类别、频率、介质和判定标准待项目确认；现场/工具/提取空白独立编号，不充作生物学重复。",
      "labeling": "扫描永久标签，核对全局样品号、业务代码、位点、批次、重复、来源对象、时间、人员及SOP版本。",
      "preservation": {
        "preservative": null,
        "temperature": null,
        "transport": null,
        "note": "按核准方案执行并记录实际条件及交接；DNA、RNA与培养目标不能默认共用保存法。"
      },
      "checklist": [
        "目标材料及分区明确",
        "3个实际来源已记录",
        "标签/位点/批次/SOP版本已绑定",
        "实际范围及采量有记录",
        "工具处理与空白有记录",
        "实际保存与交接有记录"
      ],
      "quickVideo": {
        "status": "待项目录制或授权收录",
        "durationSeconds": null,
        "url": null
      },
      "professionalVideoStatus": "匹配不足时待补充",
      "illustrations": [],
      "illustrationStatus": "项目步骤图待补充，不使用无授权图片",
      "id": "SOP-WT",
      "sampleType": "WT",
      "name": "水体采集",
      "purpose": "采集水体微生物/eDNA，保留环境和过滤过程。",
      "definition": "原水、滤膜、理化样与特定eDNA目标分别确定方法。",
      "scope": "实际水体依安全可达性与设计选点。",
      "tools": [
        "无菌水样容器与验证过滤组件",
        "水质/温度记录设备",
        "滤膜容器、空白水及污染回收袋"
      ],
      "steps": [
        "记水体、GPS、天气及扰动，避免涉水/排水影响目标点。",
        "按确认层位取样，现场理化测定及对应水样另记。",
        "按核定滤材/装置过滤，记实际体积、时间、堵膜与换膜。",
        "空白/样品分开编号过滤，依核准方案保存交接。"
      ],
      "replicateUnit": "3个设计独立水样单元；同桶分装或同点连续3张膜不自动空间独立。",
      "dnaNotes": [
        "记录滤材、体积、保存与抑制；鱼类eDNA教学不直接替代微生物扩增子/宏转录组方案。"
      ],
      "pitfalls": [
        "空白/样品共用未处理滤具",
        "计划量冒充实际量",
        "照搬其他项目保存液"
      ],
      "referenceIds": [
        "water-usgs"
      ],
      "videoIds": [
        "usfs-stream",
        "dfo-water",
        "edna-syringe"
      ],
      "quiz": {
        "question": "堵膜时最应记录什么？",
        "choices": [
          "仍填计划体积",
          "实际体积、时间、换膜及异常"
        ],
        "answer": 1,
        "explanation": "实际处理量和异常须追溯。"
      }
    }
  ],
  "parameterLabels": {
    "samplingAmount": "采集量",
    "samplingDepth": "深度",
    "samplingDistance": "重复间距及离体距离",
    "samplingArea": "面积",
    "preservative": "保存液",
    "temperature": "保存温度",
    "transport": "最长运输时间",
    "containers": "容器规格",
    "blankControls": "空白设置",
    "pretreatment": "前处理"
  },
  "audit": {
    "sopCount": 9,
    "sourceCount": 15,
    "uniqueVideoCount": 6,
    "videoCoverage": "RS 1、BS 2、LF 1、WT 3；DW/RK/CAP/STI/MYC待匹配视频。同一JoVE跨类展示不重复计资源。",
    "playbackVerified": 0,
    "videoOfflinePermissions": 0,
    "allSopsDraft": true,
    "illustrations": "项目步骤图待补充，未复制外部图片",
    "researchLimits": "有限首批检索，不是穷尽清单；元数据核对不代表播放器可用。",
    "pendingFeatures": [
      "外部视频播放及大陆网络实测",
      "每类2–3个完整专业视频",
      "30–90秒项目视频及授权离线缓存",
      "正式SOP专家审批与版本发布",
      "完整题库及现场电子考核签名"
    ]
  }
};

export { trainingProgress, validateTrainingData } from "./training-schema.mjs";
const trainingRows=rows=>rows.filter(row=>row.kind==="trainingRecord" && row.data).sort((a,b)=>(b.data.date||"").localeCompare(a.data.date||"") || (b.updatedAt||"").localeCompare(a.updatedAt||""));
const trainingAction=(label,name,id,style="small")=>btn(label,"training-"+name,{style,attrs:{"data-id":id}});
const trainingList=items=>"<ul>"+items.map(item=>"<li>"+esc(item)+"</li>").join("")+"</ul>";
const trainingLink=(url,label)=>{try{const checked=new URL(url);if(checked.protocol!=="https:" || checked.username || checked.password)return esc(label);}catch{return esc(label);}return '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+"</a>";};
const trainingSources=new Map(TRAINING_LIBRARY.sources.map(source=>[source.id,source]));
const trainingVideos=new Map(TRAINING_LIBRARY.videos.map(video=>[video.id,video]));
export function trainingSopForSample(value) {
  const normalized=String(value||"").normalize("NFKC").trim();
  return TRAINING_LIBRARY.sops.find(sop=>[sop.id,sop.sampleType,sop.name,sop.name.replace(/采集$/,""),TRAINING_SAMPLE_TYPES[sop.sampleType]].includes(normalized)) || null;
}
export function trainingSopMarkdown(sop) {
  if (!sop) throw new Error("未找到对应采样草案。");
  const section=(title,items)=>"\n## "+title+"\n\n"+items.map(item=>"- "+item).join("\n")+"\n";
  return "# "+sop.name+"\n\n"+TRAINING_LIBRARY.notice+"\n\n版本："+sop.version+"；状态：草案，待专家审核。\n"+
    section("目的、定义与范围",[sop.purpose,sop.definition,sop.scope])+section("工具耗材",sop.tools)+section("采前准备",sop.preparation)+
    section("操作步骤",sop.steps)+section("独立重复",[sop.replicateUnit,sop.replicates.rule])+section("污染与空白",[...sop.contamination,sop.blankControls])+
    section("编号、保存与运输",[sop.labeling,sop.preservation.note,"保存液、温度及运输时限：待项目核准。"])+
    section("待确认参数",Object.keys(sop.projectParameters).map(key=>(TRAINING_LIBRARY.parameterLabels[key]||"菌际操作性定义")+"：待确认"))+
    section("DNA注意事项",sop.dnaNotes)+section("常见错误",sop.pitfalls)+section("现场检查清单",sop.checklist)+
    section("参考来源",sop.referenceIds.map(id=>{const s=trainingSources.get(id);return s.title+"；"+s.institution+"；"+s.url+(s.doi?"；DOI "+s.doi:"");}))+
    "\n项目正式SOP版本及适用参数应另行记录；本下载不会自动获得专家批准。\n";
}
function trainingPending(sop,rows) {
  const version=currentProjectParameter(rows),pending=version?.data.parameters.pending||{};
  return valuesList(Object.keys(sop.projectParameters).map(key=>[TRAINING_LIBRARY.parameterLabels[key]||"菌际操作性定义",esc(pending[key]||"待项目确认")]))+
    '<p class="fine muted">'+esc(version?"项目参数来源："+version.data.code+"；登记的参数仍须核对具体类型与适用范围。":"尚无已发布项目参数版本；内置草案不填入文献数值。")+"</p>";
}
function trainingVideoView(video,sop) {
  const clock=seconds=>Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
  return '<article class="card card-pad pad-top"><h4>'+esc(video.title)+'</h4><p>'+esc(video.institution)+" · "+esc(video.language)+'</p><p class="fine">'+
    esc(video.durationSeconds?clock(video.durationSeconds):video.durationLabel||"时长待实测")+' · '+esc(video.verification)+'</p><p>'+esc(video.summary)+'</p>'+
    (video.timestamps?trainingList(video.timestamps.map(item=>clock(item.seconds)+" · "+item.label)):"<p class=\"fine muted\">操作时间轴待播放核实。</p>")+
    '<p class="fine muted">'+esc(video.access)+" "+esc(video.embedding)+"；未获得离线复制许可，不缓存该外部视频。"+'</p><div class="actions">'+trainingLink(video.url,"访问原始视频入口")+
    trainingAction("登记本人已观看","watched",sop.sampleType+"|"+video.id)+'</div></article>';
}
function trainingDetail(sop,rows) {
  return '<div class="modal-body"><p class="callout warn">'+esc(TRAINING_LIBRARY.notice)+'</p><p>'+badge("教学草案")+" "+esc(sop.version)+'</p>'+
    valuesList([["采样目的",esc(sop.purpose)],["样品定义",esc(sop.definition)],["适用范围",esc(sop.scope)]])+
    "<h3>工具与耗材</h3>"+trainingList(sop.tools)+"<h3>采前准备</h3>"+trainingList(sop.preparation)+
    "<h3>操作步骤</h3><ol>"+sop.steps.map(step=>"<li>"+esc(step)+"</li>").join("")+"</ol>"+
    "<h3>3个独立生物学重复</h3><p>"+esc(sop.replicateUnit)+"</p><p>"+esc(sop.replicates.rule)+"</p>"+
    "<h3>污染防控与空白</h3>"+trainingList([...sop.contamination,sop.blankControls])+
    "<h3>编号与保存运输</h3><p>"+esc(sop.labeling)+"</p><p>"+esc(sop.preservation.note)+"</p>"+
    "<h3>项目参数与待确认项</h3>"+trainingPending(sop,rows)+
    "<h3>DNA提取注意事项</h3>"+trainingList(sop.dnaNotes)+"<h3>常见错误</h3>"+trainingList(sop.pitfalls)+
    "<h3>现场检查清单</h3>"+trainingList(sop.checklist)+
    '<p class="fine muted">'+esc(sop.illustrationStatus)+'</p><h3>现场快速视频（30–90秒）</h3><p>'+esc(sop.quickVideo.status)+
    '</p><h3>专业视频及流程导览</h3>'+(sop.videoIds.length?sop.videoIds.map(id=>trainingVideoView(trainingVideos.get(id),sop)).join(""):"<p>尚未核实足够匹配的专业操作视频，待补充。请勿用通用种植、烹饪或培养视频代替。</p>")+
    "<h3>参考来源</h3><ul>"+sop.referenceIds.map(id=>{const source=trainingSources.get(id);return "<li>"+trainingLink(source.url,source.title)+" · "+esc(source.institution)+"<p class=\"fine muted\">"+esc(source.verification)+"</p></li>";}).join("")+
    '</ul><h3>SOP审核记录</h3><p>内置版本：待项目专家审核；审核人、日期与批准依据均未填写。实际采样请关联当时核准的正式SOP版本。</p></div><div class="modal-foot">'+btn("关闭","close")+
    trainingAction("下载草案","download",sop.sampleType)+trainingAction("项目共享收藏","favorite",sop.sampleType)+trainingAction("知识练习","quiz",sop.sampleType)+trainingAction("登记本人已阅读","read",sop.sampleType,"primary")+"</div>";
}
export function renderTrainingPage(ctx) {
  const rows=trainingRows(ctx.rows||[]),progress=trainingProgress(rows),query=String(ctx.filters?.q||"").toLowerCase();
  const sops=TRAINING_LIBRARY.sops.filter(sop=>!query || [sop.name,sop.sampleType,sop.definition].join(" ").toLowerCase().includes(query));
  return '<div class="page-head"><div><h1>九类采样方法与培训</h1><p>草案离线可读；外部视频需联网访问。培训自报、练习与现场考核分开记录。</p></div><div class="actions">'+trainingAction("登记培训或项目资料","new",undefined,"primary")+trainingAction("导出培训记录","export")+'</div></div>'+
    '<p class="callout warn">'+esc(TRAINING_LIBRARY.notice)+'</p><section class="card card-pad">'+valuesList([["已自报阅读",progress.selfReportedRead+" 条"],["已自报观看",progress.selfReportedWatched+" 条"],["练习答对",progress.practiceCorrect+" 次"],["登记现场考核通过",progress.practicalPassed+" 条"],["待复习/补训",progress.needsReview+" 条"]])+
    '<p class="fine muted">以上为记录数量，不是去重人数或资质认定；没有自动核验实际播放，也没有自动授予正式SOP批准。</p></section>'+
    '<section class="cards pad-top" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:16px">'+sops.map(sop=>{
      const favorite=rows.find(row=>row.data.trainingType==="收藏" && row.data.sampleType===sop.sampleType)?.data.favorite;
      return '<article class="card card-pad"><h2>'+esc(sop.name)+'</h2><p>'+badge(sop.sampleType)+" "+badge("草案")+" "+(favorite?badge("项目已收藏"):"")+'</p><p>'+esc(sop.definition)+'</p><p class="fine muted">'+sop.videoIds.length+' 个外部资源入口 · '+esc(sop.version)+'</p>'+trainingAction("SOP、视频与检查清单","open",sop.sampleType,"primary")+"</article>";
    }).join("")+'</section><section class="card card-pad pad-top"><h2>已保存培训与资料记录</h2>'+
    (rows.length?table(["编号/日期","人员/类别","SOP版本","类型/状态","依据/操作"],rows.slice(0,100).map(row=>{const d=row.data;return [esc(d.code)+"<small>"+esc(d.date)+"</small>",esc(d.people||"未填写")+"<small>"+esc(TRAINING_SAMPLE_TYPES[d.sampleType]||d.sampleType)+"</small>",esc(d.sopVersion),esc(d.trainingType)+"<small>"+badge(d.assessmentStatus)+"</small>",(d.evidenceLink?trainingLink(d.evidenceLink,"依据链接"):"")+trainingAction("查看","record",row.id)];}),"培训记录"):"<p>尚无培训记录；访问或关闭资料页面不会自动生成完成记录。</p>")+
    (rows.length>100?'<p class="fine muted">此处显示最近100条，导出保留全部记录。</p>':"")+
    '<p class="fine muted">后续待完善：各类更多匹配视频、步骤图、授权离线视频、正式SOP审批、完整题库及考核签名。项目上传文件仍受现有格式及20MB限制。</p></section>';
}
function trainingNextCode(rows) {
  const codes=new Set(trainingRows(rows).map(row=>row.data.code));let number=1;
  while(codes.has("TRN-"+String(number).padStart(4,"0"))) number++;
  return "TRN-"+String(number).padStart(4,"0");
}
const trainingInput=(label,name,value,type="text",extra="")=>'<label class="field"><span>'+esc(label)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value||"")+'" maxlength="300" '+extra+'></label>';
const trainingSelect=(label,name,items,value)=>'<label class="field"><span>'+esc(label)+'</span><select name="'+name+'">'+options(items,value)+'</select></label>';
const trainingNote=(label,value)=>'<label class="field full"><span>'+esc(label)+'</span><textarea name="notes" maxlength="6000" rows="4">'+esc(value||"")+'</textarea></label>';
function trainingForm(d,sop,mode) {
  const quiz=mode==="quiz";
  return '<form id="training-form"><div class="modal-body"><div id="training-error" class="form-error" role="alert" hidden></div><p class="callout">'+esc(TRAINING_LIBRARY.notice)+'</p><div class="form-grid">'+
    trainingInput("记录编号","code",d.code)+trainingInput("名称","title",d.title)+trainingSelect("样品类型","sampleType",Object.entries(TRAINING_SAMPLE_TYPES),d.sampleType)+trainingInput("采用的SOP版本","sopVersion",d.sopVersion)+
    trainingInput("实际日期","date",d.date,"date")+trainingInput("实际参训人员","people",d.people)+
    (quiz?"":trainingSelect("培训类型","trainingType",TRAINING_OPTIONS.trainingType,d.trainingType)+trainingSelect("记录状态","assessmentStatus",TRAINING_OPTIONS.assessmentStatus,d.assessmentStatus)+
      trainingInput("现场考核人（如适用）","assessor",d.assessor)+trainingSelect("关联外部视频（如适用）","materialId",[["","无/项目自行上传"],...TRAINING_LIBRARY.videos.map(v=>[v.id,v.title])],d.materialId)+
      '<label class="field full"><span><input name="selfAcknowledged" type="checkbox" '+(d.selfAcknowledged?"checked":"")+'> 本人确认已实际阅读或观看；点击外链不算已完成</span></label><label class="field full"><span><input name="favorite" type="checkbox" '+(d.favorite?"checked":"")+'> 项目共享收藏标记（仅用于收藏类型）</span></label>')+
    trainingInput("依据链接（HTTPS，可留空）","evidenceLink",d.evidenceLink,"url")+
    (quiz?'<fieldset class="field full"><legend>'+esc(sop.quiz.question)+'</legend>'+sop.quiz.choices.map((choice,index)=>'<label><input name="quizAnswer" type="radio" value="'+index+'" required> '+esc(choice)+'</label>').join("")+'</fieldset>':"")+
    trainingNote("实际培训、考核依据或资料说明",d.notes)+
    '<label class="field full"><span>附件/自录视频（仅已支持格式；单文件20MB）</span><input name="uploads" type="file" multiple></label>'+
    (d.files?.length?'<div class="field full"><span>保留原有附件</span>'+d.files.map(file=>btn(file.name,"open-file",{attrs:{"data-file":file.id},style:"small"})).join("")+"</div>":"")+
    '</div><p class="fine muted">自报与练习不构成正式SOP批准；现场考核通过须有具名考核人、依据附件/链接及说明。上传项目资料不自动授权公开传播。</p></div><div class="modal-foot">'+btn("取消","close")+'<button type="submit" class="button primary">'+(quiz?"提交练习并保存实际记录":"保存记录")+"</button></div></form>";
}
export function createTrainingController({modal,getRows,saveRecord,onSaved}) {
  let editing=null,busy=false;
  function open(sop,mode="new",row=null,materialId="") {
    const data=row?structuredClone(row.data):{code:trainingNextCode(getRows()),title:(sop?.name||"采样培训")+" · "+(mode==="quiz"?"知识练习":"培训记录"),sampleType:sop?.sampleType||"RS",sopVersion:sop?.version||"",date:today(),people:"",trainingType:mode==="watched"?"视频观看":mode==="quiz"?"知识练习":mode==="read"?"SOP阅读":"项目资料",assessmentStatus:mode==="watched"?"已自报观看":mode==="read"?"已自报阅读":"资料已登记",assessor:"",materialId,selfAcknowledged:false,favorite:false,evidenceLink:"",notes:"",files:[]};
    editing={row,id:row?.id||crypto.randomUUID(),data,sop,mode};
    modal(mode==="quiz"?"采样知识练习（非资质考核）":"保存实际培训记录",trainingForm(data,sop,mode),{type:"training"});
  }
  async function saveFavorite(sop) {
    if (busy)return;
    const row=trainingRows(getRows()).find(item=>item.data.trainingType==="收藏" && item.data.sampleType===sop.sampleType),favorite=!row?.data.favorite;
    const data=validateTrainingData({...(row?.data||{}),code:row?.data.code||trainingNextCode(getRows()),title:sop.name+" · 项目共享收藏",sampleType:sop.sampleType,sopVersion:sop.version,date:today(),trainingType:"收藏",assessmentStatus:favorite?"已收藏":"已取消收藏",favorite,selfAcknowledged:false});
    busy=true;
    try {await saveRecord({kind:"trainingRecord",id:row?.id||crypto.randomUUID(),base:row?.revision||0,data,action:row?"更新":"创建",note:"项目共享收藏变更，不是完成培训"});await onSaved?.();}
    finally {busy=false;}
  }
  async function submit(event) {
    if (event.target.id!=="training-form")return;
    event.preventDefault();if(!editing || busy)return;
    const current=editing,form=event.target,values=new FormData(form),errorNode=form.querySelector("#training-error"),button=form.querySelector('[type="submit"]');
    busy=true;button.disabled=true;
    try {
      const prior=current.row?getRows().find(row=>row.kind==="trainingRecord" && row.id===current.id):null;
      if (current.row && (!prior || prior.revision!==current.row.revision)) throw new Error("培训记录已更新，请重新打开核对。");
      const data=structuredClone(current.data);
      for(const key of ["code","title","sampleType","sopVersion","date","people","evidenceLink","notes"])data[key]=String(values.get(key)||"").trim();
      const uploads=Array.from(form.elements.uploads.files||[]).map(fileDraft);
      data.files=[...(prior?.data.files||[]),...uploads.map(({id,name,type,size})=>({id,name,type,size}))];
      if(current.mode==="quiz"){
        const answer=Number(values.get("quizAnswer"));
        if(values.get("quizAnswer")===null || !Number.isInteger(answer) || answer<0 || answer>=current.sop.quiz.choices.length)throw new Error("请先选择有效答案。");
        if(data.sampleType!==current.sop.sampleType || data.sopVersion!==current.sop.version)throw new Error("练习对应的样品类别和版本不能改写。");
        data.trainingType="知识练习";data.assessmentStatus=answer===current.sop.quiz.answer?"练习答对":"练习待复习";data.selfAcknowledged=false;data.favorite=false;
        data.notes=[data.notes,"题目："+current.sop.quiz.question,"作答："+(current.sop.quiz.choices[answer]||"无效选项"),"说明："+current.sop.quiz.explanation].filter(Boolean).join("\n");
      } else {
        for(const key of ["trainingType","assessmentStatus","assessor","materialId"])data[key]=String(values.get(key)||"").trim();
        data.selfAcknowledged=values.get("selfAcknowledged")==="on";data.favorite=values.get("favorite")==="on";
      }
      const clean=validateTrainingData(data);
      if(trainingRows(getRows()).some(row=>row.id!==current.id && row.data.code.normalize("NFKC").toLowerCase()===clean.code.normalize("NFKC").toLowerCase()))throw new Error("培训编号已存在，请换用新编号。");
      const saved=await saveRecord({kind:"trainingRecord",id:current.id,base:prior?.revision||0,data:clean,files:uploads,action:prior?"更新":"创建",note:current.mode==="quiz"?"保存实际知识练习，不授予正式资格":""});
      editing=null;const dialog=form.closest("dialog");if(dialog?.open)dialog.close();await onSaved?.(saved);
    }catch(error){errorNode.textContent=error.message;errorNode.hidden=false;}
    finally{busy=false;button.disabled=false;}
  }
  document.addEventListener("submit",submit);
  return {
    async handle(name,button={}) {
      if(!name.startsWith("training-"))return false;
      const mode=name.slice(9),id=typeof button==="string"?button:button.dataset?.sampleType||button.dataset?.id,parts=String(id||"").split("|"),sop=trainingSopForSample(parts[0]);
      if(mode==="new")open(null);
      else if(mode==="export")download("采样培训记录.json",JSON.stringify({exportedAt:new Date().toISOString(),records:trainingRows(getRows())},null,2),"application/json;charset=utf-8");
      else if(mode==="record"){const row=trainingRows(getRows()).find(item=>item.id===id);if(!row)throw new Error("培训记录不存在。");open(trainingSopForSample(row.data.sampleType),"record",row);}
      else if(!sop)throw new Error("未找到对应的九类采样草案。");
      else if(mode==="open")modal(sop.name+" · 草案与视频",trainingDetail(sop,getRows()),{type:"training"});
      else if(mode==="download")download(sop.id+"-"+sop.version+".md",trainingSopMarkdown(sop),"text/markdown;charset=utf-8");
      else if(mode==="favorite")await saveFavorite(sop);
      else if(["read","watched","quiz"].includes(mode))open(sop,mode,null,parts[1]||"");
      else return false;
      return true;
    },
    open(sampleType){const sop=trainingSopForSample(sampleType);if(!sop)throw new Error("未找到对应采样草案。");modal(sop.name+" · 草案与视频",trainingDetail(sop,getRows()),{type:"training"});},
    dispose(){document.removeEventListener("submit",submit);}
  };
}

