# DEPLOY.md — AthleitPRO Production Deployment Guide

This project deploys as a **single-tenant Firebase setup** (one dedicated Firebase project per factory installation, Blaze plan required for Cloud Functions v2 and Cloud Storage in `asia-south1`).

---

## 1. Create & Configure the Client Firebase Project

1. Create a new Firebase project in the Firebase Console and upgrade billing to the **Blaze (Pay-as-you-go)** plan.
2. Enable **Authentication** sign-in providers:
   - **Email/Password** (Factory Admin & Staff logins)
   - **Phone** (Customer Portal OTP login; verify SMS quota & reCAPTCHA domains)
3. Provision **Cloud Firestore** in region **`asia-south1`** (Mumbai) in Production mode.
4. Provision **Cloud Storage** default bucket in **`asia-south1`**.
5. Register **two Web Apps** inside Project Settings (or share one Web App config if hosted cleanly across subdomains):
   - Factory CRM Web App -> copy `VITE_FIREBASE_*` keys for `apps/factory/.env.production`
   - Customer Portal Web App -> copy `VITE_FIREBASE_*` keys for `apps/customer/.env.production`
6. Add production domains (e.g., `crm.clientdomain.com`, `track.clientdomain.com`) to **Authentication -> Settings -> Authorized domains**.

---

## 2. Configure Project Alias & Dependencies (`backend/`)

Never commit real project IDs into `.firebaserc`. Select the client project locally or pass `--project <client-project-id>`:

```bash
cd backend
firebase login
firebase use <client-project-id>

npm install
npm --prefix functions install
```

### Functions Environment Variables (`backend/functions/.env`)

Copy `backend/functions/.env.example` to `backend/functions/.env` before deploying functions (never commit `.env`):

- `ENFORCE_APP_CHECK=true` (recommended once App Check reCAPTCHA v3 providers are registered in Firebase Console and `VITE_FIREBASE_APPCHECK_SITE_KEY` is configured in both frontend `.env.production` files).
- `MAIL_COLLECTION=mail` — optional, requires the official Firebase **Trigger Email from Firestore** extension targeting `mail` to automatically deliver staff password setup emails (`createStaffAccount`, `resendStaffPasswordSetupEmail`).
- `ADMIN_ALERT_EMAIL=ops@clientfactory.com` — optional destination email for new `sendCustomerMessage` alerts when `MAIL_COLLECTION` is enabled.

*(Optional SMTP / Trigger Email setup)*: If you install the official Firebase **Trigger Email from Firestore** extension targeting collection `mail`, configure `MAIL_COLLECTION=mail` (and optionally `ADMIN_ALERT_EMAIL`) so staff onboarding and customer inquiry alerts send automatically.

---

## 3. Deploy Rules, Indexes & Cloud Functions

Deploy in order so security rules and composite indexes are active before traffic arrives:

```bash
cd backend

# 1. Firestore rules & composite indexes
firebase deploy --only firestore:rules,firestore:indexes --project <client-project-id>

# 2. Storage rules
firebase deploy --only storage --project <client-project-id>

# 3. Cloud Functions v2 (region asia-south1, includes cleanupOrphanedStorageFiles daily 02:30 IST scheduler)
firebase deploy --only functions --project <client-project-id>
```

Wait for all Firestore composite indexes (`firestore.indexes.json`) to finish building in the Firebase Console before heavy queries run.

---

## 4. Bootstrap Baseline Data & First Admin Account

Download a temporary Service Account JSON key from **Firebase Console -> Project Settings -> Service Accounts** (keep it outside the repository and delete it after bootstrapping):

```bash
cd backend
GOOGLE_APPLICATION_CREDENTIALS=/secure/path/service-account.json \
  node scripts/bootstrap.js \
  --project <client-project-id> \
  --email owner@clientfactory.com \
  --password "<strong-initial-admin-password>" \
  --name "Factory Operations Admin" \
  --start-order-num 2400 \
  --start-bill-num 1080
```

What `bootstrap.js` creates (idempotently, without overwriting existing customizations):
- `workflowStages` (9 default stages `orderIndex: 0..8`)
- `factorySettings/default` (`garmentSizes` and factory defaults)
- `factorySettings/counters` (`lastOrderNumber`, `lastBillNumber`)
- `cuttingTables` (`tbl-01` .. `tbl-06`, all `Available`)
- First Firebase Auth Admin account + custom claims `{ role: 'admin', staffId }` + `staff/{staffId}` record (`disabled: false`)

*(Do NOT pass `--demo` in production; `bootstrap.js` enforces that `--demo` aborts unless `FIRESTORE_EMULATOR_HOST` is set.)*

---

## 5. Build & Deploy Both Frontend Apps

Configure environment variables (see root `.env.example`, `apps/factory/.env.example`, and `apps/customer/.env.example`) with `VITE_USE_EMULATORS=false`, the client's `VITE_FIREBASE_*` values, and optionally `VITE_FIREBASE_APPCHECK_SITE_KEY` (reCAPTCHA v3 site key if App Check is enabled).

From the repository root:

```bash
npm install
npm run build
```

Deploy the compiled static assets to Firebase Hosting targets, Vercel, Cloudflare Pages, or Nginx:
- **Factory CRM**: `apps/factory/dist/` -> `https://crm.<client-domain>`
- **Customer Portal**: `apps/customer/dist/` -> `https://track.<client-domain>`

Configure SPA fallback routing (`/* -> /index.html` HTTP 200) on both hosting targets.

---

## 6. Post-Deploy Verification & Automated Backups

1. Run the data integrity audit script against production with temporary Service Account credentials:
   ```bash
   cd backend
   GOOGLE_APPLICATION_CREDENTIALS=/secure/path/service-account.json \
     npm run verify:integrity
   ```
2. Configure automated daily Firestore + Storage backups using a dedicated `asia-south1` GCS bucket (`gs://<client-backup-bucket>`) via Google Cloud Scheduler (`gcloud firestore export`) or `backend/scripts/export-backup.sh`:
   ```bash
   ./backend/scripts/export-backup.sh \
     --project <client-project-id> \
     --bucket gs://<client-backup-bucket> \
     --storage-bucket gs://<client-project-id>.firebasestorage.app
   ```
3. Verify the scheduled function `cleanupOrphanedStorageFiles` appears in **Google Cloud Console -> Cloud Scheduler** targeting `Asia/Kolkata` (`02:30` daily).
