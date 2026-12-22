# API.md — AthleitPRO Cloud Functions v2 Reference

All functions are deployed in region **`asia-south1`** (`backend/functions/index.js`).  
Unless noted otherwise (`healthCheck`), every endpoint is a Firebase **HTTPS Callable** (`onCall`) using Firebase Auth JWT custom claims `{ role: 'admin' | 'staff' | 'customer', staffId?: string, customerId?: string }`.

All payloads reject unknown keys (`invalid-argument`) and validate field types, lengths, enums, and invariants atomically inside Firestore transactions.

---

## Standard Error Codes (`HttpsError`)

| Code | Meaning |
|---|---|
| `unauthenticated` | Caller is not signed in. |
| `permission-denied` | Caller's JWT `role` claim or resource ownership does not permit the action. |
| `invalid-argument` | Unknown keys, missing required fields, bad types/formats, invalid enums, or base64 data URLs. |
| `not-found` | Target document (`orderId`, `customerId`, `staffId`, `tableId`, `stageId`, `messageId`) does not exist. |
| `already-exists` | Duplicate order/bill number, customer mobile (`phoneNormalized`), staff email, table name, or stage name. |
| `failed-precondition` | State invariant violation (e.g., busy cutting table, table with active order set to Maintenance, order not at Cutting/Dispatch stage, portal access already linked to another UID, disabled staff account, last-admin protection). |
| `resource-exhausted` | Rate limit exceeded (e.g., `sendCustomerMessage` > 5 inquiries/60s, or `claimCustomerAccess` > 15 checks/60s). |
| `internal` | Unexpected server/Auth error (e.g., rolled-back user provisioning). |

---

## Health Check & Scheduled Maintenance

### `GET /healthCheck` (`onRequest`)
- **Auth**: Public (`GET` and `HEAD` only; all other HTTP methods return `405 Method Not Allowed`, `cors: false`, `Cache-Control: no-store`)
- **Response (`200 OK`)**: `{ ok: true, service: 'athelitpro-functions', region: 'asia-south1', timestamp: '<ISO>' }`

### `cleanupOrphanedStorageFiles` (`onSchedule`)
- **Schedule**: `every day 02:30` (`Asia/Kolkata`, `timeoutSeconds: 300`, `memory: '256MiB'`)
- **Behavior**: Scans objects under `orders/` in the configured Cloud Storage bucket and deletes files older than 24 hours that are no longer referenced in any `orders` or `archivedOrders` document (`images[]` / `documents[]`).

---

## 1. Auth & Customer Portal Claim (`src/auth/index.js`)

### `claimCustomerAccess`
- **Allowed Role**: Any signed-in Phone Auth user (`request.auth.token.phone_number` required).
- **Input**: `{}` *(empty object or omitted; unknown keys rejected)*.
- **Behavior**:
  - Enforces per-UID fixed-window rate limit (`15/60s` -> `resource-exhausted`).
  - Normalizes `token.phone_number` to last 10 digits (`phoneNormalized`).
  - Inside a single Firestore transaction, finds the unique `customers` document matching `phoneNormalized`, verifies `portalEnabled === true` and `authUid` is `null` or equals `caller.uid`, and links `customers/{customerId}.authUid = caller.uid`.
  - Sets custom claims `{ role: 'customer', customerId }`.
  - Frontend must call `user.getIdTokenResult(true)` immediately after calling so Firestore rules receive the updated claims.
- **Response**: `{ customerId, customerName, contactPerson, phone }`
- **Errors**: `failed-precondition` (missing phone verification or duplicate phone match), `not-found` (unregistered phone), `permission-denied` (`portalEnabled !== true` or bound to different UID), `resource-exhausted` (rate limit).

---

## 2. Orders & Projections (`src/orders/index.js`)

### `previewNextNumbers`
- **Allowed Role**: `admin`
- **Input**: `{}`
- **Behavior**: Reads `factorySettings/counters` (`lastOrderNumber`, `lastBillNumber`) and finds the next unused `ORD-xxxx` / `AP-xxxx` across `orders` and `archivedOrders` without incrementing counters.
- **Response**: `{ nextOrderNumber, nextBillNumber }`

### `createOrder`
- **Allowed Role**: `admin`
- **Input**:
  - `idempotencyKey?` (`string`, `1..128` chars `[A-Za-z0-9:._-]`, prevents duplicate creation on retry)
  - `orderNumber?` (`string`, uppercase `ORD-...`, optional; required if uploading attachments on creation)
  - `billNo?` (`string`, uppercase `AP-...`, optional)
  - `customerMode` (`'existing' | 'new'`, default `'existing'`)
  - `customerId?` (required when `customerMode == 'existing'`)
  - New-party fields (when `customerMode == 'new'`): `partyName` (req), `customerPhone` (req 10-digit), `contactPerson?`, `customerEmail?`, `customerCity?`, `customerSegment?` (enum `CUSTOMER_SEGMENTS`)
  - `productTypes` (`string[]`, non-empty subset of `['T-shirt', 'Tracks', 'Shorts', 'Jacket']`)
  - `title?`, `designer?`, `cuttingMaster?`, `orderPlacedBy?`
  - `partyBookingDate?` (`YYYY-MM-DD`), `factoryBookingDate?` (`YYYY-MM-DD`), `dueDate` (req `YYYY-MM-DD`)
  - `markUrgent?` (`boolean`)
  - `sizeGrid` (`{ half: Record<string, number>, full: Record<string, number> }`, total `> 0`) or `garmentItems?` (`[{ productType, sizeGrid, qty }]`), `items?` (`[{ sku, name, productType, category?, qty, sizeGrid?, sizes?, specs }]`)
  - `internalNotes?`, `customerNote?`, `assignedStaffId?`
  - `designImage?` (trusted Firebase Storage download URL or emulator Storage URL matching `orders/{orderId}/...`; `javascript:`, `data:`, `blob:`, or external URLs rejected), `designImageName?`, `designImageMeta?`, `images?` (Storage `OrderImage[]`), `documents?` (Storage `OrderDocument[]`)
- **Side Effects (Single Transaction)**:
  - Replays stored response if matching `idempotencyKey` already committed by this caller.
  - Allocates unique `ORD-xxxx` & `AP-xxxx` (checking `orders` + `archivedOrders`), updates `factorySettings/counters`.
  - Creates `customers/{customerId}` if `customerMode == 'new'` (enforcing unique `phoneNormalized`).
  - Recomputes `totalQty` and `priority` (`Urgent` / `High` / `Normal`), sets `stageId` to first workflow stage (`orderIndex: 0`), sets `cuttingStatus: 'Pending'` if first stage is Cutting.
  - Writes `orders/{orderId}`, `customerOrders/{orderId}` (`status: 'active'`), `auditLogs`, and `activityLogs`.
- **Response**: `{ orderId, billNo, customerId }`

### `updateOrder`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId, patch }`
  - `patch` keys allowed: `stageId`, `sizeGrid`, `garmentItems`, `items`, `customerNote`, `internalNotes`, `attentionFlag`, `attentionReason`, `assignedStaffId`, `designImage`, `designImageName`, `images`, `documents`, `dueDate`, `title`, `designer`, `cuttingMaster`, `orderPlacedBy`, `partyBookingDate`, `factoryBookingDate`, `markUrgent`.
- **RBAC Restriction**: `staff` callers receive `permission-denied` if attempting to modify `assignedStaffId`, `dueDate`, `title`, `designer`, `cuttingMaster`, `orderPlacedBy`, `partyBookingDate`, `factoryBookingDate`, or `markUrgent`.
- **Side Effects**:
  - Recomputes `totalQty` when `sizeGrid` changes.
  - Validates Storage media paths (`orders/{orderId}/...`); cleans up removed Storage objects best-effort post-TX.
  - Handles Cutting stage entry/exit invariants (releases assigned `cuttingTables` if leaving Cutting; initializes cutting queue if entering Cutting).
  - Syncs `customerOrders/{orderId}` and appends `auditLogs` + `activityLogs`.
- **Response**: `{ orderId, updatedAt }`

### `moveOrderStage`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId, targetStageId, customerNote? }`
- **Behavior**: Moves active order to `targetStageId`, appends `stageHistory` on the exited stage, applies Cutting stage entry/exit side effects (releasing assigned table if leaving Cutting), syncs `customerOrders/{orderId}`, writes `auditLogs` + `activityLogs`.
- **Response**: `{ orderId, stageId }`

### `deleteOrder`
- **Allowed Role**: `admin`
- **Input**: `{ orderId }`
- **Behavior**: Releases any assigned `cuttingTable`, deletes `orders/{orderId}` and `customerOrders/{orderId}` inside one transaction, logs pre-delete snapshot into `auditLogs` (`order_deleted`) + `activityLogs`, then deletes `orders/{orderId}/` files from Cloud Storage best-effort.
- **Response**: `{ deletedOrderId }`

### `markOrderDispatched`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId, pendingMedia?: { images?, documents?, designImage?, designImageName? } }`
- **Precondition**: Order must currently reside in the final `workflowStages` stage (`orderIndex` max), else `failed-precondition`.
- **Side Effects (Single Transaction)**:
  - Releases any assigned cutting table.
  - Stamps UTC `dispatchedAt` and **Asia/Kolkata (`IST`)** `dispatchYear`, `dispatchMonth` (`0..11`), and `dispatchDateKey` (`YYYY-MM-DD`).
  - Appends final stage to `stageHistory`, writes `archivedOrders/{orderId}`, deletes `orders/{orderId}`, updates `customerOrders/{orderId}` to `status: 'dispatched'` & `dispatchedAt`, writes `auditLogs` + `activityLogs`.
- **Response**: `{ orderId, dispatchedAt, dispatchDateKey }`

### `rebuildCustomerProjections`
- **Allowed Role**: `admin`
- **Input**: `{ orderId? }` *(omit to rebuild all `orders` + `archivedOrders`)*
- **Behavior**: Rewrites `customerOrders/{id}` strictly with the 17 allowed customer-safe projection fields and removes stale orphan projections. Writes `auditLogs` + `activityLogs`.
- **Response**: `{ rebuiltCount }`

---

## 3. Cutting Queue & Table Operations (`src/cutting/index.js`)

### `assignCuttingTable`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId, tableId }`
- **Invariants**: Order must be in Cutting with `!order.cuttingTableId`; target table must have `isActive === true`, `status === 'Available'`, and `!assignedOrderId`. Sets table `Occupied` and order `cuttingStatus: 'Pending'`.
- **Response**: `{ orderId, tableId }`

### `reassignCuttingTable`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId, newTableId }`
- **Invariants**: `newTableId != oldTableId`, target table active + `Available` + unassigned. Releases old table to `Available`, transfers `startedAt` and `Paused` status if previously paused.
- **Response**: `{ orderId, oldTableId, newTableId }`

### `startCutting`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId }`
- **Invariants**: Assigned table must match `orderId`; `cuttingStatus` must be `Pending` (or null). Stamps `cuttingStartedAt` and `table.startedAt`.
- **Response**: `{ orderId, cuttingStartedAt }`

### `pauseCutting`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId }`
- **Invariants**: `cuttingStatus === 'In Progress'`. Sets order `cuttingStatus: 'Paused'` and table `status: 'Paused'`.
- **Response**: `{ orderId, cuttingStatus: 'Paused' }`

### `resumeCutting`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId }`
- **Invariants**: `cuttingStatus === 'Paused'`. Sets order `cuttingStatus: 'In Progress'` and table `status: 'Occupied'`.
- **Response**: `{ orderId, cuttingStatus: 'In Progress' }`

### `completeCutting`
- **Allowed Roles**: `admin`, `staff`
- **Input**: `{ orderId }`
- **Invariants**: Order must be in Cutting with a subsequent stage (`stages[idx + 1]`). Marks `cuttingStatus: 'Completed'`, clears `cuttingTableId`, releases table to `Available`, advances order to `nextStageId`, updates `customerOrders/{orderId}`, writes `auditLogs` + `activityLogs`.
- **Response**: `{ orderId, nextStageId }`

---

## 4. Cutting Tables Administration (`src/cuttingTables/index.js`)

### `addCuttingTable`
- **Allowed Role**: `admin`
- **Input**: `{ name, idempotencyKey? }` (`name` max 60, unique case-insensitive)
- **Response**: `{ tableId, tableNumber }`

### `renameCuttingTable`
- **Allowed Role**: `admin`
- **Input**: `{ tableId, name }` (unique case-insensitive)
- **Response**: `{ tableId, name }`

### `toggleCuttingTableActive`
- **Allowed Role**: `admin`
- **Input**: `{ tableId, isActive? }`
- **Invariants**: Rejects `failed-precondition` if `table.assignedOrderId != null`.
- **Response**: `{ tableId, isActive }`

### `setCuttingTableStatus`
- **Allowed Role**: `admin`
- **Input**: `{ tableId, status: 'Available' | 'Maintenance' }`
- **Invariants**: Rejects `failed-precondition` if `table.assignedOrderId != null`.
- **Response**: `{ tableId, status }`

---

## 5. Workflow Stages Administration (`src/stages/index.js`)

### `addWorkflowStage`
- **Allowed Role**: `admin`
- **Input**: `{ name, description?, idempotencyKey? }` (unique case-insensitive `name`)
- **Response**: `{ stageId }`

### `renameWorkflowStage`
- **Allowed Role**: `admin`
- **Input**: `{ stageId, name, description? }`
- **Response**: `{ stageId }`

### `moveWorkflowStageOrder`
- **Allowed Role**: `admin`
- **Input**: `{ stageId, direction: 'up' | 'down' }`
- **Response**: `{ orderedStageIds }`

### `deleteWorkflowStage`
- **Allowed Role**: `admin`
- **Input**: `{ stageId }`
- **Invariants**: Minimum 2 workflow stages must remain (`failed-precondition`). Re-indexes `orderIndex` cleanly, releases any occupied `cuttingTables` if deleting the Cutting stage, and migrates active `orders` + `customerOrders` on the removed stage to the adjacent fallback stage (chunking batches automatically if order count exceeds 420 writes).
- **Response**: `{ fallbackStageId, migratedOrdersCount }`

### `resetWorkflowStages`
- **Allowed Role**: `admin`
- **Input**: `{}`
- **Behavior**: Restores the 9 canonical `DEFAULT_STAGES` (`orderIndex: 0..8`), deletes custom stages, releases occupied cutting tables if affected, and migrates any active orders on removed custom stages to `stg-order-placed` + syncs `customerOrders` (with automatic batch chunking).
- **Response**: `{ stagesCount: 9 }`

---

## 6. Customers & Messages (`src/customers/index.js`, `src/messages/index.js`)

### `addCustomer`
- **Allowed Role**: `admin`
- **Input**: `{ name, contactPerson, email?, phone, city?, segment?, portalEnabled?, idempotencyKey? }` (`phoneNormalized` enforced unique across `customers`)
- **Response**: `{ customerId }`

### `updateCustomer`
- **Allowed Role**: `admin`
- **Input**: `{ customerId, patch: { name?, contactPerson?, email?, phone?, city?, segment?, portalEnabled? } }`
- **Behavior**: Unlinks `authUid` & revokes tokens if `phone` changes; if `portalEnabled` is set to `false` and `authUid` exists, clears Auth custom claims (`{}`) and calls `auth.revokeRefreshTokens(authUid)`. Syncs `name` (`customerName`) and `phone` (`customerPhone`) changes across active `orders` and `customerOrders`.
- **Response**: `{ customerId }`

### `unlinkCustomerLogin`
- **Allowed Role**: `admin`
- **Input**: `{ customerId }`
- **Behavior**: Clears `customers/{customerId}.authUid`, clears custom claims (`{}`) and calls `auth.revokeRefreshTokens` on the previous `authUid` so a buyer can claim portal access from a new Phone Auth user, and logs `customer_login_unlinked` in `auditLogs` + `activityLogs`.
- **Response**: `{ customerId, unlinked }`

### `sendCustomerMessage`
- **Allowed Role**: `customer`
- **Input**: `{ orderId, message }` (`message` 1..2000 chars)
- **Invariants**: Enforces rate limit (`5` requests / `60s` per `customerId` -> `resource-exhausted`). Verifies `customers/{caller.customerId}.portalEnabled === true` and `customerOrders/{orderId}.customerId === caller.customerId`. Creates `customerMessages/{messageId}` (`status: 'new'`), and queues an admin alert email if `MAIL_COLLECTION` + `ADMIN_ALERT_EMAIL` are set.
- **Response**: `{ messageId }`

### `markMessageReviewed`
- **Allowed Role**: `admin`
- **Input**: `{ messageId }`
- **Behavior**: Marks `customerMessages/{messageId}` as `status: 'reviewed'` with `reviewedByStaffId` & `reviewedAt`, and logs to `auditLogs` + `activityLogs`.
- **Response**: `{ messageId, status: 'reviewed' }`

---

## 7. Staff Accounts (`src/staff/index.js`)

### `createStaffAccount`
- **Allowed Role**: `admin`
- **Input**: `{ name, email, password?, authRole: 'admin' | 'staff', role, department, shift, idempotencyKey? }`
- **Behavior**: Checks optional `idempotencyKey`, creates Firebase Auth user (rolls back Auth user on DB failure), assigns claims `{ role: authRole, staffId }`, writes `staff/{staffId}` (`disabled: false`) + `auditLogs` + `activityLogs`, and generates/sends password reset link if `MAIL_COLLECTION` is configured.
- **Response**: `{ staffId, uid, passwordSetupEmailSent }`

### `updateStaffAccount`
- **Allowed Role**: `admin`
- **Input**: `{ staffId, patch: { name?, email?, authRole?, role?, department?, shift?, status?, disabled? } }`
- **Behavior**: Enforces self-demotion/self-disablement protection and ensures at least one enabled Admin account always remains (`failed-precondition`). Syncs `displayName`, `email`, and `disabled` to Firebase Auth; updates custom claims when `authRole` changes, and calls `auth.revokeRefreshTokens(uid)` on `authRole`, `email`, or `disabled` changes.
- **Response**: `{ staffId }`

### `resendStaffPasswordSetupEmail`
- **Allowed Role**: `admin`
- **Input**: `{ staffId }`
- **Behavior**: Verifies target staff exists, is not `disabled`, and has an email; records `staff_password_reset_sent` in `auditLogs` + `activityLogs`; and generates/queues the password reset link via `MAIL_COLLECTION` if configured.
- **Response**: `{ staffId, sent }`

---

## 8. Factory Settings & Garment Sizes (`src/settings/index.js`)

### `updateFactorySettings`
- **Allowed Role**: `admin`
- **Input**: Subset of `{ factoryName, unitCode, dailyCapacityUnits, defaultLeadTimeDays, qualityTargetPercent, notifyOnStageDelay, customerPortalPublicTracking }`
- **Response**: `{ updatedAt }`

### `updateGarmentSizes`
- **Allowed Role**: `admin`
- **Input**: `{ garmentSizes: string[] }` (1..50 unique non-empty size labels)
- **Response**: `{ garmentSizes }`
