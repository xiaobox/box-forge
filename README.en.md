<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong>
</p>

![box-forge · AI Creative Studio — three frames of the Sunset Express moving from the coast through a valley into the city](screenshots/sunset-express.jpg)

<h1 align="center">One canvas for storyboards, images, video and voice</h1>

<p align="center">
  <a href="#features"><strong>Features</strong></a> ·
  <a href="#change-one-shot">Demo</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#model-support">Models</a> ·
  <a href="DEPLOYMENT.md">Deployment (中文)</a> ·
  <a href="LICENSE">MIT</a>
</p>

**box-forge is a self-hosted AI studio for designers, filmmakers and creative teams.** Start with a single image, a video clip or a talking avatar. When you find a process worth repeating, connect the steps on a canvas and save it as a template.

Take the three shots above. The coast and city are approved, but the director wants snow instead of sunset in the valley. Edit the middle prompt and hit **Run All**. Before you confirm, box-forge shows that it needs **one image call**. The script and the other two frames stay intact.

**[Try the storyboard in Docker →](#quick-start)** The canvas and illustrations are included. No GPU, cloud account or API key required. The web UI is in Chinese. The walkthrough below includes the button labels.

## Features

- **Visual workflows.** Connect text, files and assets from your library. Run a single node or a whole graph in dependency order. Preview model calls and see which results will be reused.
- **Image generation and editing.** Generate from a prompt or edit using one or more reference images. Supported models offer batches and transparent backgrounds.
- **Video generation and editing.** Start from text, a first frame, a pair of keyframes or multiple references. Edit an existing video with a compatible model.
- **Text to speech.** Pick a voice by language and adjust pacing and emotion. Supported models can clone a voice from an authorized recording.
- **Talking avatars.** Pair a portrait with audio or a written script to generate a lip-synced video.
- **Sprite extraction.** Remove a solid background, slice a sheet into transparent PNGs, and download individual sprites or a ZIP.

The controls adapt to each model. Talking avatars and sprite extraction have their own dedicated tools.

| Compare frames in the image studio | Export eight stickers from one sheet |
| :---: | :---: |
| [![Image studio](screenshots/image-studio.png)](screenshots/image-studio.png) | [![Sprite extraction](screenshots/sprite-extractor.png)](screenshots/sprite-extractor.png) |

## Change one shot

> **Brief**  Follow a red train from the coast to the city in three shots. Use a vintage travel poster style.

The brief and style selector feed a script node. Its output branches into three image nodes, each with its own shot direction.

![The canvas previews a single image call, then replaces the sunset shot with a snowy valley while keeping the other results](screenshots/canvas-run.gif)

| Action | Model calls | Reused |
| --- | --- | --- |
| First run | 1 text + 3 images | None |
| Edit the valley shot | 1 image | Script, coast and city |
| Preview again with no edits | 0 | All four results |

[View the full canvas](screenshots/canvas.png) · [See the run preview](screenshots/run-preview.png)

Changing the script upstream can trigger all three shots. The counts above are from a real run. The included [local gateway](examples/sunset-express/gateway.py) serves a prepared script and original artwork for specific keywords. The app handles scheduling, reuse and storage as usual.

## Team workflows and asset management

- **Go back to the source.** Find a result in your library, inspect its prompt and settings, or jump back to the canvas node that produced it.
- **Hand off a workflow.** Publish a template with its prompts, input assets and attachments. Teammates can start from a copy and generate their own results.
- **Find a style again.** Filter the team gallery by project, model or tag. Save favorites and prompt presets. Connect an embedding model for semantic search.
- **Manage access and usage.** Assign model and feature access by team. View and export task and asset counts by project, team or member.

## Quick start

Install Git and Docker with Compose v2. The first build downloads dependencies. Choose either setup below.

### Recreate the storyboard

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose -f examples/compose.yml up -d --build
```

1. Open [localhost:5174](http://localhost:5174) and click **Dev Login**. Under 画布 (Canvas), find **日落号 / Sunset Express** in 模版库 (Templates). Click 通过模版新建画布 (Use template), then 创建 (Create).
2. Click **Brief** and enter `Follow a red train from the coast to the city in three shots.` Under **Look**, pick 复古旅行海报 (Vintage travel poster).
3. Click 运行全部 (Run All) → 开始运行 (Start). When all three images appear, select **02 Valley**, replace its prompt with `Snow over a bridge at dusk.` and click the empty canvas to save.
4. Click 运行全部 → 查看明细 (Details). Check that only one image will run. Click 开始运行 to watch the valley turn snowy.

The [storyboard stack](examples/compose.yml) uses ports 5174 and 9010, its own volumes and a local fixture server. Stop it with `docker compose -f examples/compose.yml down`. Use the default studio below to connect real models.

### Start the default studio

If you already cloned the repo, run the last line from its root.

```bash
git clone https://github.com/xiaobox/box-forge.git
cd box-forge
docker compose up -d --build
```

Open [localhost:5173](http://localhost:5173), keep the prefilled demo account and click **Dev Login**.

**Try a generation.** Open 图片生成 (Images), select `Mock Image (dev)`, enter any prompt and click 开始锻造 (Generate). This setup uses simple mocks that echo text, draw a red box or produce a three-second clip. The Sunset Express template is exclusive to the storyboard stack.

**Try local image processing.** In 工具箱 → 精灵拆分 (Toolkit → Sprite extraction), upload [`examples/travel-stickers.png`](examples/travel-stickers.png) from your clone and click 开始提取 (Extract). The default settings produce eight transparent PNGs without calling a model.

<details>
<summary>Show screenshots and commands for the local demo</summary>

![The built-in image demo](screenshots/generation.png)

[Home screen](screenshots/home.png) · [Local API docs](http://localhost:5173/docs)

```bash
docker compose ps -a
docker compose logs --tail=100 migrate api worker web
docker compose down
```

The migration container exits with code 0 on success. Named volumes preserve your data across restarts. Run `docker compose up -d` to start again. The default host ports are 5173, 8000, 5432, 6379, 9000 and 9001.

</details>

> [!WARNING]
> Dev Login accepts a self-declared identity and the demo account is an administrator. Keep this stack on a trusted local machine. For public deployments, use the [production configuration](.env.prod.example) with your own credentials, Feishu OAuth, PostgreSQL, Redis and S3-compatible storage.

## Model support

Mix providers as needed. **UCloud is optional.** External calls can incur charges and send prompts and relevant assets to your configured provider.

| Task | API | Models |
| --- | --- | --- |
| Text | OpenAI-compatible chat, UCloud | Your chat model, Qwen, Gemini |
| Images and editing | OpenAI-compatible text-to-image, UCloud | GPT Image, FLUX, Seedream, Qwen Image |
| Video and editing | UCloud | Seedance, Kling, Veo, Wan, MiniMax H3 |
| Speech | UCloud | Qwen TTS, MiniMax Speech, IndexTTS |
| Avatars | Direct Kling API | Kling Avatar Standard and Pro |

The [UCloud adapter](box-forge-api/app/providers/ucloud/_registry.py) lists 74 enabled modes across images (30), video (36), speech (6) and text (2). Different modes of a single model are counted separately.

The generic adapter supports text-only chat and single-image generation. Editing, video, speech and avatars use their dedicated integrations. Availability depends on the provider and account.

**Bring your own endpoint.** In the default studio, copy [`.env.example`](.env.example) to `.env` in the project root. Set your API base URL and upstream model names, then run `docker compose up -d`.

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_TEXT_MODELS=your-chat-model
BOX_FORGE_OPENAI_IMAGE_MODELS=your-image-model
```

Leave unused model lists blank. The gateway must support `POST /chat/completions` for text or `POST /images/generations` returning `data[0].b64_json` for images. Keep API keys on the backend and never commit `.env`.

## Self-hosting and development

React and TypeScript power the editor. FastAPI serves the API and arq workers process generation jobs. Docker Compose starts PostgreSQL, Redis and RustFS locally. You can also connect independent database and S3-compatible services.

[Deployment guide (中文)](DEPLOYMENT.md) · [OpenAPI](box-forge-api/openapi.json) · [Web](box-forge-web) · [API](box-forge-api) · [Production Compose](docker-compose.prod-cloud.yml)

## Get involved

Have a workflow worth sharing? [Open an issue](https://github.com/xiaobox/box-forge/issues) with a redacted screenshot, a model request or a reproducible bug. Please leave out credentials, private assets and signed download URLs.

If box-forge saved you a round of regenerating approved shots, consider giving [the project](https://github.com/xiaobox/box-forge) a **star**.

Released under the [MIT License](LICENSE). Third-party models and services have their own terms.
