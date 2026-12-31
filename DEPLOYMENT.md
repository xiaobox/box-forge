# box-forge 部署与配置

[返回项目首页](README.md) · [English](DEPLOYMENT.en.md) · [创作手册](GUIDE.md) · [模型目录](MODELS.md) · [画布与团队](#画布与团队配置) · [接入生成模型](#接入生成模型) · [生产部署](#生产部署) · [运行测试](#运行测试)

## 本地运行

下文针对[默认工作台](README.md#启动默认工作台)。[《日落号》演示](README.md#复现上面的分镜演示)通过独立的 [Compose 文件](examples/compose.yml)启动，使用 5174 和 9010 端口以及独立的数据卷。演示环境只使用本机提供的脚本和插画，不读取默认工作台的模型配置。

从仓库根目录运行 `docker compose up -d --build`。打开 [localhost:5173](http://localhost:5173)，保留默认身份并选择 Dev Login。无需准备 `.env`。本地配置使用开发登录和公开的演示凭据，仅供可信本机使用。切勿通过隧道或反向代理公开开发环境。

首次启动前确认 5173、8000、5432、6379、9000 和 9001 端口可用。

Compose 启动 PostgreSQL 16（含 pgvector）、Redis 7、RustFS、API、worker 和网页。一次性的 `migrate` 容器退出码为 0 表示数据库初始化成功。存储服务在 Compose 网络中使用 `minio` 作为兼容服务名。

| 常用操作 | 命令或地址 |
| --- | --- |
| 查看服务状态 | `docker compose ps -a` |
| 排查启动和任务错误 | `docker compose logs --tail=100 migrate api worker web` |
| 查看 API 定义 | [Swagger UI](http://localhost:5173/docs) |
| 停止，保留数据 | `docker compose down` |
| 再次启动 | `docker compose up -d` |

数据库、队列和对象使用命名卷。删除卷会丢失本地数据。页面能打开但无法预览作品时，检查浏览器能否访问 `localhost:9000`。如需换端口，请同步修改映射和 `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL`。

### 本地常见问题

- **容器正常运行却看不到模型。** 使用预填的 `ou_demo_artist` 演示身份登录。其他用户需要获得团队权限。内置模拟模型在 Vite 开发模式且 `VITE_SHOW_MOCK_MODELS=true` 时可见。
- **切换服务后一直显示之前的模型。** 修改根目录的 `.env` 后执行 `docker compose up -d` 让服务读取新配置。如果还修改了源码，请加上 `--build`。重新加载网页。
- **需要更换端口。** 修改 [docker-compose.yml](docker-compose.yml) 里 `127.0.0.1:宿主机端口:容器端口` 的中间一项。更换 S3 端口时同步调整 `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL`。容器间继续使用服务名和容器端口。

## 画布与团队配置

两份主 Compose 共用以下设置。默认本机开发账号是系统管理员。正式部署可先用系统管理员登录，在「管理中心」建立团队和项目，分配成员，开放对应模型，再到「功能管理」为团队或个人开启画布。用户刷新页面后，在右上角确认身份。

| 环境变量 | Compose 默认值 | 调整时要注意什么 |
| --- | --- | --- |
| `BOX_FORGE_CANVAS_ENABLED` | `true` | 关闭时隐藏画布，相关接口返回 404。脱离 Compose 直接运行后端时默认关闭 |
| `BOX_FORGE_CANVAS_OPEN_TO_ALL` | `false` | 打开后所有已登录用户都能使用画布。调用具体模型仍受模型权限限制 |
| `BOX_FORGE_CANVAS_MAX_NODES` | `200` | 单张画布的节点上限，可配置 1–1000。降低前先检查已有画布和模版 |
| `BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS` | `60` | 运行状态的兜底扫描间隔，可配置 10–3600 秒 |
| `BOX_FORGE_CANVAS_BUILTIN_EXAMPLES_SYNC_ENABLED` | `false` | 有内置内容时由 API 同步到数据库和存储。公开版的《日落号》由独立的示例 Compose 提供 |
| `BOX_FORGE_MAX_IN_FLIGHT_GENERATIONS_PER_USER` | `3` | 同一用户排队中和运行中的任务共用名额。普通提交超限可能返回 409，画布会等名额 |

**访问范围**　模型权限控制成员可用哪些模型。功能管理控制能否进入画布。项目负责归类。项目名、团队名和私人收藏夹不会让公开作品变成私密作品。查看[管理中心操作](GUIDE.md#管理中心)与[内容可见范围](GUIDE.md#发现与收藏)。

**工具箱**　默认色键提取不需要 AI 服务。要用复杂背景去背，先准备与 rembg 兼容的 `isnet-general-use` 模型文件。开发环境将 `BOX_FORGE_MATTING_MODEL_PATH` 指向存放模型的目录（默认 `./models`），再设 `BOX_FORGE_SPRITE_MATTING_ENABLED=true` 并执行 `docker compose up -d --build`。生产环境使用 `BOX_FORGE_DATA_ROOT` 下的 `models/u2net`。目录挂载为只读，请事先放好文件。语音试听样本也需自行配置。

### 本地排错清单

| 现象 | 从哪里查起 |
| --- | --- |
| Dev Login 失败 | 确认打开了正确的端口，检查 `migrate` 是否正常结束和 `api` 是否健康。切勿为解决正式登录问题而开启开发登录 |
| 已经登录，找不到画布 | 检查总开关、成员和二级团队授权、管理员身份，再刷新页面。默认栈没有《日落号》模版 |
| 一直在排队 | 检查 `docker compose logs --tail=100 worker redis`，确认队列地址、worker 和并发名额 |
| 上传能成功，浏览器却看不到图 | 核对 S3 公开端点、桶的 CORS、浏览器来源与签名有效期。服务容器里的存储名称不能直接当浏览器地址 |
| 网关在宿主机可用，生成失败 | 分别确认 API 与 worker 的网络、鉴权、代理、路径前缀、返回格式和模型名。注意容器内的 `localhost` |
| 看不到配音或数字人 | 默认模拟服务只提供图片、视频和文本。接入对应服务后还需授权模型，重新加载模型目录 |

## 接入生成模型

如根目录尚无 `.env`，复制 [.env.example](.env.example) 为 `.env`。只填写需要的部分，保存后执行 `docker compose up -d`。密钥只交给后端，不要放入前端环境变量或提交到仓库。外部模型可能收费，提示词和相关素材会发送到配置的服务。

API 和 worker 必须使用相同的配置。新模型同样受团队模型权限控制，未分配团队的普通账号没有模型权限。

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/compat/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_PROXY=
BOX_FORGE_OPENAI_TEXT_MODELS=writer,local/chat:latest
BOX_FORGE_OPENAI_IMAGE_MODELS=paint
```

将示例替换为自己的 API 根路径及上游模型名。按需填入 Bearer 密钥和 HTTP 代理。根路径应包含所需的版本前缀，不含具体动作、用户信息、查询或片段。只有服务允许匿名调用时才留空密钥。模型按逗号分隔，留空的类别不注册。名称可含字母、数字、点、下划线、冒号、斜杠和短横线，加上平台前缀后最长 64 个字符。

- **画布文本生成**使用 `openai/text/writer`。向 `/chat/completions` 发送纯文本 POST 请求，读取 `choices[0].message.content`。
- **图片生成和画布图片节点**使用 `openai/image/paint`。向 `/images/generations` 发送 POST 请求，传入 `model`、`prompt` 和 `n=1`，读取单张 `data[0].b64_json`。支持 PNG、JPEG 和 WebP。

这两类入口每次接受最多 4000 字符的纯文字提示，不支持参考素材、额外模型参数或只返回图片 URL 的服务。网关需支持对应的请求与响应结构。上游模型名不带平台前缀。

容器访问宿主机上的模型服务时，Docker Desktop 可以使用 `http://host.docker.internal:端口/v1`。容器里的 `localhost` 指向容器自身。

### UCloud 与可灵

UCloud 可与兼容网关同时使用。填写 `BOX_FORGE_UCLOUD_API_KEY`，按需覆盖 `BOX_FORGE_UCLOUD_BASE_URL` 和 `BOX_FORGE_UCLOUD_PROXY`。密钥留空时不注册 UCloud 模型。视频、语音、参考图编辑及其他专用接口继续使用已有适配器。数字人直连可灵，需填写 `BOX_FORGE_KLING_ACCESS_KEY` 和 `BOX_FORGE_KLING_SECRET_KEY`。UCloud 监控和费用日报默认关闭。

使用 UCloud 生成但不希望自动打标和向量搜索发出额外请求时，请在配置密钥前设 `BOX_FORGE_DISCOVERY_PROVIDER=disabled`。如需避免所有真实推理费用，保留本地模拟配置并让所有外部模型密钥和网关地址留空。

## 打标和语义搜索

`BOX_FORGE_DISCOVERY_PROVIDER` 决定作品缩略图、提示词和搜索内容会发往哪里。配置生成模型不会自动把这些数据转给兼容网关。

| 取值 | 行为 |
| --- | --- |
| `disabled` | 只做数据库精确搜索，不调用打标、向量或重排模型 |
| `ucloud`（默认） | 使用 UCloud 的密钥、地址及代理，无密钥时只做本地搜索 |
| `openai` | 显式复用上面的兼容网关配置，可单独用于打标和搜索，必须填写根地址 |

自行选择 `openai` 时请同时设置下列模型名，不能假设网关提供默认型号。

- `BOX_FORGE_AUTO_TAG_MODEL` 需支持图文消息，`BOX_FORGE_AUTO_TAG_ADJUDICATOR_MODEL` 用于整理标签。关闭 `BOX_FORGE_AUTO_TAG_ENABLED` 会停止打标和补扫，检索由上面的独立选项控制。
- `BOX_FORGE_AUTO_TAG_EMBEDDING_MODEL` 需支持 `/embeddings` 和 `dimensions=1024`。切换向量模型后需重新计算存量向量，避免混用不同向量空间。
- `BOX_FORGE_SEARCH_RERANK_MODEL` 需要 `/rerank` 扩展，返回 `results[].index` 和 `relevance_score`。网关不提供此扩展时将变量显式设为空。

## 生产部署

[生产 Compose](docker-compose.prod-cloud.yml) 关闭开发登录和模拟模型，使用飞书 OAuth。请预先准备独立的数据库、对象存储、Redis 和域名。生产服务不应连接本地演示数据卷。

从 [.env.prod.example](.env.prod.example) 复制到 `.env.prod`，替换所有示例值，限制文件权限为 600。通过以下命令只验证配置，避免输出已展开的密钥。

```bash
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod config --quiet
```

1. 提供 PostgreSQL 16（支持 `vector` 和 `pg_stat_statements` 扩展）与 Redis 地址，分别写入 `BOX_FORGE_DATABASE_URL`、`BOX_FORGE_REDIS_URL`。数据库需要预先创建并支持相应迁移。每个环境使用独立的数据库、Redis 和存储空间。
2. 配置 `BOX_FORGE_S3_ENDPOINT_URL`、`S3_ACCESS_KEY`、`S3_SECRET_KEY`、`S3_BUCKET`、`S3_REGION` 和 `S3_USE_PATH_STYLE`，所有键都带 `BOX_FORGE_` 前缀。默认按路径寻址。启用虚拟主机寻址时需要桶名可用于 DNS，并关闭同源路径代理。
3. `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL` 用于浏览器和模型上游读取签名 URL。与服务端相同时可留空。端点是含协议、无桶名、无路径和结尾斜杠的地址。生产使用 HTTPS。存储应允许对象读写、删除、列表和服务端复制。
4. 生产默认 `BOX_FORGE_S3_MANAGE_BUCKET=false`，使用预建私有桶，不自动建桶或覆盖跨域规则。浏览器直连时须允许前端来源的 GET、PUT、HEAD，允许请求头 `*` 并暴露 ETag。开发默认自动管理。开启自动管理时仅在桶明确不存在时尝试创建，并根据 `BOX_FORGE_S3_CORS_ALLOWED_ORIGINS` 更新跨域规则。
5. 可选同源代理设置为 `BOX_FORGE_S3_PUBLIC_PROXY_PREFIX=https://你的域名/objects`，仅用于路径寻址。Caddy 从环境读取桶名和公网端点。可选 CLI 发布源 `BOX_FORGE_CLI_DOWNLOAD_ORIGIN` 填不含路径的 HTTPS 域名。未配置的路由返回 404。代理会剥离浏览器的 Cookie 和 Authorization。
6. 设置 `DOMAIN`、`LE_EMAIL`、飞书 OAuth、管理员、随机 JWT 密钥和监控访问凭据。Linux 服务器的持久化挂载点由 `BOX_FORGE_DATA_ROOT` 指定，默认 `/data`。如需使用监控服务，另行启用 `--profile monitoring`。该配置包含特权运行的 cAdvisor 和主机目录挂载，启用前请审查相关权限。

配置文件中的 `CHANGE_ME` 等均为示例，部署前务必更换。在独立数据库上验证迁移并做好备份。AI 去背需要额外依赖与自备的模型文件。默认的纯色背景提取不依赖这些文件。语音试听素材需自行准备。生产配置默认不载入演示画布。

### 第一次启动与验收

确认 DNS、80/443 端口、数据库备份、对象存储和飞书回调地址已经准备好。飞书回调使用前端的 `https://你的域名/callback`。`BOX_FORGE_FEISHU_ALLOWED_TENANT_KEYS` 可限制登录组织。`BOX_FORGE_ADMIN_FEISHU_OPEN_IDS` 中的账号每次登录都会获得系统管理员权限，请只保留必要的引导账号。修改前确保还有管理员可以登录。

```bash
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod ps -a
```

- 确认 `migrate` 和 `web-assets` 正常退出，`api`、`api2`、`worker`、`web` 已启动。Caddy 提供 HTTPS、静态资源与 API 代理。通过站点的 `/health` 检查入口。
- 使用正式登录，确认管理员和普通成员看到正确的模型与画布入口。可先用本地贴纸示例检查工具箱，验证上传和预览，无需付费推理。
- 升级前备份 PostgreSQL 与对象存储，记录镜像或 Git 版本。在副本上验证迁移和恢复，保留与数据库版本匹配的旧镜像。更新前给运行中的长任务留出完成时间。
- 监控配置包含 Prometheus、Grafana、Loki、Promtail、Node Exporter 和 cAdvisor。UCloud 监控与费用报告使用单独凭据，默认停用。排错时先移除令牌、签名 URL、用户素材与个人信息再共享日志。

## 调用 API

使用默认演示环境时，在项目根目录运行 `python3 examples/first_image.py` 即可生成并下载图片。详见[可执行示例和权限说明](API.md)。

服务启动后可以通过 [Swagger UI](http://localhost:5173/docs) 或 [OpenAPI 文件](box-forge-api/openapi.json) 查看请求参数。要把生成任务接入自己的工具，可以在「设置 → API Tokens」创建个人访问令牌，选择名称与有效期。执行下方示例需要 `models:read`、`generation:create`、`generation:read` 和 `asset:download`。令牌只显示一次，请妥善保存。

1. 带上 `Authorization: Bearer <token>` 请求 `GET /api/v1/models`，选择当前账号可用的模型和参数。
2. 向 `POST /api/v1/generations` 提交生成任务。下方请求体仅适用于启用模拟图片模型的本地实例。
3. 使用返回的任务 ID 查询 `GET /api/v1/generations/{id}`。任务成功后，从 `output_asset_ids` 取得作品 ID，再请求 `GET /api/v1/assets/{asset_id}/download-url`，通过响应中的 `download_url` 下载图片。请勿公开含签名的链接。

```json
{
  "kind": "text_to_image",
  "model_id": "mock/image",
  "prompt": "石墨灰方盒，盒盖悬起，里面透出浅黄绿色的光",
  "params": { "n": 1 }
}
```

## 运行测试

前端需要 Node.js 22 和 pnpm 10。后端需要 uv、Python 3.12、FFmpeg 和可创建独立测试库的本地 PostgreSQL。先启动上面的 Compose 服务。测试数据库默认名为 `box_forge_test`，请勿指向业务库。

```bash
(cd box-forge-web && pnpm install --frozen-lockfile && pnpm build && pnpm test)
(cd box-forge-api && uv sync --locked && uv run pytest)
```
