# AthleitPRO Firebase Backend

Single-tenant, environment-driven Firebase backend (`Auth`, `Cloud Firestore`, `Cloud Storage`, `Cloud Functions v2` in **`asia-south1`**) shared by both frontend SPAs (`apps/factory` and `apps/customer`). See `ARCHITECTURE.md`, `docs/API.md`, `docs/DEPLOY.md`, `docs/HANDOVER.md`, `docs/TEST_CHECKLIST.md`, and `docs/AUDIT_REPORT.md` for full specifications.

---

## Prerequisites

1. **Node.js `>= 20`** (`node -v`) and **npm**.
2. **Firebase CLI** (`firebase --version`, or `npx firebase-tools`).
3. **Java Runtime (JRE/JDK 21+)** — required locally by the Firebase Firestore and Storage Emulators.

---

## Installation

Run all commands from the `backend/` directory:

```bash
cd backend
npm install
npm --prefix functions install
```

*(Note: Never commit real project IDs to `.firebaserc`. Replace the placeholder `your-athelitpro-dev-project-id` / `your-athelitpro-prod-project-id` aliases locally or pass `--project <your-project-id>` when deploying. Copy `functions/.env.example` to `functions/.env` if enabling App Check or Trigger Email alerts.)*

---

## Running the Local Firebase Emulator Suite

Start Auth (`9099`), Functions (`5001`), Firestore (`8080`), Storage (`9199`), and Emulator UI (`4000`) with automatic local persistence under `./emulator-data`:

```bash
cd backend
npm run emulators:start
```

To snapshot running emulator state manually:

```bash
cd backend
npm run emulators:export
```

---

## Verification, Tests & Operations Scripts

```bash
cd backend

# Syntax check across functions, scripts, and tests (no Java required)
npm run lint:functions

# Offline unit & regression test suite (no Java required)
npm run test:unit

# Security rules tests against Auth, Firestore, and Storage emulators (requires JRE 21+)
npm run test:rules

# Cloud Functions v2 integration tests against full emulators (requires JRE 21+)
npm run test:functions

# Full emulator test suite (rules + functions; requires JRE 21+)
npm run test:all

# Full-stack callable smoke test (runs with Firebase emulators active)
node scripts/smoke-test.js

# Read-only Firestore integrity check (counters, customerOrders projections, cutting table locks, stage refs)
npm run verify:integrity

# Export Firestore + Storage backup (supports --emulator or cloud --project/--bucket flags)
./scripts/export-backup.sh --emulator
```

---

## Bootstrapping a Project (`scripts/bootstrap.js`)

`scripts/bootstrap.js` is idempotent — safe to run multiple times without overwriting existing settings, counters, or customized workflow stages.

### 1. Real Firebase Project (Clean Production / Staging Seed)

Seeds **only** the 9 `workflowStages`, `factorySettings/default` (including `garmentSizes`), `factorySettings/counters`, 6 `Available` `cuttingTables`, and your first Admin Auth + `staff` record (no demo orders or demo customers):

```bash
cd backend
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
  node scripts/bootstrap.js \
  --project <client-firebase-project-id> \
  --email owner@clientfactory.com \
  --password "<strong-initial-password>" \
  --name "Factory Admin" \
  --start-order-num 2400 \
  --start-bill-num 1080
```

### 2. Local Emulator Seed (with optional `--demo` data)

With emulators running in another terminal:

```bash
cd backend
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  node scripts/bootstrap.js --demo
```

`--demo` **refuses to execute** if `FIRESTORE_EMULATOR_HOST` is not set, preventing accidental demo data pollution in staging or production.
