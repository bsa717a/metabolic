# Metabolic

Metabolic is a dashboard-first app foundation for weight, nutrition, exercise, and program tracking.

## Local setup

```bash
npm install
docker compose up -d
cp server/.env.example server/.env
cp client/.env.example client/.env
npm run db:migrate
npm run db:seed
npm run dev
```

The API runs on `http://localhost:8080` and the client on `http://localhost:5173`. Firebase Auth is the authentication source of truth. PostgreSQL stores roles, profiles, programs, meals, foods, exercises, logs, SMS messages, and AI lookup history. Seed users include placeholder Firebase UIDs and can also be linked on first authenticated request by matching email.

## Browser notifications

Meal and evening reminders can also appear as device notifications (Chrome/Edge/Firefox on computer, and iPhone after adding the site to the Home Screen). They use the same scheduler as SMS.

1. In Firebase Console → Project settings → Cloud Messaging → Web Push certificates, generate a key pair.
2. Set `VITE_FIREBASE_VAPID_KEY` in `client/.env` (and as a GitHub Actions secret for production).
3. In the app: Account details → **Enable notifications** on each phone or computer you want to receive them.

## AI (Gemini)

AI runs on the backend via the [Gemini API](https://ai.google.dev/). Get an API key from [Google AI Studio](https://aistudio.google.com/apikey), then in `server/.env`:

```
AI_PROVIDER=gemini
GEMINI_API_KEY=your-key-here
```

Optional: `GEMINI_MODEL` defaults to `gemini-2.5-flash`. Without a key, the app falls back to mock estimates.

Features:
- **Nutrition page** — AI food lookup estimates macros from natural language
- **Assistant page** — chat with your live program, meal, and exercise context

Local Docker Postgres is exposed on host port `5433` to avoid conflicts with an existing local PostgreSQL service. Inside Docker it still uses port `5432`.

## Deploy to GCP (metabolic-v1)

Prerequisites: `gcloud auth login`, `gcloud auth application-default login`, `firebase login`, Blaze billing enabled.

### 1. One-time infrastructure

```bash
export METABOLIC_DB_PASSWORD="$(openssl rand -base64 24)"
chmod +x scripts/gcp-setup.sh scripts/gcp-deploy.sh
./scripts/gcp-setup.sh
```

Add Firebase Admin + app secrets to Secret Manager (service account JSON from Firebase Console → Project settings → Service accounts):

```bash
# FIREBASE_PRIVATE_KEY: paste the private_key field from the JSON (keep newlines)
gcloud secrets create FIREBASE_PRIVATE_KEY --data-file=-
gcloud secrets create FIREBASE_CLIENT_EMAIL --data-file=-
echo -n metabolic-v1 | gcloud secrets create FIREBASE_PROJECT_ID --data-file=-
echo -n YOUR_GEMINI_KEY | gcloud secrets create GEMINI_API_KEY --data-file=-
echo -n YOUR_OPENAI_KEY | gcloud secrets create OPENAI_API_KEY --data-file=-
echo -n "$(openssl rand -hex 32)" | gcloud secrets create UNSUBSCRIBE_TOKEN_SECRET --data-file=-
echo -n https://metabolic-v1.web.app | gcloud secrets create CLIENT_URL --data-file=-
echo -n YOUR_TWILIO_ACCOUNT_SID | gcloud secrets create TWILIO_ACCOUNT_SID --data-file=-
echo -n YOUR_TWILIO_AUTH_TOKEN | gcloud secrets create TWILIO_AUTH_TOKEN --data-file=-
echo -n YOUR_TWILIO_PHONE_NUMBER | gcloud secrets create TWILIO_PHONE_NUMBER --data-file=-
echo -n YOUR_RESEND_API_KEY | gcloud secrets create RESEND_API_KEY --data-file=-
echo -n DoNotReply@MasterMetabolic.com | gcloud secrets create SENDGRID_FROM_EMAIL --data-file=-
echo -n 'Master Metabolic' | gcloud secrets create SENDGRID_FROM_NAME --data-file=-
# Shared secret for the proactive SMS reminder scheduler
echo -n "$(openssl rand -hex 32)" | gcloud secrets create CRON_SECRET --data-file=-
```

SMS/MMS notes: set `TWILIO_PHONE_NUMBER` with the `sms:` prefix (e.g. `sms:+13853634403`) so the number sends and receives over SMS+MMS. The number must be MMS-enabled in the Twilio console for users to text meal photos (including photos sent from iMessage, which arrive as MMS). Point the Twilio messaging webhook to `https://<api-url>/api/sms/webhook`. Production deploy sets `SMS_AGENT_MODE=agent` (Gemini tool-calling); local dev defaults to `tree` in `server/.env.example`. Proactive reminders use a Cloud Scheduler job (`metabolic-sms-tick`, every 5 minutes) that calls `/api/internal/sms/tick`, gated by the `CRON_SECRET` header. Welcome and other queued transactional emails use `metabolic-email-tick` (every minute) calling `/api/internal/email/tick`. **You must enable the Cloud Scheduler API** (`gcloud services enable cloudscheduler.googleapis.com`) before the jobs can run. Deploy tries to configure this in best-effort mode; if CI lacks scheduler permissions, run once as a project admin:

```bash
./scripts/setup-sms-scheduler.sh
./scripts/setup-email-scheduler.sh
```

Grant the Cloud Run service account access after first deploy:

```bash
PROJECT_NUMBER=$(gcloud projects describe metabolic-v1 --format='value(projectNumber)')
SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
for s in DATABASE_URL FIREBASE_PRIVATE_KEY FIREBASE_CLIENT_EMAIL FIREBASE_PROJECT_ID GEMINI_API_KEY OPENAI_API_KEY UNSUBSCRIBE_TOKEN_SECRET CLIENT_URL TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_PHONE_NUMBER RESEND_API_KEY SENDGRID_FROM_EMAIL SENDGRID_FROM_NAME CRON_SECRET; do
  gcloud secrets add-iam-policy-binding "$s" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor"
done
gcloud projects add-iam-policy-binding metabolic-v1 \
  --member="serviceAccount:${SA}" \
  --role="roles/cloudsql.client"
```

In Firebase Console: enable Email/Password, Google, and Apple auth; add `metabolic-v1.web.app` to Authorized domains.

Sign in with Apple (web) also needs an Apple Developer setup, then those values in Firebase → Authentication → Sign-in method → Apple:

1. In [Apple Developer](https://developer.apple.com/account) create an App ID with **Sign in with Apple**, then a Services ID (the OAuth client ID).
2. On the Services ID, set the domain `metabolic-v1.firebaseapp.com` and return URL `https://metabolic-v1.firebaseapp.com/__/auth/handler`.
3. Create a Sign in with Apple key (`.p8`). In Firebase, enable Apple and paste the Services ID, Team ID, Key ID, and private key.
4. Keep `localhost` in Firebase authorized domains for local `npm run dev`.

The login page uses a popup first and falls back to a full-page redirect if the browser blocks popups. Apple only sends the user's name on the first authorization; the app stores it on the Firebase profile and backfills `/api/me` if that request raced ahead.

### 2. Deploy app

```bash
cp client/.env.production.example client/.env.production
# Set VITE_API_URL after first deploy, or update after ./scripts/gcp-deploy.sh prints the URL
./scripts/gcp-deploy.sh
```

Production deploys apply Prisma migrations before Cloud Run is updated (`scripts/run-cloud-migrations.sh` in CI and `gcp-deploy.sh`). The API also runs migrations on startup via `server/docker-entrypoint.sh` as a fallback. Health check: `GET /health`.

### Staging

Staging is a separate Firebase/GCP project, `metabolic-staging`, deployed from the `staging` branch by `.github/workflows/deploy-staging.yml`. It does not use production Firebase users or the production database. The client is Firebase Hosting, the same shape as production. See [`docs/staging-environment.md`](docs/staging-environment.md). Creating the project, Cloud SQL, and secrets is manual and waits for Derek's approval. Do not run `scripts/gcp-setup-staging.sh` until then.

### Copy local database to Cloud SQL

Requires local Docker Postgres running and `cloud-sql-proxy` installed.

```bash
export METABOLIC_DB_PASSWORD='your-cloud-sql-password'
./scripts/copy-local-db-to-cloud.sh
```

This replaces production app data with your local database (users, foods, programs, meals, etc.) while keeping Prisma migrations intact.

No deployment is performed automatically by CI. The server listens on `PORT` and includes a Dockerfile for Cloud Run.

## iOS App (Capacitor)

The web app can be wrapped as a native iOS app using [Capacitor](https://capacitorjs.com/). See [`client/IOS.md`](client/IOS.md) for full documentation.

### Quick Start (Mac required)

```bash
cd client
./scripts/ios-setup.sh   # Installs deps, builds, adds iOS platform
npx cap open ios         # Opens Xcode
```

### App Store Details

| Field      | Value                     |
| ---------- | ------------------------- |
| App Name   | Master Metabolic          |
| Bundle ID  | `com.mastermetabolic.app` |
| Apple ID   | `6810053439`              |
| Team       | Cliffs Mama, LLC (`8FG8V9P49A`) |

### TestFlight from GitHub Actions

Actions → **iOS TestFlight** → **Run workflow**, or Deploy dispatches it after a release-please release commit deploys. It does not run on other pushes or on pull requests, it does not create secrets, and it does not submit for App Review. Android Play follows the same rule and uploads only to the internal track.

Derek adds these repository secrets separately (Team `8FG8V9P49A`, Cliffs Mama, LLC):

| Secret | Value |
| --- | --- |
| `ASC_KEY_ID` | App Store Connect API Key ID, 10 characters. The key that signed 1.0 (9) is `2H9BZ26296`. |
| `ASC_ISSUER_ID` | Issuer UUID. That key's issuer is `ae4ecfe6-d76e-46b7-b521-bcce51cf8191`. |
| `ASC_KEY_P8_BASE64` | Base64 of the AuthKey `.p8` file, not the raw key pasted into YAML. On a Mac: `base64 -i AuthKey_2H9BZ26296.p8 \| pbcopy` |
| `GOOGLE_SERVICE_INFO_PLIST_BASE64` | Base64 of the Mac file `client/ios/App/App/GoogleService-Info.plist`, not the raw XML. `base64 -i client/ios/App/App/GoogleService-Info.plist \| pbcopy` |

Leave the build-number input empty to use one higher than the latest App Store Connect build, and never at or below 19. Leave the marketing version empty to use one patch above the latest approved App Store version (the store train is `1.0.x`, not the web release-please version). The web bundle reuses the existing production `VITE_*` deploy secrets.

A run is about **20 minutes** on the `xcode-27` runner (about 15 with warm caches, about 25 cold), plus any queue for that public-preview image. Xcode is pinned to **27.0 (27A266a)**, the toolchain that archived 1.0 (9). See `client/IOS.md`.

### TestFlight Upload (Mac)

1. In Xcode: **Product → Archive**
2. **Distribute App → App Store Connect → Upload**
3. In App Store Connect: add build to Internal Testing group

The iOS app bundles the web build and uses native Google and Sign in with Apple. See `client/IOS.md`.

## Android App (Capacitor)

The same web bundle runs in the Capacitor Android shell. Google and Apple sign-in use the Firebase JS session once `google-services.json` and the SHA fingerprints exist. Those values are not in git. See [`client/ANDROID.md`](client/ANDROID.md) for the list Derek or Meta must supply.
