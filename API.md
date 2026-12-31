# 用脚本生成并下载第一张图

[项目首页](README.md) · [English](API.en.md) · [创作手册](GUIDE.md) · [模型目录](MODELS.md) · [OpenAPI](box-forge-api/openapi.json)

## 不用密钥的本地示例

在仓库根目录启动[默认工作台](README.md#启动默认工作台)，再用 Python 3 运行这个标准库示例。它只连接默认本机端口，固定选用 `mock/image`。如果模拟模型不可用，脚本会直接退出。

```bash
docker compose up -d --build
python3 examples/first_image.py
```

[完整源码](examples/first_image.py)使用同一个本地演示身份登录，读取可用模型，提交一次任务，轮询状态，然后把一张 640 × 640 的 PNG 存到当前目录。文件名为 `box-forge-<作品 ID>.png`。在 [我的作品](http://localhost:5173/library) 用默认演示账号也能看到它。每次执行都会新建一条本地任务。

**使用个人令牌试一次**　从「头像 → 设置 → API Tokens → 创建 token」输入名称并选择有效期。复制只显示一次的令牌。以下命令会在终端隐藏输入，不需要把令牌写进脚本或命令行。只输入本机实例创建的令牌。

```bash
python3 examples/first_image.py --token
```

用完在同一页撤销。令牌继承所属账号的模型与数据访问限制，停用账号会影响其令牌。不要将令牌、会话、带签名的链接或含凭据的日志附到公开 Issue。

## 一次任务怎么走

应用内请求前缀为 `/api/v1`。令牌放在请求头 `Authorization: Bearer <token>`。开发时可查阅[本机交互文档](http://localhost:5173/docs)和[静态接口定义](box-forge-api/openapi.json)。

1. `GET /models`<br>
   按 `kind` 找模型，读取 `model_id`、可选参数、默认值与素材槽
2. `POST /generations`<br>
   保存返回的任务 `id`
3. `GET /generations/{id}`<br>
   查看 `status` 和 `output_asset_ids`。一个任务可能产出多件素材
4. `GET /assets/{asset_id}/download-url`<br>
   取短时有效的 `download_url`
5. 对签名地址发 GET<br>
   读取原文件。此请求不携带平台令牌，链接过期后重新执行第 4 步

第 2 步可用下面的请求体。任务创建后直接查询原任务，避免把轮询写成反复提交。

```json
{
  "kind": "text_to_image",
  "model_id": "mock/image",
  "prompt": "A studio box with a floating lid",
  "params": { "n": 1 }
}
```

`queued` 和 `running` 表示仍在处理。`succeeded` 后下载结果。处理批量任务时还要考虑 `partial`，先检查已返回的作品 ID。遇到 `failed` 或 `cancelled` 时停止轮询，查看错误与已有结果。网络超时后先查原任务，避免重复计费。

## 权限与素材

网页创建令牌时填写名称和到期时间，后台使用默认权限集合。需要更小的权限范围时，带网页会话调用 `POST /api/v1/api-tokens`，在 `scopes` 中显式传入下列权限的子集。

| 权限 | 用途 |
| --- | --- |
| `models:read` | 获取模型目录和可用性 |
| `generation:create` | 创建生成任务，修改有权修改的任务归属 |
| `generation:read` | 读取任务列表、任务详情和发现页数据 |
| `asset:upload` | 申请素材上传地址 |
| `asset:download` | 读取有权访问的素材详情和下载地址 |

脚本生成并下载模拟图片需要除 `asset:upload` 外的四项。令牌管理、画布、画布模版和功能管理等接口要求网页会话。OpenAPI 展示了网页也在使用的路径，个人令牌只适用于获准的接口。

**带参考图的任务**　选支持参考素材的模型。先对 `POST /assets/upload-url` 提交 `filename`、`mime_type`、实际字节数 `size_bytes` 和 `kind`。取得 `asset_id` 与 `upload_url` 后，用 PUT 把原始字节上传到签名地址，保持 Content-Type 一致，移除平台 Authorization 头。上传成功后才将作品 ID 按槽位顺序放入生成请求的 `input_asset_ids`。不要给纯文字模拟或通用文生图入口硬塞参考图。

## 常用接口地图

- **身份与模型**  当前账号、可见模型、可用性<br>
  `/auth/me`、`/models`、`/models/availability`
- **作品与项目**  作品历史、项目筛选和归类<br>
  `/generations`、`/generations/project-facets`、`/projects`
- **发现**  随机作品流、筛选项、关键词和标签。列表请求需带 `seed`，例如 `?seed=sunset-express`<br>
  `/discover/feed`、`/discover/facets`、`/discover/keywords`、`/discover/tags`
- **复用**  风格预设、收藏夹及收藏作品<br>
  `/prompt_templates`、`/collections`、`/favorites/feed`
- **画布**  网页会话中的模型目录、画布和模版<br>
  `/canvas/models`、`/canvases`、`/canvas-templates`
- **运行**  网页预览、确认执行与状态回读<br>
  `/canvases/{id}/runs/preview`、`/canvases/{id}/runs`、`/canvases/{id}/state`
- **进度**  服务端事件流，分别驱动任务、铃铛、发现页和画布<br>
  `/sse/generations/{id}`、`/sse/user/notifications`、`/sse/discover/events`、`/sse/canvases/{id}/events`
- **工具**  拆分配置与提取、音色或文案试听<br>
  `/toolkit/sprite/config`、`/toolkit/sprite/extract`、`/tts/voice-preview`、`/tts/preview`
- **运营**  有权限的管理员查看用量、团队和功能<br>
  `/admin/usage/stats`、`/admin/teams`、`/admin/features`

不要把用户上传的素材误当成公开数据。真实模型请求、付费试听、打标与向量服务可能把内容发送给对应供应商。部署时请核对[服务端配置](DEPLOYMENT.md)。

## 常见问题

| 现象 | 先检查 |
| --- | --- |
| 本机连接失败 | 在仓库目录运行 `docker compose ps -a`，确认网页、API、worker、存储已启动，迁移容器正常退出 |
| 401 或 403 | 检查令牌是否过期或撤销、成员是否停用、权限是否齐全，以及接口是否要求网页会话 |
| 422 | 按当前 `/models` 返回的输入槽、长度和参数重新构造请求 |
| 一直排队 | 查看 `docker compose logs --tail=100 worker redis`，确认队列、并发和 worker 状态 |
| 已完成却下载失败 | 重新申请签名 URL，确认访问端能到达对象存储的公开端点 |
