<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

![box-forge · AI Design Studio｜《日落号》海岸、山谷、城市三张旅行海报](screenshots/sunset-express.jpg)

<h1 align="center">开源 AI 设计工作台</h1>

<p align="center">
  <strong>从一张参考图到一组海报、一段视频和一条旁白。每个镜头都能单独改。</strong>
</p>
<p align="center">
  <a href="#本地试用"><strong>Docker 免密钥试用</strong></a> ·
  <a href="#创作工具">功能一览</a> ·
  <a href="GUIDE.md">创作手册</a> ·
  <a href="MODELS.md">模型目录</a> ·
  <a href="API.md">API</a> ·
  <a href="DEPLOYMENT.md">自托管</a> ·
  <a href="LICENSE">MIT</a>
</p>

**box-forge 是为设计师和创作团队打造的自托管工作台。** 收藏一张海报，沿用它的画风做三张分镜，用首尾帧决定镜头怎么开始、怎么结束，再给角色配音或制作数字人口播。每个工具都能单独用。需要反复改稿时，把素材和生成步骤连成画布，存为团队模版。

## 三个镜头，只改第二个

> “海岸和城市这两张定了。中间那座桥，能不能试试下雪的傍晚？”

打开《日落号》的画布，把「02 山谷」的提示词改成雪夜。点 **运行全部 → 查看明细**，你会在提交前知道，**这次只需要再生成一张图**。

[![画布操作实录。保留脚本、海岸和城市，山谷从落日切换为雪夜](screenshots/canvas-run.gif)](screenshots/canvas-run.gif)

| 画布上的改动 | 预计调用 | 保留的结果 |
| --- | --- | --- |
| 首次运行整张画布 | **4 次** · 1 份脚本和 3 张分镜 | 从头开始 |
| 只修改山谷的提示词 | **1 次** · 1 张分镜 | 脚本、海岸、城市 |
| 满意了，再预览一次 | **0 次** | 全部 4 个结果 |

**[在本机跑一遍 →](#复现上面的分镜演示)**　[浅色画布](screenshots/canvas-light.png) · [深色画布](screenshots/canvas.png) · [运行明细](screenshots/run-preview.png)

上表来自随仓库提供的[本地演示](examples/sunset-express)。插画和脚本预先备好，调度、改稿、结果沿用和存储由应用实际执行。无需 GPU、云账号或 API 密钥。换掉上游脚本会影响依赖它的镜头，运行前请核对明细。

## 创作工具

### 找一张参考，做出一组图

在首页的灵感墙浏览团队作品，进 **发现** 按项目、团队、模型、关键词、用途、风格或色调找图。打开作品可以看提示词、参数和同批结果。把喜欢的图分进收藏夹，点「做同款」沿用允许复用的设置。可选的自动打标、向量搜索和重排，让「雪夜里的列车」也能找到描述相近的画面。

| [参考与检索](GUIDE.md#发现与收藏) | [图片生成与编辑](GUIDE.md#图片生成与编辑) |
| :---: | :---: |
| [![从发现页筛选旅行海报](screenshots/discover.png)](screenshots/discover.png) | [![对照一个项目里的图像版本](screenshots/image-studio.png)](screenshots/image-studio.png) |

- **海报与产品图**　从文字起稿，或粘贴、拖入多张参考图，分别指定主体、构图和光线。按模型选比例、尺寸、质量、种子和出图数量。支持透明底的模型可以直接出贴纸和独立素材。
- **[风格库](GUIDE.md#风格库)**　把经常复用的画风、负向词和标签保存成个人或公开预设，适用于指定项目或全部项目。换一张产品图时，只改主体描述。
- **[精灵拆分](GUIDE.md#精灵拆分)**　把一整张游戏道具、表情或贴纸图去背，调节边缘、最小面积和留白，逐件下载透明 PNG 或打包 ZIP。仓库里的[示例图](examples/travel-stickers.png)可以拆出 8 件，默认色键模式完全在本地处理。

### 从脚本到动态画面和声音

| 想交付什么 | 在工作台里怎么做 |
| --- | --- |
| [分镜脚本](GUIDE.md#画布) | 在画布让文本模型读简报、参考图或一段视频。把写好的脚本分给图片、视频和旁白节点 |
| [视频镜头](GUIDE.md#视频生成与编辑) | 文生视频，或指定首帧、首尾帧、参考图、参考视频。控制时长、运镜、画幅和声音。部分模型可以逐镜写提示词和时长 |
| [修改过的片段](MODELS.md#视频编辑) | 上传原片或从作品详情进入编辑，配合参考图改造场景，选择原声策略，继续下一轮编辑 |
| [旁白与角色台词](GUIDE.md#语音生成) | 按语种选音色、试听、插入停顿、校正读音，调语速、情绪和音调。部分模型支持多音色混合、音效或授权录音克隆 |
| [数字人口播](GUIDE.md#数字人) | 一张形象图配录音，或直接写台词、选音色、试听，再用表演提示控制人物动作与表情 |

各模型支持的素材和参数不同。视频编辑、语音和数字人需要对应服务。[对照输入规格与模型能力 →](MODELS.md)

<details>
<summary><strong>对照四个创作界面</strong></summary>

从左到右依次为参考图编辑、首尾帧视频、语音和数字人。点开可查看大图。截图展示配置过程，没有向这些模型提交生成任务。

<p align="center">
  <a href="screenshots/image-edit.png"><img src="screenshots/image-edit.png" alt="参考图编辑" width="24%"></a>
  <a href="screenshots/video.png"><img src="screenshots/video.png" alt="视频首尾帧" width="24%"></a>
  <a href="screenshots/speech.png"><img src="screenshots/speech.png" alt="语音控制" width="24%"></a>
  <a href="screenshots/avatar.png"><img src="screenshots/avatar.png" alt="数字人口播" width="24%"></a>
</p>
</details>

### 把一次创作保存为可改稿的画布

**九种节点**可自由组合。用上传、资源库、文本和 Dropdown 准备素材与可选项，用文本、图片、视频、语音生成节点产出内容，用便签标明改稿要求。连线传递输入，提示词里的 `@` 可以指向具体素材。

- **试一张**　单独运行某个节点。画布支持框选、撤销重做、缩略图定位、自动保存、复制和置顶。
- **跑一组**　预检素材规格、参数和依赖，确认调用次数。任务按依赖推进，超出并发时排队。失败会阻止依赖它的下游，独立分支可以继续。可以停止后续提交。
- **交给团队**　发布[画布模版](GUIDE.md#画布模版)，预览流程、附件和示例结果。同事套用后得到自己的画布和输入素材副本，可以从空画布应用，也能直接新建。原稿由你保留。

| [复用项目的美术风格](GUIDE.md#风格库) | [从一张图拆出八件素材](GUIDE.md#精灵拆分) |
| :---: | :---: |
| [![公开风格和个人预设](screenshots/presets.png)](screenshots/presets.png) | [![检查八件独立的透明贴纸](screenshots/sprite-extractor.png)](screenshots/sprite-extractor.png) |

## 作品与团队

- **[任务与通知](GUIDE.md#任务与通知)**　顶栏追踪运行中的任务，铃铛和可选的桌面通知提醒完成。可以从消息回到作品或正在运行的画布节点。
- **[我的作品](GUIDE.md#我的作品)**　按类型、时间、项目、画布来源找回图片、视频、数字人、语音和文本。按单件或同次任务浏览，下载、重新归类、批量删除，或带着旧参数再次生成。画布产出可以跳回源节点。
- **[管理中心](GUIDE.md#管理中心)**　管理项目、两级团队、成员与角色、账号启停、模型权限、功能开放和画布模版。可按团队或成员开通画布。按项目、团队和个人分别统计任务数与作品数，查看成员作品并导出报告。首页锻造榜支持日、周、月切换。
- **[外观](GUIDE.md#工作台)**　登录页和顶栏都能一键切换浅色、深色、跟随系统。偏好保存在当前浏览器。

| [作品库 · 找回来源](screenshots/library.png) | [使用统计 · 看项目产出](screenshots/usage.png) |
| :---: | :---: |
| [![深色作品库](screenshots/library.png)](screenshots/library.png) | [![浅色项目统计](screenshots/usage.png)](screenshots/usage.png) |

普通图片、视频和数字人作品可出现在站内发现页。画布产出、语音和文本不进入发现流。共享模版前请检查素材、提示词和便签的可见范围。

## 本地试用

准备 Git 和带 Compose v2 的 Docker。初次构建需要联网下载镜像和依赖。下面两套环境可任选一套，也可同时运行，数据各自独立。

### 复现上面的分镜演示

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose -f examples/compose.yml up -d --build
```

1. 打开 [localhost:5174](http://localhost:5174)，保持预填身份，点 **Dev Login**。进入「画布 → 模版库 → 日落号 / Sunset Express → 通过模版新建画布 → 创建」。
2. 点击「故事梗概」，填入 `一列红色列车，从海边驶向城市。用三个镜头，讲完一天的旅程。` 在「画面风格」选择「复古旅行海报」。
3. 点「运行全部 → 开始运行」。三张图出现后，把「02 山谷」的提示词改为 `大雪，蓝色暮光照在高架桥上。` 点画布空白处保存。
4. 再点「运行全部 → 查看明细」，确认只生成一张。开始运行，观察落日换成雪夜。再次预览会看到全部沿用。

[示例服务](examples/compose.yml)占用 5174 和 9010 端口，按关键词返回固定插画。执行 `docker compose -f examples/compose.yml down` 停止。

### 启动默认工作台

想接自己的模型或测试 API，可以启动默认环境。已克隆仓库时，直接在根目录执行最后一行。

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose up -d --build
```

打开 [localhost:5173](http://localhost:5173)，保持预填身份，点 **Dev Login**。首次运行无需 `.env`。默认环境提供模拟图片、三秒无声视频和文本回显。《日落号》模版只在上面的独立演示中提供。

| 第一次试什么 | 怎么确认跑通了 |
| --- | --- |
| 生成图片 | 选「图片生成 → Mock Image (dev)」，输入任意描述，点「开始锻造」。[查看模拟结果](screenshots/generation.png) |
| 拆分贴纸 | 在「工具箱 → 精灵拆分」上传 [travel-stickers.png](examples/travel-stickers.png)，保持默认设置，提取 8 张 PNG |
| 用脚本下载 | 在仓库根目录执行 `python3 examples/first_image.py`，得到一张 640 × 640 的 PNG。[看请求过程](API.md) |

用 `docker compose ps -a` 检查服务。`migrate` 显示 `Exited (0)` 代表迁移成功。`docker compose down` 停止并保留数据卷。[启动排错 →](DEPLOYMENT.md#本地常见问题)

> [!WARNING]
> 本地演示允许自报身份登录，预填账号具有管理权限。请仅在可信本机使用。公网部署请关闭开发登录，按[生产部署手册](DEPLOYMENT.md#生产部署)配置身份、存储和访问权限。

## 接入自己的模型

可以单用 OpenAI 兼容网关，也可以接入多家服务。**UCloud 可选**。在默认工作台根目录将 [`.env.example`](.env.example) 复制为 `.env`，填写所需的服务地址和上游模型名，再执行 `docker compose up -d`。

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_TEXT_MODELS=your-chat-model
BOX_FORGE_OPENAI_IMAGE_MODELS=your-image-model
```

| 提供方 | 接入能力 |
| --- | --- |
| [OpenAI 兼容服务](DEPLOYMENT.md#接入生成模型) | 纯文本聊天与单张文生图。模型名可按逗号列出，按需启用其中一类或两类 |
| [UCloud](MODELS.md#接入方式) | 74 个启用的调用入口，含 30 个图片、36 个视频、6 个语音和 2 个文本入口。覆盖 GPT Image、Qwen、Seedream、Seedance、Kling、Veo、Wan、MiniMax 等系列 |
| [可灵直连](MODELS.md#数字人) | 数字人标准与专家模式，可用录音或台词驱动 |

同一模型的生成和编辑等模式分别计数。实际可用范围由服务配置、上游账号和团队权限决定。真实调用、试听、打标与检索可能产生费用并向对应服务发送素材。密钥只保存在服务端，勿提交 `.env`。

## 自托管与开发

React + TypeScript 前端通过 REST 和 SSE 连接 FastAPI。Redis 与 arq 调度任务，PostgreSQL + pgvector 保存业务记录和搜索向量，媒体写入 S3 兼容存储。本地自带 RustFS，部署时可替换数据库、Redis 和对象存储。

| 文档 | 读完可以做什么 |
| --- | --- |
| [创作手册](GUIDE.md) | 完成一份从参考图到视频、配音和可复用模版的设计简报 |
| [模型与素材速查](MODELS.md) | 按手头的素材选入口，查图片数量、时长、分辨率、提示词及参数限制 |
| [API 实战](API.md) · [OpenAPI](box-forge-api/openapi.json) | 使用个人令牌提交、跟踪任务和下载作品，了解权限与 SSE |
| [部署与配置](DEPLOYMENT.md) · [运行测试](DEPLOYMENT.md#运行测试) | 接入飞书 OAuth、存储和搜索，准备独立部署，运行前后端测试 |

欢迎在 [Issues](https://github.com/xiaobox/box-forge/issues) 分享你搭的画布、希望支持的模型和可复现的问题。发布前请移除私有素材、密钥和签名链接。如果这个工作台帮你少改了一轮稿，欢迎给 [box-forge](https://github.com/xiaobox/box-forge) 点一颗 **Star**。

代码采用 [MIT 许可证](LICENSE)。第三方服务与模型适用各自的条款。
