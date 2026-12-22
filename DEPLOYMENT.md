# AthleitPRO — Dual-Frontend Architecture & Vercel Deployment Guide

## Folder Structure

```text
CRM/
├── apps/
│   ├── factory/                 # Factory Management Portal (Admin & Staff)
│   │   ├── public/brand/
│   │   ├── src/
│   │   ├── .env.example
│   │   ├── index.html
│   │   ├── package.json
│   │   └── vite.config.js
│   └── customer/                # Independent Customer Order Tracking Portal
│       ├── public/brand/
│       ├── src/
│       ├── .env.example
│       ├── index.html
│       ├── package.json
│       └── vite.config.js
├── shared/
│   └── firebase/                # Shared environment-based Firebase config & collection constants
│       ├── firebaseConfig.js
│       └── index.js
├── firebase/                    # Reserved for Firestore rules, Storage rules & Cloud Functions
│   ├── functions/
│   └── README.md
└── package.json                 # Monorepo convenience scripts
```

## Development & Build Commands

### Factory Portal (`apps/factory`)
- **Dev**: `npm run dev:factory` (or `cd apps/factory && npm run dev`) — runs on `http://localhost:5173`
- **Build**: `npm run build:factory` (or `cd apps/factory && npm run build`) — outputs to `apps/factory/dist`

### Customer Portal (`apps/customer`)
- **Dev**: `npm run dev:customer` (or `cd apps/customer && npm run dev`) — runs on `http://localhost:5174`
- **Build**: `npm run build:customer` (or `cd apps/customer && npm run build`) — outputs to `apps/customer/dist`

### Build Both
- `npm run build`

---

## Deploying to Vercel (Two Independent Projects)

Deploy the same Git repository as **two separate Vercel projects** pointing to the same Firebase project:

### Project 1: AthleitPRO Factory CRM
1. In Vercel, click **Add New → Project** and import the repository.
2. Set **Root Directory** to `apps/factory`.
3. **Framework Preset**: `Vite`
4. **Build Command**: `npm run build`
5. **Output Directory**: `dist`
6. Add Environment Variables (from `apps/factory/.env.example`):
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`

### Project 2: AthleitPRO Customer Portal
1. In Vercel, click **Add New → Project** and import the same repository again.
2. Set **Root Directory** to `apps/customer`.
3. **Framework Preset**: `Vite`
4. **Build Command**: `npm run build`
5. **Output Directory**: `dist`
6. Add the **same** `VITE_FIREBASE_*` Environment Variables (from `apps/customer/.env.example`) so both frontends connect to the single shared Firebase backend.
