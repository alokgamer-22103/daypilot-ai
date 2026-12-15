# DayPilot AI

**Your day, planned intelligently.**

Cross-platform AI productivity and personal life management application for **Windows Desktop** and **Android**, powered by **Flutter** and **Cloudflare Workers + D1 + R2 + Hono**.

## Project Structure

```text
daypilot-ai/
  apps/
    flutter_app/          # Flutter Windows & Android client (Riverpod, GoRouter, SQLite)
  backend/
    src/
      routes/             # REST API endpoints (auth, profile, checkins, plans, tasks, goals, calendar, chat, photos, settings)
      middleware/         # Auth, rate limiting, CORS/CSRF, request IDs
      services/           # AI planner + rule-based fallback
      validators/         # Zod request schemas
      utils/              # Web Crypto (PBKDF2, AES-GCM, HMAC), timezone & DST utilities
    migrations/           # Cloudflare D1 SQL migrations (0001_initial, 0002_indexes, 0003_additional_features)
    test/                 # Vitest + SQLite-backed D1/R2 integration tests
    wrangler.jsonc
  docs/
    SETUP.md
    CLOUDFLARE.md
    GOOGLE_AUTH.md
    AI_SETUP.md
    BUILD_ANDROID.md
    BUILD_WINDOWS.md
```

## Quick Start

1. **Backend (Local Dev)**
   ```bash
   cd backend
   npm install
   cp .dev.vars.example .dev.vars
   npx wrangler d1 migrations apply daily-ai-planner-db --local
   npm test
   npx wrangler dev
   ```
2. **Flutter App**
   ```bash
   cd apps/flutter_app
   flutter pub get
   flutter run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:8787
   ```

## Documentation
- [Local Setup Guide](docs/SETUP.md)
- [Cloudflare D1, R2 & Workers Deployment](docs/CLOUDFLARE.md)
- [Google OAuth & OpenID Connect](docs/GOOGLE_AUTH.md)
- [AI Provider Setup (Gemini, OpenAI, Local AI)](docs/AI_SETUP.md)
- [Build & Sign for Android](docs/BUILD_ANDROID.md)
- [Build & Distribute for Windows](docs/BUILD_WINDOWS.md)
