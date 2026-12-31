# Create a campaign with box-forge

[Overview](README.en.md) · [简体中文](GUIDE.md) · [Models and inputs](MODELS.en.md) · [API tutorial](API.en.md) · [Deployment](DEPLOYMENT.en.md)

A sightseeing railway needs three posters, a teaser and a voiceover. The coast and the city are approved, but the client wants to see the bridge at dusk in the snow. This guide uses that brief to show where each part of the work happens.

| I want to… | Start here |
| --- | --- |
| Sign in, switch themes or find a tool | [Workspace](#workspace) |
| Find references and keep the art direction consistent | [Discover and collections](#discover-and-collections) · [Style library](#style-library) |
| Explore compositions and edit from references | [Images](#images) |
| Write a script, connect shots and revise one branch | [Canvas](#canvas) · [Runs and revisions](#runs-and-revisions) |
| Give another artist a copy of my setup | [Templates](#templates) |
| Animate a still or modify an existing clip | [Video](#video) |
| Narrate a scene or put a presenter on screen | [Speech](#speech) · [Talking avatars](#talking-avatars) |
| Export stickers, icons or game assets | [Sprite extraction](#sprite-extraction) |
| Follow a job, download files or recover old settings | [Jobs and notifications](#jobs-and-notifications) · [My Works](#my-works) |
| Manage access, export reports or automate a task | [Administration](#administration) · [Integrations](#integrations) |

## Workspace

The [default workspace](README.en.md#default-workspace) includes simple fixtures for images, video and text. Use [Sunset Express](README.en.md#recreate-the-storyboard) for the three illustrated shots. Each stack has its own data, sign-in and site preferences. The UI is in Chinese. This guide includes the labels you will need.

- **Appearance.** The sun, moon and monitor on the sign-in screen and in the header select light (浅色), dark (深色) and system (跟随系统). Pick one directly or use Tab and the arrow keys. New visits start in dark mode. If your browser allows local storage, preferences persist and sync across tabs on the same origin.
- **Navigation.** Use the header or the upper-left menu on narrow screens. Your avatar opens collections, your work, settings and administration when authorized. A desktop browser gives large boards more room.
- **Available tools.** Image, video, avatar and speech links depend on model access. The canvas has a separate grant. Speech and avatars are hidden on a default mock-only install.
- **Projects.** Select the campaign before submitting work. A default project is available. Projects organize outputs, presets and reports. They do not isolate confidential material.

| Light | Dark |
| :---: | :---: |
| [![Home in light mode](screenshots/home-light.png)](screenshots/home-light.png) | [![Home in dark mode](screenshots/home.png)](screenshots/home.png) |

## Discover and collections

On the home page, 锻一帧 takes you to images and 炼一段 to video. Scroll down to the inspiration gallery and the daily, weekly or monthly leaderboard.

1. In **发现** (Discover), choose images, videos or avatars. Add search terms, then narrow by model, team and project. Use the filter panel and suggestions to explore keywords, purpose, style and color.
2. Open an image or play a clip. Check the prompt, author, project and settings. Copy the prompt, download a file or browse other images from the same job.
3. Select 再次生成 (Generate again) on your work or 做同款 (Reuse settings) on eligible work by another creator. Check the prompt, model, parameters and inputs. Follow the form’s suggestions if an input was deleted or the model is unavailable.
4. Save to the default collection or choose a folder. In **我的收藏** (My favorites), create a folder such as “Sunset Express · Palette.” Filter by type, rename the folder, move up to 100 items at a time or remove favorites. Empty custom folders before deleting them. The default folder stays available.

[![Browse the campaign’s coastal, mountain, city and snow scenes in Discover](screenshots/discover.png)](screenshots/discover.png)

换一批 reshuffles the feed. Share the URL including `?s=` to give a colleague with access the same browsing seed. The order can change if filters or content change.

**Search.** Basic search uses existing text. Optional [tagging and semantic search](DEPLOYMENT.en.md#tagging-and-semantic-search) can generate visual descriptions and keywords, retrieve related results by embedding and rerank them. Model, team and project filters work before tags are available.

**Visibility.** Ordinary image, video and avatar jobs can appear in the installation’s feed. Avatars have their own category. Canvas outputs, speech and text stay out of Discover. A favorite points to the original asset. Deleting that asset removes the underlying file.

[![Four color references in a collection](screenshots/collections.png)](screenshots/collections.png)

## Style library

In the image or video prompt editor, open **风格库**. Save common direction such as “Vintage travel poster, crisp horizon, broad flat shapes for the distant hills and bay, print grain only in shadows.” Keep the train position, weather and lighting in each shot’s prompt.

- **Save.** Add a title, prompt, optional negative prompt and up to eight tags. Set the project scope to one project or all projects. Independently choose private or shared visibility.
- **Find.** 风格词库 lists public presets. 我的预设 contains your own. Filter by tag. When a project is selected, matching and global presets appear together.
- **Apply.** Click 应用, review the resulting prompt and add shot-specific details. The selected model determines negative-prompt support and length limits. Editing or deleting a preset leaves existing results intact.

[![Reusable direction for posters, night scenes, coasts and neon signs](screenshots/presets.png)](screenshots/presets.png)

## Images

1. Open **图片生成** and choose the project and model. Start with [text to image](MODELS.en.md#text-to-image) for a first sketch or [image editing](MODELS.en.md#image-editing) for an existing drawing, character sheet or product photo.
2. Choose a file, drag it into the slot, paste from the clipboard or pick an existing asset. Check the number and order of references. Tell the model which detail to preserve from each.
3. Select the available size, aspect ratio, quality and output count. Some modes also expose transparency, seed, output format and a negative prompt. GPT Image 2 editing accepts one to four images. Some Qwen Image 3.0 modes can produce six images per job.
4. Review results by date on the right. Open a full-size preview, compare variants, download an original or reuse the settings. For stickers, choose a model that can return transparency or send a flat-background sheet to [sprite extraction](#sprite-extraction).

**Try this with a supported editing model**

> Use the red sightseeing train from reference one. Keep the window count and white stripe. Change the setting to a morning coast with a white lighthouse in the distance. The train enters from the left. Leave room for a title at the top of a landscape travel poster. No lettering.

The local fixture serves prepared images. Free-form edits require a suitable model. In the panels below, image editing draws from two references while video places the two images at the start and end of a shot. These are configuration previews captured without submitting provider jobs.

| [Image editing · two references](screenshots/image-edit.png) | [Video · first and last frames](screenshots/video.png) |
| :---: | :---: |
| [![Guide an edit with two posters](screenshots/image-edit.png)](screenshots/image-edit.png) | [![Set the opening and closing frames](screenshots/video.png)](screenshots/video.png) |

## Canvas

Open **画布** to start blank, use a template or resume recent work. In the sidebar, search, pin, rename, duplicate or delete a board. Connections carry inputs. The minimap helps you find a distant branch.

| Node | Use it for | Example |
| --- | --- | --- |
| 上传 · Upload | A local image, video or audio file | Character design |
| 资源库 · Library | An asset from your own work | Approved poster |
| 文本 · Text | Fixed text shared across branches | Train description |
| Dropdown | One selected value from a list | Daylight, dusk or snow |
| 文本生成 · Generate text | Write from upstream text, images or video | Turn the brief into a shot list |
| 图片生成 · Generate image | Produce an image from text and supported references | Coastal keyframe |
| 视频生成 · Generate video | Direct a shot from text, stills or video | Start from the poster |
| 语音生成 · Generate speech | Synthesize a script | Narration |
| 便签 · Note | Leave directions outside the run | Mark approved shots |

**Make the board easy to revise**

1. Put the common brief in a Text node. List style choices in a Dropdown. Connect both to Generate text. Drag between ports or release over empty space to choose the next node.
2. Connect the script to three Generate image nodes. Give each its own direction for coast, valley or city. In supported prompt fields type `@` to refer to an upstream source. Check media order and slots.
3. Feed an approved still into a video node that accepts a first frame. If you also have the ending, connect it to the last-frame slot. Run a separate speech branch from the script. These steps require corresponding models.
4. To write from footage, give a compatible text node one 1–120 second video from an upload, the library or a previous result. The bundled adapter for this input is `gemini-3.8-flash`. Remove the video before switching to a text-only model.

[![Brief and look feed a script, which branches into three shots](screenshots/canvas-light.png)](screenshots/canvas-light.png)

**Editing.** Drag nodes to arrange them. Drag on empty space to select an area. The lower-left controls include zoom, fit and device-specific gestures. Select an edge and press Delete to disconnect it. Undo with ⌘Z or Ctrl+Z. Redo with ⇧⌘Z, Ctrl+Shift+Z or Ctrl+Y. Click outside a field and wait for 已保存 (Saved) before closing. Duplicate the board to explore another direction.

A board belongs to your workspace. Authorized administrators can inspect it in read-only mode. Use templates to give others editable copies. Each dropdown passes one value per run. Avatars and sprite extraction have standalone pages.

## Runs and revisions

| Goal | Action |
| --- | --- |
| Test a look | Prepare the upstream inputs, select an image node and run it alone |
| Check the entire board | Open 运行全部 → 查看明细 (Run All → Details). Review calls, reuse and blocked nodes, then confirm |
| Keep two approvals | Change only the third branch. Leave the shared script alone and preview the plan |
| Change the story | Edit the shared text. Several downstream branches may need to run again |
| Stop further submissions | Stop the batch in the run bar. Requests already submitted can finish and incur charges |

**Before a run**, preflight checks include missing inputs, unavailable models, invalid parameters, connection errors and media limits. Follow an issue back to the node. The preview estimates model calls. Prices depend on providers and settings. Review a fresh plan after making further changes.

**During a run**, dependencies determine execution order. Jobs queue when concurrency is full. If an upstream step fails, its dependents stop while independent branches can continue. Fix it and preview again. Reuse depends on inputs staying the same and earlier outputs remaining available.

[![Only the valley needs a new image after the revision](screenshots/run-preview.png)](screenshots/run-preview.png)

## Templates

| Goal | Where to go |
| --- | --- |
| Use an existing workflow | Open 模版库, preview the nodes, connections, notes, source files and examples. Click 通过模版新建画布 for your copy |
| Fill an empty board | Apply a template from the empty state. One undo reverses the application |
| Share your board | Choose 保存为模版, then review the name, owner, shared media and example results before publishing |
| Update it | Manage your own templates under 我的模版. Update the original or save another copy. Everyday board edits stay separate |
| Maintain team templates | In administration, filter to templates you can maintain, preview, edit, rename or delete. If another revision was saved, reload and compare before saving |

**Before sharing**, check every prompt, note, input, attachment and selected example for private content. Other users with template access can see them. Input files and generation attachments are copied into a new board. Example outputs are for preview. Check inputs and models before running your own copy. Built-in examples are read-only.

## Video

On **视频生成**, choose a mode based on what you need to control. The input slots change with the model.

| Goal | Mode |
| --- | --- |
| Plan a moving shot from scratch | [Text to video](MODELS.en.md#text-to-video). Describe the subject, motion, camera and environment |
| Specify the opening or ending | [Frame-guided video](MODELS.en.md#frame-guided-video). Add the first frame and, where supported, the last |
| Preserve a character, product or location | [Reference media](MODELS.en.md#references). The Seedance 2.0 reference mode accepts one to nine images, separately from the frame-guided mode |
| Borrow motion or style from footage | Select a mode with a reference video slot. Check duration, aspect ratio, file size and frame rate |
| Change existing footage | Upload a clip under [video editing](MODELS.en.md#video-edits) or click 编辑这段视频 from a compatible clip’s details. Continue editing from the result |

Model options can include duration, ratio, resolution, sound, original audio, prompt expansion, motion strength, seed and negative prompt. In a multi-shot mode each row can specify a shot and duration. Kling-O3’s custom shots and reference video are mutually exclusive. Reference footage for that mode needs 24–60 fps. The app preflights supported image and video constraints before submission.

> Locked-off camera. The train crosses the stone bridge from the left. Each window catches the sunset in turn. Hold the mountains and river in place. Move only the train, reflections and a thin veil of mist.

## Speech

In **语音生成**, paste the narration and choose a [speech model](MODELS.en.md#speech). Filter voices by language and vocal characteristics. Listen to available samples before adjusting the performance. Play and download finished audio from My Works.

- **Phrasing.** On supported models, place the cursor at a break to insert a pause or interjection. Use the pronunciation dictionary for proper names and ambiguous words.
- **Performance.** Adjust speed, volume, pitch and emotion. Selected MiniMax Speech modes offer weighted voice mixing, effects, sample rate, output format and number-reading controls.
- **Reference voices.** IndexTTS 2 accepts an authorized recording and emotion controls. Check markup after switching models. A model that does not recognize a tag may read it aloud.

## Talking avatars

Open **数字人**, pick the [Kling direct](MODELS.en.md#avatars) standard or professional setting and upload a portrait of one person. Keep spoken words in the script and directions such as “pause after the station name, glance up and smile” in the performance field.

- **Recorded dialogue.** Supply WAV, MP3, M4A or AAC. The form accepts 2–300 seconds up to 5 MB.
- **Written dialogue.** Choose text to speech, select a voice and speed, preview the line and generate the clip. A provider may charge for previewing dialogue.
- **Delivery.** Avatars have their own category in Discover and My Works. Use the Speech page to create a standalone audio file.

Get permission to process and publish the portrait, voice and any third-party assets. These panels are configuration previews. No speech or avatar request was submitted to capture them.

| [Speech · direct the narration](screenshots/speech.png) | [Avatar · separate dialogue from direction](screenshots/avatar.png) |
| :---: | :---: |
| [![Speed, volume, pitch, emotion and language](screenshots/speech.png)](screenshots/speech.png) | [![Portrait, dialogue, voice and performance fields](screenshots/avatar.png)](screenshots/avatar.png) |

## Sprite extraction

In **工具箱 → 精灵拆分**, select, drag or paste a PNG, JPG or WebP, or choose an image from My Works.

1. Start with the included [travel sticker sheet](examples/travel-stickers.png). Keep the defaults and click 开始提取 (Extract). Expect eight sprites.
2. Use color keying for a flat backdrop. Adjust sensitivity, minimum area and padding. Try edge decontamination for a colored fringe. AI background removal for complex images requires optional dependencies and a separately supplied model.
3. Compare the source, the cutout preview and individual sprites. Download a transparent PNG, a selection or the entire ZIP.

If two objects merge, add space between them on the source sheet. Lower the minimum area to recover tiny pieces or reduce removal strength if the subject disappears. Download the results before leaving. Extraction does not create a generation job in My Works.

[![Source, transparency preview and eight individual stickers](screenshots/sprite-extractor.png)](screenshots/sprite-extractor.png)

## Jobs and notifications

The generation page shows queued and running jobs alongside recent results. Follow active work in the header and review notifications under the bell. Enable browser notifications for completion alerts in the background. Open a notification to return to a result or jump to its canvas node.

If a result is late, inspect the status and error details first. Operators can [check the worker, queue and media endpoint](DEPLOYMENT.en.md#local-troubleshooting). Resubmitting a job the provider already accepted can incur another charge.

## My Works

Open **我的作品** from your avatar. Filter images, video, avatars, speech or text by day, week, month, project or canvas origin. The text and canvas filters depend on canvas access.

- **Single or grouped.** Inspect individual files or group outputs from the same call. Step through a batch to compare variations.
- **Review and reuse.** Enlarge a still, play video or audio, copy text and prompts, inspect source assets and parameters, or download the file. Use 再次生成 for ordinary work. Reopen a canvas output at its original node to revise it.
- **Reassign a project.** When permitted, edit the project in the job details. All results from that submission move together. Reports follow the project assignment.
- **Delete.** Delete one item in its details or select up to 100 visible items in a batch. Back up files first. Deletion can break references. Removing one image leaves other images from its batch. Deleting a board retains its generated works.

[![Find work by type, date, project and canvas source](screenshots/library.png)](screenshots/library.png)

## Administration

The avatar menu shows **管理中心** to authorized users. Create parent teams and subteams first. Assign people, configure projects and then grant models and canvas access.

| Area | What you can do | Who can do it |
| --- | --- | --- |
| 项目管理 · Projects | Create, rename, color, choose icons, enable or disable projects. The default project covers uncategorized work | System admins |
| 用户管理 · Users | Find people, set roles and team membership, deactivate or reactivate accounts | System admins |
| 团队管理 · Teams | Manage two levels of teams, assignments and unassigned people | System admins and team admins within their remit |
| 模型权限 · Models | Choose models that ordinary members of a subteam can see and submit to. Toggle groups of capabilities | Admins within their scope |
| 功能管理 · Features | Add canvas grants by subteam or member, inspect where access came from and maintain templates | System admins set access. Team admins can inspect their scope and maintain eligible templates |
| 使用统计 · Usage | Compare jobs and assets by project, team or member for today, this week, month or all time. Export reports and inspect permitted member assets and boards | Admins within their scope |

Members without a subteam may see no models. Both administrator roles retain access to configured generation models. Canvas access also depends on the deployment switch, all-user mode and grants. Team admins can inherit access by managing an enabled team. Refresh after permission changes.

**Reading the numbers.** One job might create four images. Count jobs to study request volume and assets to study production. Canvas previews estimate calls. Use provider invoices for actual charges.

[![Switch between project, team and member reports](screenshots/usage.png)](screenshots/usage.png)

## Integrations

Open 头像 → 设置 → API Tokens. Enter a name and expiry. The default scopes apply. Save the token when first displayed and revoke it when finished. Start with the [local API tutorial](API.en.md) to list models, submit a job, check progress and download the file. See [permissions](API.en.md#permissions-and-uploads) for narrower scopes.

Use Dev Login only on a trusted local setup. For shared deployments, disable it and configure Feishu OAuth, a database, Redis and private object storage. Check how your chosen inference, tagging and retrieval providers handle prompts and media. See the [deployment guide](DEPLOYMENT.en.md).
