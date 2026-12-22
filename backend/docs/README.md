# AthleitPRO Shared Firebase Backend Directory

*(Moved from root `firebase/README.md` into `backend/docs/README.md` during Step 1 backend scaffolding.)*

This `backend/` directory houses the shared, single-tenant Firebase backend used by both `apps/factory` (Admin/Staff CRM) and `apps/customer` (Customer Order Tracking Portal):

- `ARCHITECTURE.md` — Final Firestore schema, access matrix, callable Cloud Functions catalog, auth/claims model, Storage layout, and index specification
- `firebase.json` & `.firebaserc` — Firebase CLI & Emulator Suite configuration (using environment/alias placeholders only)
- `firestore.rules` & `firestore.indexes.json` — Cloud Firestore security rules (read-only by role; all writes via Cloud Functions) and composite indexes
- `storage.rules` — Cloud Storage security rules for order design images and PDF documents
- `functions/` — Firebase Cloud Functions v2 (Node.js 20, ES Modules, `asia-south1`)
- `scripts/` — Idempotent Admin SDK bootstrap & emulator seeding scripts
- `tests/` — Firestore & Storage security rules unit tests against the Firebase Emulator Suite
