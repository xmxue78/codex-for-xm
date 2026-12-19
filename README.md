# 武夷山国家公园野外调查网站

本仓库保存线上网站第 38 版的完整项目源码。

网站地址为 https://wuyishan-field-survey.xmxue78.chatgpt.site/#quick 。源码基于提交 `ef50eb3cdb93e98d5ffd18fc3b473e8b8b74b052`，包含快速采样、照片 EXIF 读取、历史气象、地图、离线存储和相关测试。

使用 Node.js 22.13 或更高版本。

```bash
npm ci
npm run build
npm test
npm run dev
```

本地预览默认地址为 http://127.0.0.1:4173/#quick 。主要入口包括 `#quick`、`#weather`、`#progress` 和 `#map`。

前端资源位于 `public/`，后端 Worker 位于 `worker/`，构建和测试脚本位于 `scripts/`。依赖版本由 `package-lock.json` 固定。

生产环境使用 Cloudflare Worker、D1 数据库绑定 `DB` 和 R2 存储绑定 `BUCKET`。`.openai/hosting.json` 保留原 Sites 项目配置。详细部署信息见 `DEPLOYMENT.md`，数据结构见 `DATABASE_SCHEMA.md`。

本次上传包含源码、计划数据、随站参考资源及测试。生产数据库、用户上传的现场照片、本地未同步台账和环境密钥由运行环境管理。本次复制不包含这些运行数据。

未发布的审查修改没有合入本次线上版本快照。
