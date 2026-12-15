# Local Setup Guide

## Prerequisites
- Node.js 20+ and npm
- Flutter stable SDK (`flutter doctor` passing for Windows and/or Android)
- Cloudflare Wrangler CLI (installed via `npm install` in `backend/`)

## 1. Start the Local Backend
```bash
cd daypilot-ai/backend
npm install
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply daily-ai-planner-db --local
npx wrangler dev
```
The local Worker API will listen on `http://127.0.0.1:8787`.

## 2. Run Backend Tests
```bash
cd daypilot-ai/backend
npm run typecheck
npm test
```

## 3. Run the Flutter Client
```bash
cd daypilot-ai/apps/flutter_app
flutter pub get
flutter run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:8787
```
For Android emulator pointing to your host machine's local Wrangler server:
```bash
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8787
```
