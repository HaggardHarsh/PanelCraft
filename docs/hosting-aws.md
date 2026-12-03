# Hosting on AWS (Amplify)

PanelCraft has two parts:

| Part | What it is | Where it runs |
|---|---|---|
| The app | A static build in `dist/` (HTML, JS, art, catalog, offline service worker). Comics are stored in the visitor's browser. | **AWS Amplify Hosting** |
| The AI service (optional) | `server/`: a long-running Node 22 process with a SQLite file for quotas and jobs. It holds the provider key. | A container, e.g. **Amazon Lightsail container service** |

Amplify serves static files and server-rendered frameworks. It does not run a long-lived Node process with a local database, so the AI service needs its own host. Without it, everything except "Adapt a novel excerpt", "Script suggestions" and image generation works, and those features say AI is not set up.

The repository already contains the Amplify files:

- `amplify.yml`: installs Node 22, runs `npm ci` and `npm run build`, publishes `dist/`.
- `customHttp.yml`: the same response headers the Node server sends (Content-Security-Policy, `nosniff`, long caching for `assets/`, no caching for `sw.js` and `index.html`).

## Option A: app only (free)

1. Push the repository to GitHub (it must be public for the hackathon anyway).
2. Sign in to the AWS console and open **AWS Amplify**. Pick a Region where Amplify is offered (for example US East (N. Virginia) or Asia Pacific (Mumbai)).
3. Choose **Create new app** (or **Deploy an app**) → **GitHub**, authorise the Amplify GitHub App for `HaggardHarsh/PanelCraft`, and select the `main` branch.
4. On the build settings page Amplify detects `amplify.yml`. Leave it as is. Do not add environment variables; the static app has no secrets.
5. Choose the **Basic** plan when asked, then **Save and deploy**. The first build takes a few minutes (type check and `vite build`; tests are not run).
6. Open the `https://main.<id>.amplifyapp.com` URL. Check that the home page loads, **Start creating** opens, and after one visit the app reloads offline.
7. Every push to `main` redeploys automatically.

Command-line alternative, using the current Amplify CLI in the AWS CLI v2 (see [Deploy with AI coding agents](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-with-ai-agents.md)):

```bash
aws sts get-caller-identity          # confirm credentials
aws amplifygen3 create --name panelcraft
aws amplifygen3 deploy               # prints a Visit: https://… URL
```

## Option B: app on Amplify + AI service on Lightsail

### 1. Run the AI service in a Lightsail container

The `Dockerfile` builds one image with the app and the service (port 8787).

```bash
# Build and push the image (needs Docker and the lightsailctl plugin for the AWS CLI)
docker build -t panelcraft .
aws lightsail create-container-service --service-name panelcraft-ai --power nano --scale 1
aws lightsail push-container-image --service-name panelcraft-ai --label app --image panelcraft:latest
```

In the Lightsail console, open **panelcraft-ai** → **Deployments** → **Create your first deployment**:

- Image: the pushed `:panelcraft-ai.app.N` image. Port `8787`, protocol HTTP.
- Public endpoint: the container, health-check path `/api/ai/capabilities`.
- Environment variables (copy from your local `.env`; never commit them):

| Variable | Value |
|---|---|
| `AI_SECRET` | a new random value: `openssl rand -hex 32` |
| `AI_API_KEY` | your provider key, used for text and images (use a **new, rotated** key) |
| `AI_BASE_URL` | your provider's endpoint, e.g. `https://api.tokenfactory.nebius.com/v1` (leave unset for OpenAI) |
| `AI_TEXT_MODEL` / `AI_IMAGE_MODEL` | your provider's model names, e.g. `openai/gpt-oss-120b` for Nebius text |
| `AI_DAILY_CAP_CENTS` / `AI_LIFETIME_CAP_CENTS` | `500` / `2000` (hard spending caps) |
| `AI_TRUST_PROXY` | `1` (requests arrive through a load balancer) |

After the deployment is **Active**, open `https://<service>.<region>.cs.amazonlightsail.com/api/ai/capabilities`. It should list `novel.adapt` and `script.suggest`, plus the image features if your provider offers an image model (otherwise they say image generation is not available from your provider). Capability qualification (`npm run ai:smoke`) was run locally; the results file is not baked into the image, so run the smoke test against the same provider settings if a capability shows as unverified (see [ai-service.md](ai-service.md)).

That URL is already a complete deployment (it serves the app too). If you only need one URL for judges, you can stop here.

### 2. Send `/api` from Amplify to the service

The browser only calls `/api/...` on its own origin, so Amplify forwards those paths. In Amplify → your app → **Hosting** → **Rewrites and redirects** → **Manage redirects**, add this rule **first**:

```json
[
  {
    "source": "/api/<*>",
    "target": "https://<service>.<region>.cs.amazonlightsail.com/api/<*>",
    "status": "200"
  }
]
```

`200` makes it a reverse-proxy rewrite, so the browser stays on the Amplify domain and the Content-Security-Policy (`connect-src 'self'`) still holds.

Check `https://main.<id>.amplifyapp.com/api/ai/capabilities`, then try **Insert → Adapt a novel excerpt**. AI jobs are created and then polled, so no single request comes close to the proxy's timeout. If a request fails only through Amplify (for example a missing `Idempotency-Key` header), use the Lightsail URL directly for the AI demo.

### Notes

- Lightsail container storage is not persistent. The SQLite file (sessions, quotas, job results) starts empty on every redeploy, which also resets the lifetime counter. Keep the daily cap low and set a spending limit with the provider as well.
- The provider key lives only in Lightsail's environment variables. Rotate the key that was shared during development before deploying.

## What it costs

Prices as published in November 2026. Check the linked pages before deploying.

| Item | Price |
|---|---|
| Amplify **Basic** plan | **$0**. No credit card needed, up to 25 apps. Each allowance (builds, delivery) pauses the app until next month instead of billing you. ([Amplify pricing](https://aws.amazon.com/amplify/pricing/)) |
| Amplify **Pro** plan (optional) | **$20 per month**, flat-rate content delivery with no overage charges for traffic spikes. Pro Plus is $45 per month ([third-party summary](https://dev.to/damogallagher/aws-amplify-reintroduced-hosting-postgres-and-auth-on-one-plan-49f9)). |
| Lightsail container, **nano** (0.25 vCPU, 512 MB, 500 GB transfer) | **$7 per month** ([AWS builder article](https://builder.aws.com/content/3LlPHbBtAiw32vwJWTeJfqPMsVk/ship-a-container-skip-the-vpc-run-a-public-container-on-aws-for-a-month), [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/)). Micro (1 GB) is $10. |
| Nebius tokens | Pay per use with Nebius. The service stops at `AI_DAILY_CAP_CENTS` (500 = $5 per day) and `AI_LIFETIME_CAP_CENTS` (2000 = $20). |
| Custom domain (optional) | Route 53 domain registration, priced per top-level domain. Amplify's `amplifyapp.com` URL is free. |

Typical totals:

- **App only (Option A):** $0 per month.
- **App + AI (Option B):** about **$7 per month** for Lightsail, plus AI usage capped at $5 per day and $20 in total. A one-month judging period costs at most about $27, and usually far less.
- AWS Free Tier credits can be applied to Amplify charges, and Lightsail offers free-trial periods on some plans.

To stop all charges afterwards, delete the Lightsail container service and the Amplify app.

AWS App Runner, often suggested for containers, stopped accepting new customers on 30 April 2026, which is why this guide uses Lightsail.
