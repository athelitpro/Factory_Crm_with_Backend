# TEST_CHECKLIST.md — AthleitPRO End-to-End Verification Checklist

Use this checklist before every staging or production release to verify Firebase Rules, Cloud Functions, Storage media uploads, Factory CRM RBAC, and the Customer Portal OTP flow.

> **Prerequisite for Automated Emulator Tests**: Local Firebase Firestore and Storage Emulators require **Java Runtime (JRE/JDK 21+)** on `PATH`.

---

## 1. Automated Backend Suites (`backend/`)

```bash
cd backend
npm install
npm --prefix functions install

# 1. Functions syntax check across all backend JS/MJS files
npm run lint:functions

# 2. Offline unit & regression suite (runs without Java)
npm run test:unit

# 3. Security rules tests (Auth + Firestore + Storage — requires JRE 21+)
npm run test:rules

# 4. Cloud Functions v2 integration tests (requires JRE 21+)
npm run test:functions

# 5. Run full emulator test suite (rules + functions)
npm run test:all

# 6. Automated end-to-end emulator smoke test & integrity verification
# (with emulators running or inside firebase emulators:exec)
node scripts/smoke-test.js
npm run verify:integrity
```

Verified automated assertions cover:
- Unauthenticated reads/writes denied across all Firestore collections and Storage paths.
- Direct client Firestore writes (`setDoc`, `updateDoc`, `deleteDoc`) denied for all roles (`admin`, `staff`, `customer`), and server-only collections (`rateLimits`, `idempotencyKeys`, `mail`) completely inaccessible to all clients.
- `staff` blocked from reading `customers`, `staff`, `auditLogs`, `customerMessages`, `customerOrders`, and `factorySettings/counters`.
- `customer` allowed to read **only** own `customerOrders/{id}` (when `portalEnabled == true`) and `workflowStages`, and denied access to disabled accounts, other customers' orders, and factory collections.
- Storage rules enforce `image/png | image/jpeg | image/webp` (`<= 5 MiB`) and `application/pdf` (`<= 10 MiB`) for factory users only, while `createOrder`/`updateOrder`/`markOrderDispatched` reject `javascript:`, `data:`, `blob:`, or external URLs.
- Disabled staff block, last-admin/self protection, `resendStaffPasswordSetupEmail`, `updateCustomer` active order sync, `unlinkCustomerLogin`, `sendCustomerMessage` rate limiting (`5/60s`), and `idempotencyKey` replay protection.
- One-order-per-cutting-table lock, Maintenance/inactive guard, cutting table release & batch chunking (`> 420` writes) on workflow stage delete/reset, dispatch precondition (final stage only), IST archival keys (`dispatchYear`, `dispatchMonth`, `dispatchDateKey`), and orphan Storage cleanup selectors.

---

## 2. Local Emulator Full-Stack E2E Smoke Test

### Step A — Start Emulators & Seed Demo Data
1. Terminal 1 (`backend/`):
   ```bash
   cd backend
   firebase emulators:start --project demo-athelitpro
   ```
2. Terminal 2 (`backend/`):
   ```bash
   cd backend
   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
     node scripts/bootstrap.js --demo
   ```
3. Configure `.env.local` inside both `apps/factory/` and `apps/customer/` with `VITE_USE_EMULATORS=true` and `VITE_FIREBASE_PROJECT_ID=demo-athelitpro` (plus any non-empty placeholder API key for the Auth Emulator).
4. Start both frontends (`npm run dev:factory`, `npm run dev:customer`).

### Step B — Factory CRM (`apps/factory`)
- [ ] **Admin Sign-In**: Email/password login under `Admin Login` succeeds; page reload preserves session when `Remember me` is checked.
- [ ] **Role Tab Enforcement**: Attempting to sign in with a Staff email under the `Admin Login` tab shows a clear role-mismatch message and signs the user out cleanly.
- [ ] **Password Reset**: Submitting an email in `Forgot Password` sends a reset request without throwing unhandled errors.
- [ ] **New Order + Storage Upload**:
  - Numbers preview automatically via `previewNextNumbers` without burning counters until submit.
  - Upload a PNG/JPEG design image and a PDF spec sheet (verify oversized/unsupported files are blocked client-side and in Storage rules).
  - Create order for both an existing party and a new `+91` customer (`createOrder`).
- [ ] **Cutting Floor Invariants**:
  - Assign a queued Cutting order to an `Available` table (`assignCuttingTable`).
  - Verify busy tables cannot be assigned to another order, and Maintenance/deactivation fails while an order is assigned.
  - Execute Start (`startCutting`) -> Pause (`pauseCutting`) -> Resume (`resumeCutting`) -> Complete (`completeCutting`); verify table returns to `Available` and order advances to next stage.
- [ ] **Staff RBAC Scoping**:
  - Sign in as a `staff` user (`role == 'staff'`).
  - Verify sidebar hides `Customers`, `Staff`, `Customer Messages`, `Audit Trail`, and `Settings` admin tabs.
  - Verify Staff cannot change `assignedStaffId`, `dueDate`, or `title` on an order, while stage moves, notes, size grid, and `attentionFlag` succeed.
- [ ] **Order History & Audit Trail Pagination**:
  - Advance an order to the final stage and click `Mark Dispatched`; confirm it disappears from active Orders and appears under **Order History** for the IST year/month/day.
  - Verify **Audit Trail** loads initial page (`<= 200`) and appends older entries on `"Load more"`.
- [ ] **Customer Inquiries Inbox**:
  - Open **Customer Messages**, confirm newly submitted customer messages appear live with `"new"` badge, click `"Mark Reviewed"`, and confirm Audit Trail records `customer_message_reviewed`.

### Step C — Customer Portal (`apps/customer`)
- [ ] **Phone OTP Sign-In**: Enter `+91` registered mobile number, receive emulator SMS verification code (visible in Auth Emulator logs / UI `http://127.0.0.1:4000`), verify OTP, and confirm `claimCustomerAccess` grants access.
- [ ] **Access Rejection Checks**:
  - Unregistered phone number receives `"This mobile number is not registered for customer portal access."` and stays signed out.
  - Customer with `portalEnabled: false` receives `"Customer portal access is currently disabled for your account."` and stays signed out.
- [ ] **Real-Time Portal Sync**:
  - Move an order's stage in Factory CRM and confirm the Customer Portal live timeline card and progress bar update immediately without refreshing.
  - Dispatch the order in Factory CRM and confirm the Customer Portal switches to the `"ORDER DISPATCHED"` state with all stages marked `"Done"` and dispatch date shown.
- [ ] **Customer Inquiry Submission**:
  - Click `"Message us"`, send an inquiry (`sendCustomerMessage`), confirm confirmation banner (no demo text), and verify it appears immediately in the Factory Admin Customer Messages view.

---

## 3. Clean Code & Build Checks

- [ ] `grep -rnIE 'localStorage|athelitpro_crm_state|DEMO_STAFF|mockCustomer|readAsDataURL' apps/ shared/` returns zero matches.
- [ ] `npm run build` succeeds for both `apps/factory` and `apps/customer`.
