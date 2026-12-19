# 数据库结构与兼容性

## 2026-11-29 快速采样增量

继续使用survey_records统一台账及原审计/事件链，不迁移或清空旧记录。

- samplingEvent：每次进入位点的公共生境、人员、时间、GPS引用；原样点方案坐标保留。
- samplingGroup／pairingGroup／samplingBody：增加eventId及本组实际基质、微生境、深度等关联；原组号保留。
- samplingSlot：三个待采位置，真菌配对九个位置；未绑定时不是实体sample，不计已采。
- sample：新增eventId、samplingSlotId、gpsWaypointId、队伍、实体标签核对、实际微生境等。正式新实体code为0001–3800四位文本，UUID技术主键不变。
- fieldPhoto：一条原图、真实SHA-256和事件／组／位置／样品目标；原件不可覆盖。
- measurementBatch／instrumentReading：原文件批次及真实逐项读数；保留原行列、原单位、限定符、人工确认、共享范围，不把共同读数复制成三个独立测量。
- gpsImportBatch／gpsWaypoint：独立GPS原件及航点；一个原位点允许多个实测位置。原始坐标系不明确时保留原坐标并要求人工核对。
- survey_label_policies／actions／tombstones／team_ranges：3800范围、具名操作、删除前状态和互斥队伍区间。旧UUID与删除审计保留。

跨对象关联由本机与服务器双重核对，同账号查找原记录；同一待采位置只能有一个活动实体样品。原始照片、GPS及仪器附件由R2保存并校验实际内容哈希。具体运行结果以本轮测试报告为准。

更新日期：2026-11-28。本次核心升级仍沿用原 Worker、D1、R2、IndexedDB 和 PWA；不删除原位点、样品或事件。是否已经上线以部署记录为准。

## 台账、来源与文件

|表|约束与实际用途|
|---|---|
|survey_records|account/kind/id 主键；适用实体的 account/kind/code_key 唯一；保存业务JSON、revision及最后操作|
|survey_events|账号内operation唯一；保存动作、操作者、时间、字段变化和补正说明|
|survey_record_snapshots|账号内operation唯一；与业务写入同批次记录完整修改前后JSON；不补造升级前快照|
|survey_reference_taxa|catalog_version/id主键；保存80个文献参照分类单元、特征、出处、授权图版及版本|
|survey_files|account/id主键；文件UUID对应真实SHA-256、原文件名、MIME、大小；同账号原图按内容哈希复用|

R2新原文件采用account/originals/SHA256；旧account/fileUUID路径仍可读取。文件逻辑关联保持独立，标准图库替换不会删除监测证据。文件上传时服务器重新计算SHA-256，不信任网页提供的摘要。单原文件20 MB限制仍存在。

IndexedDB仍按账号保存records/outbox/events/blobs/meta。新增实体进入真实本地事务和待同步队列；父实体先同步，再同步关联记录。API在本账号内核对关联与版本，不能仅靠前端选择框。

## 三项独立业务

|实体kind|关键关系与口径|
|---|---|
|standardSpecies|动态物种候选、接受名/异名/分类标识、专家证据、代表standardBody；含大型真菌和地衣|
|standardBody|speciesId→物种，pointId→物理位点；单个实际子实体、实际日期人员与坐标、同一子实体现场确认|
|standardPhoto|speciesId/bodyId及一张原图；真实SHA、照片部位、质量人工核对及状态|
|monitoringVisit|pointId→原位点，fungalCode保留L系列编号，visitNumber=1…4；208任务，日期和范围不预置|
|monitorObservation|visitId→一次监测；种名或形态种、子实体数量、准确/估算/无法计数、真实观察坐标、基质和生长状态|
|monitorPhoto|visitId/observationId及一张原图；照片拍摄坐标与观察坐标、位点中心分别保存；不设总照片数上限|
|samplingGroup|三重复组、实际九类之一、位点和可选监测批次、独立性及缺样原因、参数/SOP版本|
|pairingGroup|同一位点/批次/真菌观察的三套配对关系；不等同于标准图库物种|
|samplingBody|配对组的第1…3个实际子实体选择位置；待现场选择时不填虚构坐标或距离|
|sample|保留原业务编号；新增serial/labelId、samplingGroupId/pairingGroupId/samplingBodyId、原始/衍生材料类别及生命周期|

九类业务代码RS/BS/DW/LF/RK/CAP/STI/MYC/WT不设置类别配额。普通组为3条待采样品；真菌配对为3个待选子实体×CAP/STI/MYC，共9条待采原始样品。缺重复允许保存已真实采集的记录。不适用需要原因与人工审核，分装、技术重复和空白对照不默认充作独立原始样品。

## 后端编号与硬约束

|表或约束|实际作用|
|---|---|
|survey_labels / survey_label_reservations|全局自增流水、永久标签UUID、调查小组预分配、请求幂等、一个标签只绑定一个样品；作废号不复用|
|survey_standard_codes|服务器生成FSP、子实体和照片永久编号；客户端TEMP代码不作为永久顺序计数|
|survey_standard_names|登记接受名、已核实异名和分类标识，防止重复档案绕过正式400种统计|
|survey_business_codes|采样组、配对组和其他新业务永久编号的作用域计数|
|标准图库SQL索引/触发器|同子实体最多4张有效候选照片；同原图/同角色去重；正式400种硬上限；正式档案须关联同一已确认子实体4张人工核对照片；保护正式证据|
|监测/配对SQL唯一约束|同位点同次监测、同配对组同套次子实体、同类采样组/重复槽唯一；保留原位点与监测身份|
|库存SQL唯一约束|一个在库孔位只能被一条在库记录占用；同一样品不能同时占两个在库孔位|

## 其他实体与边界

projectParameter保存草稿、发布、归档及待定参数，已发布版本不覆盖修改。storageBox/inventoryPlacement/coldChain保存实际设备、孔位、入出库、温度/保存液/运输时间；保存标准未定时不自动判断合格。trainingRecord保存收藏、自报阅读/观看、练习及具名现场考核，不能相互替代。analysisRun保存实际矩阵、缺失状态、参数、来源ID/版本和描述性计算快照。

原task/point/transfer/measurement/strain/deliverable/referenceReview保留。旧七类×3/位点及同种累计照片仅作历史口径，不转换为新正式成果。

## 权限与备份边界

survey_project_members和survey_project_access_events是已完成独立测试的权限模块表，生产尚未接入所有者配置，不改变现有Site受众或账号隔离。公开在站点资源内的163个计划点精确坐标尚未完成权限隔离，不能宣称完整敏感坐标RBAC。

账号JSON备份覆盖survey_records、survey_events、survey_record_snapshots三表；不包含R2原文件、文件索引、标签预分配和其他业务辅助表的完整恢复。隔离空库恢复工具不提供生产恢复API；自动异地完整备份和附件恢复演练仍待完成。
