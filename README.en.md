<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

![box-forge · AI Design Studio. The Sunset Express travels from the coast across a valley to the city](screenshots/sunset-express.jpg)

<h1 align="center">Open-source AI design studio</h1>
<p align="center"><strong>Turn a reference into a poster series, a video and a voiceover. Revise any shot on its own.</strong></p>
<p align="center">
  <a href="#quick-start"><strong>Try Docker demo without a key</strong></a> ·
  <a href="#creative-tools">Features</a> ·
  <a href="GUIDE.en.md">User guide</a> ·
  <a href="MODELS.en.md">Model catalog</a> ·
  <a href="API.en.md">API</a> ·
  <a href="DEPLOYMENT.en.md">Self-hosting</a> ·
  <a href="LICENSE">MIT</a>
</p>

**box-forge** gives designers and creative teams a self-hosted space to collect references, edit images, storyboard video, direct voices and make talking avatars. Open a tool for a single task or connect the brief, assets and outputs on a visual canvas. Save the setup as a template your team can use on the next project.

## Three shots, one revision

> “The coast and the city are approved. Could we try snow on the bridge at dusk?”

Change the prompt on **02 Valley**. Open **Run All → Details** before you commit. The plan shows one image call. Your script and the other two shots stay intact.

[![A real canvas run. The valley changes from a warm sunset to a snowy evening while the other shots stay the same](screenshots/canvas-run.gif)](screenshots/canvas-run.gif)

| Edit | Planned calls | Reused outputs |
| --- | --- | --- |
| Run the whole board for the first time | **4** · one script and three images | None yet |
| Change only the valley prompt | **1** · one image | Script, coast and city |
| Preview again without changes | **0** | All four outputs |

**[Run Sunset Express locally →](#recreate-the-storyboard)**　[Light canvas](screenshots/canvas-light.png) · [Dark canvas](screenshots/canvas.png) · [Run details](screenshots/run-preview.png)

The [demo](examples/sunset-express) ships with a script and artwork. The app handles scheduling, revisions, reuse and storage. No GPU, provider account or API key required. Changing a shared script can affect several shots, so check the plan before starting.

## Creative tools

### Build a reference board and design a series

Explore the home gallery or search **Discover** by project, team, model, keyword, style, purpose and palette. Open a piece to inspect its prompt, settings and variations. Organize favorites into collections or start from a teammate’s reusable settings. Optional image descriptions, auto-tagging, vector search and reranking can surface scenes related to a phrase like “a train in the snow.”

| [Find references](GUIDE.en.md#discover-and-collections) | [Generate and edit images](GUIDE.en.md#images) |
| :---: | :---: |
| [![Search the team gallery for travel posters](screenshots/discover.png)](screenshots/discover.png) | [![Compare poster variations](screenshots/image-studio.png)](screenshots/image-studio.png) |

- **Posters and product shots.** Start from text or paste and drag in multiple images to guide composition, lighting and subject. Choose aspect ratio, resolution, quality, seed, batch size or transparency where supported.
- **[Style library](GUIDE.en.md#style-library).** Save prompts, negative prompts and tags as private or shared presets. Scope them to a project or use them everywhere. Keep the art direction consistent while you swap products.
- **[Sprite extraction](GUIDE.en.md#sprite-extraction).** Remove a flat background, tune edge cleanup, padding and minimum area, then download transparent PNGs individually or in a ZIP. The included [sticker sheet](examples/travel-stickers.png) yields eight sprites locally.

### Direct a scene and its narration

| Deliverable | How to make it |
| --- | --- |
| [Shot list](GUIDE.en.md#canvas) | Let a text node read a brief, images or a reference clip. Branch its script into separate image, video and narration nodes |
| [Video shots](GUIDE.en.md#video) | Start with text, first and last frames, reference images or reference video. Specify duration, movement, framing and audio. Some models take per-shot prompts and durations |
| [Edited footage](MODELS.en.md#video-edits) | Start from an upload or a previous clip, guide the edit with images, decide what to do with the original sound and iterate |
| [Voiceover](GUIDE.en.md#speech) | Audition voices by language, add pauses, correct pronunciation and direct pacing, emotion and pitch. Selected models offer voice mixing, effects or cloning from an authorized recording |
| [Talking avatar](GUIDE.en.md#talking-avatars) | Combine a portrait with audio, or type dialogue and preview a voice. Add directions for gestures and expressions |

Options vary by model. Video editing, speech and avatars require the corresponding services. [Compare supported inputs and limits →](MODELS.en.md)

<details>
<summary><strong>Compare the four creative tools</strong></summary>

From left to right, these panels show an image edit, first and last frames, voice direction and a talking avatar. Open any panel for a closer look. The screenshots show settings only. No provider jobs were submitted.

<p align="center">
  <a href="screenshots/image-edit.png"><img src="screenshots/image-edit.png" alt="Reference edit" width="24%"></a>
  <a href="screenshots/video.png"><img src="screenshots/video.png" alt="Video frames" width="24%"></a>
  <a href="screenshots/speech.png"><img src="screenshots/speech.png" alt="Voice controls" width="24%"></a>
  <a href="screenshots/avatar.png"><img src="screenshots/avatar.png" alt="Talking avatar" width="24%"></a>
</p>
</details>

### Turn a favorite setup into a reusable canvas

**Nine node types** cover uploads, library assets, fixed text, dropdown choices, text generation, images, video, speech and notes. Connect inputs and use `@` to reference specific sources in a prompt.

- **Try one idea.** Run an individual node, box-select cards, undo, redo, navigate with the minimap and return to an autosaved or duplicated canvas.
- **Run a sequence.** Preflight inputs, settings and dependencies. Inspect call counts and reuse. Jobs queue when concurrency is full. A failure blocks dependent steps while independent branches can continue. Stop future submissions at any time.
- **Hand off a template.** [Publish a workflow](GUIDE.en.md#templates) with attachments and optional example results. Teammates preview it and create editable copies with their own inputs. They can also apply it to an empty canvas.

| [Presets for a consistent look](GUIDE.en.md#style-library) | [Eight assets from one sheet](GUIDE.en.md#sprite-extraction) |
| :---: | :---: |
| [![Browse shared and personal presets](screenshots/presets.png)](screenshots/presets.png) | [![Inspect eight transparent sticker cutouts](screenshots/sprite-extractor.png)](screenshots/sprite-extractor.png) |

## Assets and teams

- **[Jobs and notifications](GUIDE.en.md#jobs-and-notifications).** Follow work in progress in the top bar. Jump back to a result or canvas node from the notification bell. Turn on desktop notifications if useful.
- **[My Works](GUIDE.en.md#my-works).** Find images, videos, avatars, audio and text by date, project and canvas origin. Browse individual files or whole runs, download, reassign a project, bulk delete, reuse parameters or reopen the source node.
- **[Administration](GUIDE.en.md#administration).** Manage projects, two team levels, user roles, account status, model access, feature grants and templates. Enable the canvas for a team or an individual. Export usage by project, team or person with separate job and asset counts. The home leaderboard has daily, weekly and monthly views.
- **[Appearance](GUIDE.en.md#workspace).** Choose light, dark or system on the sign-in page or in the header. Your browser remembers your choice.

| [Trace a result to its source](screenshots/library.png) | [Inspect project usage](screenshots/usage.png) |
| :---: | :---: |
| [![My Works in dark mode](screenshots/library.png)](screenshots/library.png) | [![Project report in light mode](screenshots/usage.png)](screenshots/usage.png) |

Regular images, videos and avatars can appear in the installation’s Discover feed. Canvas results, speech and text stay out of that feed. Review inputs, prompts and notes before sharing a template.

## Quick start

Install Git and Docker with Compose v2. The first build downloads dependencies. The two setups have separate data volumes and can run side by side. The interface is in Chinese. The instructions below include the labels you will see.

### Recreate the storyboard

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose -f examples/compose.yml up -d --build
```

1. Open [localhost:5174](http://localhost:5174), keep the prefilled identity and click **Dev Login**. In 画布 (Canvas) → 模版库 (Templates), select **日落号 / Sunset Express**. Click 通过模版新建画布 (Use template) → 创建 (Create).
2. Click **Brief** and enter `Follow a red train from the coast to the city in three shots.` In **Look**, select 复古旅行海报 (Vintage travel poster).
3. Click 运行全部 (Run All) → 开始运行 (Start). When all three images appear, change **02 Valley** to `Snow over a bridge at dusk.` Click the empty canvas to save.
4. Open 运行全部 → 查看明细 (Details). Check the single image call and start the run. Watch the valley turn snowy, then preview again to see all four outputs reused.

The [demo stack](examples/compose.yml) uses ports 5174 and 9010 and selects prepared artwork by keyword. Stop it with `docker compose -f examples/compose.yml down`.

### Default workspace

Use this setup to connect your own models or test the API. If you already cloned the repository, run just the last line from its root.

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose up -d --build
```

Open [localhost:5173](http://localhost:5173), keep the prefilled identity and click **Dev Login**. No `.env` file needed. The defaults provide a mock image, a three-second silent video and a text echo. The storyboard template only ships with the separate demo above.

| Try it | What to expect |
| --- | --- |
| Create an image | Open 图片生成 (Images), choose `Mock Image (dev)`, type any prompt and click 开始锻造 (Generate). [See the mock result](screenshots/generation.png) |
| Split a sticker sheet | In 工具箱 → 精灵拆分 (Toolkit → Sprite extraction), upload [travel-stickers.png](examples/travel-stickers.png) and click 开始提取 (Extract) to get eight PNGs |
| Download via Python | Run `python3 examples/first_image.py` in the repo root to save a 640 × 640 PNG. [Follow the requests](API.en.md) |

Check `docker compose ps -a`. An `Exited (0)` status on `migrate` means the database is ready. Stop with `docker compose down` to retain your data. [Troubleshooting →](DEPLOYMENT.en.md#local-troubleshooting)

> [!WARNING]
> Dev Login accepts a self-declared identity. The default demo user is an administrator. Keep these stacks on a trusted machine. Disable dev login and follow the [production guide](DEPLOYMENT.en.md#production) before exposing a deployment.

## Connect your models

Use an OpenAI-compatible gateway on its own or combine providers. **UCloud is optional.** Copy [`.env.example`](.env.example) to `.env` in the default workspace, set the base URL and upstream model names, then run `docker compose up -d`.

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_TEXT_MODELS=your-chat-model
BOX_FORGE_OPENAI_IMAGE_MODELS=your-image-model
```

| Connection | What it supports |
| --- | --- |
| [OpenAI-compatible](DEPLOYMENT.en.md#connect-a-model) | Text-only chat and single-image generation from text. Set either or both lists with comma-separated model names |
| [UCloud](MODELS.en.md#connections) | 74 enabled modes across images (30), video (36), speech (6) and text (2). Families include GPT Image, Qwen, Seedream, Seedance, Kling, Veo, Wan and MiniMax |
| [Kling direct](MODELS.en.md#avatars) | Standard and professional talking avatars driven by audio or dialogue |

Generation and editing count as separate modes. Live access depends on the deployment, upstream account and team grants. Inference, voice previews, tagging and search may incur charges and send inputs to the selected services. Keep keys on the server and out of Git.

## Self-hosting and development

The React and TypeScript client connects to FastAPI over REST and SSE. Redis and arq schedule jobs. PostgreSQL and pgvector store application data and search vectors. Media goes to S3-compatible storage. Local Compose includes RustFS. Bring your own database, Redis and object storage for a separate deployment.

| Read | What you can do |
| --- | --- |
| [User guide](GUIDE.en.md) | Take a brief from visual references through video, narration and a reusable template |
| [Model catalog](MODELS.en.md) | Compare input slots, clip lengths, resolution, prompt limits and controls |
| [API tutorial](API.en.md) · [OpenAPI](box-forge-api/openapi.json) | Submit and track jobs with a personal token, download outputs and understand permissions |
| [Deployment](DEPLOYMENT.en.md) · [Tests](DEPLOYMENT.en.md#tests) | Configure Feishu OAuth, media storage and search, then test the client and server |

Share a canvas, request a model or report a reproducible issue in [Issues](https://github.com/xiaobox/box-forge/issues). Remove private assets, signed URLs and credentials first. If box-forge saved you a round of revisions, a **star** helps other artists find it.

Released under the [MIT License](LICENSE). Third-party models and services have their own terms.
