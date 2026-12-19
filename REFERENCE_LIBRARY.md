# 大型真菌与地衣鉴定参照库：使用说明

入口：https://wuyishan-field-survey.xmxue78.chatgpt.site/#reference

本阶段按“先从网上搜集资料建立参照库”实施。保留原网站账户权限、163位点、采样台账、GPS/Excel导入、照片地图、测序和验收管理。没有接入云端AI，也没有创建API密钥。

## 本次扩充资料

核查日期：2026-11-28。本次按文献产地与分类学资料定向整理21篇一手论文的80个参照分类单元，其中68个大型真菌、12个地衣；49张授权图版本地预览。不是完整的亚热带或武夷山物种名录，文献资料不计入本项目400种实采目标。地衣可通过类群筛选查看，其实际采集按项目口径计入400种标准图库。

原始产地证据分别保留。武夷山历史记录不代表本项目已采集；浙江武义不等同于武夷山；跨省或山地比较资料有范围提示。含多物种的混合图版不自动裁成单物种参考图。3个CC BY-NC来源的地衣条目仅保存事实摘要、出处与原页链接，未下载其图版对外展示。站内49张预览图来自可核实CC BY许可，保留作者、图号、原图链接和缩放/哈希审计。

六种小菲菇的图版是显微线图，不是子实体原位照片。站内图版采用明确CC BY 4.0来源，保留整图、不拆分不同面板凑项目照片数量；大图的缩放和哈希记录在数据审计文件中。中文描述为原文事实摘要，孢子尺寸主要范围不代表所有极值。

学名采用论文原用名，MycoBank号和分子登录号来自原文转录，尚未完成外部命名数据库实时校核或GenBank序列下载验证。无来源的中文名、异名、毒性等保持待补充。Lactarius pallidobrunneus原文假囊状体描述存在内部冲突，已显示警示并排除该特征的自动规则用途。粉褶菌一张原图的重复面板标签亦保留待核说明。

## 使用

1. 用原账户打开入口，左侧选择“真菌与地衣参照库”。
2. 输入学名、中文名、形态或生境关键词；多个空格分开的词必须同时出现。可按大型真菌/地衣类群、科、文献产地和已有资料筛选。
   列表采用独立图框和文字区，依次显示名称、科/属、资料状态、简要特征和来源；竖版图完整缩放，不覆盖名称与描述。手机端自动单列排列。
3. 点击“查看特征与来源”，查看物种对应原图、宏观/微观特征、生态信息、原文定位和缺失项。综合描述尚未拆为细分字段时，细分空槽会显示待补充，不表示原文没有记载。
4. “登记复核或更正意见”填写状态、复核人员、日期和依据。记录进入原账户同步与修改日志。标记仅表达本账号对资料的意见，不自动将网上资料变成专家确认标签。
5. 有大型真菌样品时，可点击“关联到样品待复核”，选择未确认的样品，在原有鉴定表单中核对后保存。系统填写初步鉴定和文献依据；不会直接将样品设为已确认。已确认样品如需修改，应从其详情走原有补正流程。
6. “导出当前筛选”下载带来源、许可、资料疑点和版本的CSV，可用Excel打开。项目实采台账仍单独导出。

## 离线与保存

联网打开并确认“离线工作已就绪”后，本批资料和站内图版可通过本机缓存查阅；外部论文全文仍需要网络。资料复核沿用IndexedDB待同步队列，恢复网络后同步到原账户。不要在同步完成前清除网站数据。

服务器首次读取参照库时，将已审计资料写入独立D1表survey_reference_taxa，按资料版本保留。复核及样品关联沿用survey_records/survey_events及账号隔离。没有替换原采样表或删除原记录。已完成源码Git bundle和当时163条位点、163条事件的完整JSON备份，保存在当前聊天工作区的work/backups，未放入网站源码。

## 更新资料

本阶段资料更新由维护者审核后执行；尚无整本图鉴自动导入界面。

- 原文摘录与审核边界：data/reference-source-records.json。
- 图像许可、来源、哈希与变换：data/reference-asset-audit.json。
- 独立抽查：data/reference-independent-checks.json。
- 准备图像：python3 scripts/prepare-reference-assets.py --seeds data/reference-source-records.json --audit data/reference-asset-audit.json。
- 审核冻结后生成：node scripts/build-reference-data.mjs。
- 验证构建：npm test，然后npm run build；按原Sites项目发布，不更换域名或受众。

## 费用与当前边界

本版不调用收费AI接口，不需要AI模型配置；没有OCR或多模态推理费用。Sites托管、数据库和存储按账户实际服务政策计算，本版不承诺平台费用免费。用户照片和文字没有发送到模型提供方。

尚未实现：整本PDF批量OCR/纠偏/物种分割/断点续传；自动图像候选识别、向量检索与RAG；自动分类学问答；外部数据库在线名称/序列校核；专家角色认证和可信训练库；独立已确认物种的图像识别评估。未建立真实独立测试集，不能报告Top-1、Top-5或任何物种识别准确率。现有49张参考图不作为独立测试集。

已完成的功能检查包括：原功能回归、搜索/筛选/分页、来源和缺失项展示、数据库幂等导入、身份与账号隔离、复核及修改日志保存、版本校验、本地图片读取和离线预缓存。测试集中的虚拟物种只用于软件逻辑测试，不是鉴定参考资料；本机功能测试记录不会上传生产网站。

## 原始文献

- Phylogenetic and Morphological Evidence Reveal Five New Species of Boletes from Southern China (2023) · [10.3390/jof9080814](https://www.mdpi.com/2309-608X/9/8/814) · CC BY 4.0
- Three new species of Russula subsect. Cyanoxanthinae from subtropical China (Russulales, Russulaceae) (2026) · [10.3897/mycokeys.134.195117](https://pmc.ncbi.nlm.nih.gov/articles/PMC13320325/) · CC BY 4.0
- Four New Species (Agaricomycetes) in Subtropical Fagaceae Forests from Sanming City, China (2026) · [10.3390/jof12110838](https://www.mdpi.com/2309-608X/12/11/838) · CC BY 4.0
- Taxonomy and multi-gene phylogeny of Micropsalliota (Agaricales, Agaricaceae) with description of six new species from China (2022) · [10.3389/fmicb.2022.1011794](https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2022.1011794/full) · CC BY 4.0
- Four new species of Entoloma subgenus Cyanula (Entolomataceae, Agaricales) from subtropical regions of China (2025) · [10.3897/mycokeys.116.145568](https://pmc.ncbi.nlm.nih.gov/articles/PMC12056515/) · CC BY 4.0
- Four New Species and a New Combination of Boletaceae (Boletales) from Subtropical and Tropical China (2024) · [10.3390/jof10050348](https://www.mdpi.com/2309-608X/10/5/348) · CC BY 4.0
- Phylogenetic overview of Aureoboletus (Boletaceae, Boletales), with descriptions of six new species from China (2019) · [10.3897/mycokeys.61.47520](https://pmc.ncbi.nlm.nih.gov/articles/PMC6930312/) · CC BY 4.0
- Four new species of Phanerochaete (Polyporales, Basidiomycota) from China (2024) · [10.3897/mycokeys.111.133093](https://pmc.ncbi.nlm.nih.gov/articles/PMC11632354/) · CC BY 4.0
- Taxonomy and phylogeny of Irpicaceae and Meruliaceae (Polyporales, Basidiomycota) with descriptions of four new species from southwestern China (2025) · [10.3897/mycokeys.119.157018](https://pmc.ncbi.nlm.nih.gov/articles/PMC12254828/) · CC BY 4.0
- Four new species of Collybiopsis (Omphalotaceae, Agaricales) from subtropical regions of China (2025) · [10.3897/mycokeys.118.155560](https://mycokeys.pensoft.net/article/155560/) · CC BY 4.0
- Morphological and phylogenetic analyses reveal five new species of Porotheleaceae (Agaricales, Basidiomycota) from China (2024) · [10.3897/mycokeys.105.118826](https://mycokeys.pensoft.net/article/118826/) · CC BY 4.0
- Species Diversity of Amanita Section Vaginatae in Eastern China, with a Description of Four New Species (2023) · [10.3390/jof9080862](https://www.mdpi.com/2309-608X/9/8/862) · CC BY 4.0
- Recognition of Mycena sect. Amparoina sect. nov. (Mycenaceae, Agaricales), including four new species and revision of the limits of sect. Sacchariferae (2019) · [10.3897/mycokeys.52.34647](https://mycokeys.pensoft.net/article/34647/) · CC BY 4.0
- Mycena brunnescens (Basidiomycota, Mycenaceae), a new species of Mycena sect. Pterigenae from China (2024) · [10.3897/BDJ.12.e125570](https://bdj.pensoft.net/article/125570/) · CC BY 4.0
- Species diversity and systematic taxonomy of Sarcosomataceae (Ascomycota, Pezizales), with an emphasis on subtropical regions of China (2025) · [10.3897/mycokeys.121.155432](https://pmc.ncbi.nlm.nih.gov/articles/PMC12395190/) · CC BY 4.0
- Three New Species of Lactifluus (Basidiomycota, Russulaceae) from Guizhou Province, Southwest China (2023) · [10.3390/jof9010122](https://www.mdpi.com/2309-608X/9/1/122) · CC BY 4.0
- Four new species of Russula subsect. Cyanoxanthinae from China (Russulales, Russulaceae) (2024) · [10.3897/mycokeys.107.123304](https://pmc.ncbi.nlm.nih.gov/articles/PMC11258488/) · CC BY 4.0
- Two new lichenized species and a new record from Guizhou, China (2026) · [10.3897/mycokeys.128.170469](https://pmc.ncbi.nlm.nih.gov/articles/PMC12895180/) · CC BY 4.0
- Diorygma tiantaiense sp. nov. and a Checklist and Key to Diorygma Species from China (2024) · [10.3390/d16040213](https://www.mdpi.com/1424-2818/16/4/213) · CC BY 4.0
- Morphology, Chemistry, and Phylogeny Reveal Two New Species of the Genus Lecidella (Ascomycota, Lecanoraceae) from Anhui Province, China (2026) · [10.3390/jof12060453](https://www.mdpi.com/2309-608X/12/6/453) · CC BY 4.0
- Catalogue of fungi in China 7. New taxa of lichen-forming fungi (2025) · [10.1080/21501203.2025.2505480](https://www.tandfonline.com/doi/full/10.1080/21501203.2025.2505480) · CC BY-NC 4.0
