# 东亚自然观察参照来源与筛选

检索日期：2026-11-29。目标为定向补充照片对照，不是东亚全物种清单。

通过浏览器实际读取公开iNaturalist v1 JSON接口。CLI与网页检索工具访问API不稳定，未据此认定数据库没有记录。实际查询区域为China 6903、Japan 6737、North Korea 8432、South Korea 6891、Taiwan 7887、Mongolia 7347；地区编码由places/autocomplete核实。

筛选quality_grade=research、rank=species、captive=false；观察数据和所选照片分别核实许可，只收CC0／CC BY／CC BY-SA。大型真菌以Agaricomycetes 50814查询，另外按可见大型子实体属筛选，排除Agroathelia、Gloeosynnema等不适宜的微型候选；地衣以Lecanoromycetes 54743及明确地衣属筛选。Amanita sect. Vaginatae 906594为用户指定组级节点，仅收其有东亚研究级观察的species，不把“组”计为一个种。

取回大型真菌首200条（匹配总数7244）、地衣100+69条（匹配总数169）、Vaginatae 14条；按当前社区taxon ID一致、有效非临时物种名、实际东亚place ID、照片许可、去重及本轮48大型真菌／32地衣上限筛选。最终80个taxon、80条观察、80张照片；没有推断武夷山出现、原生分布或丰度。中文名来自当时接口，缺名保持空白。批量taxonomy接口不可用，未独立核实的分类级别留空。

源照片采用官方已发布medium尺寸，未裁切或编辑；保留逐图作者／版权文字、原图、照片页及观察页。数据许可与图片许可可能不同，分别记录。没有把社区研究级当作专家确认或机器准确率。图片从原站联网读取，原80条文献参照和本地图版保留离线能力。

参考接口：

- [iNaturalist API](https://api.inaturalist.org/v1/docs/)
- [API使用建议及限速](https://www.inaturalist.org/pages/api+recommended+practices)
- [Vaginatae原分类节点](https://www.inaturalist.org/taxa/906594-Vaginatae)
- 每个物种的观察、作者、日期、照片和许可见站内详情；不复制未经许可的文字综述。

本批未调用模型，不是识别训练集，也不增加项目400种或3600样品完成量。
