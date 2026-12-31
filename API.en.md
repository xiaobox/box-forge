# Generate and download your first image

[Home](README.en.md) · [简体中文](API.md) · [User guide](GUIDE.en.md) · [Model catalog](MODELS.en.md) · [OpenAPI](box-forge-api/openapi.json)

## Local example

Start the [default stack](README.en.md#default-workspace) from the repository root. The [example](examples/first_image.py) needs Python 3 and its standard library. It uses the default loopback ports and only submits to `mock/image`. It stops if that model is unavailable.

```bash
docker compose up -d --build
python3 examples/first_image.py
```

The script signs in as the local demo artist, checks the available models, submits one job, polls it and saves a 640 × 640 PNG to `box-forge-<asset-id>.png` in your current directory. Sign in with the prefilled identity to see it in [My Works](http://localhost:5173/library). Each run creates a local job.

**Try a personal token.** Open the account menu → 设置 (Settings) → API Tokens → 创建 token (Create). Enter a name, choose an expiry and copy the token while it is visible. The following command prompts without echoing your input. Use a token issued by this local instance only.

```bash
python3 examples/first_image.py --token
```

Revoke the token from the same page when finished. Tokens inherit account and model restrictions. Never include tokens, session data, signed links or unredacted logs in an issue.

## Request lifecycle

Prefix application paths with `/api/v1`. Send `Authorization: Bearer <token>` to the application. See [local Swagger UI](http://localhost:5173/docs) or the [OpenAPI schema](box-forge-api/openapi.json).

1. `GET /models`<br>
   Pick a `kind` and `model_id`. Inspect parameters, defaults and input slots
2. `POST /generations`<br>
   Save the returned `id`
3. `GET /generations/{id}`<br>
   Check `status` and `output_asset_ids`. One job can produce several assets
4. `GET /assets/{asset_id}/download-url`<br>
   Read the short-lived `download_url`
5. GET the signed URL<br>
   Fetch the file without the application token. Repeat step 4 if the URL expires

For step 2, this body works with the built-in image mock.

```json
{
  "kind": "text_to_image",
  "model_id": "mock/image",
  "prompt": "A studio box with a floating lid",
  "params": { "n": 1 }
}
```

Poll while the job is `queued` or `running`. Download the assets when it is `succeeded`. For `partial` results, inspect the output IDs that succeeded. Stop polling on `failed` or `cancelled`. Check the original job before retrying a timed-out request to avoid duplicate charges.

## Permissions and uploads

The web form creates a token with the default scopes. To request fewer scopes, use a browser session to call `POST /api/v1/api-tokens` and include a subset of the following values in `scopes`.

| Scope | Purpose |
| --- | --- |
| `models:read` | Model catalog and availability |
| `generation:create` | Submit jobs and update permitted project assignments |
| `generation:read` | Job lists, details and discovery data |
| `asset:upload` | Request upload URLs |
| `asset:download` | Read permitted asset metadata and download URLs |

The example uses all but `asset:upload`. Managing tokens, canvas operations, templates and feature access require a browser session. The OpenAPI document includes browser routes alongside token-enabled endpoints.

**To use a reference image**, choose a model with the right slots. Send `filename`, `mime_type`, the actual `size_bytes` and `kind` to `POST /assets/upload-url`. Save `asset_id`, then PUT the raw bytes to `upload_url` using the matching Content-Type and no application Authorization header. Once the upload succeeds, pass IDs in slot order via `input_asset_ids`. The built-in text-only image mock and generic text-to-image adapter do not take references.

## Endpoint map

- **Identity and models**  Check the account and available models<br>
  `/auth/me`, `/models`, `/models/availability`
- **Assets and projects**  History, filters and attribution<br>
  `/generations`, `/generations/project-facets`, `/projects`
- **Discovery**  Use a seed such as `?seed=sunset-express` on the feed<br>
  `/discover/feed`, `/discover/facets`, `/discover/keywords`, `/discover/tags`
- **Reuse**  Prompt presets, collections and bookmarks<br>
  `/prompt_templates`, `/collections`, `/favorites/feed`
- **Canvas**  Models, graphs and templates in a browser session<br>
  `/canvas/models`, `/canvases`, `/canvas-templates`
- **Execution**  Preview calls, confirm a run, read the state<br>
  `/canvases/{id}/runs/preview`, `/canvases/{id}/runs`, `/canvases/{id}/state`
- **Live updates**  Server-sent events for jobs, notifications, discovery and canvases<br>
  `/sse/generations/{id}`, `/sse/user/notifications`, `/sse/discover/events`, `/sse/canvases/{id}/events`
- **Tools**  Sprite extraction and voice previews<br>
  `/toolkit/sprite/config`, `/toolkit/sprite/extract`, `/tts/voice-preview`, `/tts/preview`
- **Administration**  Usage, teams and features for authorized admins<br>
  `/admin/usage/stats`, `/admin/teams`, `/admin/features`

Treat uploads as sensitive. External providers can receive prompts and media when enabled for inference, speech previews, tagging or retrieval. Review [deployment settings](DEPLOYMENT.en.md) first.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot connect | Run `docker compose ps -a`. Check the web, API, worker and storage services and whether migrations exited successfully |
| HTTP 401 or 403 | Check expiry, revocation, user status, scopes and browser-only routes |
| HTTP 422 | Rebuild the request from the current model’s input slots, limits and supported parameters |
| Job stays queued | Check `docker compose logs --tail=100 worker redis` and concurrency |
| File cannot be downloaded | Request a fresh signed URL and check that the client can reach the configured public storage endpoint |
