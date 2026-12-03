# FaceSmith — Forge your identity
Open-source avatar generator using Astro and Cloudflare Workers AI. Automated filtering cannot guarantee copyright or likeness safety; review outputs and applicable terms before use.

## Prerequisites

- Node.js >= 18.17.0
- pnpm 10 (use Corepack and the repository's pinned package manager)

## Quick start

```bash
# Check Node.js version
pnpm check-node

# Install dependencies
pnpm install

# Start development server
pnpm dev
```

## Environment configuration

Create `apps/site/.env.local` and set the Cloudflare Worker base URL. The frontend reads `PUBLIC_` variables only:

```env
PUBLIC_FACESMITH_API_URL="https://facesmith-proxy.<your-subdomain>.workers.dev"
PUBLIC_TURNSTILE_SITE_KEY="<your-public-site-key>"
```

Set `ALLOWED_ORIGINS` in the Worker for your actual frontend origins. Keep localhost out of production; see [generation setup](docs/GENERATION-SETUP.md).

## Project structure

This is a monorepo with the following packages:

- `apps/site` - Main Astro application
- `packages/core` - Shared TypeScript utilities
- `workers/proxy` - Cloudflare Worker for API proxy

## Development

```bash
# Install dependencies for all packages
pnpm install

# Start the main site in development mode
pnpm dev

# Run tests
pnpm test

# Build for production
pnpm build

# Start Cloudflare Worker development
pnpm dev:worker
```

### Test scope in this repo

- The site Jest command runs unit and component tests. Worker tests and local SQLite concurrency tests are described in the generation setup.

## Node.js Version Management

If you're using nvm, you can use the included `.nvmrc` file:

```bash
nvm use
```

Or install the required version:

```bash
nvm install 18.17.0
nvm use 18.17.0
```

## Connect an AI engine (Cloudflare Workers AI)

See [generation setup](docs/GENERATION-SETUP.md) for your own Cloudflare account, Turnstile widget, AI binding, Durable Object, environment variables, and deployment. Users do not need API keys. The legacy token instructions in older documents do not apply.

### Generate → Preview → Download flow

- **Generate:** Complete Turnstile to generate a pack of five avatars sequentially against the daily quota.
- **Preview:** Images appear and are saved in the browser as they arrive. Partial results remain available if a later image fails or quota runs out.
- **Download:** Download each JPEG or the collection as a ZIP. Browser storage can be cleared or fill up, so keep a backup.

The current shared instance allows five generations per visitor and 100 globally per UTC day. Each attempted inference consumes a reservation, including failures.

### Security notes

The Worker validates Turnstile server-side and enforces quotas atomically. CORS is not authentication; IP-based visitor limits are imperfect and may affect shared networks. Do not log prompts or secrets.

## GitHub Pages deployment

- The site is built as a static Astro app and deployed with `.github/workflows/pages.yml`.
- The Pages workflow runs on pushes to `main` or manual dispatch. Change the branch in the workflow if your default branch differs.
- For repository pages (for example `https://<owner>.github.io/<repo>`), Astro now auto-detects the repository name in GitHub Actions and sets the proper `base` path so CSS/JS assets load correctly.
- Ensure the repository setting **Pages → Source** is configured to **GitHub Actions**.
