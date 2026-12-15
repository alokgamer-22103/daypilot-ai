# Google OAuth & OpenID Connect Setup

DayPilot AI uses Google Sign-In strictly for **authentication** (verified OIDC ID tokens and PKCE authorization code flow). It never requests Google passwords directly.

## 1. Create Google Cloud OAuth Credentials
1. Open Google Cloud Console → APIs & Services → Credentials.
2. Configure the OAuth consent screen (`openid`, `email`, `profile`).
3. Create:
   - **Android OAuth Client ID** (with your app package name and SHA-1 fingerprint).
   - **Desktop / Web OAuth Client ID** (for Windows loopback `http://127.0.0.1:<port>/callback` and backend `GOOGLE_CLIENT_ID` verification).

## 2. Configure Backend & Flutter
- Backend: set `GOOGLE_CLIENT_ID` (and `GOOGLE_CLIENT_SECRET` if using code exchange) via `.dev.vars` locally or `wrangler secret put` in production.
- Flutter: pass `--dart-define=GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com` at run/build time.

## 3. Optional YouTube Integration
YouTube analytics integration requires separate user consent and official YouTube Data / Analytics API scopes; signing in with Google does not grant YouTube access automatically.
