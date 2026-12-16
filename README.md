# CenkorMES

> 轻量化的单租户**私有部署 MES** —— 聚焦中小型加工厂的核心生产管理闭环。
> 基于开源的制造执行系统重构，强调开箱即用、安全可控、多端协同。

[![License](https://img.shields.io/badge/license-AGPL--3.0-brightgreen)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.10%2B-blue)](backend/requirements.txt)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688)](#)
[![Vue](https://img.shields.io/badge/Vue-3-4FC08D)](#)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1)](#)
[![Deploy](https://img.shields.io/badge/Deploy-Docker_Compose-2496ED)](#)

---

## 为什么选择 CenkorMES

- **一条命令开箱即用**：`docker compose up -d --build` 拉起 后端 + MySQL 8 + Redis + 管理后台 + 员工 H5，前端内置 Nginx 自动 `/api` 反代。
- **核心生产闭环完整**：排产 / 工单 / 派工 / 扫码报工 / 质检 / 自动算薪 / 全程追溯，交付即用。
- **多端协同**：PC 管理后台、员工与客户端 H5、微信小程序，扫码报工即得。
- **安全合规打磨**：登录失败限流（Redis 可回退）、上传文件类型与活动内容检测、日志脱敏、生产环境 JWT 强密钥校验。
- **私有部署可控**：单租户，数据完全自持；支持 Docker、手动、宝塔/ Nginx 多种部署；可导出离线安装包、跨架构构建。

---

## 核心业务闭环

```
产品/型号 → 工序/工价 → 客户/订单 → 工单 → 任务派驻 → 扫码报工 → 审核 → 自动算薪
```

```mermaid
flowchart TD
    A["基础数据<br/>产品·工序·工价·工艺路线"] --> B["客户下单\n订单"]
    B --> C["生成工单"]
    C --> D["任务 派工/派驻"]
    D --> E["员工端·客户端 扫码报工"]
    E --> F["报工 审核"]
    F -->|"驳回"| D
    F -->|"通过"| G["自动算薪\n工资核算"]
    C -. "质检 / 防错" .-> E
    G --> H["工资明细·导出"]
    TR["全程追溯 trace"] -. "贯穿任意节点" .-> C & D & E & F & G
```

---

## 系统架构

```mermaid
flowchart LR
    subgraph Clients["终端"]
        A["管理后台 Web<br/>Vue 3 + Element Plus"]
        B["员工/客户端 H5<br/>Vue 3 + Vant 4"]
        C["微信小程序<br/>uni-app"]
    end
    subgraph Services["服务层"]
        D["Nginx<br/>静态托管 + /api 反代"]
        E["FastAPI 后端<br/>SQLAlchemy · Celery"]
        F["Celery 异步任务"]
    end
    subgraph Data["数据层"]
        G[("MySQL 8")]
        H[("Redis")]
        I["对象存储<br/>OSS / COS / 七牛"]
    end
    A & B & C --> D --> E
    E --> F
    E --> G
    E --> H
    E --> I
    F --> H
```

---

## 技术栈

| 层 | 技术 |
|----|------|
| 后端 | FastAPI · SQLAlchemy · Celery · Pydantic · Alembic |
| 数据库 / 缓存 | MySQL 8 · Redis |
| PC 管理后台 | Vue 3 · Element Plus · Pinia · ECharts · bpmn-js |
| 移动端 H5 | Vue 3 · Vant 4 |
| 小程序 | uni-app |
| 智能化 / 排产 | Google OR-Tools · Prophet · scikit-learn · OpenAI SDK |
| 部署 | Docker Compose · Nginx · Buildx（多架构） |

---

## 快速开始

### 环境要求

| 项 | 最低 | 推荐 | 说明 |
|---|---|---|---|
| CPU | 2 核 | 4 核 | 构建阶段 Node 与 pip 都吃 CPU |
| 内存 | 2 GB（**必须加 swap**） | 4 GB 以上 | 2 GB 机器直接并行构建会在前端 `npm run build` 处 OOM |
| 磁盘 | 20 GB | 30 GB | 镜像约 3.1 GB（mysql 1.1 + backend 1.77 + 双前端 0.16）+ 构建缓存 + 数据 |
| 软件 | Docker 20+ / Compose v2 | 最新稳定版 | 命令是 `docker compose`（v2 插件），不是 `docker-compose` |

> 上表不是估的：2 核 / 1.9 GB / 49 GB 的 Ubuntu 云主机实测——
> 直接 `docker compose up -d --build` 会在 `web-admin` 的 `npm run build` 处以
> exit 134（SIGABRT）中断，日志 `FATAL ERROR: Reached heap limit`。
> 按第 0 步加 swap、第 4 步串行构建后可通过，全量构建约 12~15 分钟。

### 方式一：Docker 一键启动（推荐）

一条命令拉起 5 个容器：`backend`（FastAPI）+ `mysql:8.0` + `redis:7` + `web-admin` + `web-h5`。
前端容器内置 Nginx，`/api` 就地反代到后端，不需要额外配前端。

#### 第 0 步：检查资源（内存 < 4 GB 必看）

```bash
nproc                 # 核数
free -h               # 内存与 swap
df -h /               # 磁盘剩余
```

内存不足 4 GB 时先加 swap（Linux 示例，加 4 GB）：

```bash
sudo fallocate -l 4G /swap2.img || sudo dd if=/dev/zero of=/swap2.img bs=1M count=4096
sudo chmod 600 /swap2.img && sudo mkswap /swap2.img && sudo swapon /swap2.img
free -h               # 确认 Swap 行已增加
```

#### 第 1 步：检查前置环境

```bash
docker --version                 # 需要 20+
docker compose version           # 需要 Compose v2（命令是 docker compose）
docker info > /dev/null && echo "Docker 已启动"
```

Linux 下当前用户不在 `docker` 组时，`docker` 命令会报
`permission denied while trying to connect to the Docker API`，两种处理：

```bash
sudo usermod -aG docker $USER && newgrp docker   # 推荐，重新登录后永久生效
# 或者：每条 docker 命令前加 sudo
```

Windows / macOS 请先安装并启动 **Docker Desktop**（Settings → Resources 建议分配 ≥4 GB 内存）。

检查默认端口是否被占用（被占用就走第 3 步改端口，不必停掉已有服务）：

```bash
# Linux / macOS
ss -lntp | grep -E ':(8000|8080|8081)\b' || echo "8000/8080/8081 均空闲"
# Windows PowerShell
netstat -ano | findstr ":8000 :8080 :8081"
```

#### 第 2 步：获取代码

```bash
git clone https://github.com/likele001/cenkor_mes.git
cd cenkor_mes
```

没有 git 时，在 GitHub 页面点 **Code → Download ZIP**，解压后进入目录即可。
内网 / 无外网环境请用离线安装包，见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) 的 1.5 节。

#### 第 3 步：生成根目录 `.env`（Docker 部署必做）

`docker-compose.yml` 只从**同目录（仓库根）**读取 `.env` 做变量插值：对外端口、`PUBLIC_BASE_URL`、`JWT_SECRET`、初始管理员口令都由这里提供。后端容器内的其余配置由 compose 的 `environment` 注入，**不要**把 `.env` 放进 `backend/`——`backend/.env` 只在下文「方式二：手动启动」时使用。

```bash
cp .env.example .env
# 生成强随机密钥（≥32 位）并直接写入
SECRET=$(python3 -c "import secrets;print(secrets.token_urlsafe(48))")
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=${SECRET}|" .env
```

再按现场改这几项（其余保持默认）：

```bash
sed -i "s|^PUBLIC_BASE_URL=.*|PUBLIC_BASE_URL=http://<服务器IP>:8080|" .env
sed -i "s|^H5_PUBLIC_BASE_URL=.*|H5_PUBLIC_BASE_URL=http://<服务器IP>:8081|" .env
# 初始管理员口令，默认 admin123；建议改成自己的，登录后再改一次强口令
sed -i "s|^ADMIN_INIT_PASSWORD=.*|ADMIN_INIT_PASSWORD=<自定义初始口令>|" .env
```

`.env` 关键项：

```ini
APP_PORT=8000                            # 后端 API 对外端口（容器内固定 8000）
WEB_ADMIN_PORT=8080                      # 管理后台对外端口（.env.example 里是注释态，默认 8080）
WEB_H5_PORT=8081                         # 员工 H5 对外端口（同上）
PUBLIC_BASE_URL=http://<服务器IP>:8080   # 部署到域名后改成 https://mes.example.com
H5_PUBLIC_BASE_URL=http://<服务器IP>:8081
JWT_SECRET=<48 位随机串>
ADMIN_INIT_PASSWORD=admin123             # 首启创建 admin 的初始口令，登录后请立即修改
```

> - `WEB_ADMIN_PORT` / `WEB_H5_PORT` 在 `.env.example` 里以 `#` 开头（注释态）。要换端口就把 `#` 去掉再改值，不写则用默认 8080 / 8081。
> - `PUBLIC_BASE_URL` 与 `H5_PUBLIC_BASE_URL` 影响扫码链接、分享与打印里的地址。留 `localhost` 时**手机扫码打不开**，必须改成服务器实际可达地址。
> - `ADMIN_INIT_PASSWORD`：容器以 `APP_ENV=prod` 启动，**不设置这个变量就不会创建默认管理员**，登录会报「账号或密码错误」。compose 默认填 `admin123`，建议在 `.env` 里换成自己的。
> - 不建 `.env` 也能启动：容器入口会自动生成**临时** JWT 密钥，但容器重启后密钥变化，所有用户需重新登录。正式环境务必配置固定密钥。

#### 第 4 步：启动

**内存 ≥ 4 GB**：直接跑，首次会拉基础镜像并构建前后端，通常 8~15 分钟。想实时看日志可去掉 `-d`。

```bash
docker compose up -d --build
```

**内存 2~4 GB（含已加 swap 的 2 GB 机器）**：串行构建，避免 pip 与 Node 同时抢内存。

```bash
COMPOSE_PARALLEL_LIMIT=1 docker compose up -d --build
```

前端镜像已默认给 Node 堆上限 `--max-old-space-size=2048`；机器内存更小时可再调高（配合 swap）：

```bash
NODE_OPTIONS=--max-old-space-size=3072 COMPOSE_PARALLEL_LIMIT=1 docker compose up -d --build
```

首启时后端会自动建表（`DB_AUTO_CREATE=true`）并按 `ADMIN_INIT_PASSWORD` 创建管理员（`DB_AUTO_SEED=true`）。

#### 第 5 步：确认就绪后再访问

```bash
docker compose ps                 # 5 个服务都应为 running，backend 显示 healthy
docker compose logs -f backend    # 看到 Application startup complete 即就绪，Ctrl+C 退出
curl http://localhost:8000/api/health
```

健康检查应返回 `"status":"ok"`、`"db":"up"`，`build` 与 `version` 为当前版本号：

```json
{"code":200,"msg":"","data":{"status":"ok","db":"up","build":"v2.3.8","version":"v2.3.8"}}
```

若返回 `"db":"down"` 或 503，说明 MySQL 还没就绪或连接失败，先看 `docker compose logs mysql`
（首启初始化数据目录需要 30~60 秒，`healthcheck` 会等它）。

#### 第 6 步：访问系统

| 服务 | 地址 | 说明 |
|------|------|------|
| 管理后台 | `http://<服务器IP>:8080` | 日常操作入口 |
| 员工 H5 | `http://<服务器IP>:8081` | 手机 / 平板扫码报工 |
| 后端 API | `http://<服务器IP>:8000` | 交互文档 `/docs` |
| 健康检查 | `http://<服务器IP>:8000/api/health` | 部署自检 / 监控探针 |

默认管理员：`admin` / `.env` 里的 `ADMIN_INIT_PASSWORD`（默认 `admin123`），**首次登录后请立即修改密码**。

云服务器还需在**安全组 / 防火墙**放行 8000、8080、8081；若只对外开 80/443，走下文「绑定域名与 HTTPS」的反向代理。

#### 第 7 步：注入演示数据（可选）

```bash
bash docker/scripts/init-demo.sh
```

脚本幂等，可重复执行；执行后可用演示账号 `123456` 登录体验完整业务数据。Windows 下请在 Git Bash / WSL 中执行 `.sh` 脚本。

#### 第 8 步：启用定时任务与异步任务（Celery）

**跳过这步系统能用，但以下功能不会自己跑**：

- 后台「系统 → 定时任务」里配置的 cron（自动补算工资、预警扫描、扩展包定时任务）
- 薪资批量补漏、异步报表导出（进队列后没人消费）

`docker-compose.yml` 默认只起 5 个容器，**不含 Celery worker 与 beat**。仓库根提供了叠加文件
`docker-compose.celery.yml`，直接叠在主 compose 上即可（7 个容器）：

```bash
# 首次：连 Celery 一起起
docker compose -f docker-compose.yml -f docker-compose.celery.yml up -d

# backend 已在跑时，只补 Celery
docker compose -f docker-compose.yml -f docker-compose.celery.yml up -d celery-worker celery-beat

# 确认（应看到 cenkormes_worker@<host> ready. 与 DatabaseScheduler loaded N enabled cron jobs）
docker compose -f docker-compose.yml -f docker-compose.celery.yml logs -f celery-worker celery-beat
```

该文件要点：

- **两个服务 `image:` 与 backend 同名**（`cenkor_mes-backend:latest`），三个容器共用一份 1.77 GB 镜像。只写 `build` 不给 `image` 时，compose 会为每个服务各建一份镜像，磁盘多吃 3.5 GB，还会出现「backend 更新了、celery 还在跑旧代码」的假象。
- worker 名必须以 `cenkormes_worker@` 开头（`-n cenkormes_worker@%h`）。后台「定时任务」页的「重启 Worker」只向这个前缀广播，改名后按钮失效。
- `celery-beat` 只能跑 1 份（多副本会重复触发同一 cron）；worker 可多副本。
- `DB_AUTO_CREATE` / `DB_AUTO_SEED` 置 `false`：建表与种子交给 backend，worker 不抢。

> 2 GB 内存机器同时跑 7 个容器会很紧（实测 1.2 GB 常驻 + swap 0.8 GB）。
> 有条件就把 Celery 放到独立机器，或用 systemd 托管（见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) 2.4 节）。

#### 部署后验收清单

五步全过再交给用户：

```bash
# 1) 容器：5（或 7）个 running，backend / mysql / redis 均 healthy
docker compose ps

# 2) 健康检查：db 必须是 up
curl -s http://127.0.0.1:8000/api/health

# 3) 管理后台与 H5 首页返回 200
curl -s -o /dev/null -w "admin %{http_code}\n" http://127.0.0.1:8080
curl -s -o /dev/null -w "h5    %{http_code}\n" http://127.0.0.1:8081

# 4) 登录接口能拿到 token（口令用 .env 里的 ADMIN_INIT_PASSWORD）
curl -s -X POST http://127.0.0.1:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin123"}' | head -c 120

# 5) 起了 Celery 才需要：worker 在线
docker exec cenkor_mes-celery-worker-1 celery -A app.celery_app inspect ping
```

上面五项是手点版；要一次性跑完（版本一致性、迁移版本、存储可写、Celery 活性、
关键配置）用自检脚本，它会自动识别 Docker / 裸装两种形态：

```bash
bash scripts/post-deploy-check.sh        # 有 FAIL 时退出码 1，可直接接监控
```

然后登录后台补基础数据：产品 / 工序 / 工价 → 客户 → 订单 → 工单 → 派工 → 扫码报工。

> **数据库版本管理**：`DB_AUTO_CREATE=true` 首启按模型建表后，会自动把
> `alembic_version` 标记为 head（v2.3.11 起），之后 `alembic upgrade head` 可直接用，
> `alembic current` 也能看出库结构对应哪个版本。
> 想完全走迁移初始化：`.env` 里设 `DB_AUTO_CREATE=false`，先只起 `mysql redis`，
> 再 `docker exec -it cenkor_mes-backend-1 alembic upgrade head`，最后起全部服务。

#### 日常运维

```bash
docker compose ps                       # 查看状态
docker compose logs -f backend          # 跟踪后端日志（web-admin / web-h5 / mysql 同理）
docker compose restart backend          # 只重启后端
docker compose stop                     # 停止，保留容器与数据
docker compose down                     # 停止并删除容器，保留数据卷
docker compose down -v                  # 连数据卷一起删除（会清空数据库与上传文件，谨慎）
```

数据持久化在 Docker 命名卷中：`mysql_data`（数据库）、`redis_data`（缓存）、`storage_data`（上传文件）。只要不执行 `down -v`，重建容器不会丢数据。

升级到新版本：

```bash
git pull
docker compose up -d --build                      # 低配机器加 COMPOSE_PARALLEL_LIMIT=1
docker compose -f docker-compose.yml -f docker-compose.celery.yml up -d --force-recreate celery-worker celery-beat
```

> 升级时**必须带上 `docker-compose.celery.yml` 叠加文件**：`celery-worker` / `celery-beat` 只定义在叠加文件里，
> 只用主 compose 文件操作时它们不在编排范围内，会作为孤儿容器继续跑旧镜像里的代码——这点很容易漏。
> 带上叠加文件后 `up -d` 会按新镜像自动重建（compose 比较镜像 ID）；`--force-recreate` 只是保险，不是必需。

升级前建议先备份数据库：

```bash
docker compose exec -T mysql mysqldump -uroot -proot --default-character-set=utf8mb4 \
  --single-transaction --routines --triggers cenkormes > backup_$(date +%F).sql
```

#### 国内网络加速（构建慢 / 卡在下载）

镜像源已做成构建参数，在 `.env` 里加两行即可，不用改 Dockerfile：

```ini
PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
NPM_REGISTRY=https://registry.npmmirror.com
```

然后重新构建：

```bash
COMPOSE_PARALLEL_LIMIT=1 docker compose build
docker compose up -d
```

> 海外 / 香港机器实测 pypi 与 npm 官方源都是几十毫秒、十几 MB/s，**不需要换源**。
> Docker Hub 拉取慢时可配 `/etc/docker/daemon.json` 的 `registry-mirrors`。

#### 一键启动失败排查

| 现象 | 原因与处理 |
|------|-----------|
| `permission denied ... Docker API` | 当前用户不在 `docker` 组。`sudo usermod -aG docker $USER && newgrp docker`，或命令前加 `sudo` |
| `port is already allocated` | 8000/8080/8081 被占用。在 `.env` 改 `APP_PORT` / `WEB_ADMIN_PORT` / `WEB_H5_PORT` 后重新 `docker compose up -d` |
| `web-admin` 构建 `exit code: 134` + `Reached heap limit` | **内存不足**（典型 2 GB 机器）。加 swap → `COMPOSE_PARALLEL_LIMIT=1` → 仍失败则调高 `NODE_OPTIONS=--max-old-space-size=3072`，见第 0 / 4 步 |
| 构建被 `Killed` / 整机卡死 | 同上，内存耗尽触发 OOM killer。加 swap、串行构建，构建期间别跑其它重任务 |
| 构建卡在 `npm install` / `pip install` | 网络问题。按「国内网络加速」在 `.env` 配源，或换网络重试；内网用离线安装包 |
| `mysql` 一直 `unhealthy` | 宿主机磁盘不足或 3306 数据卷异常。看 `docker compose logs mysql`，释放磁盘后 `docker compose restart mysql` |
| `backend` 反复重启 | 多为数据库连接失败或密钥配置异常。看 `docker compose logs backend`；确认 `.env` 未写坏 `DB_URL`、`JWT_SECRET` 长度 ≥32 |
| 登录报「账号或密码错误」（刚装完） | `.env` 的 `ADMIN_INIT_PASSWORD` 为空 → prod 下不创建管理员。填上口令后 `docker compose down -v && docker compose up -d`（会清空数据，仅限全新安装） |
| 8080 打开是 502 / 空白 | 后端尚未就绪。等 `docker compose ps` 中 backend 变为 healthy 后刷新 |
| 8080 能开但接口 404 | 前端容器没起或反代异常。`docker compose ps` 确认 `web-admin` 在运行，`docker compose logs web-admin` 看 Nginx 报错 |
| 大屏页面控制台刷 `WebSocket ... 404`（`/api/ws/dashboard`） | 入口 nginx 没转发 `Upgrade` 头，握手被当成普通 GET。容器内 nginx 已带 `/api/ws/` 段；若在宿主机又加了一层域名反代（宝塔/系统 nginx），**那一层也要配** `proxy_http_version 1.1` + `proxy_set_header Upgrade $http_upgrade` + `Connection "upgrade"` |
| 关于页点「立即升级」报「服务器错误」 | 旧版本在 Docker 里执行 git 命令失败（镜像没有 git）。升级到 v2.3.13+ 即可：Docker 部署会明确提示改用镜像升级，不再报 500 |
| `/api/health` 的 `build`/`version` 是 `unknown` | 镜像里缺 `VERSION` 文件（旧版本镜像）。升级到包含 `COPY VERSION /VERSION` 的版本即可 |
| 定时任务不执行 / 薪资批量补漏无反应 | 没起 Celery worker 与 beat，见第 8 步 |
| 升级后定时任务行为没变 | 多半是漏了 celery 叠加文件，celery 容器仍跑旧镜像。重建：`docker compose -f docker-compose.yml -f docker-compose.celery.yml up -d --force-recreate celery-worker celery-beat` |
| 手机扫码打不开 | `.env` 的 `PUBLIC_BASE_URL` / `H5_PUBLIC_BASE_URL` 还是 `localhost`，改成服务器实际地址后 `docker compose up -d` |

---

## 绑定域名与 HTTPS（Docker 部署 · 可选）

容器内 nginx 已内置「静态托管 + `/api` 反代」，默认通过 `IP:端口`（`8080` 管理后台 / `8081` H5 / `8000` API）访问。要对外使用**域名 + HTTPS**，在后端默认**不校验 Host** 的前提下，只需在宿主机加一层**入口代理**把域名转发到对应端口即可：

- **宝塔面板**：DNS 把两个子域名 A 记录指向服务器 IP → 添加两个站点绑定域名 → 各自在「反向代理」填 `http://127.0.0.1:8080`（管理后台）/ `http://127.0.0.1:8081`（H5）→ 站点 SSL 申请 Let's Encrypt 证书并强制 HTTPS。
- **系统 Nginx**：反代到 `127.0.0.1:8080 / 8081`，用 `certbot --nginx` 自动签发证书。
- 若在 `.env` 配置了 `TRUSTED_HOSTS`（Host 白名单），务必把域名加入，否则访问会被 403 拦截。
- 需要后端识别 HTTPS（避免生成 `http://` 链接）时，在入口反代追加 `proxy_set_header X-Forwarded-Proto https;`，并将 `PUBLIC_BASE_URL` / `H5_PUBLIC_BASE_URL` 指向 HTTPS 地址。

> 完整配置示例与 `TRUSTED_HOSTS` 说明见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) 第 4 节。

---

## 默认账号

| 账号 | 说明 |
|------|------|
| `admin` / `.env` 的 `ADMIN_INIT_PASSWORD`（默认 `admin123`） | 系统管理员，首启自动创建，**首次登录请立即修改密码** |
| `123456` | 演示数据账号（执行 `seed_demo.py` / `init-demo.sh` 后可用） |

> Docker 部署下容器以 `APP_ENV=prod` 启动，**没有 `ADMIN_INIT_PASSWORD` 就不会创建管理员**，
> 登录会报「账号或密码错误」。`.env.example` 与 `docker-compose.yml` 已默认填 `admin123`；
> 正式部署建议在 `.env` 里换成自己的初始口令，登录后再改一次强口令。

---

## 升级

| 部署形态 | 升级方式 |
|---|---|
| Docker（推荐） | 拉代码重建：`git pull` → `docker compose up -d --build`（低配加 `COMPOSE_PARALLEL_LIMIT=1`）→ 带叠加文件重建 celery：`docker compose -f docker-compose.yml -f docker-compose.celery.yml up -d --force-recreate celery-worker celery-beat`。三个应用服务都是本地 `build:`、没有可拉的 registry 镜像，`docker compose pull` 只会更新 mysql/redis 基础镜像。**不要用界面上的「在线升级」**——代码在镜像里，写进容器的文件会在容器重建后丢失，界面对 Docker 部署已禁用该按钮 |
| 裸装 / 面板托管 | 关于页「在线升级」可用：artifact 模式下载 Release 产物包、校验 SHA256、自动备份数据库、重启并健康校验；也可手动 `git pull`（或解包）→ `alembic upgrade head` → 重启 |

升级前先跑 `bash scripts/post-deploy-check.sh` 留一份基线，升级后再跑一次确认全 PASS。

---

## 常用配置（`.env`）

> 位置区分：Docker 部署改**仓库根 `.env`**（compose 只从这里读）；手动启动改 **`backend/.env`**（后端进程从工作目录读取）。

| 项 | 说明 |
|----|------|
| `JWT_SECRET` | JWT 密钥，生产必须 ≥32 位强随机串且不能是示例值；缺失或为示例值时容器入口只生成临时密钥（重启失效） |
| `APP_PORT` / `WEB_ADMIN_PORT` / `WEB_H5_PORT` | Docker 部署的对外端口 |
| `DB_URL` | MySQL 连接串 |
| `STORAGE_DRIVER` | 本地磁盘 / 阿里云 OSS / 腾讯云 COS / 七牛 |
| `REDIS_URL` / `CELERY_*` | 缓存与异步任务 |

---

## H5 智能中心（付费扩展）

员工端 `/ai-hub` 提供 6 个 AI 页面：工厂助手、数据预警、AI 数字员工、深度洞察、场景文书与智能帮助。能力来自 `backend/extensions/ai_*` 扩展，页面按扩展启用状态与角色权限点做门控：未开通提示前往应用市场，未授权提示联系管理员分配权限。

- **工厂助手**：多轮对话（`/chat` / `/agent` 续接 `conversation_id`）、会话历史查看 / 切换 / **重命名** / 删除、新建会话按首句**自动命名**、回答一键复制、会话导出 Markdown、历史抽屉**一键导出全部会话**（最多 30 个、串行拉取避免打到限流）、快捷问题与知识库帮助；发送失败保留原消息可一键重发，模型不可用时展示降级提示而不是空白气泡。
- **数据预警**：六维体检概览、**状态 / 严重程度 / 维度三重筛选**、**详情弹层**（关键事实 / 首次与最近出现 / 缓存的 AI 解读 / 强制重新解读 / 确认·解决·忽略·恢复待处理四种状态流转）、**多选批量处置**（`POST /alerts/batch-handle`，一次最多 50 条，去重并回传不存在的 id，含批量恢复）、**加载更多**（100 → 500 条上限）与当前列表导出 CSV；「扫描」「处置」仅对持有 `ext.ai_anomaly.manage` 的账号显示。
- **AI 数字员工**：只读巡检技能一键执行，执行前可填**巡检指令**（随结果一并留痕，方便复现「那次让它重点看什么」）、累计 / 近 24 小时执行量、执行日志与启用状态；日志抽屉支持按**技能**与**结果状态**（ok / degraded / error / locked）筛选。
- **深度洞察**：五路取数速览、按维度深度分析、历史分析记录回看（含完整报告、**一键复制**、单条**软删除**，以及**多选批量删除**（`POST /runs/batch-delete`，单次 ≤50 条、去重并回传不存在的 id），删除后不可恢复需二次确认）、当前历史**导出 CSV**（时间 / 维度 / 天数 / 摘要，带 BOM 可直接用 Excel 打开）。
- **场景文书**：场景清单与表单字段由后端 `/scenarios` 驱动，支持生成前的只读预览与历史文书归档；归档列表可按场景类型筛选、单份复制全文与分页加载更多。
- **知识库资料**：`/ai-docs` 只读浏览员工有权查看的制度、工艺与作业指导书；支持按标题/来源搜索、按业务域标签筛选、**按入库时间 / 最近更新 / 标题 / 篇幅排序**、**按向量化状态筛选**（可一键找出「还没向量化、问了也检索不到」的资料）、详情内**「同来源资料」**一键筛出同一份制度拆出的其它篇（`/docs` 的 `source` 参数走 LIKE，独立于标题搜索），分页加载更多，点开看全文并可一键复制；排序与筛选都下沉到后端（`/docs` 的 `sort` 走白名单、`vectorized` 走 0/1），不做本地重排，否则分页会错位；详情内可直接**「问这篇」**——检索限定在当前这篇文档内（`/ask` 的 `doc_id`），不再跨文档串味，答不出来时给的是「换个说法再问」而不是让你去补别的文档。列表与详情都走 `ai_knowledge` 的可见性规则（`scope` + `role_allowed`），越权文档不会出现在结果里，指定 `doc_id` 也不能绕过可见性（查不到即拒绝，不会退化成全库检索）。
- **智能帮助**：默认走 `ai_knowledge` 的 `/ask` 检索增强问答，可切「仅检索」调用 `/search` 查看命中片段与相关度；扩展未开通或停用时自动降级到 `ai_assistant/help` 基础帮助；提问历史分两层：本机保留最近 20 条**含答案**的记录可回填重看，服务端走 `/logs?mine=1` 只返回**本人**提问（按 `created_by` 过滤，换设备也能看到问过什么，答案不落库），点一条即重新提问。
- **今日概览**：首页顶部按权限聚合成三个数——健康分、待处理预警、近 24 小时执行量，点数字直接进对应页面；只向「当前用户能进」的扩展取数，任一接口失败就少一项、不会把首页拖成白屏，每次「重新检测」一并刷新并先清旧值（权限被收回后不留上一次的数字）。
- **最近使用**：智能中心首页记住本机最近进入的 4 个 AI 页面（只记路径、本机存储），一键回到上次干活的地方；入口若已未开通 / 停用 / 未授权则不展示，认证仍逐次校验，不靠本机记录放行。
- **扩展状态预检查**：`/h5/ai/extensions` 按登录用户一次返回各扩展的「已安装 / 已启用 / 已授权」三态，首页直接标注未开通 / 已停用 / 未授权并拦截跳转，不必逐页撞 403；接口不可用时退回本地权限判断。
- **字段口径**：后端 `_alert_out` 输出 `severity`，前端统一按 `severity`（兼容旧 `level`）渲染严重度，避免标签退化成「信息」。
- **多语言**：中 / 英 / 韩三语文案全部走 `frontend-h5/src/locales/*.ts`，`npm run check:i18n` 是构建门禁。

> 扩展未启用时页面显示锁定态并给出开通指引；飞书通知属于核心免费能力，不受扩展开关影响。管理端入口由扩展路由机制自动挂载（工作台 AI 卡片 + 全局助手悬浮按钮 + 「AI 模型」配置）。

---

## 项目结构

```
cenkormes/
├── backend/                 # FastAPI 后端
│   ├── app/                 #   ├─ api / core / models / schemas
│   │                        #   └─ crud / services / tasks
│   ├── alembic/             # 数据库迁移
│   ├── Dockerfile           # 后端镜像（已精简，纯 PyMySQL）
│   └── requirements.txt
├── frontend-admin-pro/      # PC 管理后台 (Vue 3 + Element Plus)
├── desktop/                 # 车间客户端（Tauri 2 + Rust 桌面壳）
│   ├── src-tauri/           #   Rust 壳：kiosk、自启、看门狗、设备指纹
│   ├── build.ps1            #   Windows 一键构建
│   └── build.sh             #   Linux / macOS 一键构建
├── frontend-h5/             # H5 移动端 (Vue 3 + Vant 4)
├── lightmes-miniapp/        # 微信小程序 (uni-app, 员工版)
├── docker/
│   ├── frontend/            # 前端多阶段构建镜像
│   ├── nginx/               # 前端容器 nginx 配置（/api 反代）
│   └── scripts/             # 容器入口 / 演示数据 / 离线导出
├── scripts/                 # 跨前端共用脚本：check-i18n.mjs / i18n-allowlist.json
├── docker-compose.yml       # 全栈一键部署（5 个容器）
├── docker-compose.celery.yml # 叠加文件：补 Celery worker / beat（7 个容器）
└── docs/                    # 部署指南等
```

---

## 桌面客户端（车间大屏 / 工位机）

`desktop/` 是 Tauri 2 + Rust 的桌面壳，同一个 exe 支持两种现场角色：车间看板（默认）与工位机（启动参数 `--mode=station`）。壳不含业务逻辑，页面复用 `frontend-admin-pro` 的构建产物，数据来自本仓库后端，所以三端要配套发版。

```powershell
.\desktop\build.ps1
```

产出 NSIS 安装包与免安装 exe，落在 `desktop/src-tauri/target/release/bundle/`。完整构建步骤、激活机制说明与现场部署要点见 [`desktop/README.md`](desktop/README.md)。

---

## 文档

- [部署指南 `docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) —— Docker 一键部署、手动部署、端口覆盖、Nginx 反代、离线安装包与多架构构建
- [发版与升级说明 `docs/RELEASE_PROCESS.md`](docs/RELEASE_PROCESS.md) —— 发版 SOP、CI 出包链路、产物包规格、客户机升级与回滚、排错手册
- [与商业版对比 `docs/cenkormes-vs-lightmes.html`](docs/cenkormes-vs-lightmes.html) —— 开源独立版与商业 SaaS 版的完整能力差异
- [桌面客户端构建与部署 `desktop/README.md`](desktop/README.md) —— Tauri 壳构建、安装包产出、现场 Kiosk 部署要点
- [安全公告 `SECURITY.md`](SECURITY.md) —— 安全策略与漏洞上报
- [版本说明 `VERSION`](VERSION)

---

## 生态与商业版

本仓库为 **开源独立版**（单租户私有部署，AGPL-3.0）。与之配套的商业 **SaaS 版** 采用多租户云模式并面向商用收费：

| 维度 | 开源独立版（本仓库 cenkormes） | 商业 SaaS 版 |
|------|------------------------------|--------------|
| 部署 | 单租户自部署 | 多租户云 SaaS |
| 许可 | ✅ 开源（AGPL-3.0） | 商业授权 |
| SaaS 平台层（租户/套餐/订阅） | ✕ | ✅ |
| AI 员工 / 行业模板 / 报价 | ✕ | ✅ |
| 核心制造闭环 | ✅ | ✅ |
| 飞书 / 钉钉 / 企微消息通道 | ✅ | ✅ |

完整差异见 [`docs/cenkormes-vs-lightmes.html`](docs/cenkormes-vs-lightmes.html)。

---

## 前端多语言（i18n）门禁

语言包在 `frontend-admin-pro/src/locales/` 与 `frontend-h5/src/locales/`，以 `zh-CN.ts` 为基准。
新增页面时若只写了 `t('a.b.c')` 却忘了补语言包，vue-i18n 会把 **key 本身**渲染到界面上，
而 TypeScript 类型检查和 `vite build` 都不会报错。因此仓库有一道独立门禁：

```bash
cd frontend-admin-pro    # 或 frontend-h5
npm run check:i18n       # 只读检查，退出码 0 = 通过
```

`npm run build` 与 `.github/workflows/ci.yml` 都会自动执行它（双重拦截，PR 红了不能合并）。

`scripts/check-i18n.mjs` 的检查项：

| 级别 | 检查项 | 说明 |
|------|--------|------|
| ERROR | `missing-key` | 源码 `t()` 引用的 key 在任一语言（含 ko-KR 运行时合并）中不存在 |
| ERROR | `pack-gap` | 某语言包缺少 `zh-CN` 已有的 key，防止「只补中文、其它语言半吊子」 |
| ERROR | `type-conflict` | `t()` 引用的 key 在语言包里是对象，会渲染成 `[object Object]` |
| ERROR | `placeholder` | 同一 key 各语言的 `{name}` 插值参数不一致 |
| ERROR | `locale-load` | 语言包无法编译加载 |
| WARN | `literal-key` | 源码里形如 `"a.b.c"` 的字符串疑似动态 key（权限码请用白名单排除） |
| WARN | `untranslated` | 某语言的长文案与英文完全相同，可能漏翻 |

约定：

- **只补中文不够**：`zh-CN` / `en-US` / `ko-KR` 三个包必须同时补，键集合以 `zh-CN` 为准；目标语言允许保留历史冗余键。
- 管理后台韩语运行时是 `deepMerge(en-US, ko-KR, ko-KR-shell)`，`*-shell.ts` 是补充包，不参与键集合对齐。
- 确认是误报的例外写进 `scripts/i18n-allowlist.json`（权限码、刻意保留英文的品牌名等），不要直接删检查。
- 机器可读报告：`node ../scripts/check-i18n.mjs --json report.json`；人工复核漏翻嫌疑：加 `--strict-untranslated`。

---

## 贡献

欢迎提交 Issue 与 Pull Request。请遵循既有代码风格，并在修改后运行后端测试：

```bash
cd backend && source venv/bin/activate
pytest tests
```

---

## 许可证与致谢

本项目采用 **AGPL-3.0** 开源协议，详见 [LICENSE](LICENSE)。

CenkorMES 构建于众多优秀开源项目之上。我们对以下第三方技术与组件致以谢意，并严格
按其上游许可证分发、保留版权声明：

### 后端

| 技术 | 官方站点 | 许可证 |
|------|----------|--------|
| FastAPI | https://fastapi.tiangolo.com/ | MIT |
| Uvicorn | https://www.uvicorn.org/ | BSD-3-Clause |
| SQLAlchemy | https://www.sqlalchemy.org/ | MIT |
| Alembic | https://alembic.sqlalchemy.org/ | MIT |
| Pydantic | https://docs.pydantic.dev/ | MIT |
| Celery | https://docs.celeryq.dev/ | BSD-3-Clause |
| PyMySQL | https://pymysql.readthedocs.io/ | MIT |
| Redis 客户端 | https://redis.io/ | MIT |
| Pillow | https://python-pillow.org/ | HPND |

### 前端

| 技术 | 官方站点 | 许可证 |
|------|----------|--------|
| Vue / Vue Router | https://vuejs.org/ | MIT |
| Pinia | https://pinia.vuejs.org/ | MIT |
| Element Plus | https://element-plus.org/ | MIT |
| Vant | https://vant-ui.github.io/vant/ | MIT |
| Apache ECharts | https://echarts.apache.org/ | Apache-2.0 |
| Tailwind CSS | https://tailwindcss.com/ | MIT |
| Vite | https://vitejs.dev/ | MIT |
| TypeScript | https://www.typescriptlang.org/ | Apache-2.0 |
| uni-app | https://uniapp.dcloud.net.cn/ | Apache-2.0 |

### 数据 / 算法 / 部署

| 技术 | 官方站点 | 许可证 |
|------|----------|--------|
| MySQL | https://www.mysql.com/ | GPLv2 / 商用 |
| Redis | https://redis.io/ | BSD-3-Clause |
| Nginx | https://nginx.org/ | BSD-2-Clause |
| Docker / Moby | https://www.docker.com/ | Apache-2.0 |
| Google OR-Tools | https://developers.google.com/optimization | Apache-2.0 |
| Prophet | https://facebook.github.io/prophet/ | MIT |
| scikit-learn | https://scikit-learn.org/ | BSD-3-Clause |
| OpenAI SDK | https://github.com/openai/openai-python | Apache-2.0 |
| 阿里云 OSS | https://help.aliyun.com/zh/oss/ | SDK: MIT |
| 腾讯云 COS | https://cloud.tencent.com/product/cos | SDK: MIT |

> 完整、逐条目的第三方依赖清单与许可证信息，请参阅
> [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。