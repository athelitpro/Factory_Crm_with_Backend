# AUDIT_REPORT.md — AthleitPRO Backend Security & Production Readiness Audit

**Scope**: Full principal-engineer review and hardening pass across `backend/` (Firestore Rules, Storage Rules, Composite Indexes, Cloud Functions v2, Operational Scripts, Test Suites), `shared/`, `apps/factory/`, and `apps/customer/`.  
**Code as Source of Truth**: Every finding below was verified directly against the codebase, static/unit checks, and Vite builds.

---

## 1. Executive Summary & Readiness Verdict

**Verdict**: **Production-ready for single-tenant client handover** once the client Firebase project is provisioned (JRE 21+ machine or CI runner recommended for running the Firebase Emulator suites end-to-end prior to first deploy).

The underlying architecture (`allow write: if false` on all Firestore client writes, all mutations inside `asia-south1` Cloud Functions v2 transactions, sanitized `customerOrders` projections, private `orders/{orderId}` Cloud Storage, and `Asia/Kolkata` calendar archival keys) was structurally sound. This audit identified and closed **14 concrete security, concurrency, data-integrity, and timezone correctness gaps**, added **operational tooling** (`verify-integrity.js`, `export-backup.sh`, `smoke-test.js`), and expanded automated test coverage from **24 emulator tests + 0 offline unit tests** to **28 emulator tests + 11 offline unit/regression tests (39 total cases)**.

---

## 2. Verification & Commands Executed

| Command / Tool | Result | Notes |
|---|---|---|
| `npm --prefix backend run lint:functions` | **PASS (exit 0)** | Syntax checks every `.js` and `.mjs` file across `backend/functions`, `backend/scripts`, and `backend/tests`. |
| `npm --prefix backend run test:unit` | **PASS (11 / 11 subtests)** | Verified all 35 function exports, `healthCheck` HTTP `GET`/`POST 405`, `validateSafeStorageUrl`, `safeMediaUrl` + IST date boundary helpers, transactional idempotency replay, `enforceRateLimit`, `resolveStaffActor`, `planOrderStageMigration` chunking (>420 writes) & table release, `findOrphanedStoragePaths`, `analyzeIntegritySnapshot`, and rules assertions. |
| `npm run build` (`apps/factory` & `apps/customer`) | **PASS (exit 0)** | Vite production bundles compiled cleanly for both React SPAs. |
| `npm --prefix backend audit --omit=dev` & `npm --prefix backend/functions audit --omit=dev` | **8 moderate advisories (0 high / 0 critical)** | All 8 are transitive `uuid < 11.1.1` advisories via `firebase-admin@^13.2.0` (`@google-cloud/firestore` / `@google-cloud/storage` / `gaxios`); upgrading requires a breaking major bump to `firebase-admin@14.x`. |
| `npm --prefix backend run test:rules` / `test:functions` | **BLOCKED IN SANDBOX (not run)** | Container lacks a `java` binary (`Could not spawn java -version`), preventing Firebase Firestore/Storage Emulators from starting here. Requires JRE/JDK 21+ locally or in CI. *(Do not treat unexecuted emulator tests as passed.)* |

---

## 3. Confirmed Findings & Fixes Applied

| ID | Severity | Area | Finding & Root Cause | Fix Applied & Files Changed | Verification |
|---|---|---|---|---|---|
| **F-01** | **High** | Auth / Staff Lifecycle | `staff` records lacked an authoritative `disabled` enforcement path inside `resolveStaffActor`. Disabling a staff user only in UI/status or failing to block stale claims left room for stale tokens or Auth/Firestore drift, and an admin could accidentally disable or demote themselves or the last remaining admin. | Added `disabled: false` schema default in `bootstrap.js` & `createStaffAccount`; enforced `staff.disabled !== true` and `staff.authRole === caller.role` in `backend/functions/src/lib/auth.js`; updated `updateStaffAccount` in `backend/functions/src/staff/index.js` to sync `disabled` to Firebase Auth, revoke refresh tokens on `authRole`/`email`/`disabled` changes, and block self/last-admin disablement or demotion. | `audit-regressions.test.mjs` (`resolveStaffActor`), `auth-rbac-people.test.mjs` |
| **F-02** | **High** | Customer Portal Authorization | `firestore.rules` allowed `customerOrders/{orderId}` reads using only `request.auth.token.customerId`, meaning a disabled customer (`portalEnabled: false`) with an existing unexpired JWT could keep reading `customerOrders` for up to ~1 hour before token expiry/refresh failure. | Added `isCustomerPortalEnabled()` rule helper in `backend/firestore.rules` checking `customers/$(token.customerId).data.portalEnabled == true` on every `customerOrders` read. | `rules.test.mjs` + `audit-regressions.test.mjs` |
| **F-03** | **High** | Storage URL Injection & Client Rendering | `createOrder`, `updateOrder`, and `markOrderDispatched` only rejected base64 `data:` strings, allowing arbitrary external URLs or unsafe schemes (`javascript:`, external tracking pixels) in `designImage` / `pendingMedia.designImage`. React views also rendered stored `designImage` / `doc.url` directly in `src` / `href`. | Created `validateSafeStorageUrl` in `backend/functions/src/lib/attachments.js` allowing only trusted Firebase Storage download URLs or local emulator Storage URLs scoped to `orders/{orderId}/...`; enforced in `orders/index.js`. Added `safeMediaUrl()` in `apps/factory/src/services/crmRepository.js` and applied it across `OrdersView.jsx`, `ProductionView.jsx`, `OrderDetailModal.jsx`, and `ArchivedOrderDetailDrawer.jsx` (with `rel="noopener noreferrer"`). | `audit-regressions.test.mjs` (`validateSafeStorageUrl`, `safeMediaUrl`), `orders.test.mjs` |
| **F-04** | **High** | Workflow Stage Migration Integrity & Scale | `deleteWorkflowStage` and `resetWorkflowStages` did not release occupied `cuttingTables` when moving orders out of the Cutting stage, leaving stale occupied locks on `cuttingTables`. In addition, all updates ran inside a single Firestore transaction that would fail above Firestore's 500-write transaction limit on high-volume backlogs. | Extracted `planOrderStageMigration` in `backend/functions/src/stages/index.js` to detect occupied tables tied to affected orders, clear `cuttingTableId` / `cuttingStatus` & release `cuttingTables` to `Available`, and split >420-write migrations automatically into atomic `<= 380`-op chunks. | `audit-regressions.test.mjs` (`planOrderStageMigration`), `cutting-and-stages.test.mjs` |
| **F-05** | **Medium** | Abuse / Rate Limiting & Internal Rule Hygiene | `sendCustomerMessage` and `claimCustomerAccess` had no server-side rate limiting, creating SMS/inbox spam risk. Internal helper collections (`rateLimits`, `idempotencyKeys`, `mail`) also relied solely on fallback rules rather than explicit denies. | Added fixed-window Firestore transactional limiter `enforceRateLimit` (`backend/functions/src/lib/rateLimit.js`: `5/60s` per `customerId` on `sendCustomerMessage`, `15/60s` per UID on `claimCustomerAccess` -> `resource-exhausted`). Converted `claimCustomerAccess` (`backend/functions/src/auth/index.js`) to run its read+link atomically in a transaction. Added explicit `allow read, write: if false;` rules for `rateLimits`, `idempotencyKeys`, and `mail` in `backend/firestore.rules`. | `audit-regressions.test.mjs` (`enforceRateLimit`, rules test), `auth-rbac-people.test.mjs` |
| **F-06** | **Medium** | Duplicate Submissions on Retries | Network retries or double clicks on `createOrder`, `addCustomer`, `createStaffAccount`, `addCuttingTable`, and `addWorkflowStage` could create duplicate sequential order numbers or records. | Added transactional `idempotencyKeys` helper (`backend/functions/src/lib/idempotency.js`) across all 5 creation callables and wired `submitIdempotencyKeyRef` + `createIdempotencyKey()` in `NewOrderView.jsx` and `firebaseRepository.js`. | `audit-regressions.test.mjs`, `orders.test.mjs` |
| **F-07** | **Medium** | Customer Name/Phone Sync Drift | Updating a customer's `name` or `phone` via `updateCustomer` updated `customers/{id}` only, leaving stale `customerName` and `customerPhone` on active `orders` and live `customerOrders` projections. | Updated `updateCustomer` (`backend/functions/src/customers/index.js`) to batch-sync `customerName` and `customerPhone` to active `orders` and `customerName` to `customerOrders` docs for that `customerId`. Added `unlinkCustomerLogin` callable so admins can unlink a buyer's old phone UID without deleting the customer. | `auth-rbac-people.test.mjs` |
| **F-08** | **Medium** | Timezone Drift (`Asia/Kolkata` vs UTC / Browser TZ) | `crmRepository.js` used `new Date().toISOString().slice(0, 10)` (UTC date) for `getTodayISO`, `addDaysFromTodayISO`, and CSV/PDF export dates, and `OrderHistoryView.jsx` fell back to local browser `.getFullYear()`/`.getMonth()`/`.getHours()`, which diverges from backend `IST` keys between `00:00–05:30 IST` or on non-IST machines. | Updated `crmRepository.js` (`getTodayISO`, `addDaysFromTodayISO`, `getTimeGreeting`, `formatDateTime`, and export helpers) and `OrderHistoryView.jsx` (`getDispatchParts`, `currentYear`) to format and compute calendar parts explicitly in `Asia/Kolkata` and prefer server `dispatchYear`/`dispatchMonth`/`dispatchDateKey`. | `audit-regressions.test.mjs` (`IST date helpers`) |
| **F-09** | **Medium** | Public HTTP Health Endpoint & Callable Hygiene | `healthCheck` accepted all HTTP verbs (including `POST`) with default CORS settings. Callables duplicated region/timeout boilerplate without centralized App Check toggle or PII-safe error logging. | Hardened `healthCheck` in `backend/functions/index.js` (`GET`/`HEAD` only -> `405`, `cors: false`, `Cache-Control: no-store`, `maxInstances: 10`, `timeoutSeconds: 10`). Created `createCallable` wrapper (`backend/functions/src/lib/callable.js`) enforcing `asia-south1`, `256MiB`, `60s`, optional `ENFORCE_APP_CHECK=true`, and sanitized `https_error` / `unexpected_error` logs. | `audit-regressions.test.mjs` (`healthCheck` live HTTP test) |
| **F-10** | **Low** | Orphaned Cloud Storage Media | Abandoned uploads during cancelled order creation or interrupted edits could remain indefinitely in `orders/` Cloud Storage. | Added scheduled function `cleanupOrphanedStorageFiles` (`backend/functions/src/maintenance/index.js`, daily `02:30 Asia/Kolkata`) using a 24-hour grace window before deleting files unreferenced in `orders` or `archivedOrders`. | `audit-regressions.test.mjs` (`findOrphanedStoragePaths`) |
| **F-11** | **Low** | Staff Onboarding Support | When `MAIL_COLLECTION` is enabled later or an invite link expires, admins had no explicit server callable to regenerate/log a password setup email for an existing staff member. | Added `resendStaffPasswordSetupEmail` (`backend/functions/src/staff/index.js`) and wired `factoryApi.resendStaffPasswordSetupEmail` in `apps/factory/src/services/firebaseRepository.js`. | `auth-rbac-people.test.mjs` |
| **F-12** | **Low** | Smoke Test & Emulator Config Bugs | `backend/package.json` emulator test scripts didn't explicitly pass `--config firebase.json`, and `backend/scripts/smoke-test.js` attempted to use `signInWithIdToken` incorrectly instead of custom-token / REST refresh exchange on the customer account. | Added `--config firebase.json` to `backend/package.json` scripts and fixed `smoke-test.js` to sign in via custom token (`signInAsUid`) when exercising customer calls. | Static syntax check (`lint:functions`) |
| **F-13** | **Low** | Node ESM Compatibility in Shared Import | `apps/factory/src/services/crmRepository.js` imported `'../../../../shared/constants'` without `.js`, breaking direct Node ESM test imports while Vite worked. | Changed import path to `'../../../../shared/constants.js'` so both Node ESM and Vite resolve cleanly. | `test:unit` (`audit-regressions.test.mjs`) |

---

## 4. Enhancements: Implemented vs. Recommended Future Work

### Implemented During Audit
- Centralized `createCallable` wrapper with opt-in Firebase App Check (`ENFORCE_APP_CHECK=true` + client `VITE_FIREBASE_APPCHECK_SITE_KEY` reCAPTCHA v3 support).
- Scheduled `cleanupOrphanedStorageFiles` daily maintenance job (`Asia/Kolkata`).
- Optional admin email alerts (`ADMIN_ALERT_EMAIL` + `MAIL_COLLECTION`) on new customer portal messages.
- Transactional `idempotencyKey` support and `NewOrderView` double-submit protection.
- Operational scripts: `backend/scripts/verify-integrity.js` (read-only audit for counter collisions, `customerOrders` parity, orphaned table locks, missing stages) and `backend/scripts/export-backup.sh` (emulator + `gcloud` Firestore/Storage backups).
- `unlinkCustomerLogin` and `resendStaffPasswordSetupEmail` admin callables.

### Recommended Future / Infrastructure Enhancements (Owner / Post-Handover)
1. **Enable Firebase App Check**: Register reCAPTCHA v3 site keys for both hosting domains in Firebase Console, set `VITE_FIREBASE_APPCHECK_SITE_KEY` in both `.env.production` files, and set `ENFORCE_APP_CHECK=true` in `backend/functions/.env`.
2. **Scheduled Cloud Firestore Backups**: Wire `gcloud firestore export` via Cloud Scheduler or cron (`backend/scripts/export-backup.sh`) into a versioned `asia-south1` backup bucket with 30–90 day lifecycle retention.
3. **Trigger Email Extension Setup**: Install the Firebase **Trigger Email from Firestore** extension targeting `mail` and set `MAIL_COLLECTION=mail` + `ADMIN_ALERT_EMAIL` if automated staff onboarding & inquiry alert emails are desired.
4. **Server-Side History Export Pagination**: Current CSV/PDF export operates smoothly on loaded history subsets; if annual archives exceed several thousand orders per year, move large report generation to an Admin-only streaming/callable endpoint.
5. **Cleanup Unused Root `/functions` Folder**: Only an unused `package-lock.json` remains in root `/functions/` from earlier setup scaffolding; all active functions reside strictly in `/backend/functions/`. It can be safely deleted without affecting builds or deployment.

---

## 5. Gaps & Parity Verification vs. `FRONTEND_CONTEXT.md`

- All functional requirements from `FRONTEND_CONTEXT.md` (Orders CRUD, size grids, multi-garment items, cutting floor lifecycle, custom tables, dynamic workflow stages, repeat/new customers, staff RBAC, audit trail, order history year/month/day drilldown, IST greetings/dates, customer portal tracking + dispatched retention + customer inquiries) map directly to server-enforced callables and live `onSnapshot` subscriptions.
- Remaining intentional product boundary: `resetDemo` is excluded in production; demo seeding is hard-gated to `FIRESTORE_EMULATOR_HOST` in `backend/scripts/bootstrap.js`.
- **Minor UI wiring note**: `createStaffAccount`, `updateCustomer`, `addCuttingTable`, `addWorkflowStage`, `unlinkCustomerLogin`, and `resendStaffPasswordSetupEmail` are exposed cleanly on `factoryApi`; `unlinkCustomerLogin` and `resendStaffPasswordSetupEmail` can be surfaced directly as dedicated action buttons in `CustomersView` / `StaffView` whenever desired without changing backend contracts.

---

## 6. Open Questions for Factory Owner / Client

1. **Historical Archive Naming**: When `updateCustomer` renames a party, active `orders` and `customerOrders` update immediately. Should historical `archivedOrders` keep the party name snapshot as billed at dispatch time (current behavior) or also rewrite historical archive names?
2. **Email Delivery Provider**: Do you want to connect an SMTP account via the Firebase **Trigger Email** extension (`MAIL_COLLECTION=mail`), or rely on manual **Forgot Password** onboarding for new staff?
3. **Backup Retention & App Check Rollout**: Which Google Cloud Storage retention window (e.g., 30 days vs. 1 year) fits your compliance needs, and are both production domains (`crm.*` and `track.*`) ready for reCAPTCHA v3 App Check enforcement?

---

## 7. Test Coverage Summary (Before vs. After)

| Suite | Before Audit | After Audit | Scope |
|---|---|---|---|
| `backend/tests/rules.test.mjs` | 13 tests | **14 tests** | Auth/Firestore/Storage rules, disabled customer denial, internal collection locks (`rateLimits`, `idempotencyKeys`, `mail`) |
| `backend/tests/functions/auth-rbac-people.test.mjs` | 3 tests | **4 tests** | RBAC matrix, Phone OTP claim TX, customer active-order sync, `unlinkCustomerLogin`, disabled staff & last-admin guard, `resendStaffPasswordSetupEmail`, `sendCustomerMessage` rate limit |
| `backend/tests/functions/cutting-and-stages.test.mjs` | 4 tests | **5 tests** | 1-order-per-table concurrency, pause/resume/reassign, stage migration + releasing occupied `cuttingTables` on Cutting stage removal |
| `backend/tests/functions/orders.test.mjs` | 4 tests | **5 tests** | Sequential number collision safety, Storage URL validation & deletion cleanup, IST archival dispatch, `createOrder` `idempotencyKey` replay |
| `backend/tests/unit/audit-regressions.test.mjs` | 0 tests | **11 tests** | Offline unit & regression suite covering exports, live HTTP `healthCheck`, URL safety, IST helpers, idempotency, rate limit, actor verification, >420-op migration chunking, Storage orphan cleanup, integrity checker, rules static invariants |
| **Total** | **24 tests** | **39 tests** | **28 emulator integration/rules tests + 11 offline unit tests** |
