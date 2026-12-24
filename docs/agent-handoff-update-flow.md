# ORCUS 协作者 Agent 交接说明

## 先说结论

协作者需要先删除旧项目代码目录，再从你的仓库重新克隆并完成一次完整部署。完成这一次初始化后，双方日常同步只需要提交并拉取 Git 增量代码。Windows Docker Desktop 部署中的 watcher 会检测新的 HEAD，按变更文件重建受影响的镜像并重建相关服务，不需要协作者再次执行完整 bootstrap。

这里的“以后不用重新部署”指不用重新创建整套项目、重新生成配置或重新初始化数据卷。代码发生变化时，watcher 仍可能自动构建镜像并重启受影响服务，这是正常的自动更新流程。

## 协作者首次接入

### 1. 处理旧安装

先备份旧环境中需要保留的业务数据，再停止旧项目。若旧环境完全不要保留，可以删除旧项目代码目录和旧 Compose 项目。不要把旧项目中的 `.env`、`.orcus`、`data`、`keys` 或备份目录复制进新项目，除非你明确要迁移数据。

删除代码目录不会自动删除 Docker named volumes。若要全新空环境，需要确认旧 Compose 项目名称后有计划地删除旧卷。若要保留旧任务、审计记录、数据库、密钥或已安装技能，则保留这些卷，不能使用 `docker compose down -v`。

### 2. 获取你的项目

```powershell
git clone https://github.com/W5M1n9/ORCUS.git ORCUS
Set-Location .\ORCUS
git checkout feat/20261224
git pull --ff-only origin feat/20261224
```

如果仓库的默认分支就是目标分支，以仓库实际分支为准。不要从旧项目目录复制源码文件覆盖新克隆的目录。

### 3. 完成唯一一次完整部署

在 Docker Desktop 已启动且使用 Linux containers 的情况下执行：

```powershell
.\scripts\windows\bootstrap.ps1 -OpenBrowser
```

该步骤会生成本机 `.env`、Compose 项目名、运行令牌和密码，创建数据/密钥/技能/PostgreSQL named volumes，构建 panel、runner、worker、egress-proxy 四个镜像，启动服务并启动 watcher。`.env` 和 `.orcus\windows` 只属于这台机器，不能提交到 Git，也不能复制给另一位协作者。

## 日常协作流程

### 你或协作者发布代码

只提交项目源码、测试、迁移、文档、Docker 配置和必要的脚本变更：

```powershell
git status --short
git add <本次功能涉及的文件>
git diff --cached --name-status
git commit -m "描述本次改动"
git push origin feat/20261224
```

新增文件必须出现在 `git diff --cached --name-status` 中。只看 `git diff` 不够，因为未跟踪文件不会出现在普通差异里。

### 协作者接收增量

先保证工作区干净，再拉取：

```powershell
git status --short
git pull --ff-only origin feat/20261224
```

watcher 每 30 秒检查本地 HEAD。它不会代替协作者执行 `git pull`。拉取完成后，它会根据变更路径选择性重建镜像并重建服务：

- 后端、前端、数据库访问、Traffic、Findings 或普通 Go/TypeScript 改动通常更新 `orcus`。
- runner、sandbox、隔离相关改动会更新 `orcus-runner`。
- worker、Android、小程序分析和 worker 工具改动会更新 `orcus-worker`。
- egress proxy 改动会更新 `orcus-egress-proxy`。
- Compose 文件改动会更新相关服务并重新应用 Compose 配置。

当前 watcher 已将 `miniprogram/` 和 `cmd/orcus-miniprogram-surface/` 归入 worker 更新范围。

## 不能直接依赖自动更新的情况

以下情况需要人工处理，不能继续沿用“只 pull 就完成”的假设：

1. **工作区有未提交改动。** watcher 会跳过更新。先提交、暂存后清理，或把个人改动移到独立分支。
2. **构建失败。** watcher 会保留当前运行中的服务，错误写入 `.orcus\windows\watcher.log`。修复构建问题后重新拉取或让 HEAD 再次变化。
3. **首次部署、换机器、换 Docker 数据、删除 named volumes。** 需要重新执行 bootstrap。
4. **新增或修改 Docker 构建依赖。** watcher 会尝试重建镜像，但仍要检查构建日志和服务健康状态。
5. **技能文件更新。** `skills` volume 首次为空时才会从镜像 seed。已有安装的技能卷不会因为普通更新自动覆盖。需要按项目运维说明手动刷新技能卷，并确认不会覆盖本机自定义技能。
6. **需要迁移历史数据。** 数据库迁移会在服务启动时按项目机制应用，但升级前仍应先做备份。
7. **Compose 项目名或端口变化。** 这会影响本机现有容器和数据卷，需要人工评估，不能只依赖增量 watcher。

## 明确禁止上传的内容

这些内容只留在各自机器，不能提交或推送：

- `.env`、实际 `config.json`、`keys/`
- `data/`、数据库文件、流量记录、审计记录、任务工作区
- `backups/`、`.orcus/`、watcher 日志和 bootstrap 日志
- `_tmp/`、`web/node_modules/`、`web/.next/`、`web/out/`
- 本地编译出的二进制、临时导出文件和真实目标数据

提交前检查：

```powershell
git status --short
git diff --cached --name-only
git ls-files --stage -- .env config.json keys data backups .orcus _tmp
```

最后一条不应列出实际配置、密钥、运行数据或临时目录中的文件。不要使用 `git add -f` 强行添加这些路径。

## 更新完成后的检查

```powershell
docker compose -f docker-compose.yml -f docker-compose.desktop.yml ps
Invoke-WebRequest http://127.0.0.1:17887/api/health
Get-Content .\.orcus\windows\watcher.log -Tail 80
```

确认服务为 running、health 返回成功，并在日志中看到对应 HEAD 的 build/update complete。升级期间不要使用 `docker compose down -v`，因为 named volumes 保存数据库、任务记录、审计数据、密钥和技能。
