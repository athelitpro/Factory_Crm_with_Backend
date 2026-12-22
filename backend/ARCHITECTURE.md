# ARCHITECTURE.md — AthleitPRO Firebase Backend Contract

> **Role of This Document**: Authoritative technical contract for **Step 2 (Cloud Functions implementation)** and **Step 3 (Frontend SDK integration & verification)**. Every collection, field, security boundary, callable signature, auth flow, storage rule, and index defined here aligns with `FRONTEND_CONTEXT.md` and resolves all gaps identified in Section 16 of `FRONTEND_CONTEXT.md`.

---

## 1. Platform & Locked Architectural Decisions

- **Single-Tenant Deployment**: One dedicated Firebase project (Blaze plan) per factory client. Zero hardcoded project IDs, API keys, or tenant identifiers in backend code.
- **Region (`D1`)**: **`asia-south1`** (Mumbai) for Cloud Firestore, Cloud Functions v2, and Cloud Storage.
- **Strict Customer Data Isolation (`D2`)**:
  - `orders` and `archivedOrders` are **factory-only** (`admin` and `staff`).
  - Customers read **only** `customerOrders/{orderId}` (a sanitized projection maintained atomically inside every order mutation transaction in Step 2) and `workflowStages` (shared read-only stage metadata for any signed-in user).
- **Custom Claims Authorization (`D3`)**:
  - Auth token carries `{ role: 'admin' | 'staff' | 'customer', staffId?: string, customerId?: string }`.
  - Firestore and Storage Security Rules enforce access purely from verified JWT custom claims.
- **Zero Client Firestore Writes (`D4`)**:
  - All Firestore rules enforce `allow write: if false;`.
  - Every Firestore write executes inside callable Cloud Functions v2 using the Firebase Admin SDK (with Firestore transactions for multi-document invariants).
  - The **only** direct client writes permitted are Cloud Storage uploads (`orders/{orderId}/images/{imageId}` and `orders/{orderId}/documents/{documentId}`) by `admin` or `staff`, strictly capped by MIME type and file size.
- **ISO Dates & IST Archival Grouping (`Asia/Kolkata`)**:
  - All timestamp and date fields remain **ISO-8601 strings** (`YYYY-MM-DD` for date-only inputs like `dueDate`, `partyBookingDate`, `factoryBookingDate`, `createdAt`, and full UTC ISO `YYYY-MM-DDTHH:mm:ss.sssZ` for event timestamps like `updatedAt`, `dispatchedAt`, `cuttingStartedAt`, `timestamp`) so the existing React views continue working unchanged.
  - Derived archive keys (`dispatchYear`, `dispatchMonth` `0..11`, `dispatchDateKey` `YYYY-MM-DD`) and audit `dateKey` are computed server-side in the **`Asia/Kolkata` (`IST`, UTC+05:30)** timezone.

---

## 2. Final Firestore Schema

### Summary of Collections

| Collection Path | Document ID | Audience | Purpose |
|---|---|---|---|
| `customers/{customerId}` | `cust-<id>` | Admin only | B2B party directory, contact info, portal toggle, linked `authUid` |
| `staff/{staffId}` | `stf-<id>` | Admin only | Staff profiles, Auth UID mapping, `authRole`, shift & status |
| `orders/{orderId}` | `ORD-<num>` | Admin & Staff | Active factory production orders (includes internal notes & Storage media metadata) |
| `customerOrders/{orderId}` | `ORD-<num>` | Admin & owning Customer | Sanitized customer-safe projection covering both active & dispatched orders |
| `archivedOrders/{orderId}` | `ORD-<num>` | Admin & Staff | Dispatched orders moved out of `orders` with `Asia/Kolkata` calendar keys |
| `cuttingTables/{tableId}` | `tbl-<id>` | Admin & Staff | Physical cutting tables enforcing 1-order-per-table state |
| `workflowStages/{stageId}` | `stg-<id>` | Any signed-in user | Ordered manufacturing pipeline stages (`orderIndex: 0..N`) |
| `auditLogs/{auditId}` | Auto / `aud-<id>` | Admin only | Append-only immutable audit trail of every mutation |
| `activityLogs/{activityId}` | Auto / `act-<id>` | Admin & Staff | Live activity feed displayed on Overview Dashboard |
| `customerMessages/{messageId}` | Auto / `msg-<id>` | Admin only | Customer portal inquiries submitted via `sendCustomerMessage` |
| `factorySettings/default` | `default` | Admin & Staff | Factory unit config + ordered `garmentSizes[]` |
| `factorySettings/counters` | `counters` | Admin only (Server TX) | Atomic sequential counters (`lastOrderNumber`, `lastBillNumber`) |
| `rateLimits/{docId}` | `<scope_key>` | Server Admin SDK only | Fixed-window rate-limit counters (e.g. `sendCustomerMessage` 5/60s) |
| `idempotencyKeys/{docId}` | `<scope>_<hash>` | Server Admin SDK only | Replay-safe transactional deduplication keys (`createOrder`, `addCustomer`, `createStaffAccount`, `addCuttingTable`, `addWorkflowStage`) |
| `mail/{docId}` | Auto | Server Admin SDK only | Optional Trigger Email queue (`MAIL_COLLECTION`) for staff onboarding & customer message alerts |

---

### 2.1 `customers/{customerId}`

- **Document ID**: `cust-<timestamp_or_slug>` (e.g. `cust-1734567890123`, or `cust-1` in demo).

| Field | Type | Required | Enum / Default | Notes |
|---|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID | Primary key |
| `name` | `string` | Yes | — | Party / organization display name (trimmed) |
| `contactPerson` | `string` | Yes | Default `name` on quick create | Primary contact full name |
| `email` | `string` | No | Default `""` | Contact email |
| `phone` | `string` | Yes | Default `""` (or `"+91 98000 00000"` if omitted) | Display phone string |
| `phoneNormalized` | `string` | Yes | Last 10 digits or `""` | Digits-only 10-digit Indian mobile key (`phone.replace(/\D/g, '').slice(-10)`) used for Phone Auth matching |
| `city` | `string` | No | Default `""` | City / state label |
| `segment` | `string` | No | `'Sports Academy' \| 'Corporate Uniforms' \| 'School Uniforms' \| 'Event Apparel' \| 'Athleisure' \| 'Teamwear Distributor' \| 'Apparel Partner'` (default `'Apparel Partner'`) | Business segment |
| `portalEnabled` | `boolean` | Yes | Default `true` | Controls customer portal login/access |
| `authUid` | `string \| null` | Yes | Default `null` | Linked Firebase Auth UID once claimed via `claimCustomerAccess` |
| `createdAt` | `string (ISO-8601)` | Yes | Server timestamp ISO | Creation timestamp |
| `updatedAt` | `string (ISO-8601)` | Yes | Server timestamp ISO | Last update timestamp |

*(Fixes Section 16 gap: enforces unique non-empty `phoneNormalized` when `portalEnabled === true` and tracks `authUid` for immediate token revocation if portal access is disabled.)*

---

### 2.2 `staff/{staffId}`

- **Document ID**: `stf-<uidPrefix_or_timestamp>` (e.g. `stf-1734567890123`).

| Field | Type | Required | Enum / Default | Notes |
|---|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID | Primary key |
| `uid` | `string` | Yes | Firebase Auth UID | Authoritative link to Firebase Authentication user |
| `name` | `string` | Yes | — | Staff full name |
| `username` | `string` | Yes | Auto-derived slug | Display handle only (login is **email-only** per D8) |
| `email` | `string` | Yes | Lowercase email | Firebase Auth login email |
| `authRole` | `string` | Yes | `'admin' \| 'staff'` | Mirrored into Auth custom claim `role` |
| `role` | `string` | Yes | Job title (e.g. `'Cutting Master'`) | Functional title shown in CRM UI |
| `department` | `string` | Yes | `'Cutting' \| 'Printing & Fusing' \| 'Design & Printing' \| 'Sewing & Finishing' \| 'Packaging & Dispatch' \| 'Management'` | Department |
| `shift` | `string` | Yes | `'Morning (08:00 - 17:00)' \| 'General (09:00 - 18:00)' \| 'General (09:30 - 18:30)' \| 'Evening (14:00 - 23:00)'` | Shift label |
| `status` | `string` | Yes | `'Active' \| 'On Leave' \| 'Off Shift'` (default `'Active'`) | Operational shift status |
| `disabled` | `boolean` | Yes | Default `false` | Hard account disablement flag; synced to Firebase Auth `disabled`, triggers `revokeRefreshTokens`, and enforced inside `resolveStaffActor` |
| `createdAt` | `string (ISO-8601)` | Yes | Server timestamp ISO | Creation timestamp |
| `updatedAt` | `string (ISO-8601)` | Yes | Server timestamp ISO | Last update timestamp |

---

### 2.3 `orders/{orderId}`

- **Document ID**: Uppercase order number e.g. `ORD-2401` (validated unique across **both** `orders` and `archivedOrders`).
- **Audience**: Factory-only (`admin` and `staff`). Because customers never read `orders`, internal notes and Storage media metadata live directly on `orders/{orderId}` without exposing anything to customers.

| Field | Type | Required | Enum / Default | Notes |
|---|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID (`ORD-xxxx`) | Order ID |
| `orderNumber` | `string` | Yes | Matches `id` | Explicit normalized order number |
| `billNo` | `string` | Yes | Uppercase `AP-xxxx` | Bill/invoice reference number |
| `customerId` | `string` | Yes | FK → `customers.id` | Never keyed by name |
| `customerName` | `string` | Yes | Party display name | Denormalized from `customers/{customerId}` |
| `customerPhone` | `string` | No | Default `""` | Snapshot from customer record for search/archive |
| `productType` | `string` | Yes | `'T-shirt' \| 'Tracks' \| 'Shorts' \| 'Jacket'` or `' + '` joined string | Summary label |
| `productTypes` | `string[]` | Yes | Non-empty subset of `['T-shirt', 'Tracks', 'Shorts', 'Jacket']` | Explicit category list |
| `title` | `string` | Yes | Default `${customerName} ${productType}` | Order title |
| `designer` | `string` | No | Default `""` | Designer name |
| `cuttingMaster` | `string` | No | Default `""` | Cutting master name |
| `orderPlacedBy` | `string` | No | Default `""` | Customer contact placing order |
| `partyBookingDate` | `string (YYYY-MM-DD)` | Yes | Default today (IST) | Party booking date |
| `factoryBookingDate` | `string (YYYY-MM-DD)` | Yes | Default today (IST) | Factory booking date |
| `dueDate` | `string (YYYY-MM-DD)` | Yes | — | Delivery deadline |
| `createdAt` | `string (YYYY-MM-DD)` | Yes | Today (IST) | Order creation date |
| `updatedAt` | `string (ISO-8601)` | Yes | Server timestamp ISO | Updated on every mutation |
| `sizeGrid` | `SizeGrid` | Yes | `{ half: Record<string, number>, full: Record<string, number> }` | Combined size matrix |
| `garmentItems` | `GarmentItem[]` | No | `[{ productType, sizeGrid, qty }]` | Per-garment breakdown |
| `items` | `OrderItem[]` | Yes | `[{ sku, name, productType, qty, sizeGrid, specs }]` | Line items (server-validated `qty >= 0`) |
| `totalQty` | `number` | Yes | `> 0` | Server-recomputed sum of `sizeGrid.half` + `sizeGrid.full` (or items) |
| `stageId` | `string` | Yes | FK → `workflowStages.id` | Current stage (default first stage by `orderIndex`) |
| `stageHistory` | `StageHistoryItem[]` | Yes | `[{ stageId, stageName, status: 'Completed', completedAt }]` | Appended on stage exit |
| `priority` | `string` | Yes | `'Normal' \| 'High' \| 'Urgent'` | Computed from `dueDate` (`<=1d` Urgent, `<=3d` High) or Urgent override |
| `assignedStaffId` | `string` | No | FK → `staff.id` or `""` | Editable by Admin only |
| `cuttingTableId` | `string \| null` | Yes | FK → `cuttingTables.id` or `null` | Non-null only when assigned to a table |
| `cuttingStatus` | `string \| null` | No | `'Pending' \| 'In Progress' \| 'Paused' \| 'Completed' \| null` | Cutting progress |
| `cuttingQueuedAt` | `string (ISO-8601) \| null` | No | `null` | Set when entering Cutting stage |
| `cuttingAssignedAt` | `string (ISO-8601) \| null` | No | `null` | Set when table assigned/reassigned |
| `cuttingStartedAt` | `string (ISO-8601) \| null` | No | `null` | Set when cutting starts |
| `cuttingCompletedAt` | `string (ISO-8601) \| null` | No | `null` | Set when cutting completes |
| `attentionFlag` | `boolean` | Yes | Default `false` | Needs attention badge/panel |
| `attentionReason` | `string` | No | Default `""` | Cleared when `attentionFlag === false` |
| `internalNotes` | `string` | No | Default `""` | Factory-only notes |
| `customerNote` | `string` | No | Default `'Order received and queued for production.'` | Customer-visible progress note |
| `designImage` | `string \| null` | No | Storage download URL or `null` | Primary thumbnail URL (never base64) |
| `designImageName` | `string \| null` | No | Original filename or `null` | Filename |
| `images` | `OrderImage[]` | Yes | `[]` | `{ imageId, label, mimeType, storagePath, url, uploadedAt }` |
| `documents` | `OrderDocument[]` | Yes | `[]` | `{ documentId, fileName, fileSize, mimeType, storagePath, url, uploadedAt }` |

---

### 2.4 `customerOrders/{orderId}` (Strict Customer-Safe Projection — `D2`)

- **Document ID**: Same `orderId` (`ORD-xxxx`).
- **Maintained By**: Cloud Functions inside the **same Firestore transaction** as every order creation, update, stage move, cutting completion, dispatch archival, or deletion (on `deleteOrder`, the corresponding `customerOrders/{orderId}` doc is also deleted).
- **Allowed Fields ONLY (enforced by Step 2 projection helper; NO other fields may ever exist on this document)**:

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | `order.id` |
| `orderNumber` | `string` | Yes | `order.orderNumber` |
| `customerId` | `string` | Yes | Scope key matched against `request.auth.token.customerId` |
| `customerName` | `string` | Yes | Party name |
| `title` | `string` | Yes | Order title |
| `productType` | `string` | Yes | Garment summary label |
| `productTypes` | `string[]` | Yes | Garment categories |
| `dueDate` | `string (YYYY-MM-DD)` | Yes | Expected delivery date |
| `createdAt` | `string (YYYY-MM-DD)` | Yes | Order creation date |
| `updatedAt` | `string (ISO-8601)` | Yes | Last updated timestamp |
| `stageId` | `string` | Yes | Current `workflowStages.id` |
| `stageHistory` | `Array<{ stageId: string, stageName: string, completedAt: string }>` | Yes | Sanitized timeline entries (no internal `status` wrapper needed if stripped to the 3 allowed subfields) |
| `totalQty` | `number` | Yes | Total piece count |
| `items` | `Array<{ sku: string, name: string, productType: string, qty: number, sizeGrid: SizeGrid \| null, specs: string }>` | Yes | Sanitized line items |
| `customerNote` | `string` | Yes | Customer-visible note |
| `status` | `'active' \| 'dispatched'` | Yes | `'active'` while in `orders`; `'dispatched'` once archived |
| `dispatchedAt` | `string (ISO-8601) \| null` | Yes | `null` while active; dispatch ISO timestamp once dispatched |

*(Explicitly excluded: `billNo`, `internalNotes`, `attentionFlag`, `attentionReason`, `designer`, `cuttingMaster`, `assignedStaffId`, `cuttingTableId`, `cuttingStatus`, `designImage`, `images`, `documents`, `customerPhone`.)*

---

### 2.5 `archivedOrders/{orderId}`

- **Document ID**: `ORD-xxxx` (moved atomically from `orders/{orderId}` on `markOrderDispatched`).
- **Audience**: Factory-only (`admin` and `staff`).

| Field | Type | Required | Notes |
|---|---|---|---|
| `orderId` / `id` / `orderNumber` | `string` | Yes | All 3 set to `ORD-xxxx` for compatibility with `OrderHistoryView` & `ArchivedOrderDetailDrawer` |
| `billNumber` / `billNo` | `string \| null` | No | Bill number |
| `customerId` | `string` | Yes | FK → `customers.id` |
| `partyName` / `customerName` | `string` | Yes | Party display name |
| `customerPhone` | `string` | No | Customer phone snapshot |
| `productType` | `string` | Yes | Primary product summary |
| `productTypes` | `string[]` | Yes | Category array |
| `title` | `string` | Yes | Order title |
| `orderCreatedAt` | `string (ISO-8601)` | Yes | Full creation timestamp |
| `createdAt` | `string (YYYY-MM-DD)` | Yes | Date-only creation string |
| `dueDate` | `string (YYYY-MM-DD)` | No | Target delivery date |
| `dispatchedAt` | `string (ISO-8601)` | Yes | Authoritative UTC ISO timestamp set by server |
| `dispatchYear` | `number` | Yes | 4-digit year computed in **`Asia/Kolkata`** (e.g. `2026`) |
| `dispatchMonth` | `number` | Yes | Zero-based month `0..11` computed in **`Asia/Kolkata`** (matches `Date.getMonth()` in `OrderHistoryView.jsx`) |
| `dispatchDateKey` | `string (YYYY-MM-DD)` | Yes | Calendar date computed in **`Asia/Kolkata`** (e.g. `'2026-12-16'`) |
| `isDispatched` | `boolean` | Yes | Always `true` |
| `totalQty` | `number` | Yes | Total units dispatched |
| `sizeGrid` | `SizeGrid` | No | Final size matrix |
| `garmentItems` | `GarmentItem[]` | No | Per-garment breakdown |
| `items` | `Array<{ sku, name, productType, category, sizes, qty, sizeGrid, specs }>` | Yes | Line items |
| `images` | `OrderImage[]` | Yes | Storage metadata array (`[]` default) |
| `documents` | `OrderDocument[]` | Yes | Storage metadata array (`[]` default) |
| `customerNote` | `string` | No | Final customer note |
| `internalNotes` | `string` | No | Final internal notes |
| `dispatchedByStaffId` | `string` | Yes | `staffId` of Admin/Staff who dispatched |
| `stageHistory` | `StageHistoryItem[]` | Yes | Ordered completed stage history including final dispatch stage |

---

### 2.6 `cuttingTables/{tableId}`

- **Document ID**: `tbl-01` .. `tbl-06` or `tbl-<timestamp>`.

| Field | Type | Required | Enum / Default |
|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID |
| `name` | `string` | Yes | Unique case-insensitive table label |
| `tableNumber` | `number` | Yes | Sequential integer (`max + 1`) |
| `isActive` | `boolean` | Yes | Default `true` |
| `status` | `string` | Yes | `'Available' \| 'Occupied' \| 'Paused' \| 'Maintenance'` |
| `assignedOrderId` | `string \| null` | Yes | FK → `orders.id` or `null` |
| `assignedAt` | `string (ISO-8601) \| null` | Yes | Set on assign/reassign, cleared on release |
| `startedAt` | `string (ISO-8601) \| null` | Yes | Set on start, preserved on reassign, cleared on release |

---

### 2.7 `workflowStages/{stageId}`

- **Document ID**: `stg-order-placed`, `stg-cutting`, ..., `stg-dispatch`, or `stg-<timestamp>`.

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID |
| `name` | `string` | Yes | Unique non-empty display name |
| `description` | `string` | Yes | Default `'Custom production stage'` |
| `orderIndex` | `number` | Yes | Contiguous zero-based sort order (`0, 1, 2, ...`) |

---

### 2.8 `auditLogs/{auditId}`

- **Document ID**: Auto-generated or `aud-<timestamp>-<rand>`.
- **Audience**: Admin only, append-only (written exclusively by Cloud Functions).

| Field | Type | Required | Notes |
|---|---|---|---|
| `auditId` | `string` | Yes | Matches doc ID |
| `actorStaffId` | `string` | Yes | Authenticated caller's `staffId` |
| `actorName` | `string` | Yes | Caller's `staff.name` |
| `actorRole` | `string` | Yes | Caller's `staff.role` (job title) |
| `category` | `string` | Yes | `'Orders' \| 'Production' \| 'Cutting Tables' \| 'Customers' \| 'Staff' \| 'Workflow' \| 'Settings'` |
| `actionType` | `string` | Yes | Canonical snake_case action identifier |
| `actionLabel` | `string` | Yes | Human-readable label |
| `crmSection` | `string` | Yes | View/module name |
| `partyName` | `string \| null` | Yes | Affected party name or `null` |
| `orderNumber` | `string \| null` | Yes | Affected order ID or `null` |
| `affectedRecord` | `string` | Yes | Summary label |
| `previousValue` | `string \| null` | Yes | Before summary or `null` |
| `newValue` | `string \| null` | Yes | After summary or `null` |
| `description` | `string` | Yes | Full sentence describing change |
| `timestamp` | `string (ISO-8601)` | Yes | Server UTC timestamp |
| `dateKey` | `string (YYYY-MM-DD)` | Yes | Calendar date in **`Asia/Kolkata`** for date-range filtering |

---

### 2.9 `activityLogs/{activityId}`

- **Document ID**: Auto-generated or `act-<timestamp>-<rand>`.
- **Audience**: Factory-only (`admin` and `staff`), append-only (Overview queries latest 5–50 ordered by `timestamp desc`).

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID |
| `type` | `string` | Yes | Event type (e.g. `'order_created'`, `'cutting_assigned'`, `'stage_updated'`, `'order_dispatched'`, `'order_deleted'`) |
| `actor` | `string` | Yes | Actor display name |
| `actorStaffId` | `string` | Yes | Caller's `staffId` |
| `message` | `string` | Yes | Feed text |
| `entityId` | `string \| null` | Yes | Related `orderId` / `tableId` |
| `timestamp` | `string (ISO-8601)` | Yes | Server UTC timestamp |

---

### 2.10 `customerMessages/{messageId}` (`D10`)

- **Document ID**: Auto-generated.
- **Audience**: Written by `sendCustomerMessage` (Customer), read by `admin` only, marked reviewed by `markMessageReviewed` (Admin).

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | Matches doc ID |
| `customerId` | `string` | Yes | Derived strictly from `request.auth.token.customerId` |
| `customerName` | `string` | Yes | Denormalized from `customers/{customerId}` |
| `orderId` | `string` | Yes | Verified to belong to `customerId` via `customerOrders/{orderId}` |
| `orderNumber` | `string` | Yes | `ORD-xxxx` |
| `senderUid` | `string` | Yes | `request.auth.uid` |
| `senderName` | `string` | Yes | Customer `contactPerson` |
| `senderPhone` | `string` | Yes | Customer `phone` |
| `message` | `string` | Yes | Trimmed non-empty message (`1..2000` chars) |
| `createdAt` | `string (ISO-8601)` | Yes | Server UTC timestamp |
| `status` | `'new' \| 'reviewed'` | Yes | Default `'new'` |
| `reviewedByStaffId` | `string \| null` | Yes | Default `null` |
| `reviewedAt` | `string (ISO-8601) \| null` | Yes | Default `null` |

---

### 2.11 `factorySettings/default` and `factorySettings/counters`

- **`factorySettings/default`** (Read: `admin` & `staff`):
  - `factoryName` (`string`), `unitCode` (`string`), `defaultLeadTimeDays` (`number`), `dailyCapacityUnits` (`number`), `qualityTargetPercent` (`number`), `notifyOnStageDelay` (`boolean`), `customerPortalPublicTracking` (`boolean`), `garmentSizes` (`string[]`), `updatedAt` (`string`).
- **`factorySettings/counters`** (Read: `admin` only; written atomically in transactions):
  - `lastOrderNumber` (`number`, default seed `2400`)
  - `lastBillNumber` (`number`, default seed `1080`)
  - `updatedAt` (`string`)

---

### 2.12 Resolution of `FRONTEND_CONTEXT.md` Section 16 Gaps

1. **Order/Bill collisions**: Resolved via `factorySettings/counters` transaction + uniqueness check against both `orders` and `archivedOrders` + `previewNextNumbers` callable.
2. **Customer dispatched visibility**: `customerOrders/{orderId}` remains present after dispatch with `status: 'dispatched'` and `dispatchedAt` set, so orders do not vanish from the customer portal upon dispatch.
3. **Audit coverage gaps**: Every Step 2 callable Cloud Function writes an `auditLogs` entry (including `deleteOrder`, `startCutting`, `pauseCutting`, `resumeCutting`, `addCustomer`, `updateCustomer`, `createStaffAccount`, `updateStaffAccount`, all stage/table/settings mutations, and `markMessageReviewed`).
4. **Media > 1 MiB**: All images and PDFs are uploaded directly to Cloud Storage paths and referenced by metadata (`storagePath`, `url`) in Firestore — zero base64 data URLs.
5. **Customer `portalEnabled` enforcement**: Checked inside `claimCustomerAccess`; disabling `portalEnabled` in `updateCustomer` clears custom claims and calls `auth.revokeRefreshTokens(authUid)`.
6. **Staff account onboarding**: Replaced local profile-only creation with `createStaffAccount` & `updateStaffAccount` managing Firebase Auth users + custom claims + refresh token revocation.

---

## 3. Access Matrix (Firestore & Storage)

> **Rule Invariant (`D4`)**: Client writes to **all** Firestore collections are **DENIED (`allow write: if false;`)**. Every mutation goes through callable Cloud Functions.

| Collection / Path | Unauthenticated | Customer (`role == 'customer'`) | Staff (`role == 'staff'`) | Admin (`role == 'admin'`) |
|---|---|---|---|---|
| `orders/{orderId}` | Deny | **Deny** | Read | Read |
| `archivedOrders/{orderId}` | Deny | **Deny** | Read | Read |
| `customerOrders/{orderId}` | Deny | **Read own ONLY** (`resource.data.customerId == token.customerId && customers/{id}.portalEnabled == true`) | **Deny** | Read |
| `cuttingTables/{tableId}` | Deny | **Deny** | Read | Read |
| `workflowStages/{stageId}` | Deny | Read | Read | Read |
| `activityLogs/{activityId}` | Deny | **Deny** | Read | Read |
| `factorySettings/default` | Deny | **Deny** | Read | Read |
| `factorySettings/counters` | Deny | **Deny** | **Deny** | Read |
| `customers/{customerId}` | Deny | **Deny** | **Deny** | Read |
| `staff/{staffId}` | Deny | **Deny** | **Deny** | Read |
| `auditLogs/{auditId}` | Deny | **Deny** | **Deny** | Read |
| `customerMessages/{messageId}` | Deny | **Deny** | **Deny** | Read |
| `rateLimits/{docId}`, `idempotencyKeys/{docId}`, `mail/{docId}` | Deny | **Deny** | **Deny** | **Deny** |
| Storage `orders/{id}/images/{img}` | Deny | **Deny** | Read, Create/Update (`PNG/JPEG/WebP <= 5 MB`), Delete | Read, Create/Update (`PNG/JPEG/WebP <= 5 MB`), Delete |
| Storage `orders/{id}/documents/{doc}` | Deny | **Deny** | Read, Create/Update (`application/pdf <= 10 MB`), Delete | Read, Create/Update (`application/pdf <= 10 MB`), Delete |

---

## 4. Cloud Functions Catalog (`asia-south1`)

All 33 HTTPS Callables use a centralized `createCallable` wrapper in `src/lib/callable.js` (`region: 'asia-south1'`, `timeoutSeconds: 60`, `memory: '256MiB'`, optional Firebase App Check enforcement when `ENFORCE_APP_CHECK=true`, structured PII-free error logging) and reject unauthenticated or unauthorized callers with `HttpsError('unauthenticated' | 'permission-denied' | 'invalid-argument' | 'not-found' | 'already-exists' | 'failed-precondition' | 'resource-exhausted')`. All factory staff/admin mutations also validate active status via `resolveStaffActor` (`disabled !== true` and Firestore `authRole === token.role`).

Additionally, `healthCheck` (`onRequest`, `GET`/`HEAD` only) and `cleanupOrphanedStorageFiles` (`onSchedule`, daily `02:30` `Asia/Kolkata`) are exported from `backend/functions/index.js`.

### 4.1 Orders

| Function | Caller | Input | Output | Atomic Server Actions |
|---|---|---|---|---|
| `previewNextNumbers` | `admin` | `{}` | `{ nextOrderNumber, nextBillNumber }` | Reads `factorySettings/counters` and peeks next unused `ORD-xxxx` / `AP-xxxx` without incrementing. |
| `createOrder` | `admin` | `{ idempotencyKey?, orderNumber?, billNo?, customerMode: 'existing' \| 'new', customerId?, partyName, contactPerson?, customerPhone?, customerEmail?, customerCity?, customerSegment?, productTypes, title?, designer?, cuttingMaster?, orderPlacedBy?, partyBookingDate?, factoryBookingDate?, dueDate, markUrgent?, sizeGrid, garmentItems?, items?, internalNotes?, customerNote?, assignedStaffId?, designImage?, designImageName?, designImageMeta?, images?, documents? }` | `{ orderId, billNo, customerId }` | TX: enforces `idempotencyKey` replay protection if supplied, increments/allocates unique `ORD-xxxx` & `AP-xxxx` (checking both `orders` & `archivedOrders`), creates `customers` doc if new party, validates `designImage` & attachment URLs (`validateSafeStorageUrl`), recomputes `totalQty` & `priority`, sets `stageId` to first stage, writes `orders/{id}`, `customerOrders/{id}`, `auditLogs`, `activityLogs`. |
| `updateOrder` | `admin`, `staff` | `{ orderId, patch: { stageId?, sizeGrid?, garmentItems?, items?, customerNote?, internalNotes?, attentionFlag?, attentionReason?, assignedStaffId?, designImage?, designImageName?, images?, documents?, dueDate?, title?, designer?, cuttingMaster?, orderPlacedBy?, partyBookingDate?, factoryBookingDate?, markUrgent? } }` | `{ orderId, updatedAt }` | TX: rejects admin-only keys (`assignedStaffId`, `dueDate`, `title`, `designer`, `cuttingMaster`, `orderPlacedBy`, `partyBookingDate`, `factoryBookingDate`, `markUrgent`) if caller is `staff` (`permission-denied`). Validates `designImage` & attachments via `validateSafeStorageUrl`. Recomputes `totalQty` if `sizeGrid` changed. Handles stage transition side-effects (entering Cutting initializes cutting queue; leaving Cutting releases assigned table; appends `stageHistory`). Syncs `customerOrders/{id}`. Writes `auditLogs` + `activityLogs`. |
| `moveOrderStage` | `admin`, `staff` | `{ orderId, targetStageId, customerNote? }` | `{ orderId, stageId }` | TX: validates `targetStageId` exists in `workflowStages`, updates `stageId`, appends `stageHistory`, releases cutting table if leaving Cutting or initializes cutting queue if entering Cutting, updates `customerOrders/{id}`, writes `auditLogs` + `activityLogs`. |
| `deleteOrder` | `admin` | `{ orderId }` | `{ deletedOrderId }` | TX: snapshots order summary (`customerName`, `title`, `totalQty`, `stageId`, `images`, `documents`), releases any assigned `cuttingTable`, deletes `orders/{orderId}` and `customerOrders/{orderId}`, writes append-only `auditLogs` (`order_deleted` with snapshot) and `activityLogs`. Post-TX: best-effort cleanup of order media in Storage. |
| `markOrderDispatched` | `admin`, `staff` | `{ orderId, pendingMedia?: { images?, documents?, designImage?, designImageName? } }` | `{ orderId, dispatchedAt, dispatchDateKey }` | TX: verifies order exists and is at the final `workflowStages` stage (`failed-precondition` otherwise), validates `pendingMedia.designImage` & attachments, releases any cutting table, stamps server `dispatchedAt` + `Asia/Kolkata` `dispatchYear`/`dispatchMonth`/`dispatchDateKey`, appends final `stageHistory`, writes `archivedOrders/{orderId}`, deletes `orders/{orderId}`, updates `customerOrders/{orderId}` (`status: 'dispatched'`, `dispatchedAt`), writes `auditLogs` + `activityLogs`. |

### 4.2 Cutting Queue & Cutting Tables

| Function | Caller | Input | Output | Atomic Server Actions |
|---|---|---|---|---|
| `assignCuttingTable` | `admin`, `staff` | `{ orderId, tableId }` | `{ orderId, tableId }` | TX: verifies `order.stageId` is Cutting & `!order.cuttingTableId`, and `table.isActive && table.status === 'Available' && !table.assignedOrderId`. Updates table (`Occupied`, `assignedOrderId`, `assignedAt`, `startedAt: null`) & order (`cuttingTableId`, `cuttingStatus: 'Pending'`, `cuttingAssignedAt`). Writes `auditLogs` + `activityLogs`. |
| `reassignCuttingTable` | `admin`, `staff` | `{ orderId, newTableId }` | `{ orderId, oldTableId, newTableId }` | TX: verifies `newTable` is active & `Available` & unassigned, atomically clears old table (`Available`, nulls), occupies `newTable` (preserving `'Paused'` status if order was paused, and preserving `startedAt`), updates `order.cuttingTableId` & `cuttingAssignedAt`. Writes `auditLogs` + `activityLogs`. |
| `startCutting` | `admin`, `staff` | `{ orderId }` | `{ orderId, cuttingStartedAt }` | TX: verifies assigned table & `cuttingStatus === 'Pending'` (or null), sets `cuttingStatus: 'In Progress'`, stamps `cuttingStartedAt` on order & `startedAt` on table. Writes `auditLogs` + `activityLogs`. |
| `pauseCutting` | `admin`, `staff` | `{ orderId }` | `{ orderId, cuttingStatus: 'Paused' }` | TX: sets `order.cuttingStatus = 'Paused'` and `table.status = 'Paused'`. Writes `auditLogs` + `activityLogs`. |
| `resumeCutting` | `admin`, `staff` | `{ orderId }` | `{ orderId, cuttingStatus: 'In Progress' }` | TX: sets `order.cuttingStatus = 'In Progress'` and `table.status = 'Occupied'`. Writes `auditLogs` + `activityLogs`. |
| `completeCutting` | `admin`, `staff` | `{ orderId }` | `{ orderId, nextStageId }` | TX: verifies order is in Cutting and `stages[idx + 1]` exists, sets `cuttingStatus: 'Completed'`, `cuttingCompletedAt`, `cuttingTableId: null`, releases table to `Available`, appends `stageHistory`, advances `order.stageId` to `nextStageId`, updates `customerOrders/{orderId}`, writes `auditLogs` + `activityLogs`. |
| `addCuttingTable` | `admin` | `{ name, idempotencyKey? }` | `{ tableId, tableNumber }` | TX: enforces optional `idempotencyKey`, checks case-insensitive uniqueness of `name`, computes `max(tableNumber) + 1`, creates `cuttingTables/{id}` (`Available`, `isActive: true`), writes `auditLogs` + `activityLogs`. |
| `renameCuttingTable` | `admin` | `{ tableId, name }` | `{ tableId, name }` | TX: checks case-insensitive uniqueness, updates `name`, writes `auditLogs` + `activityLogs`. |
| `toggleCuttingTableActive` | `admin` | `{ tableId, isActive? }` | `{ tableId, isActive }` | TX: rejects if `table.assignedOrderId != null`, toggles `isActive` (sets `status: 'Available'` on reactivate), writes `auditLogs` + `activityLogs`. |
| `setCuttingTableStatus` | `admin` | `{ tableId, status: 'Available' \| 'Maintenance' }` | `{ tableId, status }` | TX: rejects if `table.assignedOrderId != null`, sets `status`, writes `auditLogs` + `activityLogs`. |

### 4.3 Customers & Customer Portal

| Function | Caller | Input | Output | Atomic Server Actions |
|---|---|---|---|---|
| `addCustomer` | `admin` | `{ name, contactPerson, email?, phone, city?, segment?, portalEnabled?, idempotencyKey? }` | `{ customerId }` | TX: enforces optional `idempotencyKey`, validates fields, normalizes `phoneNormalized` (last 10 digits), enforces unique `phoneNormalized`, creates `customers/{id}`, writes `auditLogs` + `activityLogs`. |
| `updateCustomer` | `admin` | `{ customerId, patch: { name?, contactPerson?, email?, phone?, city?, segment?, portalEnabled? } }` | `{ customerId }` | TX: updates customer fields & `phoneNormalized`; unlinks `authUid` on `phone` change; if `portalEnabled` transitions to `false` (or phone changed) and `authUid` is set, clears Auth claims (`{}`) and calls `auth.revokeRefreshTokens(authUid)`. Syncs `name` / `phone` changes to active `orders` & `customerOrders` in batches. Writes `auditLogs` + `activityLogs`. |
| `unlinkCustomerLogin` | `admin` | `{ customerId }` | `{ customerId, unlinked }` | TX: clears `customers/{customerId}.authUid`, writes `auditLogs` + `activityLogs`, and post-TX clears Auth claims (`{}`) + revokes refresh tokens on the previous `authUid` so the customer can re-bind a new SIM/device. |
| `claimCustomerAccess` | Signed-in Phone Auth user | `{}` *(phone derived strictly from verified `request.auth.token.phone_number`)* | `{ customerId, customerName, contactPerson, phone }` | TX + Rate Limit: normalizes `token.phone_number` to last 10 digits (`phoneNormalized`), enforces rate limit (`15/60s` per UID), queries `customers` by `phoneNormalized`, rejects 0 matches (`not-found`), >1 matches (`failed-precondition`), or `portalEnabled !== true` (`permission-denied`). Atomically links `authUid` (rejecting concurrent/different active UID claims) and sets claims `{ role: 'customer', customerId }`. |
| `sendCustomerMessage` | `customer` | `{ orderId, message }` | `{ messageId }` | TX + Rate Limit (`5/60s` per `customerId`, `resource-exhausted`): verifies `customers/{customerId}.portalEnabled === true` and `customerOrders/{orderId}.customerId === caller.customerId`. Validates trimmed message (`1..2000` chars). Writes `customerMessages/{id}` (`status: 'new'`). Post-TX: queues admin alert email if `MAIL_COLLECTION` & `ADMIN_ALERT_EMAIL` are set. |
| `markMessageReviewed` | `admin` | `{ messageId }` | `{ messageId, status: 'reviewed' }` | TX: updates `customerMessages/{id}` with `status: 'reviewed'`, `reviewedByStaffId`, `reviewedAt`, writes `auditLogs` + `activityLogs`. |

### 4.4 Staff Accounts

| Function | Caller | Input | Output | Atomic Server Actions |
|---|---|---|---|---|
| `createStaffAccount` | `admin` | `{ name, email, password?, authRole: 'admin' \| 'staff', role, department, shift, idempotencyKey? }` | `{ staffId, uid, passwordSetupEmailSent }` | Validates unique email, checks optional `idempotencyKey`, creates Firebase Auth user (`email`, `password` or strong random token, `displayName`, `disabled: false`), sets custom claims `{ role: authRole, staffId }`, writes `staff/{staffId}` (`disabled: false`) + `auditLogs` + `activityLogs` (rolls back Auth user on failure), and optionally queues password setup email via `MAIL_COLLECTION`. |
| `updateStaffAccount` | `admin` | `{ staffId, patch: { name?, email?, authRole?, role?, department?, shift?, status?, disabled? } }` | `{ staffId }` | TX: blocks self-demotion/self-disablement and guards against disabling/demoting the last enabled Admin (`failed-precondition`). Updates `staff/{staffId}`, syncs Auth `email`/`displayName`/`disabled`, updates claims when `authRole` changes, and calls `revokeRefreshTokens(uid)` on role, email, or `disabled` change. Writes `auditLogs` + `activityLogs`. |
| `resendStaffPasswordSetupEmail` | `admin` | `{ staffId }` | `{ staffId, sent }` | TX: verifies enabled target staff with email, logs `staff_password_reset_sent` in `auditLogs` + `activityLogs`, and generates/queues password reset email via `MAIL_COLLECTION` when configured. |

### 4.5 Workflow Stages, Settings, Projections & Scheduled Maintenance

| Function | Caller | Input | Output | Atomic Server Actions |
|---|---|---|---|---|
| `addWorkflowStage` | `admin` | `{ name, description?, idempotencyKey? }` | `{ stageId }` | TX: enforces optional `idempotencyKey`, computes next `orderIndex`, creates `workflowStages/{id}`, writes `auditLogs` + `activityLogs`. |
| `renameWorkflowStage` | `admin` | `{ stageId, name, description? }` | `{ stageId }` | TX: updates stage `name`/`description`, writes `auditLogs` + `activityLogs`. |
| `moveWorkflowStageOrder` | `admin` | `{ stageId, direction: 'up' \| 'down' }` | `{ orderedStageIds }` | TX: swaps `orderIndex` with adjacent stage atomically, writes `auditLogs` + `activityLogs`. |
| `deleteWorkflowStage` | `admin` | `{ stageId }` | `{ fallbackStageId, migratedOrdersCount }` | Rejects if total stages `<= 2` (`failed-precondition`). Releases occupied `cuttingTables` if deleting the Cutting stage, migrates active `orders` & `customerOrders` to fallback stage (using single TX for `<= 420` ops or chunked batches of `<= 380` ops for large backlogs), re-indexes remaining stages `0..N-1`, writes `auditLogs` + `activityLogs`. |
| `resetWorkflowStages` | `admin` | `{}` | `{ stagesCount: 9 }` | Restores canonical 9 `DEFAULT_STAGES` (`orderIndex: 0..8`), deletes custom stages, migrates orders on removed stages to `stg-order-placed` (releasing occupied cutting tables if `stg-cutting` orders moved and splitting >420-op writes safely), writes `auditLogs` + `activityLogs`. |
| `updateFactorySettings` | `admin` | `{ factoryName?, unitCode?, dailyCapacityUnits?, defaultLeadTimeDays?, qualityTargetPercent?, notifyOnStageDelay?, customerPortalPublicTracking? }` | `{ updatedAt }` | TX: updates `factorySettings/default`, writes `auditLogs` + `activityLogs`. |
| `updateGarmentSizes` | `admin` | `{ garmentSizes: string[] }` | `{ garmentSizes }` | TX: validates non-empty case-insensitive unique array of size labels (`1..50`), updates `factorySettings/default.garmentSizes`, writes `auditLogs` + `activityLogs`. |
| `rebuildCustomerProjections` | `admin` | `{ orderId? }` | `{ rebuiltCount }` | Reads `orders` (and `archivedOrders` or single `orderId`) and rewrites `customerOrders/{id}` strictly with the 17 allowed projection fields (and cleans orphan projections on full rebuild). Writes `auditLogs` + `activityLogs`. |
| `cleanupOrphanedStorageFiles` | Scheduled (`every day 02:30` IST) | None (`onSchedule`) | Log summary | Scans Storage `orders/` and deletes files older than 24h (`graceMs`) not referenced in any active `orders` or `archivedOrders` doc. |

*(Note: `resetDemo` from `FRONTEND_CONTEXT.md` is intentionally excluded in production per D11.)*

---

## 5. Custom Claims Model & Authentication Flows

### 5.1 Custom Claims Schema (`D3`)

```json
// Admin or Staff
{ "role": "admin" | "staff", "staffId": "stf-..." }

// Customer
{ "role": "customer", "customerId": "cust-..." }
```

### 5.2 Factory CRM Auth Flow (`apps/factory` — `D8`)

1. **Email-Only Sign In**: `LoginPage.jsx` signs in with `signInWithEmailAndPassword(auth, email, password)` (removing username-only login and hardcoded demo logins).
2. **Remember Me**: Selects `browserLocalPersistence` when checked vs `browserSessionPersistence` when unchecked before calling `signInWithEmailAndPassword`.
3. **Password Reset**: `Forgot Password?` invokes `sendPasswordResetEmail(auth, email)`.
4. **Session Validation**: After sign-in, client reads `user.getIdTokenResult()` and verifies `claims.role === 'admin' || claims.role === 'staff'` (and matches the chosen login tab if applicable; otherwise shows role mismatch/unauthorized error and signs out).
5. **Revocation**: When Admin changes a staff member's `authRole` or deactivates them via `updateStaffAccount`, Cloud Functions update custom claims and call `getAuth().revokeRefreshTokens(uid)`.

### 5.3 Customer Portal Auth Flow (`apps/customer` — `D9`)

1. **Phone OTP Sign In**: User enters 10-digit mobile number; client normalizes to `+91<10digits>` (or E.164) and completes Firebase Phone Auth (`RecaptchaVerifier` + `signInWithPhoneNumber`).
2. **Claim Binding (`claimCustomerAccess`)**: Immediately after OTP verification, client calls `claimCustomerAccess()`. The server extracts `request.auth.token.phone_number`, normalizes to last 10 digits (`phoneNormalized`), verifies a unique customer record exists with `portalEnabled === true`, stores `authUid` on `customers/{customerId}`, and sets `{ role: 'customer', customerId }`.
3. **Token Refresh**: Client calls `user.getIdToken(true)` to obtain the fresh custom claims, then subscribes to `customerOrders` (`where('customerId', '==', customerId)`) and `workflowStages`.
4. **Portal Disablement**: Disabling `portalEnabled` in `updateCustomer` clears the user's claims and calls `revokeRefreshTokens(authUid)` so active customer sessions are rejected on token refresh.

---

## 6. Cloud Storage Layout & Upload Rules (`D6`)

- **Bucket Region**: `asia-south1`.
- **Paths**:
  - `orders/{orderId}/images/{imageId}` — Accepted MIME types: `image/png`, `image/jpeg`, `image/webp`; max size **5 MiB** (`5 * 1024 * 1024` bytes).
  - `orders/{orderId}/documents/{documentId}` — Accepted MIME type: `application/pdf`; max size **10 MiB** (`10 * 1024 * 1024` bytes).
- **Access**: Only `admin` and `staff` (`request.auth.token.role in ['admin', 'staff']`) may read, upload, update, or delete files. Customers and unauthenticated users are denied at all paths.
- **Firestore Metadata Contract**:
  - `OrderImage`: `{ imageId, label, mimeType, storagePath, url, uploadedAt }`
  - `OrderDocument`: `{ documentId, fileName, fileSize, mimeType, storagePath, url, uploadedAt }`
  - Copied from `orders/{orderId}` to `archivedOrders/{orderId}` upon dispatch; never copied to `customerOrders/{orderId}`.

---

## 7. Composite Indexes & Query Mapping (`firestore.indexes.json`)

*(Single-field indexes such as `workflowStages.orderIndex`, `customers.phoneNormalized`, `staff.uid`, `activityLogs.timestamp`, and `auditLogs.timestamp` are auto-managed by Firestore.)*

| Collection | Indexed Fields | Frontend View / Query Served |
|---|---|---|
| `orders` | `customerId ASC, createdAt DESC` | `CustomersView` Customer Detail modal ("Related Orders") |
| `orders` | `stageId ASC, cuttingTableId ASC` | `CollectionLineView` (`stageId == cuttingStageId && cuttingTableId == null`) |
| `orders` | `assignedStaffId ASC, stageId ASC` | `StaffView` & `ReportsView` (Staff Workload & Assigned Orders) |
| `orders` | `attentionFlag ASC, dueDate ASC` | `OverviewView` ("Attention" panel sorted by nearest deadline) |
| `orders` | `stageId ASC, dueDate ASC` | `OrdersView` & `ProductionView` stage columns sorted by due date |
| `customerOrders` | `customerId ASC, createdAt DESC` | `CustomerPortalView` live order list (`where('customerId', '==', cid).orderBy('createdAt', 'desc')`) |
| `customerOrders` | `customerId ASC, status ASC, createdAt DESC` | `CustomerPortalView` active vs dispatched filtering |
| `archivedOrders` | `dispatchYear ASC, dispatchedAt DESC` | `OrderHistoryView` Level 1 Annual view & KPIs |
| `archivedOrders` | `dispatchYear ASC, dispatchMonth ASC, dispatchedAt DESC` | `OrderHistoryView` Level 2 Monthly view & month filter |
| `archivedOrders` | `dispatchDateKey ASC, dispatchedAt DESC` | `OrderHistoryView` Level 3 Daily order list & date filter |
| `archivedOrders` | `customerId ASC, dispatchedAt DESC` | Repeat customer dispatched order lookup |
| `archivedOrders` | `productType ASC, dispatchedAt DESC` | `OrderHistoryView` category filter across years |
| `archivedOrders` | `dispatchYear ASC, productType ASC, dispatchedAt DESC` | `OrderHistoryView` year + product category filter |
| `cuttingTables` | `isActive ASC, tableNumber ASC` | `CuttingTablesView` active table grid ordered by `tableNumber` |
| `cuttingTables` | `isActive ASC, status ASC, tableNumber ASC` | `AssignCuttingTableModal` & `CuttingTablesView` status filter pills |
| `auditLogs` | `actorStaffId ASC, timestamp DESC` | `AuditTrailView` Staff dropdown filter |
| `auditLogs` | `category ASC, timestamp DESC` | `AuditTrailView` Category dropdown filter |
| `auditLogs` | `actionType ASC, timestamp DESC` | `AuditTrailView` Action Type dropdown filter |
| `auditLogs` | `category ASC, actionType ASC, timestamp DESC` | `AuditTrailView` combined Category + Action Type filter |
| `customerMessages` | `customerId ASC, createdAt DESC` | Admin inbox filtered by customer |
| `customerMessages` | `orderId ASC, createdAt DESC` | Admin inbox / order drawer messages for an order |
| `customerMessages` | `status ASC, createdAt DESC` | Admin unread (`'new'`) customer inquiries queue |

---

## 8. Assumptions

1. **Indian Phone Normalization**: Customer mobile numbers are normalized using the trailing 10 digits (`phone.replace(/\D/g, '').slice(-10)`), matching `CustomerLoginPage.jsx` (`normalizeDigits`) and demo `+91` numbers; duplicate `phoneNormalized` values across portal-enabled customers are rejected.
2. **Order Media Lifecycle**: Uploading files directly to Storage from `apps/factory` happens before (or immediately followed by) `createOrder` / `updateOrder` / `markOrderDispatched` committing metadata to Firestore; `deleteOrder` performs best-effort Storage cleanup outside the Firestore transaction.
3. **Staff Profile Self-Display**: Because `staff` collection reads are restricted to `admin` only, `staff` users read their own identity (`staffId`, `email`, `displayName`, `role` claim) from Firebase Auth `IDTokenResult` + optional profile fields returned on sign-in / callable response (or a lightweight `getMyStaffProfile` helper in Step 2 if `department`/`shift` is needed in Settings).
4. **Pagination on High-Volume History/Audit Collections**: `OrderHistoryView` and `AuditTrailView` will switch from loading all documents in `localStorage` to year/month/filter-scoped Firestore queries in Step 3 using the composite indexes defined above.
5. **Emulator Java Requirement**: Running Firebase Firestore and Storage Emulators locally requires Java 21+ (`JAVA_HOME` / `java` on `PATH`); cloud deployment of functions/rules does not require local Java.
