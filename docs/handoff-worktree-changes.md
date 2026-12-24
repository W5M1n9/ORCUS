# ORCUS 工作区改动交接

## 对比口径

当前检出的分支是 `feat/desktop-pet`，HEAD 为 `6e495c9`，相对 `origin/feat/desktop-pet` 领先 4 个提交。本文所说的“新增”指当前未提交工作区相对该 HEAD 的差异，不包含这 4 个已提交的 Windows Docker Desktop 与 watcher 改动。工作区改动尚未提交。

## 新增能力

### 微信小程序静态分析

- 新增 `miniprogram` 分析包和 `orcus-miniprogram-surface` 命令，可检查未加密的 `.wxapkg` 包并提取页面路由、`wx.*` API、内嵌端点和脱敏后的凭据指纹。
- 新增 Agent 工具 `ingest_miniprogram_surface`，把分析结果关联到应用资产与 `wechat_miniapp` 覆盖配置。新增数据库迁移 `0045_finding_replay.sql` 同时为发现项回放证据提供存储结构。
- 新增 `skills/miniprogram-surface/` 操作说明，并将命令编入 worker 镜像。
- 当前实现是静态分析，不包含小程序包解密或微信运行时观测。

### 移动应用与覆盖率

- 新增 Mobile Apps 页面以及小程序分析结果查看入口。
- 应用资产和任务 `app` 作用域扩展为可接收 Android 包名、小程序 AppID 和 `touristappid`。
- 覆盖率 frontier 加入 Android/小程序维度的候选与状态管理，配套数据库逻辑、测试、任务创建表单和类型定义。
- README 与本地模型文档补充 Android、小程序覆盖能力的使用说明。

### 流量导入、回放和发现项取证

- Traffic 页面支持导入 HAR 1.2 文件、按任务归属导入、筛选和导出；导入记录纳入任务归档和删除清理。
- 新增 HTTP exchange workbench，可编辑已捕获请求并回放，同时关联回放响应与保存后的流量记录。
- 发现项增加流量证据面板和 authenticated retest 流程，可按顺序重放登录/刷新请求，更新常见 Cookie 与 JSON/form token 字段，并在人工确认后把复现响应保存为证据。
- 报告 Agent 默认尝试将匹配的捕获流量绑定到发现项，系统设置可关闭自动绑定。
- 任务运行期间保证流量捕获就绪，任务处于活动、暂停或排队状态时阻止关闭捕获，避免丢失回放证据。
- HAR 导入、任务删除竞态、请求回放重写和证据绑定增加了对应测试。

### 交互与配置调整

- 浏览器、任务、Traffic、发现项和系统设置界面补充捕获状态、回放、导入及错误恢复交互。
- 更新桌面宠物相关展示行为和多语言资源，补充覆盖率、SSE、查询和页面 reducer 测试。
- Docker/worker 配置加入小程序分析所需组件和 Python requests 运行依赖，并将临时下载目录从 Git 与 Docker 构建上下文中排除。

## 主要改动位置

- 后端流量与回放：`traffic/`、`server/traffic_har.go`、`server/finding_replay.go`、`server/server.go`
- 小程序分析：`miniprogram/`、`cmd/orcus-miniprogram-surface/`、`agent/miniprogram_ingest_tool.go`
- 数据与覆盖率：`db/android_frontier.go`、`db/coverage_frontier.go`、`db/task_scope.go`、`db/migrations/0045_finding_replay.sql`
- 前端：`web/src/app/(main)/function/mobile-apps/`、Traffic/Tasks/Findings 页面及 `web/src/components/`

## 验证与交接提示

- Go 单元测试建议用 `go test ./...` 覆盖全量后端变更。
- Web 定向测试脚本包括 `npm run test:replay`、`npm run test:sse`、`npm run test:coverage-frontier`、`npm run test:reducers`。涉及工作区新增的 `mobile-analysis.test.mjs` 可通过 `node --import ./scripts/register-alias.mjs --test src/lib/mobile-analysis.test.mjs` 运行。
- 首次部署需应用数据库迁移 `0045_finding_replay.sql`，并重建 worker 镜像以包含小程序分析命令。
- 当前工作区有大量未提交修改和新增文件。合并或提交时应保留它们，不能用 checkout/reset 清理。

## 清理记录

- `web/.next/`、`web/out/` 和 `web/tsconfig.tsbuildinfo` 属于可重建的前端构建产物，已移除。
- `.env`、`.orcus/`、`data/`、`backups/`、`keys/` 和 `web/node_modules/` 均保留，里面含有部署状态、凭据、本地数据或可复用依赖。
- `_tmp/` 中仍有工具链、测试记录、校验缓存与构建工具缓存，因此整体保留，避免破坏后续验证环境。
