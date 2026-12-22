# FRONTEND_CONTEXT.md — AthleitPRO Dual-Frontend Backend Specification

> **Purpose**: Exhaustive, factual analysis of the AthleitPRO frontend monorepo (`apps/factory` and `apps/customer`) so a backend engineer can design and implement the complete Firebase + Firestore + Cloud Storage + Cloud Functions backend without reading the frontend source or guessing any field, workflow, or permission rule.
>
> **Note on Secrets**: All demo passwords and OTP literals present in the frontend mock login screens are intentionally redacted in this document.

---

## 1. PROJECT OVERVIEW

### What the Product Is & Business Domain
**AthleitPRO** (`BE FEARLESS`) is a garment and athletic uniform manufacturing operations suite built for an Indian sportswear/uniform manufacturing factory (default unit in demo data: `AthleitPRO Manufacturing Unit — Mumbai`, code `AP-MUM-01`). It handles B2B/institutional apparel orders across **sports academies, corporate uniforms, school uniforms, event apparel, athleisure, and teamwear distributors** for four product types: `T-shirt`, `Tracks`, `Shorts`, and `Jacket`.

The repository contains **two independent React SPAs** intended to connect to **one shared Firebase project**:

1. **Factory CRM (`apps/factory`)** — Internal operations portal used by **Factory Operations Admins** and **Factory Staff** (Production Floor Leads, Designers & Print Specialists, Cutting Masters, QA & Dispatch Coordinators). Manages order booking (with `HALF`/`FULL` sleeve garment size matrices), production stage progression, cutting queue ("Collection Line"), physical cutting table allocation, dispatched order archiving ("Order History"), customer accounts, staff accounts, operational reports, staff audit logs, and factory settings.
2. **Customer Order Tracking Portal (`apps/customer`)** — External, customer-facing portal where B2B clients/parties sign in with their registered 10-digit mobile number (designed for Mobile OTP) to track live manufacturing stages, read customer-visible progress notes, view order quantities/delivery dates, and send inquiries about their orders.

### Tech Stack & Versions

| Layer | Technology / Library | Version | Source File |
|---|---|---|---|
| Monorepo | npm workspaces (`apps/*`) | `athelitpro-monorepo@1.0.0` | `/package.json` |
| Framework | React + ReactDOM | `^19.3.1` | `/apps/factory/package.json`, `/apps/customer/package.json` |
| Language | JavaScript (ES Modules, JSX — no TypeScript) | ESNext | `apps/*/src/**/*.jsx` |
| Build Tool | Vite + `@vitejs/plugin-react` | `^8.4.0` / `^6.3.0` | `/apps/*/package.json` |
| Icons | `lucide-react` | `^1.85.0` | `/apps/*/package.json` |
| UI / Styling | Custom CSS tokens + component CSS (no Tailwind, no MUI/Ant/shadcn) | Custom | `tokens.css`, `global.css`, `ui.css`, `CrmViews.css`, `LoginPage.css`, `AppShell.css`, `CustomerPortalView.css` |
| State Management | React `useState` / `useEffect` / `useMemo` in root `App.jsx` | Built-in | `/apps/factory/src/App.jsx`, `/apps/customer/src/App.jsx` |
| Routing | State-based view switching (`activePage` string; no `react-router-dom`) | N/A | `/apps/factory/src/App.jsx` |
| Form Handling | Native controlled HTML `<form>` & React `useState` (no Formik/RHF/Zod) | Built-in | All form components |
| Persistence (Current) | Browser `localStorage` (`athelitpro_crm_state_v7`) in factory; static JS array in customer | Browser API | `/apps/factory/src/services/crmRepository.js`, `/apps/customer/src/data/mockCustomerOrders.js` |
| Package Manager | `npm` (`bun.lock` also exists in root from earlier tooling) | Node.js | `/package.json` |
| Firebase SDK | **Not installed yet** in either app's `package.json`; only config helpers exist | N/A | `/shared/firebase/firebaseConfig.js` |

---

## 2. FOLDER STRUCTURE

*(Excludes `node_modules/` and `dist/` build output.)*

```text
/
├── .env.example                                  # Template of VITE_FIREBASE_* environment variables
├── CONTEXT.md                                    # Existing architecture & frontend overview notes
├── DEPLOYMENT.md                                 # Dual-Vercel deployment instructions
├── FRONTEND_CONTEXT.md                           # This exhaustive backend-handoff specification
├── README.md                                     # Minimal repository title
├── bun.lock                                      # Legacy lockfile from original repository
├── package.json                                  # Root monorepo workspace & dev/build scripts
├── backend/                                      # Empty directory reserved for future backend code
├── firebase/
│   └── README.md                                 # Placeholder notes for rules & Cloud Functions
├── shared/
│   └── firebase/
│       ├── firebaseConfig.js                     # Reads VITE_FIREBASE_* env vars & validates config
│       └── index.js                              # Exports config helpers & FIRESTORE_COLLECTIONS enum
└── apps/
    ├── factory/                                  # Factory Management CRM (Admin & Staff)
    │   ├── index.html                            # HTML entry, Google Fonts, title/favicon
    │   ├── package.json                          # Dependencies & Vite scripts for factory app
    │   ├── vite.config.js                        # Vite config (0.0.0.0:3000, allowedHosts: true)
    │   ├── public/brand/                         # Brand PNGs (lockup, mark, tagline, wordmark)
    │   └── src/
    │       ├── main.jsx                          # React root mount + global CSS imports
    │       ├── App.jsx                           # Central state store, all CRUD handlers, role-based nav/render
    │       ├── styles/
    │       │   ├── tokens.css                    # CSS custom properties (colors, radii, shadows)
    │       │   └── global.css                    # Base typography & reset rules
    │       ├── services/
    │       │   └── crmRepository.js              # localStorage persistence, search, ID gen, CSV/PDF export
    │       ├── data/
    │       │   ├── demoData.js                   # Stages, product types, sizes, initial customers/staff/orders/tables/settings
    │       │   ├── orderHistoryData.js           # Initial 5 archived/dispatched orders (2026–2027)
    │       │   └── auditTrailData.js             # AUDIT_CATEGORIES & 13 initial audit log records
    │       ├── components/
    │       │   ├── layout/
    │       │   │   ├── AppShell.jsx              # Sidebar, mobile drawer, topbar search (Ctrl+K), user badge, sign out
    │       │   │   └── AppShell.css              # Layout & sidebar styles
    │       │   ├── orders/
    │       │   │   └── OrderDetailModal.jsx      # Right slide-over drawer for editing/advancing/dispatching orders
    │       │   ├── cutting/
    │       │   │   └── AssignCuttingTableModal.jsx # Table picker modal enforcing 1-order-per-table & 2-step reassign
    │       │   ├── history/
    │       │   │   └── ArchivedOrderDetailDrawer.jsx # Read-only drawer for dispatched orders + image lightbox
    │       │   ├── audit/
    │       │   │   └── AuditDetailDrawer.jsx     # Read-only drawer showing audit actor, diff & description
    │       │   └── ui/
    │       │       ├── Badge.jsx                 # Status pill badge (neutral, blue, dark, success, warning, danger)
    │       │       ├── BrandLogo.jsx             # Renders mark, horizontal, or lockup PNGs
    │       │       ├── Button.jsx                # Primary, dark, secondary, ghost, danger, success buttons
    │       │       ├── Card.jsx                  # Card wrapper with title, subtitle, actions
    │       │       ├── Input.jsx                 # Label + icon + input + trailing slot + inline error
    │       │       ├── Modal.jsx                 # Portal modal (variant="modal" or slide-over "drawer")
    │       │       ├── ProductTypeIcon.jsx       # Custom SVGs for T-shirt, Tracks, Shorts, Jacket
    │       │       ├── StageProgress.jsx         # Linear progress bar + current stage/percent label
    │       │       └── ui.css                    # Shared UI primitive styles
    │       └── pages/
    │           ├── LoginPage.jsx                 # Staff/Admin split login screen + demo helpers + forgot password modal
    │           ├── LoginPage.css                 # Animated login page styling
    │           ├── CrmViews.css                  # Shared styles for all CRM pages & matrices
    │           ├── OverviewView.jsx              # Dashboard: hero CTA, 6 KPIs, flow bar, attention, progress, charts, feed
    │           ├── OrdersView.jsx                # Kanban board & table list with party filter pills
    │           ├── NewOrderView.jsx              # Admin order booking form + per-garment size matrix + live summary
    │           ├── CollectionLineView.jsx        # Queue of unassigned Cutting-stage orders waiting for a table
    │           ├── CuttingTablesView.jsx         # Physical cutting tables grid with start/pause/resume/complete/reassign
    │           ├── ProductionView.jsx            # Stage-filterable production board & list view
    │           ├── WorkflowStagesView.jsx        # Admin CRUD/reorder/reset for production stages
    │           ├── OrderHistoryView.jsx          # Year/Month/Day drilldown & search for dispatched orders + CSV/PDF export
    │           ├── CustomersView.jsx             # Admin customer directory, portal toggle, add customer & detail modal
    │           ├── StaffView.jsx                 # Admin staff directory, add staff & status cycling
    │           ├── ReportsView.jsx               # Admin KPIs, stage distribution, customer summary & staff workload
    │           ├── AuditTrailView.jsx            # Admin filterable staff activity log viewer
    │           └── SettingsView.jsx              # Account profile, reset demo, admin sizes, cutting tables & unit config
    └── customer/                                 # Independent Customer Order Tracking Portal
        ├── index.html                            # HTML entry, Google Fonts, title/favicon
        ├── package.json                          # Dependencies & Vite scripts for customer app
        ├── vite.config.js                        # Vite config (port: 5174)
        ├── public/brand/                         # Brand PNGs
        └── src/
            ├── main.jsx                          # React root mount
            ├── App.jsx                           # Holds customerUser state & passes static mock orders/stages
            ├── styles/
            │   ├── tokens.css                    # CSS variables
            │   └── global.css                    # Base typography & reset
            ├── data/
            │   └── mockCustomerOrders.js         # CUSTOMER_STAGES, MOCK_CUSTOMERS, MOCK_CUSTOMER_ORDERS
            ├── components/ui/                    # Badge, BrandLogo, Button, Input, Modal, ui.css
            └── pages/
                ├── CustomerLoginPage.jsx         # 10-digit mobile OTP login + one-click demo customer buttons
                ├── CustomerPortalView.jsx        # Customer order switcher, live stage timeline & message modal
                └── CustomerPortalView.css        # Customer portal styling
```

---

## 3. ROUTES / PAGES

Neither app uses URL routing (`react-router-dom`). Navigation is controlled via React state (`user` + `activePage` in `apps/factory/src/App.jsx`, and `customerUser` in `apps/customer/src/App.jsx`).

### A. Factory App (`apps/factory`)

| View / `activePage` ID | Component File | Access | Purpose & Behavior |
|---|---|---|---|
| *(unauthenticated)* | `apps/factory/src/pages/LoginPage.jsx` | Public | Split-screen Staff/Admin login, show/hide password, Remember Me checkbox, Forgot Password modal, 4 one-click demo fill buttons. |
| `'overview'` | `apps/factory/src/pages/OverviewView.jsx` | `admin`, `staff` | Default landing page after login. Greeting, quick hero CTA, 6 KPIs, stage flow bar, Attention list, Active Floor Progress rings, Orders by Stage chart, Top Customers, Floor Team, Live Activity feed. |
| `'orders'` | `apps/factory/src/pages/OrdersView.jsx` | `admin`, `staff` | Active orders in 5-col Board or Table List view; party filter pills, search, `+ New order` (Admin only), click card/row to open `OrderDetailModal`. |
| `'new-order'` | `apps/factory/src/pages/NewOrderView.jsx` | `admin` only | Full-page order creation form: Existing/New party toggle, order/bill numbers, staff/booking/delivery dates, auto-priority, multi-product selection, per-product `HALF`/`FULL` size matrices, optional design image upload, floor notes, sticky summary card. |
| `'collection-line'` | `apps/factory/src/pages/CollectionLineView.jsx` | `admin`, `staff` | Lists orders in the Cutting stage where `cuttingTableId` is unset. Shows available table count badge and **Assign Cutting Table** button per row. |
| `'cutting-tables'` | `apps/factory/src/pages/CuttingTablesView.jsx` | `admin`, `staff` | 5 KPI cards + status filter tabs + grid of active cutting tables (`Table 01`..`N`). Start, Pause, Resume, Complete Cutting, and Reassign Table controls. |
| `'production'` | `apps/factory/src/pages/ProductionView.jsx` | `admin`, `staff` | Production Board/List view with stage filter pills, search, cutting table status meta on cutting-stage cards, click to open `OrderDetailModal`. |
| `'stages'` | `apps/factory/src/pages/WorkflowStagesView.jsx` | `admin` only | Reorder, rename/edit description, add, delete (min 2), or reset default workflow stages. |
| `'order-history'` | `apps/factory/src/pages/OrderHistoryView.jsx` | `admin`, `staff` | 3-level drilldown (Year → Month → Day → Orders) + search/filter mode for dispatched orders (`archivedOrders`), CSV & Print-PDF export, opens `ArchivedOrderDetailDrawer`. |
| `'customers'` | `apps/factory/src/pages/CustomersView.jsx` | `admin` only | Searchable customer table, **Add Customer** modal, row click opens **Customer Detail Modal** (toggle `portalEnabled`, `+ New Order` shortcut, related active orders table). |
| `'staff'` | `apps/factory/src/pages/StaffView.jsx` | `admin` only | Staff table showing role, department, shift, clickable assigned order badges, clickable status pill (`Active` → `On Leave` → `Off Shift`), and **Add Staff Member** modal. |
| `'reports'` | `apps/factory/src/pages/ReportsView.jsx` | `admin` only | 4 KPI cards, Orders by Manufacturing Stage bars, Customer Order Summary table, Staff Workload list. |
| `'audit-trail'` | `apps/factory/src/pages/AuditTrailView.jsx` | `admin` only | 4 KPI cards, multi-filter toolbar (search, staff, category, action type, date range), activity list, opens `AuditDetailDrawer`. |
| `'settings'` | `apps/factory/src/pages/SettingsView.jsx` | `admin`, `staff` (partial) | All users: Account Profile (read-only) + **Reset Workspace Data**. Admin only: **Edit Sizes**, **Cutting Tables Management**, **Factory Unit Configuration**. |

### B. Customer App (`apps/customer`)

| View State | Component File | Access | Purpose & Behavior |
|---|---|---|---|
| `customerUser === null` | `apps/customer/src/pages/CustomerLoginPage.jsx` | Public | 10-digit mobile lookup → Send OTP → 6-digit OTP verification + Quick Demo Access buttons. |
| `customerUser !== null` | `apps/customer/src/pages/CustomerPortalView.jsx` | `customer` only | Scoped to `o.customerId === user.customerId`. Multi-order selector tabs + search, live status hero, specs chips, vertical production timeline, **Message us** inquiry modal, **Sign Out**. |

---

## 4. USER ROLES & AUTHENTICATION

### Roles Visible in Code

1. **`admin`** (Factory Operations Admin) — Full factory CRM access.
2. **`staff`** (Factory Staff) — Production floor, orders, collection line, cutting tables, order history, and account profile only.
3. **`customer`** (Customer Portal User) — External B2B party contact tracking only their own organization's orders.

### Authentication Flows & Current Mock Logic

#### 1. Factory CRM Auth (`apps/factory/src/pages/LoginPage.jsx`)
- **UI Controls**:
  - Role pill tab toggle: `'staff'` (`Staff Login`) vs `'admin'` (`Admin Login`), defaults to `'admin'`.
  - `Email or Username` (`id="login-identifier"`, text input, accepts email or username case-insensitively).
  - `Password` (`id="login-password"`, password/text toggle, min 4 characters validation).
  - `Remember me` checkbox (`rememberMe` state — **currently unused**, does not persist session across page reloads).
  - `Forgot Password?` button → opens `Reset Password` modal (`forgotEmail` validated for non-empty and `@`; displays demo confirmation `"Reset instructions queued (Demo)"`).
  - **Demo Helper Buttons**: One-click fill for Admin and 3 Staff accounts.
- **Current Mock Accounts (Hardcoded in `LoginPage.jsx`)**:
  - **Admin**: identifier `admin@athelitpro.com` (or `admin` or `arjun.m`) | password `[redacted]` → emits `{ role: 'admin', staffId: 'stf-5', name: 'Arjun Menon', email: 'admin@athelitpro.com', title: 'Factory Operations Admin' }`.
  - **Staff 1**: `staff@athelitpro.com` / `suresh.p` | password `[redacted]` → `{ role: 'staff', staffId: 'stf-1', name: 'Suresh Patil', email: 'staff@athelitpro.com', title: 'Production Floor Lead' }`.
  - **Staff 2**: `priya@athelitpro.com` / `priya.s` | password `[redacted]` → `{ role: 'staff', staffId: 'stf-2', name: 'Priya Sharma', email: 'priya@athelitpro.com', title: 'Designer & Print Specialist' }`.
  - **Staff 3**: `imran@athelitpro.com` / `imran.k` | password `[redacted]` → `{ role: 'staff', staffId: 'stf-3', name: 'Imran Shaikh', email: 'imran@athelitpro.com', title: 'Cutting Master' }`.
  - *(Note: `stf-4` Kavita Verma exists in `INITIAL_STAFF` in `demoData.js` but has no entry in `DEMO_STAFF_ACCOUNTS` in `LoginPage.jsx`, and newly created staff in `StaffView` cannot log in under the current mock.)*
- **Sign Out**: `handleLogout()` in `apps/factory/src/App.jsx` resets `user`, `searchQuery`, and `selectedOrderId` to `null` / `''`.

#### 2. Customer Portal Auth (`apps/customer/src/pages/CustomerLoginPage.jsx`)
- **Flow (Prepared for Firebase Phone Auth)**:
  1. User enters mobile number (`id="cp-mobile"`). `normalizeDigits` strips non-digits and takes the last 10 digits (`val.replace(/\D/g, '').slice(-10)`). Validation requires `digits.length >= 10`.
  2. Looks up matching customer in `customers` by comparing `normalizeDigits(c.phone) === digits`.
  3. If found, switches to OTP step (`otpSent = true`) and pre-fills a hardcoded 6-digit demo OTP `[redacted]`.
  4. On **Verify & View Orders**, checks `otpCode.trim()` equals the hardcoded demo OTP and calls `onLogin({ role: 'customer', name: matched.contactPerson, phone: matched.phone, customerId: matched.id, customerName: matched.name })`.
  5. **Quick Demo Access**: Renders one button per customer in `MOCK_CUSTOMERS` that logs in immediately without OTP.
- **Sign Out**: `onLogout={() => setCustomerUser(null)}` in `apps/customer/src/App.jsx`.

### Permission Matrix

| Resource / Action | `admin` | `staff` | `customer` |
|---|---|---|---|
| **Overview Dashboard** (view KPIs, flow, feed) | View | View | No access |
| **Overview Hero CTA** | `+ New order` | `Open production floor board` | No access |
| **Active Orders** (view board/list, search, open drawer) | View | View | Read own orders (customer-safe fields only) |
| **Create New Order (`NewOrderView`)** | Create | **Denied** | **Denied** |
| **Edit Order Stage / Qty / Notes / Media / Attention Flag** | Edit | Edit | **Denied** |
| **Change `Assigned Staff` on Order** | Edit | Read-only display | **Denied** |
| **Delete Order** | Delete | **Denied** | **Denied** |
| **Mark Order as Dispatched** (archive to Order History) | Execute | Execute | **Denied** |
| **Collection Line & Cutting Tables** (Assign / Reassign / Start / Pause / Resume / Complete) | Full access | Full access | **Denied** |
| **Workflow Stages** (Add / Rename / Reorder / Delete / Reset) | Full access | **Denied** (not in nav) | **Denied** |
| **Order History** (Browse dispatched archive, CSV/PDF export) | View & Export | View & Export | **Denied** (not in Customer Portal) |
| **Customers** (View, Add, Enable/Disable Portal) | Full access | **Denied** | **Denied** |
| **Staff** (View, Add, Cycle Status) | Full access | **Denied** | **Denied** |
| **Reports** | View | **Denied** | **Denied** |
| **Audit Trail** | View | **Denied** | **Denied** |
| **Settings — Account Profile & Reset Workspace Data** | View / Reset | View / Reset | **Denied** |
| **Settings — Edit Sizes, Cutting Tables Mgmt, Factory Unit Config** | Full access | **Denied** | **Denied** |
| **Customer Portal — Message Factory Team** | N/A | N/A | Submit inquiry |

### Route Guards / Protection Logic
- **Factory `App.jsx`**:
  - Unauthenticated guard: `if (!user) return <LoginPage onLogin={handleLogin} />;`
  - Navigation array `navItems` is built conditionally via `if (user.role === 'admin') ... else if (user.role === 'staff') ...`.
  - Page rendering guards: `currentNav.id === 'new-order' && user.role === 'admin'`, `customers`, `staff`, `reports`, `audit-trail`, and `stages` all check `user.role === 'admin'`; otherwise fallback `navItems.find(...) || navItems[0]` routes back to `'overview'`.
  - Component-level guards: `isAdmin = userRole === 'admin'` hides **Delete Order** and locks **Assigned Staff** dropdown in `OrderDetailModal.jsx`; hides `+ New order` in `AppShell.jsx`, `OrdersView.jsx`, `ProductionView.jsx`; hides admin shortcuts in `OverviewView.jsx`; hides 3 admin cards in `SettingsView.jsx`.
- **Customer `App.jsx` & `CustomerPortalView.jsx`**:
  - `if (!customerUser) return <CustomerLoginPage ... />`
  - `const customerOrders = orders.filter((o) => o.customerId === user.customerId);` (must be enforced server-side in Firestore Security Rules!).

---

## 5. DATA MODELS

### 5.1 Entity: `Order` (Active Orders — `orders`)

**Source**: `apps/factory/src/data/demoData.js`, `NewOrderView.jsx`, `OrderDetailModal.jsx`, `App.jsx`.

| Field | Type | Req? | Allowed Values / Default | Notes & Relationships |
|---|---|---|---|---|
| `id` | `string` | Required | Unique uppercase e.g. `'ORD-2401'` | Primary key & display Order Number (`resolveNextOrderId`) |
| `billNo` | `string` | Required in form | Uppercase e.g. `'AP-1081'` | Bill/invoice reference number |
| `customerId` | `string` | Required | FK → `customers.id` | Auto-created if New Party entered |
| `customerName` | `string` | Required | String (Party Name) | Always primary bold display title; never used as PK |
| `productType` | `string` | Required | `'T-shirt'`, `'Tracks'`, `'Shorts'`, `'Jacket'`, or `'T-shirt + Shorts'` | Multi-select joined by `' + '` in `NewOrderView` |
| `productTypes` | `string[]` | Optional | Subset of `PRODUCT_TYPES` | Set by `NewOrderView` |
| `title` | `string` | Required | Default: `${partyName} ${productSummaryLabel}` | Order product title |
| `designer` | `string` | Optional | Default `'Priya Sharma'` | Staff name string (free text in `NewOrderView`) |
| `cuttingMaster` | `string` | Optional | Default `'Imran Shaikh'` | Staff name string; matched against `staffList` on create |
| `orderPlacedBy` | `string` | Optional | Default `customer.contactPerson` or `partyName` | Contact person placing order |
| `partyBookingDate` | `string (YYYY-MM-DD)` | Optional | Default today | Date party placed booking |
| `factoryBookingDate` | `string (YYYY-MM-DD)` | Optional | Default today | Date factory logged booking |
| `dueDate` | `string (YYYY-MM-DD)` | Required | Delivery target date | Used for auto-priority & `Due this week` KPI |
| `createdAt` | `string (YYYY-MM-DD)` | Required | Today's ISO date | Set on creation |
| `updatedAt` | `string (ISO-8601)` | Auto | `new Date().toISOString()` | Updated on every mutation |
| `sizeGrid` | `SizeGrid` | Required | `{ half: Record<size, number>, full: Record<size, number> }` | Combined size matrix across garment sizes |
| `garmentItems` | `Array<GarmentItem>` | Optional | `[{ productType, sizeGrid, qty }]` | Added by `NewOrderView` when multi-garment matrices entered |
| `items` | `Array<OrderItem>` | Required | `[{ sku, name, productType?, qty, sizeGrid?, category?, specs? }]` | Line items |
| `totalQty` | `number` | Required (`> 0`) | Sum of `sizeGrid.half` + `sizeGrid.full` | Computed via `computeSizeTotals` |
| `stageId` | `string` | Required | FK → `workflowStages.id` | Default `stages[0].id` (`'stg-order-placed'`) |
| `stageHistory` | `Array<StageHistoryItem>` | Optional | `[{ stageId, stageName, status: 'Completed', completedAt }]` | Appended whenever order exits a stage |
| `priority` | `'Normal' \| 'High' \| 'Urgent'` | Required | Auto-computed or `'Urgent'` override | `<=1d`: Urgent, `<=3d`: High, else Normal |
| `assignedStaffId` | `string` | Optional | FK → `staff.id` or `''` | Matched from `cuttingMaster` or `staffList[0].id` |
| `cuttingTableId` | `string \| null` | Optional | FK → `cuttingTables.id` or `null` | Non-null only when assigned to a table |
| `cuttingStatus` | `CuttingProgressStatus` | Optional | `'Pending' \| 'In Progress' \| 'Paused' \| 'Completed'` | `CUTTING_PROGRESS_STATUSES` |
| `cuttingQueuedAt` | `string (ISO-8601)` | Optional | Timestamp | Set when order enters Cutting stage |
| `cuttingAssignedAt` | `string (ISO-8601) \| null` | Optional | Timestamp | Set when table assigned/reassigned |
| `cuttingStartedAt` | `string (ISO-8601) \| null` | Optional | Timestamp | Set when cutting starts |
| `cuttingCompletedAt` | `string (ISO-8601)` | Optional | Timestamp | Set when cutting completes |
| `attentionFlag` | `boolean` | Required | Default `false` | Drives Overview Attention card & sidebar badge |
| `attentionReason` | `string` | Optional | Default `''` | Note: UI editor removed in `OrderDetailModal`, cleared when `attentionFlag` unchecked |
| `internalNotes` | `string` | Optional | Default `''` | Factory-only notes (entered in `NewOrderView`; **never expose to customer**) |
| `customerNote` | `string` | Optional | Default `'Order received and queued for production.'` | Visible to customer in Customer Portal; auto-updated on stage move |
| `designImage` | `string` | Optional | Base64 Data URL (future: Storage URL) | Primary thumbnail image (**factory-only**) |
| `designImageName` | `string` | Optional | Filename string | Original filename |
| `images` | `Array<OrderImage>` | Optional | `[{ imageId, label, mimeType, url, uploadedAt }]` | Multi-image attachments (**factory-only**) |
| `documents` | `Array<OrderDocument>` | Optional | `[{ documentId, fileName, fileSize, mimeType, dataUrl, uploadedAt }]` | Multi-PDF attachments (**factory-only**) |

**Sample Record (`INITIAL_ORDERS` in `apps/factory/src/data/demoData.js`)**:
```json
{
  "id": "ORD-2404",
  "billNo": "AP-1084",
  "customerId": "cust-4",
  "customerName": "Crestwood International School",
  "productType": "Tracks",
  "title": "Inter-House Stretch Tracks",
  "designer": "Priya Sharma",
  "cuttingMaster": "Imran Shaikh",
  "orderPlacedBy": "Ananya Kulkarni",
  "partyBookingDate": "2026-11-28",
  "factoryBookingDate": "2026-11-29",
  "dueDate": "2026-12-14",
  "createdAt": "2026-11-29",
  "sizeGrid": {
    "half": {},
    "full": { "34": 40, "32": 60, "30": 60, "28": 55, "26": 45, "24": 40 }
  },
  "items": [{ "sku": "AP-TRK-01", "name": "Tracks (4-Way Stretch)", "qty": 300 }],
  "totalQty": 300,
  "stageId": "stg-cutting",
  "cuttingTableId": "tbl-02",
  "cuttingStatus": "In Progress",
  "cuttingQueuedAt": "2026-12-15T09:15:00.000Z",
  "cuttingAssignedAt": "2026-12-15T09:40:00.000Z",
  "cuttingStartedAt": "2026-12-15T10:05:00.000Z",
  "priority": "Normal",
  "assignedStaffId": "stf-3",
  "attentionFlag": false,
  "attentionReason": "",
  "internalNotes": "4-way stretch fabric relaxed for 24h prior to layup.",
  "customerNote": "Order specs confirmed. Fabric cutting is underway."
}
```

**Customer-Safe Projection (`MOCK_CUSTOMER_ORDERS` in `apps/customer/src/data/mockCustomerOrders.js`)**:
```json
{
  "id": "ORD-2401",
  "customerId": "cust-1",
  "customerName": "Apex Athletics Club",
  "title": "Pro-Dry Matchday T-shirt",
  "dueDate": "2026-12-06",
  "stageId": "stg-sewing",
  "totalQty": 20,
  "items": [{ "sku": "AP-TSH-01", "name": "T-shirt (Sublimated Matchday)", "qty": 20 }],
  "customerNote": "Front & back sublimation completed. Currently in garment stitching."
}
```

### 5.2 Entity: `ArchivedOrder` (Dispatched Order History — `archivedOrders`)

**Source**: `apps/factory/src/data/orderHistoryData.js` & `handleMarkDispatched` in `App.jsx`.

When an order is dispatched, it inherits active `Order` fields plus normalized archival fields:

| Field | Type | Req? | Notes |
|---|---|---|---|
| `orderId` / `id` / `orderNumber` | `string` | Required | Primary key & display number (`ORD-xxxx`) |
| `billNumber` / `billNo` | `string \| null` | Optional | Bill number |
| `customerId` | `string` | Required | FK → `customers.id` |
| `partyName` / `customerName` | `string` | Required | Party name |
| `customerPhone` | `string` | Optional | Resolved from `order.customerPhone || customer?.phone || ''` |
| `productType` | `string` | Optional | Garment category |
| `title` | `string` | Optional | Order title |
| `orderCreatedAt` / `createdAt` | `string` | Required | Creation timestamp / YYYY-MM-DD |
| `dispatchedAt` | `string (ISO-8601)` | Required | **Sole grouping key** for Year / Month / Day views |
| `isDispatched` | `boolean` | Required | Always `true` |
| `totalQty` | `number` | Required | Total units dispatched |
| `items` | `Array<{ sku?, name, category, sizes?, qty, specs }>` | Required | Line items |
| `images` | `Array<OrderImage>` | Required | Default `[]` |
| `documents` | `Array<OrderDocument>` | Required | Default `[]` |
| `stageHistory` | `Array<{ stageId?, stageName, status: 'Completed', completedAt }>` | Required | Ordered timeline of completed stages |

**Sample Record (`INITIAL_ARCHIVED_ORDERS`)**:
```json
{
  "orderId": "ORD-2400",
  "id": "ORD-2400",
  "orderNumber": "ORD-2400",
  "billNumber": "AP-1080",
  "billNo": "AP-1080",
  "customerId": "cust-6",
  "partyName": "Rahul Enterprises",
  "customerName": "Rahul Enterprises",
  "customerPhone": "+91 98210 55432",
  "productType": "T-shirt",
  "title": "Pro-Mesh Training Jersey",
  "orderCreatedAt": "2026-12-08T09:30:00.000Z",
  "createdAt": "2026-12-08",
  "dispatchedAt": "2026-12-16T16:15:00.000Z",
  "isDispatched": true,
  "totalQty": 240,
  "items": [
    {
      "sku": "AP-TSH-05",
      "name": "Pro-Mesh Training Jersey",
      "category": "T-shirt",
      "sizes": "36 (50), 38 (80), 40 (70), 42 (40)",
      "qty": 240,
      "specs": "160 GSM micro-mesh, full sublimation print"
    }
  ],
  "images": [],
  "documents": [],
  "stageHistory": [
    { "stageId": "stg-order-placed", "stageName": "Order Placed", "status": "Completed", "completedAt": "2026-12-08T09:30:00.000Z" },
    { "stageId": "stg-dispatch", "stageName": "Dispatch", "status": "Completed", "completedAt": "2026-12-16T16:15:00.000Z" }
  ]
}
```

### 5.3 Embedded Media Shapes (`OrderImage`, `OrderDocument`)

```json
// OrderImage
{
  "imageId": "img-1734567890123-a1b2",
  "label": "front-jersey-mockup.png",
  "mimeType": "image/png",
  "url": "data:image/png;base64,...",
  "uploadedAt": "2026-12-20T05:00:00.000Z"
}

// OrderDocument
{
  "documentId": "doc-1734567890123-c3d4",
  "fileName": "size-spec-sheet.pdf",
  "fileSize": 184320,
  "mimeType": "application/pdf",
  "dataUrl": "data:application/pdf;base64,...",
  "uploadedAt": "2026-12-20T05:00:00.000Z"
}
```

### 5.4 Entity: `Customer` (`customers`)

**Source**: `demoData.js`, `CustomersView.jsx`, `App.jsx`, `mockCustomerOrders.js`.

| Field | Type | Req? | Allowed Values / Default |
|---|---|---|---|
| `id` | `string` | Required | `'cust-1'` or `'cust-' + Date.now()` |
| `name` | `string` | Required | Organization / Party Name |
| `contactPerson` | `string` | Required | Primary contact full name |
| `email` | `string` | Required | Email address |
| `phone` | `string` | Optional | Default `'+91 98000 00000'` (used for Customer Portal OTP lookup) |
| `city` | `string` | Optional | Default `'Mumbai, MH'` (`CustomersView`) or `'India'` (`handleCreateOrder`) |
| `segment` | `string` | Optional | `'Sports Academy' \| 'Corporate Uniforms' \| 'School Uniforms' \| 'Event Apparel' \| 'Athleisure' \| 'Teamwear Distributor' \| 'Apparel Partner'` |
| `portalEnabled` | `boolean` | Required | Default `true` |

**Sample Record**:
```json
{
  "id": "cust-1",
  "name": "Apex Athletics Club",
  "contactPerson": "Rohan Deshmukh",
  "email": "customer@apexathletics.in",
  "phone": "+91 98204 11290",
  "city": "Mumbai, MH",
  "segment": "Sports Academy",
  "portalEnabled": true
}
```

### 5.5 Entity: `Staff` (`staffList` / `staff`)

**Source**: `demoData.js`, `StaffView.jsx`.

| Field | Type | Req? | Allowed Values / Default |
|---|---|---|---|
| `id` | `string` | Required | `'stf-1'` or `'stf-' + Date.now()` |
| `name` | `string` | Required | Full name |
| `username` | `string` | Required | Auto-generated on add: `name.toLowerCase().replace(/\s+/g, '.')` |
| `email` | `string` | Required | Work email |
| `role` | `string` | Required | Job title (e.g. `'Production Floor Lead'`, `'Factory Operations Admin'`) |
| `department` | `string` | Required | `'Cutting' \| 'Printing & Fusing' \| 'Design & Printing' \| 'Sewing & Finishing' \| 'Packaging & Dispatch' \| 'Management'` |
| `shift` | `string` | Required | `'Morning (08:00 - 17:00)' \| 'General (09:00 - 18:00)' \| 'General (09:30 - 18:30)' \| 'Evening (14:00 - 23:00)'` |
| `status` | `string` | Required | `'Active' \| 'On Leave' \| 'Off Shift'` (default `'Active'`) |
| `authRole` *(inferred)* | `'admin' \| 'staff'` | Required in backend | Currently only `'stf-5'` (`Arjun Menon`) maps to `'admin'`; others map to `'staff'` |

**Sample Record**:
```json
{
  "id": "stf-1",
  "name": "Suresh Patil",
  "username": "suresh.p",
  "email": "staff@athelitpro.com",
  "role": "Production Floor Lead",
  "department": "Sewing & Finishing",
  "shift": "Morning (08:00 - 17:00)",
  "status": "Active"
}
```

### 5.6 Entity: `CuttingTable` (`cuttingTables`)

**Source**: `demoData.js`, `CuttingTablesView.jsx`, `AssignCuttingTableModal.jsx`, `SettingsView.jsx`, `App.jsx`.

| Field | Type | Req? | Allowed Values / Default |
|---|---|---|---|
| `id` | `string` | Required | `'tbl-01'`..`'tbl-06'` or `'tbl-' + Date.now()` |
| `name` | `string` | Required | Unique case-insensitive table label (e.g. `'Table 01'`) |
| `tableNumber` | `number` | Required | Sequential integer (`max + 1`) |
| `isActive` | `boolean` | Required | Default `true` |
| `status` | `string` | Required | `'Available' \| 'Occupied' \| 'Paused' \| 'Maintenance'` (`CUTTING_TABLE_STATUSES`) |
| `assignedOrderId` | `string \| null` | Required | FK → `orders.id` or `null` |
| `assignedAt` | `string (ISO-8601) \| null` | Required | Set on assign/reassign, cleared on release |
| `startedAt` | `string (ISO-8601) \| null` | Required | Set on Start Cutting, preserved on Reassign, cleared on release |

**Sample Record**:
```json
{
  "id": "tbl-02",
  "name": "Table 02",
  "tableNumber": 2,
  "isActive": true,
  "status": "Occupied",
  "assignedOrderId": "ORD-2404",
  "assignedAt": "2026-12-15T09:40:00.000Z",
  "startedAt": "2026-12-15T10:05:00.000Z"
}
```

### 5.7 Entity: `WorkflowStage` (`stages` / `workflowStages`)

**Source**: `demoData.js`, `WorkflowStagesView.jsx`, `mockCustomerOrders.js`.

| Field | Type | Req? | Notes |
|---|---|---|---|
| `id` | `string` | Required | `'stg-order-placed'`, `'stg-cutting'`, ..., `'stg-dispatch'` or `'stg-' + Date.now()` |
| `name` | `string` | Required | Display name |
| `description` | `string` | Optional | Default `'Custom production stage'` |
| `orderIndex` *(inferred)* | `number` | Needed in Firestore | Currently stored as ordered array in `localStorage` |

**Default 9 Stages (`DEFAULT_STAGES`)**:
1. `stg-order-placed` (`Order Placed`)
2. `stg-cutting` (`Cutting`)
3. `stg-printing` (`Printing`)
4. `stg-fusing` (`Fusing`)
5. `stg-sewing` (`Sewing`)
6. `stg-finishing` (`Finishing`)
7. `stg-pressing` (`Pressing`)
8. `stg-packaging` (`Packaging`)
9. `stg-dispatch` (`Dispatch`)

### 5.8 Entity: `AuditLog` (`auditLogs`)

**Source**: `auditTrailData.js`, `App.jsx`, `AuditTrailView.jsx`, `AuditDetailDrawer.jsx`.

| Field | Type | Req? | Allowed Values / Notes |
|---|---|---|---|
| `auditId` | `string` | Required | `'aud-101'` or `'aud-' + Date.now() + '-' + rand` |
| `actorStaffId` | `string` | Required | FK → `staff.id` (fallback `'stf-5'`) |
| `actorName` | `string` | Required | Actor full name |
| `actorRole` | `string` | Required | Actor title |
| `category` | `string` | Required | `'Orders' \| 'Production' \| 'Cutting Tables' \| 'Customers' \| 'Staff' \| 'Workflow' \| 'Settings'` (`AUDIT_CATEGORIES`) |
| `actionType` | `string` | Required | e.g. `'order_created'`, `'quantity_updated'`, `'order_modified'`, `'stage_updated'`, `'order_dispatched'`, `'cutting_table_assigned'`, `'cutting_table_reassigned'`, `'cutting_completed'`, `'size_updated'`, `'customer_updated'`, `'staff_updated'`, `'workflow_stage_modified'`, `'settings_updated'` |
| `actionLabel` | `string` | Required | Human-readable label |
| `crmSection` | `string` | Required | e.g. `'Orders'`, `'Production Board'`, `'Collection Line'`, `'Cutting Tables'`, `'Order History'`, `'New Order'` |
| `partyName` | `string \| null` | Optional | Target customer/party name |
| `orderNumber` | `string \| null` | Optional | Target order ID |
| `affectedRecord` | `string` | Required | Computed display string |
| `previousValue` | `string \| null` | Optional | Before-state display string |
| `newValue` | `string \| null` | Optional | After-state display string |
| `description` | `string` | Required | Activity sentence |
| `timestamp` | `string (ISO-8601)` | Required | Client-capped to latest 200 entries in `App.jsx` |

### 5.9 Entity: `ActivityEntry` (`activityLog`)

**Source**: `crmRepository.js`, `App.jsx`, `OverviewView.jsx`.
```json
{
  "id": "act-1734567890123-x9y8",
  "type": "cutting_assigned",
  "actor": "Imran Shaikh",
  "message": "Assigned Crestwood International School (ORD-2404) to Table 02",
  "entityId": "ORD-2404",
  "timestamp": "2026-12-16T11:45:00.000Z"
}
```
Client-capped to latest 50 entries (`slice(0, 50)`); Overview renders top 5.

### 5.10 Entity: `FactorySettings` (`factorySettings`) & `garmentSizes`

**Source**: `demoData.js`, `SettingsView.jsx`.
```json
{
  "factoryName": "AthleitPRO Manufacturing Unit — Mumbai",
  "unitCode": "AP-MUM-01",
  "defaultLeadTimeDays": 10,
  "dailyCapacityUnits": 850,
  "qualityTargetPercent": 98.5,
  "notifyOnStageDelay": true,
  "customerPortalPublicTracking": false
}
```
`garmentSizes`: Ordered `string[]`, default `['46', '44', '42', '40', '38', '36', '34', '32', '30', '28', '26', '24', '22', '20', '18']`.

### 5.11 Status Workflows & State Transitions

1. **Order Pipeline Lifecycle**:
   `stg-order-placed` → `stg-cutting` → `stg-printing` → `stg-fusing` → `stg-sewing` → `stg-finishing` → `stg-pressing` → `stg-packaging` → `stg-dispatch` → **Dispatched** (removed from `orders`, inserted into `archivedOrders` with `isDispatched: true`, `dispatchedAt`).
   - Moving into `stg-cutting` clears `cuttingTableId`, sets `cuttingStatus: 'Pending'`, sets `cuttingQueuedAt`.
   - Moving out of `stg-cutting` releases any assigned table (`releaseTableForOrder`).

2. **Cutting Table & Cutting Progress Lifecycle**:
   - **Collection Line**: `order.stageId === cuttingStageId && !order.cuttingTableId` (`cuttingStatus: 'Pending'`).
   - **Assign Table** (`Available` → `Occupied`): Sets `table.assignedOrderId = orderId`, `table.assignedAt = now`, `table.startedAt = null`; sets `order.cuttingTableId = tableId`, `order.cuttingStatus = 'Pending'`, `order.cuttingAssignedAt = now`.
   - **Start Cutting**: `order.cuttingStatus: 'Pending'` → `'In Progress'`, sets `cuttingStartedAt` & `table.startedAt`.
   - **Pause Cutting**: `order.cuttingStatus: 'In Progress'` → `'Paused'`; `table.status: 'Occupied'` → `'Paused'`.
   - **Resume Cutting**: `order.cuttingStatus: 'Paused'` → `'In Progress'`; `table.status: 'Paused'` → `'Occupied'`.
   - **Reassign Table**: Old table → `Available` (`assignedOrderId: null`, timestamps cleared); New table → `Occupied` (or `Paused` if order was paused), preserves `cuttingStartedAt`.
   - **Complete Cutting**: Sets `order.cuttingStatus: 'Completed'`, `cuttingCompletedAt: now`, `cuttingTableId: null`, releases table to `Available`, appends `stageHistory`, advances `order.stageId` to `stages[currentIdx + 1]`.

3. **Cutting Table Maintenance / Activation**:
   - Only allowed when `!table.assignedOrderId`.
   - `status`: `'Available'` ↔ `'Maintenance'`.
   - `isActive`: `true` ↔ `false` (reactivating resets status to `'Available'`).

4. **Staff Status Cycle**:
   - `'Active'` → `'On Leave'` → `'Off Shift'` → `'Active'`.

---

## 6. MOCK DATA INVENTORY

| File Path | Contents | How Consumed | Replace/Remove for Production |
|---|---|---|---|
| `apps/factory/src/data/demoData.js` | `DEFAULT_STAGES`, `PRODUCT_TYPES`, `GARMENT_SIZES`, `INITIAL_CUSTOMERS` (7), `INITIAL_STAFF` (5), `INITIAL_ORDERS` (10), `CUTTING_TABLE_STATUSES`, `CUTTING_PROGRESS_STATUSES`, `INITIAL_CUTTING_TABLES` (6), `INITIAL_FACTORY_SETTINGS` | Imported by `crmRepository.js`, `App.jsx`, `NewOrderView.jsx`, `OrderDetailModal.jsx`, `CuttingTablesView.jsx`, `CollectionLineView.jsx`, `SettingsView.jsx` | Keep enum constants (`PRODUCT_TYPES`, `CUTTING_*_STATUSES`) and default templates (`DEFAULT_STAGES`, `GARMENT_SIZES`); **remove/seed-only** `INITIAL_*` arrays |
| `apps/factory/src/data/orderHistoryData.js` | `ARCHIVE_START_YEAR`, `ARCHIVE_SUPPORTED_YEARS`, `INITIAL_ARCHIVED_ORDERS` (5) | Imported by `crmRepository.js` & `OrderHistoryView.jsx` | Seed-only / remove `INITIAL_ARCHIVED_ORDERS` |
| `apps/factory/src/data/auditTrailData.js` | `AUDIT_CATEGORIES`, `INITIAL_AUDIT_LOGS` (13) | Imported by `crmRepository.js` & `AuditTrailView.jsx` | Keep `AUDIT_CATEGORIES`; remove `INITIAL_AUDIT_LOGS` |
| `apps/factory/src/services/crmRepository.js` | `localStorage` persistence (`athelitpro_crm_state_v7`), `createDefaultState()` initial `activityLog`, `resolveNextOrderId` | Called by `App.jsx`, `OrderHistoryView.jsx`, views | Replace `loadState`/`saveState`/`resetState` with Firestore subscriptions & Cloud Function / transaction mutations |
| `apps/factory/src/pages/LoginPage.jsx` | `DEMO_STAFF_ACCOUNTS`, hardcoded Admin credential check, one-click fill buttons, demo Forgot Password modal | Rendered when `!user` | Replace with Firebase Auth (`signInWithEmailAndPassword`, `sendPasswordResetEmail`) + custom claims / `staff` lookup; remove demo buttons & hardcoded passwords |
| `apps/customer/src/data/mockCustomerOrders.js` | `CUSTOMER_STAGES` (9), `MOCK_CUSTOMERS` (4), `MOCK_CUSTOMER_ORDERS` (5) | Imported directly in `apps/customer/src/App.jsx` | Replace with Firestore queries scoped to authenticated `customerId` + `workflowStages` read |
| `apps/customer/src/pages/CustomerLoginPage.jsx` | Simulated 10-digit phone lookup, hardcoded 6-digit demo OTP, Quick Demo Access buttons | Rendered when `!customerUser` | Replace with Firebase Phone Auth (`RecaptchaVerifier` + `signInWithPhoneNumber`) + server-verified customer lookup checking `portalEnabled === true`; remove Quick Demo buttons |
| `apps/customer/src/pages/CustomerPortalView.jsx` | `handleSendMessage` sets `msgSent = true` locally without persisting | Modal in Customer Portal | Wire to Firestore `customerMessages` collection / Cloud Function |

---

## 7. FEATURES & OPERATIONS (CRUD + Actions)

### Factory App (`apps/factory`)

1. **Login (`LoginPage.jsx`)**:
   - **Sign In**: Inputs `identifier` (email/username), `password` (min 4 chars). Sets `user` state, clears search/selection, navigates to `'overview'`. Error shown on invalid credentials or empty fields.
   - **Forgot Password**: Input `forgotEmail` (must contain `'@'`). Shows demo confirmation or inline error.

2. **Global Topbar & Sidebar (`AppShell.jsx`)**:
   - **Global Search** (`id="global-search"`, shortcut `Ctrl+K` / `Cmd+K`): Hidden on `settings`, `reports`, `new-order`, `stages`. Filters `OverviewView`, `OrdersView`, `CollectionLineView`, `CuttingTablesView`, `ProductionView`, `OrderHistoryView` (`globalSearchQuery`), `CustomersView`, `StaffView`, `AuditTrailView`.
   - **`+ New order` button** (Admin only): Sets `activePage = 'new-order'`.
   - **Sign Out**: Clears `user` state.

3. **New Order (`NewOrderView.jsx` — Admin only)**:
   - **Actions**: Toggle `Existing Party` / `New Party`, `Clear form`, `Back to Orders`, quick delivery date pills (`Today`, `Tomorrow`, `In 3 days`, `In a week`), `Mark urgent anyway` checkbox, multi-select `PRODUCT_TYPES` (min 1 kept), numeric `HALF`/`FULL` size inputs (`min=0`), upload single `Design Reference Image` (or remove), `Floor / Stitching Notes` textarea, **Save order** submit.
   - **Validations**:
     - `orderNumber` (trimmed, uppercased) and `billNo` (trimmed, uppercased) required.
     - `orderNumber` must not duplicate any active `orders[].id` (case-insensitive).
     - `resolvedPartyName` required.
     - `dueDate` required.
     - `grandTotal > 0` required.
   - **Side Effects (`handleCreateOrder`)**: If New Party (or unmatched name), auto-creates a `Customer` record (`portalEnabled: true`, default phone `'+91 98000 00000'`, city `'India'`, segment `'Apparel Partner'`). Prepends order to `orders`, records `activityLog` (`order_created`) and `auditLogs` (`order_created`). Navigates to `'orders'`.

4. **Orders (`OrdersView.jsx`) & Production Board (`ProductionView.jsx`)**:
   - **Filters**: `OrdersView` has Party Filter Pills (`All Parties (N)` + alphabetical unique `customerName` pills); `ProductionView` has Stage Filter Pills (`All (N)` + stages with `count > 0`).
   - **View Mode Toggle**: `board` (columns per stage) vs `list` (table).
   - **Card/Row Click**: Opens `OrderDetailModal`.

5. **Order Detail Drawer (`OrderDetailModal.jsx`)**:
   - **Banner Actions**:
     - If in Cutting stage & `!assignedTable`: **Assign Table** → opens `AssignCuttingTableModal`.
     - Else if `nextStage` exists: Green **Approve & Move to [Next Stage]** → calls `onCompleteCutting` (if in Cutting with table assigned) or `onUpdateOrder(id, { stageId: nextStage.id })`.
     - Else (final stage) & `!order.dispatchedAt`: Green **Mark as Dispatched** → calls `handleMarkDispatched(order.id, pendingMedia)`, removes from `orders`, releases any table, prepends to `archivedOrders`, logs activity & audit.
   - **Inline Size Matrix Edit**: Toggle **Edit / Add Quantity** / **Done Editing Qty** to edit `sizeGrid.half` and `sizeGrid.full`; updates `totalQty` if `grandTotal > 0`.
   - **Media**: Multi-image upload (`accept="image/*"`) + remove button; Multi-PDF upload (`accept="application/pdf,.pdf"`) + download/open link + remove button.
   - **Floor Controls**: `Assigned Staff` dropdown (Admin only), `Flag as Needs Attention` checkbox, `Customer-Visible Progress Note` textarea.
   - **Footer**: **Delete Order** (Admin only → `handleDeleteOrder`, releases table, filters out of `orders`, logs activity), **Cancel**, **Save Progress** (`handleUpdateOrder` + closes drawer).

6. **Collection Line (`CollectionLineView.jsx`)**:
   - Lists `orders` where `stageId === cuttingStageId && !cuttingTableId`.
   - Clicking Party/Order opens `OrderDetailModal`.
   - **Assign Cutting Table** opens `AssignCuttingTableModal`.
   - **Cutting Tables →** navigates to `'cutting-tables'`.

7. **Cutting Tables (`CuttingTablesView.jsx`) & `AssignCuttingTableModal.jsx`**:
   - **Status Filter Pills**: `All`, `Available`, `Occupied`, `Paused`, `Maintenance`.
   - **Search**: Matches `table.name` OR `matchesOrderSearch` on the table's `assignedOrder`.
   - **Table Card Actions**:
     - `Pending`: **Start Cutting** (`handleStartCutting`), **Reassign Table**.
     - `In Progress`: **Pause Cutting** (`handlePauseCutting`), **Complete Cutting** (`handleCompleteCutting`), **Reassign Table**.
     - `Paused`: **Resume Cutting** (`handleResumeCutting`), **Complete Cutting**, **Reassign Table**.
     - `Available` (when `collectionLineCount > 0`): **Assign from Collection Line** (navigates to `'collection-line'`).
   - **Modal (`AssignCuttingTableModal`)**: Disables inactive, Maintenance, Occupied, or Paused tables. Reassign mode requires 2 steps (**Continue to Confirm** → **Confirm Reassignment**).

8. **Workflow Stages (`WorkflowStagesView.jsx` — Admin only)**:
   - **Add Stage**: `newStageName` (required), `newStageDesc` (optional, defaults `'Custom production stage'`).
   - **Inline Rename / Edit Description**: `editName` (non-empty), `editDesc`.
   - **Reorder**: Move Up / Move Down buttons swap adjacent array positions.
   - **Remove Stage**: Blocked if `stages.length <= 2` (`"At least 2 production stages are required."`). Orders in deleted stage are reassigned to `remaining[Math.max(0, idx - 1)] || remaining[0]`.
   - **Reset Defaults**: Restores `DEFAULT_STAGES`; orders with invalid `stageId` reset to `DEFAULT_STAGES[0].id`.

9. **Order History (`OrderHistoryView.jsx` + `ArchivedOrderDetailDrawer.jsx`)**:
   - **Drilldown Navigation**: Level 1 (Annual KPIs + 12-month grid for `selectedYear`) → Level 2 (Monthly day-wise cards for `selectedMonth`) → Level 3 (Daily order list for `selectedDateKey`).
   - **Search & Filters**: `localSearch` (combined with `globalSearchQuery`), `filterMonth`, `filterDate`, `filterCategory`, `selectedYear` (`2026`, `2027`, plus years present in records), **Clear** button. When any filter/search is active, switches to **Search/Filter Results** grouped by `dateKey` descending.
   - **Exports**: **Export CSV** and **Export PDF** operate on `exportableOrders` (whatever is currently viewed: filtered, daily, monthly, or annual).
   - **Row Click**: Opens `ArchivedOrderDetailDrawer` (read-only specs, items, images with lightbox modal, PDF links, `stageHistory`).

10. **Customers (`CustomersView.jsx` — Admin only)**:
    - **Search**: Matches `name`, `contactPerson`, `city`, `phone` (case-insensitive).
    - **Add Customer Modal**: Requires `name`, `contactPerson`, `email`; optional `phone` (default `'+91 98000 00000'`), `city` (default `'Mumbai, MH'`), `segment` dropdown (default `'Sports Academy'`). Sets `portalEnabled: true`.
    - **Customer Detail Modal**: Shows email/phone/city, **Enable/Disable Customer Portal** toggle (`handleUpdateCustomer`), **New Order** shortcut, and clickable **Related Orders** table.

11. **Staff (`StaffView.jsx` — Admin only)**:
    - **Search**: Matches `name`, `department`, `role`.
    - **Add Staff Member Modal**: Requires `name`, `email`, `role`; `department` dropdown (`Cutting`, `Printing & Fusing`, `Sewing & Finishing`, `Packaging & Dispatch`, `Management`), `shift` dropdown. Sets `status: 'Active'`, auto-generates `username`.
    - **Status Pill Click**: Cycles `Active` → `On Leave` → `Off Shift` → `Active` (`handleUpdateStaff`).
    - **Assigned Order Badges**: Clickable; opens `OrderDetailModal`.

12. **Audit Trail (`AuditTrailView.jsx` + `AuditDetailDrawer.jsx` — Admin only)**:
    - **Filters**: Search (`actorName`, `partyName`, `orderNumber`, `actionLabel`, `affectedRecord`, `description`), `Staff` dropdown, `Category` dropdown (`AUDIT_CATEGORIES`), `Action Type` dropdown (dynamic from logs), `From Date` (`>=`), `To Date` (`<=`), **Clear**. Sorted newest `timestamp` first.
    - **Row Click**: Opens `AuditDetailDrawer` showing actor, action, affected record, timestamp, side-by-side Previous vs New value boxes, description.

13. **Settings (`SettingsView.jsx`)**:
    - **Account Profile** (All roles): Read-only `Name`, `Email`, Role badge, **Reset Workspace Data** (`crmRepository.resetState()`).
    - **Edit Sizes** (Admin): Move left/right, inline rename (case-insensitive uniqueness check), delete (min 1 size required), add size (case-insensitive uniqueness check), **Reset Defaults**.
    - **Cutting Tables Management** (Admin): Inline **Rename** (case-insensitive uniqueness check), **Maintenance / Set Available** (disabled if `assignedOrderId` is truthy), **Activate / Deactivate** (disabled if `assignedOrderId` is truthy), **Add Cutting Table** form (case-insensitive uniqueness check).
    - **Factory Unit Configuration** (Admin): `factoryName`, `unitCode`, `dailyCapacityUnits` (number), `defaultLeadTimeDays` (number), **Save Factory Settings** (shows `"Factory settings updated."` for 2.5s).

### Customer App (`apps/customer`)
- **Order Tabs & Search**: Lists orders where `o.customerId === user.customerId`. Search (shown if `customerOrders.length > 1`) matches `o.id`, `o.title`, or `o.items[].name`.
- **Live Timeline**: Highlights `done`, `live` (3D pointer-tilt card + progress bar), and `next` stages.
- **Message Factory Team Modal**: Textarea `msgText` (`!msgText.trim()` ignored); currently sets `msgSent = true` locally with `"Message queued (Demo)"`.

---

## 8. DASHBOARDS, REPORTS & CALCULATIONS

All values below are currently **computed on the fly** in the React components from in-memory arrays:

| Location | Metric / Chart | Exact Formula / Logic in Code | Backend Strategy |
|---|---|---|---|
| `App.jsx` | Sidebar `Overview` badge | `orders.filter(o => o.attentionFlag).length` | On-the-fly query or counter |
| `App.jsx` | Sidebar `Collection Line` badge | `orders.filter(o => o.stageId === cuttingStageId && !o.cuttingTableId).length` | On-the-fly query |
| `OverviewView.jsx` | `Open orders` KPI | `filteredOrders.filter(o => o.stageId !== lastStageId).length` | On-the-fly |
| `OverviewView.jsx` | `New / Queued` KPI | `filteredOrders.filter(o => o.stageId === stages[0]?.id).length` | On-the-fly |
| `OverviewView.jsx` | `In packaging` KPI | `stages.find(s => s.name.toLowerCase().includes('pack'))` count | On-the-fly |
| `OverviewView.jsx` | `High / Urgent` KPI | `filteredOrders.filter(o => o.priority === 'Urgent' || o.priority === 'High').length` | On-the-fly |
| `OverviewView.jsx` | `Due this week` KPI | `activeOrders.filter(o => o.dueDate <= addDaysFromTodayISO(7)).length` | On-the-fly |
| `OverviewView.jsx` | `Dispatched` KPI (Overview/Reports) | `filteredOrders.filter(o => o.stageId === lastStageId).length` *(note: counts orders sitting in final stage, not `archivedOrders`)* | On-the-fly |
| `OverviewView.jsx` | Segmented Bar & Stage Column Chart | `(stageCount / totalCountForBar) * 100`% and `Math.round((stageCount / maxStageCount) * 100)`% | On-the-fly |
| `OverviewView.jsx` & `StageProgress.jsx` & `CustomerPortalView.jsx` | Order Completion % | `Math.round(((currentStageIdx + 1) / Math.max(1, stages.length)) * 100)` | On-the-fly |
| `OverviewView.jsx` | `Top Customers` | Top 4 customers with `orderCount > 0` sorted descending by `orderCount` | On-the-fly or aggregate |
| `NewOrderView.jsx` | `Auto Priority` | `dueDate <= today+1` → `'Urgent'`; `<= today+3` → `'High'`; else `'Normal'`; overridden to `'Urgent'` if `markUrgent` checked | Compute on client + validate/store on server |
| `demoData.js` | `computeSizeTotals` | `perSize[sz] = (Number(half[sz]) || 0) + (Number(full[sz]) || 0)`; `grandTotal = sum(perSize)` | Store `totalQty` on write (re-verify server-side) |
| `CuttingTablesView.jsx` | Table KPIs | Counts over `cuttingTables.filter(t => t.isActive)` grouped by `status` | On-the-fly |
| `OrderHistoryView.jsx` | Annual KPIs & Monthly Grid | Filtered by `dispatchedAt` year: `yearOrders.length`, unique `dateKey` count, unique `customerId \|\| customerName`, `sum(totalQty)`, per-month counts | **Aggregate or query indexed `archivedOrders`** (as archive grows across years) |
| `ReportsView.jsx` | `Customer Order Summary` & `Staff Workload` | Per-customer active order count + `sum(totalQty)`; per-staff `orders.filter(o => o.assignedStaffId === stf.id).length` | On-the-fly / scheduled aggregation |
| `AuditTrailView.jsx` | `Recent Activities` (24h) | `cutoff = new Date(auditLogs[0].timestamp).getTime() - 86400000` (relative to latest log, or `Date.now()` if empty) | Query `timestamp >= now - 24h` |

---

## 9. FILE UPLOADS & MEDIA

| Location | Field(s) | Accepted Types | Size Limit | Current Handling | Production Target |
|---|---|---|---|---|---|
| `NewOrderView.jsx` (`#no-design-upload`) | `designImage`, `designImageName` | `accept="image/*"` (UI text says PNG, JPG, WebP; single file) | None in code | `FileReader.readAsDataURL(file)` → Base64 string stored in order object in `localStorage` | Upload to Firebase Storage (`orders/{orderId}/images/...`) & save download URL + metadata |
| `OrderDetailModal.jsx` (`#od-design-upload`) | `images[]`, `designImage`, `designImageName` | `accept="image/*"` (`multiple`) | None in code | `FileReader.readAsDataURL(file)` → appends `{ imageId, label, mimeType, url, uploadedAt }` | Firebase Storage (`orders/{orderId}/images/{imageId}`) |
| `OrderDetailModal.jsx` (`#od-pdf-upload`) | `documents[]` | `accept="application/pdf,.pdf"` (`multiple`) | None in code | `FileReader.readAsDataURL(file)` → appends `{ documentId, fileName, fileSize, mimeType, dataUrl, uploadedAt }` | Firebase Storage (`orders/{orderId}/documents/{documentId}`), store `storagePath` & `downloadUrl` |
| `ArchivedOrderDetailDrawer.jsx` | `order.images[]`, `order.documents[]` | Read-only display | N/A | Images open in full-screen lightbox (`ah-lightbox`); PDFs render `<a href={dataUrl} download={fileName} target="_blank">` | Signed/authenticated Storage download URLs |

**Important**: Storing multiple base64 PDFs/images inside Firestore documents will exceed Firestore's **1 MiB document limit** and `localStorage` quota (~5 MB). All media uploads **must** go to Cloud Storage, storing only metadata + Storage path/URL in Firestore.

---

## 10. REAL-TIME, NOTIFICATIONS & COMMUNICATION

- **Real-Time Listeners (Needed in Production)**:
  - `orders`, `cuttingTables`, `workflowStages`, `activityLog`, and `archivedOrders` should support live updates (Firestore `onSnapshot`) so floor staff on Cutting Tables, Collection Line, and Production Board see table assignments and stage transitions immediately without refreshing.
  - `CustomerPortalView` displays `"LIVE ORDER STATUS"` — should subscribe via `onSnapshot` to the authenticated customer's active orders.
- **Notifications / Flags**:
  - `INITIAL_FACTORY_SETTINGS.notifyOnStageDelay: true` exists in data, but there is **no email/SMS/push/WhatsApp integration or UI toggle yet**.
- **Customer Inquiry ("Message us")**:
  - `CustomerPortalView.jsx` has a modal to submit a message about an order (`msgText`), currently mocked (`"Message queued (Demo)"`). Needs a backend collection (`customerMessages`) or notification trigger (email/WhatsApp/CRM alert to coordinator).
- **Password Reset**:
  - `LoginPage.jsx` "Forgot Password?" modal is a demo stub; needs Firebase Auth `sendPasswordResetEmail`.
- **Exports & Printing**:
  - **CSV Export** (`crmRepository.exportArchivedOrdersCSV`): Generates UTF-8 CSV client-side (`Order ID`, `Order Number`, `Bill Number`, `Party Name`, `Customer Phone`, `Order Date`, `Dispatch Date`, `Dispatch Time`, `Products`, `Total Qty`, `Status`) and triggers browser `<a download>`.
  - **PDF / Print Export** (`crmRepository.exportArchivedOrdersPDF`): Opens a new browser tab (`window.open('', '_blank')`), writes an HTML table report, and calls `win.print()` after 250ms. (Note: `window.open` may be blocked in strict iframe/sandbox environments.)

---

## 11. THIRD-PARTY INTEGRATIONS

- **Google Fonts**: Loaded in `/apps/factory/index.html` and `/apps/customer/index.html` (`Inter`, `Manrope`, `Plus Jakarta Sans`, plus `Rajdhani` and `Space Grotesk` in factory).
- **Firebase Config Stub**: `/shared/firebase/firebaseConfig.js` and `/shared/firebase/index.js` define `firebaseConfig` from `import.meta.env.VITE_FIREBASE_*` and `FIRESTORE_COLLECTIONS`, but the `firebase` npm package is not installed and no Firebase services are initialized yet.
- **Payments / Maps / Analytics / Email / SMS**: None referenced or installed.

---

## 12. DATA-ACCESS LAYER

### Current Architecture
- **Factory App**:
  - `apps/factory/src/services/crmRepository.js`:
    - `loadState()` — reads `localStorage.getItem('athelitpro_crm_state_v7')`, merges missing keys with `createDefaultState()`.
    - `saveState(state)` — writes entire app state JSON on every React state change via `useEffect` in `App.jsx` (lines 59–83).
    - `resetState()` — overwrites `localStorage` with `createDefaultState()`.
    - `buildActivityEntry(...)`, `resolveNextOrderId(orders)`, `exportArchivedOrdersCSV(...)`, `exportArchivedOrdersPDF(...)`.
    - Utility exports: `getTodayISO`, `addDaysFromTodayISO`, `getTimeGreeting`, `isCuttingStage`, `getCuttingStageId`, `matchesOrderSearch`, `formatDateTime`.
  - `apps/factory/src/App.jsx` holds all mutations directly as state handlers that should be extracted to a Firebase repository/service layer:
    - Orders: `handleCreateOrder`, `handleUpdateOrder`, `handleMoveOrderStage`, `handleDeleteOrder`, `handleMarkDispatched`
    - Cutting: `handleAssignCuttingTable`, `handleReassignCuttingTable`, `handleStartCutting`, `handlePauseCutting`, `handleResumeCutting`, `handleCompleteCutting`, `releaseTableForOrder`
    - Tables Admin: `handleAddCuttingTable`, `handleRenameCuttingTable`, `handleToggleCuttingTableActive`, `handleSetCuttingTableStatus`
    - Customers/Staff: `handleAddCustomer`, `handleUpdateCustomer`, `handleAddStaff`, `handleUpdateStaff`
    - Workflow Stages: `handleAddStage`, `handleRenameStage`, `handleMoveStageOrder`, `handleDeleteStage`, `handleResetStages`
    - Settings/Sizes: `setFactorySettings`, `setGarmentSizes`, `handleResetDemo`
- **Customer App**:
  - `apps/customer/src/App.jsx` directly imports `CUSTOMER_STAGES`, `MOCK_CUSTOMERS`, `MOCK_CUSTOMER_ORDERS` from `apps/customer/src/data/mockCustomerOrders.js`. Must be replaced with Firebase Auth + Firestore repository calls.

### Environment Variables (`/.env.example` & `/shared/firebase/firebaseConfig.js`)
Required in both `apps/factory` and `apps/customer`:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

*(Inferred)* Backend Cloud Functions / Admin scripts in `backend/` or `firebase/functions/` will also require Firebase project/Admin SDK environment configuration (no client secrets in `VITE_*` vars).

---

## 13. BUSINESS RULES & EDGE CASES

1. **1-Order-Per-Cutting-Table Invariant**:
   - A table can only be assigned if `table.isActive === true && table.status === 'Available' && !table.assignedOrderId` and `!order.cuttingTableId`.
   - Reassignment (`handleReassignCuttingTable`) must atomically free the old table (`Available`, `assignedOrderId: null`, `assignedAt: null`, `startedAt: null`), occupy the new table (preserving `'Paused'` status if order was paused, and preserving `cuttingStartedAt`), and update `order.cuttingTableId`.
   - **Must be enforced in a Firestore Transaction / Cloud Function** to prevent race conditions between two floor staff.
2. **Maintenance & Deactivation Guard**:
   - Tables with `assignedOrderId !== null` cannot be put into Maintenance or Deactivated.
3. **Cutting Stage Detection (`isCuttingStage`)**:
   - Matches `stage.id === 'stg-cutting' || stage.name.trim().toLowerCase() === 'cutting'`. Not hardcoded solely to index 1.
   - `Complete Cutting` advances to `stages[currentIdx + 1]`, never hardcoding `'stg-printing'`.
4. **Stage Deletion & Minimum Stages**:
   - Minimum 2 stages required. Deleting a stage migrates affected orders to the previous (or first) remaining stage.
5. **Dispatch Archival Rule**:
   - Only orders marked Dispatched enter `archivedOrders` (`Order History`).
   - `handleMarkDispatched` moves the document out of `orders` into `archivedOrders`, releases any cutting table, sets `dispatchedAt` and `isDispatched: true`, and appends the final `stageHistory` entry.
   - `OrderHistoryView` groups strictly by `dispatchedAt` date (not `createdAt` / `dueDate`).
6. **ID & Number Generation**:
   - `Order.id`: `ORD-${maxNum + 1}` starting from `2400` (`ORD-2401`...). User can edit `Order Number` in `NewOrderView`; checked for uniqueness against active `orders` (case-insensitive).
   - `Order.billNo`: `AP-${1080 + orders.length + 1}` (editable in `NewOrderView`, no uniqueness check currently).
   - Other IDs: `cust-${Date.now()}`, `stf-${Date.now()}`, `tbl-${Date.now()}`, `stg-${Date.now()}`, `aud-...`, `act-...`.
7. **Auto-Customer Creation**:
   - In `handleCreateOrder`, if `New Party` is chosen (or name doesn't match existing `customers`), a new `Customer` doc is automatically created with `portalEnabled: true`.
8. **Auto-Priority Rule**:
   - `dueDate <= today + 1 day` → `'Urgent'`; `dueDate <= today + 3 days` → `'High'`; else `'Normal'`. Checkbox `Mark urgent anyway` forces `'Urgent'`.
9. **Delete Behavior**:
   - `handleDeleteOrder` is a **hard delete** from `orders` (and releases any assigned cutting table).
10. **Pricing / Currency / Taxes / Inventory**:
    - None exist in the codebase. This is a pure production & order-tracking CRM (no pricing, GST, invoices, discounts, or fabric stock deduction).
11. **Dates & Timezones**:
    - `getTodayISO()` and `addDaysFromTodayISO()` use `new Date().toISOString().slice(0, 10)` (UTC date), while `getTimeGreeting()` and `formatDateTime()` / `getDispatchParts()` use local browser timezone (`IST` / `+91` phone formats in demo data).

---

## 14. SECURITY-RELEVANT NOTES

1. **Strict Customer Isolation (CRITICAL)**:
   - Customers (`role === 'customer'`) must ONLY query/read orders where `order.customerId == request.auth.token.customerId` AND customer `portalEnabled == true`.
   - Customers must **NEVER** receive or read: `internalNotes`, `attentionFlag`, `attentionReason`, `billNo`, `designer`, `cuttingMaster`, `assignedStaffId`, `cuttingTableId`, `images`, `documents`, `staff` collection, `cuttingTables` collection, `auditLogs` collection, `activityLog`, `factorySettings`, or other customers' profiles/orders.
   - Because Firestore document reads return entire documents, either:
     - Store `internalNotes`, `attentionReason`, `images`, `documents` in a factory-only subcollection (e.g., `orders/{orderId}/factoryPrivate/details`), OR
     - Maintain a sanitized `customerOrders` projection / serve customer reads via Cloud Function.
2. **Factory Role Separation (`admin` vs `staff`)**:
   - `staff` must NOT be allowed by Firestore rules to: create orders, delete orders, modify `assignedStaffId`, mutate `customers`, mutate `staff`, mutate `workflowStages`, mutate `cuttingTables` definitions (add/rename/deactivate/maintenance), mutate `garmentSizes`, mutate `factorySettings`, or read `auditLogs` / `reports`.
   - `auditLogs` should be **append-only** (created server-side via Cloud Functions/triggers or validated rules where `actorStaffId == request.auth.token.staffId`; never editable or deletable by clients).
3. **Sensitive PII**:
   - `customers.phone`, `customers.email`, `archivedOrders.customerPhone`, `staff.email` must not be publicly readable without authentication.
4. **Hardcoded Demo Credentials**:
   - Remove all hardcoded passwords/OTP codes from `LoginPage.jsx` and `CustomerLoginPage.jsx` when switching to Firebase Auth.

---

## 15. SUGGESTED FIRESTORE STRUCTURE (Draft)

Based on `shared/firebase/index.js` (`FIRESTORE_COLLECTIONS`) and all UI queries/filters:

| Collection / Path | Document ID | Key Fields & Notes | Needed Indexes (from UI filters/sorts) |
|---|---|---|---|
| `customers/{customerId}` | `cust-xxx` | `name`, `contactPerson`, `email`, `phone`, `phoneNormalized` *(last 10 digits for OTP lookup)*, `city`, `segment`, `portalEnabled`, `createdAt` | Single-field: `phoneNormalized`, `name` |
| `staff/{staffId}` | `stf-xxx` | `uid` *(Firebase Auth UID)*, `name`, `username`, `email`, `authRole` (`'admin' \| 'staff'`), `role` *(job title)*, `department`, `shift`, `status` | Single-field: `uid`, `email`, `status` |
| `orders/{orderId}` | `ORD-2401` | Customer-safe + core fields: `id`, `orderNumber`, `billNo`, `customerId`, `customerName`, `productType`, `productTypes`, `title`, `designer`, `cuttingMaster`, `orderPlacedBy`, `partyBookingDate`, `factoryBookingDate`, `dueDate`, `createdAt`, `updatedAt`, `sizeGrid`, `garmentItems`, `items`, `totalQty`, `stageId`, `stageHistory`, `priority`, `assignedStaffId`, `cuttingTableId`, `cuttingStatus`, `cuttingQueuedAt`, `cuttingAssignedAt`, `cuttingStartedAt`, `attentionFlag`, `customerNote` | Composite: `(customerId, createdAt desc)`, `(stageId, cuttingTableId)`, `(assignedStaffId, stageId)`, `(attentionFlag, dueDate asc)` |
| `orders/{orderId}/private/factory` *(recommended)* | `factory` | Factory-only sensitive fields: `internalNotes`, `attentionReason`, `designImage`, `designImageName`, `images[]`, `documents[]` | N/A (direct doc get) |
| `archivedOrders/{orderId}` | `ORD-2400` | Full `ArchivedOrder` schema; `dispatchedAt` stored as Firestore Timestamp or ISO string, plus `dispatchYear` (`number`), `dispatchMonth` (`number`), `dispatchDateKey` (`YYYY-MM-DD`) | Composite: `(dispatchYear, dispatchedAt desc)`, `(dispatchYear, dispatchMonth, dispatchedAt desc)`, `(dispatchDateKey, dispatchedAt desc)`, `(customerId, dispatchedAt desc)`, `(productType, dispatchedAt desc)` |
| `cuttingTables/{tableId}` | `tbl-01` | `id`, `name`, `tableNumber`, `isActive`, `status`, `assignedOrderId`, `assignedAt`, `startedAt` | Composite: `(isActive, tableNumber asc)`, `(isActive, status)` |
| `workflowStages/{stageId}` | `stg-cutting` | `id`, `name`, `description`, `orderIndex` | Single-field: `orderIndex asc` |
| `auditLogs/{auditId}` | Auto / `aud-xxx` | All `AuditLog` fields + `dateKey` (`YYYY-MM-DD`) | Composite: `(actorStaffId, timestamp desc)`, `(category, timestamp desc)`, `(actionType, timestamp desc)`; Single: `timestamp desc` |
| `activityLogs/{activityId}` *(new)* | Auto / `act-xxx` | `id`, `type`, `actor`, `actorStaffId`, `message`, `entityId`, `timestamp` | Single-field: `timestamp desc` |
| `factorySettings/default` | `default` | `factoryName`, `unitCode`, `defaultLeadTimeDays`, `dailyCapacityUnits`, `qualityTargetPercent`, `notifyOnStageDelay`, `customerPortalPublicTracking`, `garmentSizes[]` | N/A (singleton) |
| `customerMessages/{messageId}` *(new)* | Auto | `customerId`, `customerName`, `orderId`, `senderName`, `senderPhone`, `message`, `createdAt`, `status` (`'new' \| 'reviewed'`) | Composite: `(customerId, createdAt desc)`, `(orderId, createdAt desc)` |

---

## 16. GAPS, ASSUMPTIONS & QUESTIONS

### Gaps / Inconsistencies Found in Frontend Code
1. **Unwired Firebase SDK**: `shared/firebase/firebaseConfig.js` exists, but `firebase` is not in `package.json`, and neither app imports `shared/firebase`.
2. **Audit Log Coverage Gaps**: `recordAuditLog` is called for order creation, order update, cutting assign/reassign/complete, and dispatch — **but NOT called** for `handleDeleteOrder`, `handleStartCutting`, `handlePauseCutting`, `handleResumeCutting`, `handleAddCustomer`, `handleUpdateCustomer`, `handleAddStaff`, `handleUpdateStaff`, `handleAddStage`, `handleRenameStage`, `handleMoveStageOrder`, `handleDeleteStage`, `handleResetStages`, `handleAddCuttingTable`, `handleRenameCuttingTable`, `handleToggleCuttingTableActive`, `handleSetCuttingTableStatus`, `setGarmentSizes`, or `setFactorySettings` (even though `INITIAL_AUDIT_LOGS` includes sample entries for `Customers`, `Staff`, `Workflow`, and `Settings`!).
3. **Order Number & Bill Number Collisions**:
   - `NewOrderView` and `resolveNextOrderId` compute `ORD-${max + 1}` from active `orders` **only**, ignoring `archivedOrders` (so `ORD-2412`..`ORD-2421` in `INITIAL_ARCHIVED_ORDERS` could collide with new active orders!).
   - `billNo` defaults to `AP-${1080 + orders.length + 1}`, which will collide whenever orders are deleted or dispatched to `archivedOrders`. Backend should use an atomic counter document (e.g. `factorySettings/counters`).
4. **Hidden / Removed Order Fields**: `OrderDetailModal` initializes `internalNotes` and `attentionReason` in state and sends them in `handleSave`, but has **no UI inputs** for editing either field (only `NewOrderView` edits `internalNotes`).
5. **Multi-Garment Size Matrix Editing**: `NewOrderView` saves per-product matrices inside `garmentItems[]` and `items[].sizeGrid`, while `OrderDetailModal` only edits the single combined `order.sizeGrid` (not per-garment `garmentItems`).
6. **`portalEnabled` Not Checked on Customer Login**: `CustomersView` lets Admin disable `portalEnabled`, and `INITIAL_CUSTOMERS` sets `cust-4` to `portalEnabled: false`, but `CustomerLoginPage.jsx` does not check `portalEnabled` (and `MOCK_CUSTOMERS` lacks `portalEnabled`).
7. **Unused Settings Flags**: `INITIAL_FACTORY_SETTINGS` defines `qualityTargetPercent`, `notifyOnStageDelay`, and `customerPortalPublicTracking`, which are not editable in `SettingsView.jsx`.
8. **Unused `rememberMe` & Stubbed Modals**: `LoginPage` `rememberMe` checkbox has no effect (`localStorage` vs `sessionStorage` persistence); `Forgot Password?` and Customer `Message us` modals are demo stubs.
9. **Staff Account Creation vs Login**: `StaffView` allows creating new staff members (`handleAddStaff`), which only stores profile metadata — there is no password/invite creation flow or `authRole` selector (`admin` vs `staff`).
10. **Order History Year Hardcoding**: `OrderHistoryView` initializes `selectedYear` to `2026` instead of `new Date().getFullYear()`, and `ARCHIVE_SUPPORTED_YEARS` is hardcoded to `[2026, 2027]`.
11. **Customer Portal Dispatched Orders**: `CustomerPortalView` filters `MOCK_CUSTOMER_ORDERS` only; it does not currently query `archivedOrders` (so once an order is dispatched and removed from `orders`, it would disappear from the customer portal unless `archivedOrders` or a `status: 'dispatched'` field is also exposed).
12. **Client-Side Base64 Media**: `NewOrderView` and `OrderDetailModal` store base64 data URLs directly on order objects, which will exceed Firestore's 1 MiB document limit unless migrated to Firebase Storage.

### Assumptions Made *(inferred)*
- *(inferred)* **Counters**: Order numbers (`ORD-xxxx`) and Bill numbers (`AP-xxxx`) should be backed by atomic Firestore counter transactions covering both active `orders` and `archivedOrders` to guarantee uniqueness.
- *(inferred)* **Customer Portal Post-Dispatch**: Customers likely still want to see recently dispatched orders with `"Dispatched"` status rather than having them vanish upon dispatch; confirm whether `CustomerPortalView` should query both `orders` and customer-safe fields of `archivedOrders`.
- *(inferred)* **Staff Onboarding**: Creating a staff member in `StaffView` should trigger a Cloud Function to create a Firebase Auth user (or send a password-setup invite link) and set `{ role: 'staff' | 'admin', staffId }` custom claims.
- *(inferred)* **Phone Number Normalization**: Indian `+91` 10-digit normalization (`last 10 digits` -> E.164 `+91XXXXXXXXXX`) is assumed for matching Firebase Phone Auth `request.auth.token.phone_number` to `customers.phone`.

### Open Questions for Backend & Product Decisions
1. Should `CustomerPortalView` show **dispatched** (`archivedOrders`) orders too, or only active in-production orders?
2. When Admin creates a Staff member in `StaffView`, should they choose `Admin` vs `Staff` permission level and trigger an email invite?
3. What should happen when `CustomerPortalView` submits a message in the **Message us** modal (save to Firestore `customerMessages` + notify Admin, or send WhatsApp/email)?
4. Should `NewOrderView` auto-creating a **New Party** prompt for phone/email/city, since the Customer Portal requires a valid 10-digit mobile number to log in?
5. Should `OrderDetailModal` re-expose `internalNotes` / `attentionReason` editing or remain limited to `customerNote` and `attentionFlag`?
