<p align="center">
  <strong>简体中文</strong> · <a href="README.en.md">English</a>
</p>

![box-forge · AI Creative Studio｜日落号列车驶过海岸、山谷和城市的三张分镜](screenshots/sunset-express.jpg)

<h1 align="center">一张画布，串起分镜、图像、视频和配音</h1>

<p align="center">
  <a href="#核心功能"><strong>功能</strong></a> ·
  <a href="#分镜实战">演示</a> ·
  <a href="#本地试用">本地运行</a> ·
  <a href="#模型接入">模型</a> ·
  <a href="DEPLOYMENT.md">部署</a> ·
  <a href="LICENSE">MIT</a>
</p>

**box-forge 是一款可自托管的开源 AI 创作工作台。** 设计师可以用参考图改海报，视频创作者可以从分镜做出短片、配音或数字人口播。团队可以把常用流程存成模版，连同素材和提示词一起复用。

**三个镜头，只改中间那一张。** 把《日落号》第二镜的提示词从落日改成雪夜，点「运行全部」。提交前你就能看到，这次只生成 1 张图，脚本和另外两张分镜都沿用。

**[用 Docker 试跑《日落号》 →](#本地试用)** 自带画布和插画，无需 GPU、云账号或密钥。

## 核心功能

- **画布工作流**　拖入文本、图片、视频或作品库素材，连到生成节点。可以单跑一个节点，也能按依赖运行整张画布，提前查看调用次数和可沿用的结果。
- **图片生成与编辑**　从文字出图，用一张或多张参考图编辑构图、风格和细节。部分模型支持批量出图和透明背景。
- **视频生成与编辑**　用文字、首帧、首尾帧或多张参考图设计镜头，也可以上传已有视频进行编辑。
- **语音生成**　把旁白交给文字转语音模型，按语种挑选音色，调语速和情绪。部分模型支持用授权录音克隆音色。
- **数字人口播**　上传一张人物图，配上音频或直接输入台词，生成唇形同步的口播视频。
- **精灵拆分**　把一整张图标或游戏道具图去背、切分成独立的透明 PNG。可以单独下载，也能打包成 ZIP。

各模型支持的输入与参数不同，界面会随模型切换。数字人和精灵拆分有独立入口。

| 图片生成 · 对比同一项目的不同镜头 | 精灵拆分 · 导出 8 张独立贴纸 |
| :---: | :---: |
| [![图片生成工作台](screenshots/image-studio.png)](screenshots/image-studio.png) | [![精灵拆分工具](screenshots/sprite-extractor.png)](screenshots/sprite-extractor.png) |

## 分镜实战

> **创意简报**　用三个镜头，讲完一列红色列车从海边驶向城市的一天。画面采用复古旅行海报风格。

把「故事梗概」和「画面风格」接到文本节点，再把分镜脚本同时连到三个图片节点。每个镜头有自己的提示词，可以独立修改。

![画布实录，预览本次调用明细后，第二个镜头从落日变成雪夜，其余三个节点保留结果](screenshots/canvas-run.gif)

| 操作 | 本次调用 | 沿用结果 |
| --- | --- | --- |
| 首次运行 | 1 次文本、3 次图片 | 无 |
| 第二镜改为雪夜 | 1 次图片 | 脚本、海岸、城市 |
| 不改动，再次预览 | 0 次 | 全部 4 个节点 |

[查看画布大图](screenshots/canvas.png) · [查看运行前的调用明细](screenshots/run-preview.png)

修改上游脚本时，依赖它的镜头可能都要重跑。上表来自这张画布的实测。`Storyboard` 和 `Keyframe` 是随仓库提供的[本地模拟接口](examples/sunset-express/gateway.py)，按关键词返回预写脚本和原创插画。画布调度、结果复用和文件存储都由应用实际执行。

## 团队协作与作品管理

- **下次接着改。** 在「我的作品」里找到成图，查看提示词和参数，再次生成。画布作品可以直接跳回产出它的节点。
- **把流程交给同事。** 保存为模版后，同事可以预览流程、提示词与示例，带着输入素材和附件新建自己的画布。原画布保持不变。
- **找回想要的风格。** 在发现页按团队、项目、模型和标签筛选，收藏作品，复用提示词风格。接入向量模型后还能做语义搜索。
- **管理团队使用。** 按团队分配模型和功能权限，按项目、团队或成员查看并导出生成任务数和作品数。

## 本地试用

准备 Git 和带 Compose v2 的 Docker。首次构建需联网下载依赖。两套环境可以独立运行，任选其一即可。

### 复现上面的分镜演示

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose -f examples/compose.yml up -d --build
```

1. 打开 [localhost:5174](http://localhost:5174)，保留默认身份，点 **Dev Login**。进入「画布 → 模版库」，点「日落号 / Sunset Express → 通过模版新建画布 → 创建」。
2. 点击「故事梗概」，填入 `一列红色列车，从海边驶向城市。用三个镜头，讲完一天的旅程。` 在「画面风格」选择「复古旅行海报」。
3. 点「运行全部 → 开始运行」。等三张图出现后，点击「02 山谷」，把提示词改为 `大雪，蓝色暮光照在高架桥上。` 点击画布空白处保存。
4. 再点「运行全部 → 查看明细」，确认只生成一张。点「开始运行」，看落日换成雪夜。

[示例环境](examples/compose.yml)单独使用 5174 和 9010 端口、本地模拟接口及独立数据卷。用 `docker compose -f examples/compose.yml down` 停止。要接自己的模型，请使用下面的默认环境。

### 启动默认工作台

已克隆仓库的读者在项目根目录执行最后一行即可。

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose up -d --build
```

打开 [localhost:5173](http://localhost:5173)，保留预填的演示账号，点击 **Dev Login**。默认环境不加载《日落号》模版。

**试试生成和下载。** 进入「图片生成」，选择 `Mock Image (dev)`，输入任意提示词，点「开始锻造」。内置模拟模型会回显文本、绘制红色盒子或生成三秒示例视频，无需 AI 推理。

**拆一张贴纸图。** 打开「工具箱 → 精灵拆分」，上传仓库里的 [`examples/travel-stickers.png`](examples/travel-stickers.png)，保持默认参数，点击「开始提取」。你会得到 8 张可单独下载的透明 PNG，全程无需模型服务。

<details>
<summary>查看本地演示截图和常用命令</summary>

![模拟图片模型的生成界面](screenshots/generation.png)

[查看首页](screenshots/home.png) · [本地 API 文档](http://localhost:5173/docs)

```bash
docker compose ps -a
docker compose logs --tail=100 migrate api worker web
docker compose down
```

首次迁移容器 `migrate` 正常退出时显示 `Exited (0)`。停止后数据保存在 Docker 命名卷中。再次运行 `docker compose up -d` 即可。

</details>

> [!WARNING]
> 演示账号有管理员权限，开发登录允许自报身份。请只在可信本机使用，切勿把演示端口暴露到公网。对外部署请使用[生产配置](DEPLOYMENT.md#生产部署)。

## 模型接入

可同时使用多个服务。只配置需要的部分，**UCloud 可选**。真实调用可能产生费用，提示词和相关素材会发给你选择的服务。

| 任务 | 可选接入方式 | 代表模型 |
| --- | --- | --- |
| 文本与分镜 | OpenAI 兼容接口、UCloud | 自选聊天模型、Qwen、Gemini |
| 图片与编辑 | OpenAI 兼容文生图、UCloud | GPT Image、FLUX、Seedream、Qwen Image |
| 视频与编辑 | UCloud | Seedance、Kling、Veo、Wan、MiniMax H3 |
| 文字转语音 | UCloud | Qwen TTS、MiniMax Speech、IndexTTS |
| 数字人 | 可灵官方 API | Kling Avatar 标准版、专业版 |

[UCloud 适配器](box-forge-api/app/providers/ucloud/_registry.py) 当前启用 74 个调用入口，涵盖 30 个图片、36 个视频、6 个语音和 2 个文本入口。同一模型的不同生成方式分开计数。

通用接口支持纯文本聊天和单张文生图。编辑、视频、语音和数字人使用各自的专用接口。可用型号取决于服务商和账号权限。

**接入自己的网关。** 在默认工作台首次配置时将 [`.env.example`](.env.example) 复制为 `.env`，填入网关地址和上游模型名，再执行 `docker compose up -d`。

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_TEXT_MODELS=your-chat-model
BOX_FORGE_OPENAI_IMAGE_MODELS=your-image-model
```

只用文本时可留空图片模型，反之亦然。需要鉴权时请在本地填写密钥，切勿提交 `.env`。

## 自托管与开发

前端为 React + TypeScript，后端为 FastAPI + arq。Docker Compose 自带 PostgreSQL、Redis 和 RustFS，也可以使用独立的数据库和 S3 兼容存储。

[部署与模型配置](DEPLOYMENT.md) · [API 调用示例](DEPLOYMENT.md#调用-api) · [OpenAPI](box-forge-api/openapi.json) · [前端源码](box-forge-web) · [后端源码](box-forge-api) · [运行测试](DEPLOYMENT.md#运行测试)

## 参与项目

用 box-forge 做出了喜欢的工作流？欢迎在 [Issues](https://github.com/xiaobox/box-forge/issues) 分享脱敏的画布截图、希望接入的模型或遇到的问题。请勿上传密钥、私有素材和带签名的下载链接。

如果它帮你省下了一轮重复生成，欢迎给 [box-forge](https://github.com/xiaobox/box-forge) 点一颗 **Star**。

代码采用 [MIT 许可证](LICENSE)。第三方模型与服务遵循各自的使用条款。
