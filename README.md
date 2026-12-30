# box-forge

一个支持自托管的 AI 创作工作台。可以在画布上连接文本、图片、视频和语音节点，按依赖运行任务，管理作品、提示词和团队的模型权限。默认使用红黑深色主题，也可以切换到浅色或跟随系统。

![box-forge 红黑主题首页](screenshots/home.png)

前端使用 React 和 TypeScript，后端使用 FastAPI 和 arq。PostgreSQL 保存任务与作品记录，Redis 负责任务队列和事件通知，媒体文件存放在 S3 兼容存储中。

## 本地快速开始

准备好 Git 和带 Compose v2 的 Docker，确保本机的 5173、8000、5432、6379、9000 和 9001 端口可用。首次构建需要联网下载镜像和依赖，无需云账号或模型密钥。

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose up -d --build
```

1. 打开 [localhost:5173](http://localhost:5173)，保留预填的 `ou_demo_artist`，点击 **Dev Login**。
2. 进入「图片生成」，选择 **Mock Image (dev)**，输入任意提示词并提交。到「我的作品」查看或下载红色盒子示例图。
3. 也可以试试 **Mock Video (dev)** 的三秒短片，或在画布里使用 **Mock Text (dev)** 回显文本。这些模型只用于体验工作流，不执行 AI 推理。真实模型接入方式见下文。

> **开发登录仅限可信本机。** 演示身份是管理员，开发凭据公开且可预测。服务端口默认只绑定 127.0.0.1。请勿将这套配置通过端口转发、隧道或反向代理开放给其他人。

下图是演示账号在本机一次生成四张示例图的结果。

![图片生成工作台，左侧为提示词与参数，右侧为刚完成的四张本地示例图](screenshots/generation.png)

Compose 启动 PostgreSQL 16（含 pgvector）、Redis 7、RustFS、API、worker 和网页。一次性的 `migrate` 容器退出码为 0 表示数据库初始化成功。存储服务在 Compose 网络中使用 `minio` 作为兼容服务名。

| 常用操作 | 命令或地址 |
| --- | --- |
| 查看服务状态 | `docker compose ps -a` |
| 排查启动和任务错误 | `docker compose logs --tail=100 migrate api worker web` |
| 查看 API 定义 | [Swagger UI](http://localhost:5173/docs) |
| 停止，保留数据 | `docker compose down` |
| 再次启动 | `docker compose up -d` |

数据库、队列和对象使用命名卷。删除卷会丢失本地数据。页面能打开但无法预览作品时，检查浏览器能否访问 `localhost:9000`。如需换端口，请同步修改映射和 `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL`。

## 连接真实模型

首次自定义配置时把 [.env.example](.env.example) 复制为根目录的 `.env`，仅填写要启用的项目。保留现有的 `.env`。修改后执行 `docker compose up -d --build`。密钥只交给后端，不要放入前端环境变量或提交到仓库。外部模型可能收费，提示词和相关素材会发送到配置的服务。

API 和 worker 必须使用相同的配置。新模型同样受团队模型权限控制，未分配团队的普通账号没有模型权限。

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/compat/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_PROXY=
BOX_FORGE_OPENAI_TEXT_MODELS=writer,local/chat:latest
BOX_FORGE_OPENAI_IMAGE_MODELS=paint
```

将示例替换为自己的 API 根路径及上游模型名。按需填入 Bearer 密钥和 HTTP 代理。根路径应包含所需的版本前缀，不含具体动作、用户信息、查询或片段。只有服务允许匿名调用时才留空密钥。模型按逗号分隔，留空的类别不注册。名称可含字母、数字、点、下划线、冒号、斜杠和短横线，加上平台前缀后最长 64 个字符。

| 入口 | 例子 | 接口要求 |
| --- | --- | --- |
| 画布文本生成 | `openai/text/writer` | POST `/chat/completions`，纯文本输入，读取 `choices[0].message.content` |
| 图片生成、画布图片节点 | `openai/image/paint` | POST `/images/generations`，传 `model`、`prompt`、`n=1`，读取单张 `data[0].b64_json`，支持 PNG、JPEG、WebP |

这两类入口每次接受最多 4000 字符的纯文字提示，不支持参考素材、额外模型参数或只返回图片 URL 的服务。网关必须支持表中的请求与响应结构。上游模型名不带平台前缀。

容器访问宿主机上的模型服务时，Docker Desktop 可以使用 `http://host.docker.internal:端口/v1`。容器里的 `localhost` 指向容器自身。

UCloud 可与兼容网关同时使用。填写 `BOX_FORGE_UCLOUD_API_KEY`，按需覆盖 `BOX_FORGE_UCLOUD_BASE_URL` 和 `BOX_FORGE_UCLOUD_PROXY`。密钥留空时不注册 UCloud 模型。视频、语音、参考图编辑及其他专用接口继续使用已有适配器。数字人仍需独立的可灵凭据。UCloud 监控和费用日报默认关闭。

### 打标和语义搜索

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

## 生产基础设施

从 [.env.prod.example](.env.prod.example) 复制到 `.env.prod`，替换所有示例值，限制文件权限为 600。通过以下命令只验证配置，避免输出已展开的密钥。

```bash
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod config --quiet
```

1. 提供 PostgreSQL 16（启用 vector 和 pg_stat_statements 扩展）与 Redis 地址，分别写入 `BOX_FORGE_DATABASE_URL`、`BOX_FORGE_REDIS_URL`。数据库需要预先创建并支持相应迁移。每个环境使用独立的数据库、Redis 和存储空间。
2. 配置 `BOX_FORGE_S3_ENDPOINT_URL`、`S3_ACCESS_KEY`、`S3_SECRET_KEY`、`S3_BUCKET`、`S3_REGION` 和 `S3_USE_PATH_STYLE`，所有键都带 `BOX_FORGE_` 前缀。默认按路径寻址。启用虚拟主机寻址时需要桶名可用于 DNS，并关闭同源路径代理。
3. `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL` 用于浏览器和模型上游读取签名 URL。与服务端相同时可留空。端点是含协议、无桶名、无路径和结尾斜杠的地址。生产使用 HTTPS。存储应允许对象读写、删除、列表和服务端复制。
4. 生产默认 `BOX_FORGE_S3_MANAGE_BUCKET=false`，使用预建私有桶，不自动建桶或覆盖跨域规则。浏览器直连时须允许前端来源的 GET、PUT、HEAD，允许请求头 `*` 并暴露 ETag。开发默认自动管理。开启自动管理时仅在桶明确不存在时尝试创建，并根据 `BOX_FORGE_S3_CORS_ALLOWED_ORIGINS` 更新跨域规则。
5. 可选同源代理设置为 `BOX_FORGE_S3_PUBLIC_PROXY_PREFIX=https://你的域名/objects`，仅用于路径寻址。Caddy 从环境读取桶名和公网端点。可选 CLI 发布源 `BOX_FORGE_CLI_DOWNLOAD_ORIGIN` 填不含路径的 HTTPS 域名。未配置的路由返回 404。代理会剥离浏览器的 Cookie 和 Authorization。
6. 设置 `DOMAIN`、`LE_EMAIL`、飞书 OAuth、管理员、随机 JWT 密钥和 监控访问凭据。Linux 服务器的持久化挂载点由 `BOX_FORGE_DATA_ROOT` 指定，默认 `/data`。如需使用监控服务，另行启用 `--profile monitoring`。该配置包含特权运行的 cAdvisor 和主机目录挂载，启用前请审查相关权限。

生产部署参考 [docker-compose.prod-cloud.yml](docker-compose.prod-cloud.yml)。该配置使用飞书 OAuth，关闭开发登录和模拟模型。配置文件中的 `CHANGE_ME` 等均为示例，部署前务必更换。在独立数据库上验证迁移并做好备份。AI 去背需要额外依赖与自备的模型文件。语音试听素材和预置画布示例不随源码分发。

## 运行测试

前端需要 Node.js 22 和 pnpm 10。后端需要 uv、Python 3.12、FFmpeg 和可创建独立测试库的本地 PostgreSQL。先启动上面的 Compose 服务。测试数据库默认名为 `box_forge_test`，请勿指向业务库。

```bash
(cd box-forge-web && pnpm install --frozen-lockfile && pnpm build && pnpm test)
(cd box-forge-api && uv sync --locked && uv run pytest)
```

## 许可

项目代码采用 [MIT 许可证](LICENSE)。第三方模型和服务需按各自条款使用。
