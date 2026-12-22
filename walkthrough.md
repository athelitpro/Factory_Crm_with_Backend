# Security Summary

This audit reviewed the entire **AthleitPRO** Firebase backend (`backend/`) and both React client applications (`apps/factory`, `apps/customer`, `shared/`) to verify access controls, input safety, data consistency, and production readiness.

### Key Protections Verified & Strengthened
- **Zero Direct Client Writes & Role-Scoped Reads**: All browser clients are blocked from writing directly to Firestore (`allow write: if false`). Customers can read only their own sanitized order projections (`customerOrders/{orderId}`), and Firestore rules now also verify that the customer account's `portalEnabled` flag is still `true` so disabled buyers lose read access immediately.
- **Hardened Staff Account Lifecycle & Admin Safeguards**: Every staff and admin mutation checks that the caller's Firestore staff profile exists, is not marked `disabled`, and matches the role in their sign-in token. Updating a staff member's `disabled` status syncs directly to Firebase Authentication, revokes active refresh tokens, and prevents an admin from disabling or demoting themselves or the last enabled admin.
- **Trusted Media URLs & Safe Browser Rendering**: Server order functions validate that design image and attachment URLs strictly point to this project's Firebase Storage bucket under `orders/{orderId}/...`, rejecting unsafe schemes (`javascript:`, `data:`, `blob:`) and external domains. Both image previews and PDF links in the Factory CRM also pass through a client-side safe-URL check before rendering.
- **Abuse Prevention & Retry Safety**: Customer portal inquiries (`sendCustomerMessage`, max 5/minute per customer) and phone-claim requests (`claimCustomerAccess`, max 15/minute per user) are protected by server-side rate limits, while order, customer, staff, cutting table, and stage creation callables support transactional idempotency keys to stop duplicate records during network retries. Internal helper collections (`rateLimits`, `idempotencyKeys`, `mail`) are completely locked down from all client access.
- **Consistent Indian Standard Time (`Asia/Kolkata`) & Stage Migration Integrity**: Both server archive logic and frontend date helpers now compute calendar keys and dates in `Asia/Kolkata`, customer name/phone updates automatically sync to active orders, and deleting or resetting workflow stages releases occupied cutting tables and splits large migrations cleanly.
- **Optional App Check & Automated Hygiene**: Cloud Functions support optional Firebase App Check enforcement (`ENFORCE_APP_CHECK=true`), a daily scheduled job (`cleanupOrphanedStorageFiles` at `02:30` IST) cleans up unreferenced order uploads older than 24 hours, and `verify-integrity.js` + `export-backup.sh` support routine checks and disaster-recovery backups.

---

## PoC Verification

- **Offline Unit & Regression Suite (`npm --prefix backend run test:unit`)**: Ran and passed **11 / 11** automated tests verifying:
  - All 35 expected Cloud Functions exports and `GET`-only `healthCheck` (`405 Method Not Allowed` on `POST`).
  - Rejection of `javascript:`, `data:`, external host URLs, and cross-order Storage paths in both `validateSafeStorageUrl` and `safeMediaUrl`.
  - Exact `Asia/Kolkata` date/time boundary calculations and dispatch year/month grouping.
  - Replay-safe transactional `idempotencyKeys` and fixed-window rate-limit enforcement (`resource-exhausted` + reset after window expiration).
  - Active staff verification rejecting missing, disabled, and role-mismatched callers.
  - Safe release of occupied cutting tables and automatic multi-batch chunking above 420 writes during stage migration.
  - Orphaned Storage cleanup selection (24h grace window) and Firestore integrity drift detection (`analyzeIntegritySnapshot`).
  - Presence of `portalEnabled` enforcement, server-only collection locks, and strict MIME/size guards in `firestore.rules` and `storage.rules`.
- **Syntax & Production Frontend Builds**:
  - `npm --prefix backend run lint:functions` passed across all backend `.js` and `.mjs` files.
  - `npm run build` (`apps/factory` and `apps/customer`) compiled cleanly into production bundles.
  - `npm --prefix backend audit --omit=dev` and `npm --prefix backend/functions audit --omit=dev` reported 0 high/critical advisories (8 moderate transitive `uuid` advisories inside `firebase-admin@^13.2.0`).
- **Emulator Integration Suites (`test:rules`, `test:functions`, `smoke-test.js`)**:
  - Expanded to **28 automated emulator assertions** (covering disabled customers, disabled staff, last-admin protection, active-order sync, `unlinkCustomerLogin`, `resendStaffPasswordSetupEmail`, `sendCustomerMessage` rate limiting, cutting table release on stage removal, and `createOrder` idempotency replay).
  - *Environment Note*: Because Java Runtime (`java`) is not installed in this container, the Firebase Firestore and Storage Emulators could not be booted locally here; run `npm --prefix backend run test:all` and `node backend/scripts/smoke-test.js` in an environment with JRE/JDK 21+ before final production deploy.
