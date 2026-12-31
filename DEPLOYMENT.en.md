# Deploy and configure box-forge

[Overview](README.en.md) · [简体中文](DEPLOYMENT.md) · [User guide](GUIDE.en.md) · [Model catalog](MODELS.en.md) · [Canvas access](#canvas-and-team-access) · [Production](#production) · [Tests](#tests)

## Local workspace

From the root of a [checkout](README.en.md#default-workspace), run `docker compose up -d --build`. Open [localhost:5173](http://localhost:5173), keep the prefilled identity and click **Dev Login**. You can start without an environment file. The local credentials are public development defaults. Never expose this stack through a public tunnel or reverse proxy.

The [Sunset Express demo](README.en.md#recreate-the-storyboard) runs from its own [Compose file](examples/compose.yml), on ports 5174 and 9010 with separate volumes. It uses a local script and illustrations and does not pick up the default project’s model credentials.

For the default stack, free ports 5173, 8000, 5432, 6379, 9000 and 9001. Compose provides PostgreSQL 16 with pgvector, Redis 7, RustFS, FastAPI, a worker and the web client. The one-shot `migrate` service should exit with code 0. The RustFS service uses the network name `minio` for compatibility.

| Operation | Command or link |
| --- | --- |
| Check services | `docker compose ps -a` |
| Inspect startup or job failures | `docker compose logs --tail=100 migrate api worker web` |
| Read the API schema | [Swagger UI](http://localhost:5173/docs) |
| Stop and keep data | `docker compose down` |
| Start again | `docker compose up -d` |

Named volumes hold application data, queued jobs and media. Removing those volumes discards the local data. The browser needs to reach `localhost:9000` for media.

### Local troubleshooting

| Symptom | Check |
| --- | --- |
| Dev Login fails | Confirm the port, `migrate` exit code and API health. Keep dev login disabled on a production installation |
| No models | Use the prefilled `ou_demo_artist` locally. Other users need grants. Mock models are shown by the Vite dev client with `VITE_SHOW_MOCK_MODELS=true` |
| Missing canvas | Check the deployment flag, subteam or individual grant and current user. Refresh the browser. Sunset Express is only in the demo stack |
| No speech or avatars | The default mocks cover images, video and text. Add the appropriate services and grant access |
| Stuck in queue | Check `docker compose logs --tail=100 worker redis`, the queue address, worker status and concurrency |
| Uploaded media will not load | Check the browser-facing S3 endpoint, CORS, origin and URL expiry. A service name inside Docker may be unreachable from your browser |
| A gateway works on the host but jobs fail | Check access from both API and worker containers, including proxy settings, response format, model name and URL prefix |
| Stale settings | After editing `.env` run `docker compose up -d` and reload. Add `--build` for source changes |
| Occupied port | Change the host port in `127.0.0.1:host:container` in [Compose](docker-compose.yml). If changing storage, also update `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL`. Keep the internal service names and ports |

## Canvas and team access

Use the system administrator account to create parent teams, subteams and projects in 管理中心. Assign members, select models and then grant canvas access in 功能管理. Refresh after permission changes. The application separately evaluates model and feature grants. Projects group assets and reports. A project or private bookmark folder cannot restrict access to a shared work.

| Environment variable | Compose default | Meaning |
| --- | --- | --- |
| `BOX_FORGE_CANVAS_ENABLED` | `true` | Hides the canvas and returns 404 on its routes when disabled. Direct backend startup outside Compose defaults to off |
| `BOX_FORGE_CANVAS_OPEN_TO_ALL` | `false` | Enroll every signed-in user. Model access still applies |
| `BOX_FORGE_CANVAS_MAX_NODES` | `200` | Limit per canvas, 1–1000. Check existing boards and templates before lowering it |
| `BOX_FORGE_CANVAS_SWEEP_INTERVAL_SECONDS` | `60` | Fallback run scan interval, 10–3600 seconds |
| `BOX_FORGE_CANVAS_BUILTIN_EXAMPLES_SYNC_ENABLED` | `false` | Sync supplied example content to the database and media store. Sunset Express brings its own content via the demo stack |
| `BOX_FORGE_MAX_IN_FLIGHT_GENERATIONS_PER_USER` | `3` | Shared limit on queued and running jobs per user. Ordinary requests may get 409 when full. Canvas runs wait for capacity |

See [administration](GUIDE.en.md#administration) and [Discover visibility](GUIDE.en.md#discover-and-collections).

**Sprite extraction.** Local color keying has no model dependency. For optional AI background removal, supply the rembg-compatible `isnet-general-use` model in the directory specified by `BOX_FORGE_MATTING_MODEL_PATH` (default `./models`). Set `BOX_FORGE_SPRITE_MATTING_ENABLED=true` and rebuild with `docker compose up -d --build`. Production mounts `models/u2net` under `BOX_FORGE_DATA_ROOT`. Populate this directory first. The mount is read-only. Voice samples also need separate provisioning.

## Connect a model

Copy [`.env.example`](.env.example) to `.env` if there is no existing file. Set only the fields you need and run `docker compose up -d`. Keep credentials on the backend, out of Git and out of frontend variables. The API and worker must share model configuration. Newly registered models still require grants. Provider calls can cost money and transmit prompts and media.

```dotenv
BOX_FORGE_OPENAI_BASE_URL=https://gateway.example.com/compat/v1
BOX_FORGE_OPENAI_API_KEY=
BOX_FORGE_OPENAI_PROXY=
BOX_FORGE_OPENAI_TEXT_MODELS=writer,local/chat:latest
BOX_FORGE_OPENAI_IMAGE_MODELS=paint
```

Use the API root with its version prefix. Omit the action path, user details, query and fragment. Set the Bearer key and HTTP proxy if needed. Leave the key blank only for services allowing anonymous requests. Register upstream names as comma-separated lists. Leave a list empty to disable that category. Names may contain letters, numbers, dots, underscores, colons, slashes and hyphens. The full ID including the platform prefix is limited to 64 characters.

- **Canvas text** registers `openai/text/writer` in this example. The adapter posts text to `/chat/completions` and reads `choices[0].message.content`.
- **Images and canvas image nodes** use `openai/image/paint`. The adapter posts `model`, `prompt` and `n=1` to `/images/generations` and expects a single `data[0].b64_json` in PNG, JPEG or WebP format.

Each accepts up to 4,000 Unicode code points of plain text. These generic connections do not take references, extra model parameters or URL-only image responses. When calling a service on your Docker Desktop host, try `http://host.docker.internal:PORT/v1`. Inside a container, `localhost` means the container itself.

### UCloud and Kling

Set `BOX_FORGE_UCLOUD_API_KEY` to enable the UCloud registry alongside or independently of a compatible gateway. Override `BOX_FORGE_UCLOUD_BASE_URL` and `BOX_FORGE_UCLOUD_PROXY` as needed. A blank key leaves this provider unregistered. The specialized adapters handle reference edits, video and speech. Talking avatars use `BOX_FORGE_KLING_ACCESS_KEY` and `BOX_FORGE_KLING_SECRET_KEY` directly. Cloud monitoring and cost reports default to off.

To use UCloud for generation while avoiding extra tagging or vector service requests, set `BOX_FORGE_DISCOVERY_PROVIDER=disabled` before adding credentials. For a fully simulated run, keep external gateway URLs and account keys unset.

## Tagging and semantic search

`BOX_FORGE_DISCOVERY_PROVIDER` determines where thumbnails, prompts and queries can be sent. Configuring an OpenAI-compatible generation gateway alone does not direct search data there.

| Value | Behavior |
| --- | --- |
| `disabled` | Database search only. No tagging, embeddings or reranking |
| `ucloud` (default) | Uses the UCloud key, base and proxy. Without a key it falls back to local search |
| `openai` | Explicitly reuses the compatible gateway. Requires a base URL. Can be used independently of generation |

For `openai`, specify models that your service actually provides.

- `BOX_FORGE_AUTO_TAG_MODEL` needs image and text messages. `BOX_FORGE_AUTO_TAG_ADJUDICATOR_MODEL` consolidates tags. `BOX_FORGE_AUTO_TAG_ENABLED=false` stops tagging and backfills. Retrieval follows the separate provider selection above.
- `BOX_FORGE_AUTO_TAG_EMBEDDING_MODEL` needs `/embeddings` with `dimensions=1024`. Re-embed existing data when changing vector models.
- `BOX_FORGE_SEARCH_RERANK_MODEL` needs a `/rerank` extension returning `results[].index` and `relevance_score`. Explicitly leave this variable empty if unsupported.

## Production

[Production Compose](docker-compose.prod-cloud.yml) disables development authentication and mock models. It uses Feishu OAuth, external PostgreSQL, Redis and object storage. Use separate resources from the local demos.

Copy [`.env.prod.example`](.env.prod.example) to `.env.prod`. Replace all example values and restrict file permissions to 600. Validate the configuration without printing expanded secrets.

```bash
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod config --quiet
```

1. Prepare PostgreSQL 16 with the `vector` and `pg_stat_statements` extensions and a Redis endpoint. Configure `BOX_FORGE_DATABASE_URL` and `BOX_FORGE_REDIS_URL`. Create the database in advance and ensure the migration user has the required privileges.
2. Set `BOX_FORGE_S3_ENDPOINT_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_REGION` and `S3_USE_PATH_STYLE`, each prefixed by `BOX_FORGE_`. Path-style is the default. Virtual-hosted addressing requires a DNS-safe bucket name and the same-origin path proxy disabled.
3. Set `BOX_FORGE_S3_PUBLIC_ENDPOINT_URL` for signed URLs accessible to browsers and upstream models. Leave it blank if it matches the internal endpoint. Use HTTPS with no bucket, path or trailing slash. Support object reads, writes, deletion, listing and server-side copying.
4. The production default `BOX_FORGE_S3_MANAGE_BUCKET=false` expects a pre-created private bucket. For direct browser access, allow your frontend origin to use GET, PUT and HEAD, allow request headers `*` and expose ETag. Automatic management, enabled locally, attempts to create a missing bucket and sets CORS from `BOX_FORGE_S3_CORS_ALLOWED_ORIGINS`.
5. For an optional same-origin proxy with path-style storage, set `BOX_FORGE_S3_PUBLIC_PROXY_PREFIX=https://your-host/objects`. Caddy reads the bucket and public endpoint. An optional CLI mirror uses `BOX_FORGE_CLI_DOWNLOAD_ORIGIN`, an HTTPS origin with no path. Unconfigured routes return 404. The proxies strip cookies and authorization headers.
6. Configure `DOMAIN`, `LE_EMAIL`, the Feishu login app, a random JWT secret and monitoring credentials. Register the frontend callback at `https://your-host/callback`. Restrict tenants with `BOX_FORGE_FEISHU_ALLOWED_TENANT_KEYS`. Accounts in `BOX_FORGE_ADMIN_FEISHU_OPEN_IDS` regain system administrator status on each login. Keep only the required bootstrap identities. Ensure another admin can sign in before removing one.

### First launch

Confirm DNS, ports 80/443, backups, storage and OAuth are ready. Linux persistent paths use `BOX_FORGE_DATA_ROOT`, defaulting to `/data`. Replace all `CHANGE_ME` values before running.

```bash
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod-cloud.yml --env-file .env.prod ps -a
```

- Check for successful exits from `migrate` and `web-assets`. Verify `api`, `api2`, `worker` and `web` are up. Caddy serves HTTPS, static assets and the API. Check the public `/health` path.
- Sign in through OAuth and confirm admin and member views. Use the local sticker sheet to test the toolkit without paid inference. Verify media uploads and previews.
- Before upgrades, back up PostgreSQL and object storage, record your image or Git version and verify restoration and migrations on a copy. Keep matching application images and let long jobs drain.
- The optional `--profile monitoring` includes Prometheus, Grafana, Loki, Promtail, Node Exporter and cAdvisor. Review privileged cAdvisor access and host mounts before enabling it. UCloud monitoring and cost reports are independent opt-ins. Redact credentials, signed URLs and personal data before sharing logs.

## Use the API

With the default local workspace, run `python3 examples/first_image.py` to submit and download a mock image. The [API tutorial](API.en.md) explains token creation, scopes, the request lifecycle and error responses. The [OpenAPI schema](box-forge-api/openapi.json) and [local Swagger UI](http://localhost:5173/docs) provide request details.

## Tests

Use Node.js 22, pnpm 10, uv, Python 3.12 and FFmpeg. Start the development Compose services first. The backend needs local PostgreSQL access to create a dedicated test database. The default test name is `box_forge_test`. Never point tests at business data.

```bash
(cd box-forge-web && pnpm install --frozen-lockfile && pnpm build && pnpm test)
(cd box-forge-api && uv sync --locked && uv run pytest)
```
