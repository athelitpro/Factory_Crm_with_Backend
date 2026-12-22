# HANDOVER.md — AthleitPRO Client & Operator Handover Guide

This guide covers day-to-day operations, staff/customer onboarding, security boundaries, and troubleshooting for teams running the AthleitPRO platform.

---

## 1. Applications Overview

| App | Audience | URL Role | Auth Method |
|---|---|---|---|
| **Factory CRM** (`apps/factory`) | Factory Admin & Production Staff | Order creation, cutting tables, production stages, staff/customers, audit trail | Firebase Email & Password (`admin` or `staff` claim required) |
| **Customer Portal** (`apps/customer`) | B2B Customers & Buyers | Live stage tracking & coordinator inquiries | Firebase Phone OTP (`+91` 10-digit registered mobile) |

---

## 2. Admin Quick-Start Operations

### Adding Staff Accounts (`Staff` page)
1. Sign in with an **Admin** account.
2. Navigate to **Staff** -> **Add Staff**.
3. Choose Access Role:
   - **Admin**: Full access (create/delete orders, manage customers, staff, workflow stages, cutting tables, audit logs, customer messages, and factory settings).
   - **Staff**: Floor operations (view active/archived orders, update stages, manage cutting tables, edit notes/sizes/attention flags, upload order media, mark dispatched). Blocked from reading/editing Customers PII, Staff directory, Audit Trail, Customer Messages inbox, and Admin Settings.
4. Enter email, department, and shift. The backend provisions their Firebase Auth account and assigns custom claims automatically. If SMTP / Trigger Email (`MAIL_COLLECTION`) is not enabled, instruct the staff member to click **Forgot Password** on the login page to set their initial password, or trigger `resendStaffPasswordSetupEmail` if `MAIL_COLLECTION` is enabled.
5. **Disabling Staff Without Deleting History**: Update a staff member with `disabled: true` (via `updateStaffAccount`) to immediately block their Auth sign-in, revoke active sessions, and reject mutations while preserving past order and audit history. The system blocks disabling or demoting yourself or the last remaining Admin.

### Onboarding Customers for Live Tracking (`Customers` page)
1. Customers can be added on the **Customers** page or inline during **New Order** creation (`New Party`).
2. Ensure the **10-digit Indian mobile number** is accurate and unique, and **Customer Portal Access** is enabled (`portalEnabled = true`).
3. Share the Customer Portal URL with the buyer. They sign in by entering their registered 10-digit phone number and verifying the 6-digit SMS OTP.
4. To revoke a buyer's access immediately, edit the customer record and toggle **Portal Access** off. Their active session claims and refresh tokens are revoked server-side, and Firestore rules immediately deny `customerOrders` reads.
5. If a buyer switches SIM/devices and receives a UID-conflict error when signing in, an Admin can clear the previous session binding with `unlinkCustomerLogin` (or update the phone number on their profile).

### Handling Customer Inquiries (`Customer Messages` page)
- Inquiries sent from the Customer Portal **"Message us"** dialog appear in real time in the Admin **Customer Messages** inbox (rate-limited to 5 inquiries per minute per customer account).
- Once resolved with the client, click **Mark Reviewed** to record reviewer identity and timestamp in the Audit Trail.

---

## 3. Data Isolation & Security Guarantees

1. **Zero Direct Database Writes**: Both apps read via Firebase client SDK listeners (`onSnapshot`), while **every** mutation calls a validated Cloud Function (`asia-south1`). Direct Firestore writes from browser devtools are blocked by `firestore.rules`.
2. **Sanitized Customer Projections (`customerOrders`)**: Customers never receive `billNo`, internal factory notes, designer/staff assignments, or uploaded internal spec sheets/images. Only order ID, title, product summary, quantity breakdown, due date, stage history, customer note, and dispatch status are exposed.
3. **Storage Safety**: Order artwork images (`PNG`/`JPEG`/`WebP` up to 5 MiB) and PDF spec sheets (`application/pdf` up to 10 MiB) live in private Cloud Storage restricted strictly to authenticated Admin/Staff accounts. Server functions enforce trusted Firebase Storage download URLs on all order writes.
4. **Immutable Audit Trail & IST Order History**: Every mutation stamps an immutable entry in `auditLogs` (paginated in batches of 200). Dispatched orders are archived under `Asia/Kolkata` calendar keys (`dispatchYear`, `dispatchMonth`, `dispatchDateKey`) while keeping the customer's portal status updated to `Dispatched`.

---

## 4. Common Troubleshooting

| Symptom | Cause | Resolution |
|---|---|---|
| *"Your account has STAFF permissions. Switch to the Staff Login tab"* | Selected the wrong tab on the CRM Login screen | Switch between `Admin Login` and `Staff Login` to match the user's `authRole`. |
| *"This mobile number is not registered for customer portal access"* | Buyer entered an unregistered number or mistyped digits | Verify the 10-digit phone saved on their **Customers** record matches their SIM number. |
| *"This customer phone number is already linked to another login"* | Buyer switched phone/Auth UID after prior portal claim | Run `unlinkCustomerLogin` for that customer so they can re-claim access on their current login. |
| Customer OTP screen fails on live domain | Hosting domain missing from Firebase Auth allowlist | Add the Customer Portal domain in **Firebase Console -> Authentication -> Settings -> Authorized domains**. |
| Staff role change didn't apply immediately | Cached browser JWT token | User should sign out and sign back in; token revocation forces re-auth on next refresh. |
| Customer cannot see a newly dispatched order | Stale or missing projection (rare manual DB edit) | Admin can run `rebuildCustomerProjections` via Admin tools / CLI to re-sync `customerOrders`. |

---

## 5. Backup & Maintenance

- **Firestore & Storage Backups**: Run `./backend/scripts/export-backup.sh` for manual or cron-driven `gcloud firestore export` + GCS Storage sync in `asia-south1`, and enable scheduled daily Firestore exports in Google Cloud Console.
- **Automated Orphaned File Cleanup**: Scheduled function `cleanupOrphanedStorageFiles` runs daily at `02:30` `Asia/Kolkata` to remove Storage objects under `orders/` older than 24 hours that are unreferenced by any active or archived order.
- **Integrity Verification**: Run `npm --prefix backend run verify:integrity` periodically to verify sequential counters, `customerOrders` projection parity, cutting table locks, and valid stage references.
- **No Demo Reset in Production**: Demo seeding (`scripts/bootstrap.js --demo`) is hard-blocked unless running against local `FIRESTORE_EMULATOR_HOST`, ensuring production data cannot be accidentally wiped.
