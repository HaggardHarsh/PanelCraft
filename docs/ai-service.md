# AI service

AI features run through a **same-origin Node TypeScript service** in `server/`. The browser never holds provider credentials. The service has no external dependencies beyond Node 22 (`node:sqlite`) and `zod`.

## Run it

```bash
npm run build                                   # static app → dist/
AI_SECRET=$(openssl rand -hex 32) npm run server # serves dist/ and /api/ai on :8787
```

During development, `npm run dev` (port 5173) and `vite preview` (port 4173) proxy `/api` to `localhost:8787`.

### Docker (single image, persistent SQLite volume)

```bash
AI_SECRET=… AI_API_KEY=… docker compose up --build
```

## Using your own API key (local testing)

1. `cp .env.example .env` and fill in `AI_SECRET` (e.g. `openssl rand -hex 32`) and `AI_API_KEY`; for providers other than OpenAI also `AI_BASE_URL`, `AI_TEXT_MODEL` and `AI_IMAGE_MODEL`. `.env` is git-ignored.
2. `npm run start:ai` builds the app and starts the service with your key at http://localhost:8787. For live reload instead, run `npm run server` in one terminal and `npm run dev` in another (Vite proxies `/api` to port 8787).
3. `npm run ai:smoke` qualifies your models, prints which features are ON for your key, and writes `server/data/evaluation/index.html`. If the provider refuses image generation (no image model for this key), the image features are recorded as *"Image generation is not available from your AI provider"* and the app shows that message. Character variation is switched on when its checks pass (see Provider qualification).
4. Spending stops at `AI_DAILY_CAP_CENTS` / `AI_LIFETIME_CAP_CENTS`; set `AI_DISABLED=1` to switch AI off without removing the key.

The key stays on the server. The browser only talks to `/api/ai` and never receives it.

## Configuration

One key and one OpenAI-compatible endpoint serve text and images. A key alone switches both kinds on; each feature is then offered only after `npm run ai:smoke` has verified it. Every setting can be overridden per kind.

| Variable | Default | Meaning |
|---|---|---|
| `AI_API_KEY` | `OPENAI_API_KEY` | Key for text and images, server side only |
| `AI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible endpoint for text and images |
| `AI_TEXT_MODEL` / `AI_IMAGE_MODEL` | `gpt-5-mini` / `gpt-image-2.5-sunburst` | Model names |
| `AI_TEXT_API_KEY` / `AI_IMAGE_API_KEY` | `AI_API_KEY` (images fall back to the text key) | Per-kind keys |
| `AI_TEXT_BASE_URL` / `AI_IMAGE_BASE_URL` | `AI_BASE_URL` (images fall back to the text endpoint) | Per-kind endpoints |
| `AI_PROVIDER`, `AI_TEXT_PROVIDER` / `AI_IMAGE_PROVIDER` | `openai` when a key is set, otherwise `none` | `openai` (OpenAI-compatible wire contract), `test` (deterministic placeholder, CI only), or `none` to switch a kind off |
| `AI_SECRET` | random per start | Signs session tokens. Set it, or sessions reset on restart |
| `AI_TEXT_PER_SESSION_DAY` / `AI_IMAGE_PER_SESSION_DAY` | 5 / 2 | Per anonymous session per UTC day |
| `AI_SESSIONS_PER_IP_DAY` / `AI_REQUESTS_PER_IP_MINUTE` | 6 / 60 | Secondary IP throttling (IPs are stored only as keyed hashes) |
| `AI_TEXT_MAX_COST_CENTS` / `AI_IMAGE_MAX_COST_CENTS` | 2 / 30 (images 2 on Meta) | Maximum cost per text request and per image. The caps count this amount for every request, so set it near your provider's real price. An image request reserves it 3 times, once per option. |
| `AI_DAILY_CAP_CENTS` / `AI_LIFETIME_CAP_CENTS` | 2000 / 20000 | Global caps |
| `AI_MAX_CONCURRENCY` | 2 | Provider calls in flight |
| `AI_MAX_REQUEST_BYTES` / `AI_MAX_IMAGES` | 16 MiB / 6 | Request bounds |
| `AI_JOB_TTL_HOURS` | 24 (max 24) | Results are deleted when they expire |
| `AI_POW_BITS` | 18 | Proof-of-work abuse challenge difficulty |
| `AI_DISABLED=1` or `AI_ADMIN_TOKEN` + `POST /api/ai/admin/kill-switch {"on":true}` | | Kill switch |
| `AI_TRUST_PROXY=1` | | Use `X-Forwarded-For` behind a reverse proxy |
| `AI_REQUIRE_ARTIST_APPROVAL=1` | off | Keep character variation off after a passing smoke test until `npm run ai:approve` |

## Endpoints

| Method and path | Purpose |
|---|---|
| `GET /api/ai/capabilities` | What is enabled and verified, plus the caller's remaining quota |
| `POST /api/ai/session/challenge` → `POST /api/ai/session` | Solve the proof-of-work challenge, get a signed anonymous session |
| `POST /api/ai/jobs` (requires `Idempotency-Key`) | Create a job; a duplicate key returns the existing job |
| `GET /api/ai/jobs/:id`, `POST /api/ai/jobs/:id/cancel`, `GET /api/ai/jobs/:id/result` | Status, cancel, image bytes (owner session only) |

## Safety rules the service enforces

- Quotas, the cost reservation and the daily and lifetime caps are checked and reserved in one SQLite `BEGIN IMMEDIATE` transaction. Concurrent submits cannot overspend; `server/app.test.ts` covers this.
- A failure the provider definitely refused (4xx) releases the reservation and the quota. An ambiguous failure (timeout, reset after sending, cancel while running) stays counted and is **never retried automatically**.
- Output is validated against the operation: suggestions against a strict schema and the beats that were sent, images by format, size and alpha.
- Logs contain event names, job IDs, operation types, counts and timings only. They never contain prompts, script text or images.
- On restart, jobs that were in flight are marked failed (ambiguous) and are not resent.

## Provider qualification

A capability is offered to users only after it is verified against the configured provider and models:

```bash
AI_API_KEY=… npm run ai:smoke
```

The smoke test uses original test art (a procedurally drawn character, "Tessa", with round red glasses, a green scarf and a blue coat) and runs:

1. A script suggestion request (schema-validated).
2. Image generation with a transparent background.
3. A masked localized edit (scarf colour): checks the masked area changed. PanelCraft then keeps source pixels outside the mask by compositing.
4. The **character evaluation set**: two requested poses (running, seated) and one changed viewing angle (profile). Each sends the reference and a **separate labelled pose-guide image**, because the OpenAI-compatible Images API has no dedicated pose conditioning. The script compares silhouette proportions against the reference and looks for the distinctive trait colours.

It writes `server/data/capabilities.json` and an HTML report at `server/data/evaluation/index.html`. Each capability that passes is switched on, **including character variation** once its evaluation set passes. To keep character variation off until a person has inspected the report, set `AI_REQUIRE_ARTIST_APPROVAL=1` before the smoke test and run `npm run ai:approve` after the review. Changing a model or base URL invalidates the verification.

The checks are heuristics. A successful request does not prove character consistency, which is why every result is a draft the artist reviews.

### Status of this build

Qualified providers (December 2026):

| Provider | Models | Result |
|---|---|---|
| **Meta Model API** (`https://api.meta.ai/v1`) | `muse-spark-1.3` text, `muse-image-1.0` images | All five features pass: adaptation, suggestions, generation, masked edit, and the character evaluation set (running, seated and profile poses kept glasses, scarf and coat). Images come back opaque (no transparent background), and edits at the model's own resolution in the source's aspect ratio; PanelCraft scales them and keeps source pixels outside the mask. Meta does not accept the `background` or `mask` fields, so the service drops them and retries. PanelCraft removes the flat background in the browser. Each image request asks for 3 options (one request and one quota unit; the cost reservation is 3 images). For Meta edits the service sends 3 parallel single-image requests with `reasoning_strength: low` and tools off, because one `n: 3` edit can run long enough to drop the connection. About 10–20 s per image, $0.01 per image. |
| **Nebius Token Factory** (`https://api.tokenfactory.nebius.com/v1`) | `openai/gpt-oss-120b` text | Text features pass. The account offers no image model, so image features report that image generation is not available from the provider. |
| Test provider | deterministic placeholder | Passes transport, masking and transparency checks; not a model. |

On a deployment where `ai:smoke` has not passed, the app reports the AI features as unavailable, and manual drawing and the library keep working.
