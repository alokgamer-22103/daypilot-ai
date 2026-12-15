# Cloudflare Deployment Guide

## 1. Provision D1 Database and R2 Bucket
```bash
cd daypilot-ai/backend
npm install
npx wrangler login
npx wrangler d1 create daily-ai-planner-db
npx wrangler r2 bucket create daily-ai-planner-photos
```
Copy the `database_id` returned by `wrangler d1 create` into `backend/wrangler.jsonc` replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.

## 2. Apply Migrations
```bash
npx wrangler d1 migrations apply daily-ai-planner-db --local
npx wrangler d1 migrations apply daily-ai-planner-db --remote
```

## 3. Configure Secrets
Never commit `.dev.vars` or secrets to Git. Set production secrets with Wrangler:
```bash
npx wrangler secret put SESSION_SIGNING_SECRET
npx wrangler secret put ENCRYPTION_MASTER_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```
Optional FCM key for push notifications:
```bash
npx wrangler secret put FCM_SERVER_KEY
```

## 4. Deploy Worker
```bash
npx wrangler deploy
```
