# Choose a model by input

[Overview](README.en.md) · [User guide](GUIDE.en.md) · [Deployment](DEPLOYMENT.en.md) · [简体中文](MODELS.md)

Start with the material you have. Describe an image, edit an existing one, guide a shot with specific frames or revise a source video. These use different model IDs even when the names in the picker look similar.

[Text to image](#text-to-image) · [Image editing](#image-editing) · [Text to video](#text-to-video) · [Frame-guided video](#frame-guided-video) · [References](#references) · [Video edits](#video-edits) · [Speech](#speech) · [Canvas text](#canvas-text) · [Avatars](#avatars)

## Connections

- **Local demos** use `mock/image`, `mock/video` and `mock/text` for fixed artwork, a silent three-second clip and text echo. The separate [Sunset Express stack](examples/compose.yml) serves fixtures via `openai/text/Storyboard` and `openai/image/Keyframe`.
- **OpenAI-compatible** connections register `openai/text/<name>` for text-only chat and `openai/image/<name>` for one image returned as Base64. Each takes a text prompt of up to 4,000 Unicode code points. See the [protocol and config](DEPLOYMENT.en.md#connect-a-model). Reference images, video, speech and avatars require specialized adapters.
- **UCloud** supports the **74 enabled modes** in the [registry](box-forge-api/app/providers/ucloud/_registry.py) below. The totals count each mode separately, including 30 image, 36 video, 6 speech and 2 text modes. A model family can appear in several tables.
- **Kling direct** provides two [talking avatar](#avatars) modes independently of UCloud.

## Reading the tables

Use the case-sensitive `model_id` shown here. Query `GET /api/v1/models` for your account’s catalog. The canvas catalog at `GET /api/v1/canvas/models` requires a web session with canvas access. See [permissions](API.en.md#permissions-and-uploads). These tables describe adapter capabilities. Provider access, limits, availability and valid parameter combinations can vary.

Media counts are upper bounds. Optional slots can be empty. Prompt sizes count Unicode code points. An asterisk marks a possible truncation threshold. Other values are application or protocol caps. Image output limits use `max_output_images`. A canvas node, provider or combination of settings may impose a lower limit. The options column lists highlights only.

## Text to image

| Model ID | Input | Max images | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `doubao-seedream` | Text | 4 | 4,000 | Size |
| `doubao-seedream-5-0` | Text | 4 | 4,000 | Size |
| `flux-2-pro` | Text | 4 | 4,000 | Dimensions, Seed |
| `flux-pro-1.1` | Text | 4 | 4,000 | Dimensions, Prompt enhancement, Seed |
| `gemini-3-pro-image` | Text | 4 | 4,000 | 1K/2K/4K, Aspect ratio |
| `gemini-3.1-flash-image-preview` | Text | 4 | 4,000 | 512/1K/2K/4K, Aspect ratio |
| `gpt-image-1` | Text | 4 | 32,000 | Size, Quality |
| `gpt-image-1.5` | Text | 4 | 32,000 | Size, Quality |
| `gpt-image-2` | Text | 4 | 32,000 | Size, Quality, Transparency |
| `gpt-image-2.5-flare` | Text | 4 | 32,000 | Size, Quality, Transparency |
| `gpt-image-2.5-sunburst` | Text | 4 | 32,000 | Size, Quality, Transparency |
| `qwen-image-3.0` | Text | 6 | 32,000 | Size, Thinking, Prompt expansion, Seed, Negative prompt |
| `qwen-image-3.0-pro` | Text | 6 | 32,000 | Size, Thinking, Prompt expansion, Seed, Negative prompt |
| `wan2.7-image` | Text | 4 | 5,000∗ | Size, Thinking, Image series, Seed |
| `wan2.7-image-pro` | Text | 4 | 5,000∗ | Size, Thinking, Image series, Seed |

## Image editing

| Model ID | Input | Max images | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `doubao-seedream-5-0-edit` | Image × 4 | 4 | 4,000 | Size |
| `doubao-seedream-edit` | Image × 4 | 4 | 4,000 | Size |
| `flux-2-pro-multi` | Image × 8 | 4 | 4,000 | Dimensions, Seed |
| `flux-pro-1.1-edit` | Image | 4 | 4,000 | Dimensions, Prompt enhancement, Seed |
| `gemini-3-pro-image-edit` | Image × 3 | 4 | 4,000 | Aspect ratio |
| `gemini-3.1-flash-image-preview-edit` | Image × 4 | 4 | 4,000 | Aspect ratio |
| `gpt-image-1.5-edit` | Image × 4 | 4 | 32,000 | Size, Quality |
| `gpt-image-2-edit` | Image × 4 | 4 | 32,000 | Size, Quality, Transparency |
| `gpt-image-2.5-flare-edit` | Image × 4 | 4 | 32,000 | Size, Quality, Transparency |
| `gpt-image-2.5-sunburst-edit` | Image × 4 | 4 | 32,000 | Size, Quality, Transparency |
| `qwen-image-3.0-edit` | Image × 3 | 6 | 32,000 | Size, Thinking, Prompt expansion, Image-only input, Seed, Negative prompt |
| `qwen-image-3.0-pro-edit` | Image × 3 | 6 | 32,000 | Size, Thinking, Prompt expansion, Image-only input, Seed, Negative prompt |
| `stepfun-ai/step1x-edit` | Image | 4 | 512 | Strength, Steps, Guidance, Seed |
| `wan2.7-image-edit` | Image × 4 | 4 | 5,000∗ | Size, Thinking, Image series, Seed |
| `wan2.7-image-pro-edit` | Image × 4 | 4 | 5,000∗ | Size, Thinking, Image series, Seed |

## Text to video

| Model ID | Input | Length and resolution | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `doubao-seedance-2-0-260128` | Text | 4–15 s · 480p/720p/1080p | 4,000 | Audio, Seed |
| `HappyHorse-1.0/T2V` | Text | 3–15 s · 720p/1080p | 2,500∗ | Seed |
| `Kling-O1` | Text | 5, 10 s | 2,500 | Mode |
| `Kling-v2.6-T2V` | Text | 5, 10 s | 2,500 | Mode |
| `kling-v3` | Text | 3–15 s | 2,500 | Mode, Audio |
| `MiniMax-H3` | Text | 4–15 s · 768p/2k | 7,000 | Resolution |
| `MiniMax-H3-Max` | Text | 5–15 s · 480p/768p | 7,000 | Resolution |
| `veo-3.1-fast-generate-001` | Text | 4, 6, 8 s · 720p/1080p | 4,000 | Negative prompt |
| `veo-3.1-generate-001` | Text | 4, 6, 8 s · 720p/1080p | 4,000 | Negative prompt |
| `Vidu/Text2Video` | Text | 1–10 s · 720p/540p/1080p | 5,000 | BGM, Guidance, Seed |
| `Wan-AI/Wan2.5-T2V` | Text | 5, 10 s | 1,500∗ | Seed |
| `Wan-AI/Wan2.6-T2V` | Text | 5, 10, 15 s | 1,500∗ | Shot type, Prompt expansion, Seed, Negative prompt |
| `wan2.7-t2v` | Text | 2–15 s · 720p/1080p | 5,000∗ | Prompt expansion, Seed, Negative prompt |
| `wan3.0-t2v` | Text | 2–15, 17–30 s · 480p/720p/1080p | 20,000∗ | Prompt expansion, Audio, Seed |

## Frame-guided video

This table also includes video driven by one image. Check whether the last frame is required, optional or unavailable.

| Model ID | Input | Length and resolution | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `doubao-seedance-2-0-i2v` | First, Last (opt.) | 4–15 s · 480p/720p/1080p | 4,000 | Audio, Seed |
| `HappyHorse-1.0/I2V` | First | 3–15 s · 720p/1080p | 2,500∗ | Seed |
| `Kling-O1-I2V` | First, Last (opt.) | 5, 10 s | 2,500 | Mode |
| `Kling-v2.6-I2V` | First, Last (opt.) | 5, 10 s | 2,500 | Mode |
| `kling-v3-i2v` | First, Last (opt.) | 3–15 s | 2,500 | Mode, Audio |
| `MiniMax-H3-I2V` | First, Last (opt.) | 4–15 s · 768p/2k | 7,000 | Resolution |
| `MiniMax-H3-Max-I2V` | First, Last (opt.) | 5–15 s · 480p/768p | 7,000 | Resolution |
| `MiniMax-Hailuo-2.3-Fast` | First | 6, 10 s · 768p/1080p | 2,000 | Prompt optimization |
| `veo-3.1-i2v` | First, Last (opt.) | 4, 6, 8 s · 720p/1080p | 4,000 | Negative prompt |
| `Vidu/ImageToVideo` | First | 1–10 s · 720p/540p/1080p | 5,000 | BGM, Audio, Seed |
| `Vidu/StartEnd2Video` | First, Last | 1–8 s · 720p/540p/1080p | 5,000 | Motion, BGM, Seed |
| `Wan-AI/Wan2.5-I2V` | Image | 5, 10 s · 480p/720p/1080p | 1,500∗ | Seed |
| `Wan-AI/Wan2.6-I2V` | Image | 5, 10, 15 s · 720p/1080p | 1,500∗ | Seed |
| `wan2.7-i2v` | First, Last (opt.) | 5, 10 s · 720p/1080p | 5,000∗ | Prompt expansion, Seed |
| `wan3.0-i2v` | First, Last (opt.) | 2–15, 17–30 s · 480p/720p/1080p | 20,000∗ | Prompt expansion, Audio, Seed |

## References

Kling-O3 also accepts text alone. Its video reference and custom multi-shot controls are mutually exclusive. Editing keeps the source length. Optional slots have combination rules.

| Model ID | Input | Length and resolution | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `doubao-seedance-2-0-r2v` | Image × 9 | 4–15 s · 480p/720p/1080p | 4,000 | Audio, Seed |
| `Kling-O3` | Optional frames, ≤5 images or a video | 3–15 s | 2,500 | Reference or edit, Original audio, Mode, Audio, Negative prompt, Multi-shot |
| `MiniMax-H3-R2V` | Image × 9 | 4–15 s · 768p/2k | 7,000 | Resolution |
| `wan2.7-r2v` | Up to 5 images or one video | 2–10 s · 720p/1080p | 5,000∗ | Prompt expansion, Seed, Negative prompt |
| `wan3.0-r2v` | Up to 10 images or one video | 2–15 s · 480p/720p/1080p | 20,000∗ | Prompt expansion, Audio, Seed |

## Video edits

Kling-O3 also switches its video slot between reference and editing.

| Model ID | Input | Length and resolution | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `gemini-omni-flash-edit` | Image (opt.), Source video | Source length | 4,000 | Iterative edits, keeps audio |
| `wan2.7-videoedit` | Image × 4 (opt.), Source video | Source length · 720p/1080p | 5,000∗ | Original or auto audio, Seed, Negative prompt |

## Speech

Counts refer to preset voices. Audition files require separate setup. Get the speaker’s permission before using reference audio.

| Model ID | Input | Voices | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `IndexTeam/IndexTTS-2` | Text | 9 | 10,000 | Voice cloning, emotion control |
| `qwen3-tts-flash` | Text | 48 | 10,000 | Voice and language |
| `speech-2.6-hd` | Text | 56 | 10,000 | Pauses, dictionary, voice mixing, effects |
| `speech-2.6-turbo` | Text | 56 | 10,000 | Pauses, dictionary, voice mixing, effects |
| `speech-2.8-hd` | Text | 56 | 10,000 | Pauses, dictionary, voice mixing, effects |
| `speech-2.8-turbo` | Text | 56 | 10,000 | Pauses, dictionary, voice mixing, effects |

## Canvas text

Use a video-capable node for a clip. For example, ask for shot notes or a revised narration from footage with sound.

| Model ID | Input | Where | Prompt size | Selected options |
| --- | --- | --- | ---: | --- |
| `gemini-3.8-flash` | Image × 10 (opt.), Video (opt.) | Canvas | 30,000 | Video up to 120 s with audio |
| `qwen3.7-plus` | Image × 10 (opt.) | Canvas | 30,000 | Text and image understanding |

## Avatars

[Kling direct](box-forge-api/app/providers/kling/models.py) takes a portrait and either an audio file or a script. Add optional performance directions for expressions or gestures.

| Model ID | Mode | Output |
| --- | --- | --- |
| `Kling-Avatar` | `std` | 720p + 30FPS |
| `Kling-Avatar-Pro` | `pro` | 1080p + 30FPS |
