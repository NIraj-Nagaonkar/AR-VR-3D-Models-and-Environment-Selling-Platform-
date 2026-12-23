# Ather3D — Master System Architecture, Setup & API Manual

**Live Deployment:** [https://ather3d.onrender.com](https://ather3d.onrender.com)  
**API Health Check:** [https://ather3d.onrender.com/api/health](https://ather3d.onrender.com/api/health)

> End-to-end platform for showcasing, commissioning, purchasing, delivering, generating, and managing AR/VR 3D models, 2D blueprints, and spatial environments—powered by **Node.js, Express, MongoDB (Mongoose + GridFS), MySQL (`ar_vr_payment`), Vanilla HTML5/CSS3/ES6+, Three.js, Multi-Provider AI (Gemini / OpenAI / Claude / Ollama), Luma AI, and Unity Editor Automation**.

---

## Table of Contents

1. [Overview & Key Features](#1-overview--key-features)
2. [System Architecture](#2-system-architecture)
3. [Data Models, MongoDB Schemas & MySQL Payment Schema](#3-data-models-mongodb-schemas--mysql-payment-schema)
4. [Core System Workflows](#4-core-system-workflows)
5. [Unity 3D Automation Pipeline](#5-unity-3d-automation-pipeline)
6. [Security Architecture & Gateways](#6-security-architecture--gateways)
7. [UI Design System & Theme Tokens](#7-ui-design-system--theme-tokens)
8. [Tech Stack & Project Structure](#8-tech-stack--project-structure)
9. [Setup, Installation & Environment Variables](#9-setup-installation--environment-variables)
10. [Application URLs & User Roles](#10-application-urls--user-roles)
11. [Complete REST API Reference](#11-complete-rest-api-reference)
12. [Testing & Troubleshooting](#12-testing--troubleshooting)

---

## 1. Overview & Key Features

**Ather3D** bridges 3D creators/administrators and customers inside a single unified server (`Backend/src/server.js`) that serves both the hardened REST API and static multi-page portals backed by dual persistence (**MongoDB** for catalog/users/requests/orders/GridFS media & deliverables, and **MySQL** for ACID payment ledgers):

- **Customer Portal (`/customer`)**:
  - **Latest Work Showcase**: Featured full-width banner card loading MongoDB-published showcase images/videos (with fallback to static showcase).
  - **Latest 2D Models & 3D Models**: Auto-populating 3-column card grids streaming images and `.mp4` videos directly from MongoDB GridFS (`/api/media/:id`) with interactive `<video>` playback controls.
  - **Cart-First Ordering & Custom Request Pipeline**: Clicking **Order Model** on catalog assets adds items to the **Shopping Cart (`/cart`)** for checkout and payment instead of placing unpaid orders directly. Customers can also submit custom AR/VR commissions (`fullName`, `workEmail`, `targetPlatform`, `specifications`, `blueprintFile` up to 50 MB) generating tracked `REQ-YYYY-XXXXXX` IDs.
- **Shopping Cart & MySQL Payment Checkout (`/cart`)**:
  - Manage item quantities, review line totals, and initiate secure payment checkout backed by HMAC-SHA256 signed payment intents and the **MySQL `ar_vr_payment`** database.
  - Completed payments automatically convert cart items into tracked orders (`ORD-YYYY-XXXXXX`) and redirect cleanly into **Orders & Request History**.
- **Orders & Request History (`/orders`)**:
  - Unified customer history view sorted **newest-first** (`createdAt DESC`, `_id DESC`), showing generated Order IDs (`ORD-YYYY-XXXXXX`), linked Request IDs (`REQ-YYYY-XXXXXX`), payment statuses, and private 3D deliverable download buttons once fulfilled by an admin.
- **Admin Dashboard (`/admin`)**:
  - **Latest Work Publisher**: Visual **Latest Work** banner card with **Add your latest work** click-to-upload modal and live preview/delete controls backed by MongoDB GridFS.
  - **Model Catalog & Media Manager**: Category tabs (`All Models`, `3D Models`, `2D Models`, `AR Assets`, `VR Environments`, `Digital Twins`), live media previews, and cascading Delete (removes both the `Product` record and its GridFS media chunks).
  - **Requests & Orders Operations Hub**: Dynamic tabbed hub combining **Incoming Requests** (`REQ-...`) and **Customer Orders & Delivery** (`ORD-...`), live search across IDs/clients/emails/items, status filter pills, **Deliver by ID** quick modal, and private 3D model delivery stored in MongoDB GridFS (`deliverables` bucket).
  - **Account, Session & Security Center**: Profile editor, session telemetry view, and streamlined navigation to Customer Portal or AI Workspace.
- **AI 3D Workspace (`/workspace`)**:
  - **3D AI Agent (Prompt → Unity CLI → WebGL)**: Multi-provider AI spatial compiler (`Gemini`, `OpenAI`, `Claude`, `Ollama`, or offline procedural templates) generates a validated `manifest.json`, builds a matching procedural `.glb` preview (`proceduralGlb.js`) with Three.js + OrbitControls, and compiles native Unity prefabs/materials/animations/scenes via batchmode CLI or live Editor inbox (`unityBridge.js`).
  - **Gemini Spatial Chat & Vision Inspector**: Conversational 3D shader/topology assistant with multi-model failover and multimodal render analysis (`topology`, `pbr`, `lighting`, `prompt`).
  - **Luma AI Studio**: Async text-to-image / text-to-video generation (`uni-1`, `ray-3.2`) with polling and SSRF-protected CDN image proxy.
- **Authentication & Zero-Leak Password Recovery**:
  - Bcrypt password hashing (cost factor 12), 8-hour JWT sessions, and SHA-256 hashed 1-hour password reset tokens delivered via Gmail/SMTP (`nodemailer`) or local dev-mode modal links (`NODE_ENV=development`).

---

## 2. System Architecture

### 2.1 High-Level Component Topology

```text
┌───────────────────────────────────────────────────────────────────────────────┐
│                            Browser Client Layer                               │
│                                                                               │
│  Login / Sign-up / Reset │ Customer Portal, Cart & Orders │ Admin & Workspace │
│  (login, sign-up, reset) │ (Customer, Cart, Orders.html)  │ (Admin, Workspace)│
└──────────────────────────┴───────────────┬────────────────┴───────────────────┘
                                           │  HTTP / JSON / Multipart / Range
                                           ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│                       Express.js Server (Port 5000)                           │
│                                                                               │
│  Security Gateways                                                            │
│  ├── Helmet Security Headers & Content Security Policy (CSP)                  │
│  ├── CORS Origin Allow-list (ALLOWED_ORIGINS)                                 │
│  ├── Rate Limiters (/api: 1000/15m excl. /media/ · Auth: 20/15m excl. GET)    │
│  ├── JWT Auth & RBAC (authenticate / requireRole('admin'))                    │
│  ├── HMAC-SHA256 Payment Intent Signing (PAYMENT_HMAC_SECRET)                 │
│  └── SSRF Filter (Luma CDN hostname allow-list + private IP block)            │
│                                                                               │
│  Application Modules (Backend/src/Modules/)                                   │
│  ├── /api/users     → Auth, JWT, profile, forgot/reset password               │
│  ├── /api/products  → Catalog CRUD (Latest Work, 2D, 3D, AR, VR, Env)         │
│  ├── /api/media     → MongoDB GridFS image/video upload & Range streaming     │
│  ├── /api/requests  → Custom commissions (REQ-*) & Multer private uploads     │
│  ├── /api/orders    → Order history (ORD-*), checkout & GridFS deliverables   │
│  ├── /api/payments  → Payment intents, verification, webhooks & refunds       │
│  ├── /api/chat      → Gemini chat proxy, Vision audit & image proxy           │
│  ├── /api/luma      → Luma AI async image/video generation                    │
│  └── /api/agent     → AI-to-Unity orchestrator, policy, runner & GLB          │
│                                                                               │
│  Static Serving                                                               │
│  ├── /, /login, /signup, /customer, /cart, /orders, /admin, /workspace        │
│  └── /Front-end & /Assets → HTML/CSS/ES Modules & fallback media              │
└───────┬──────────────────────────┬─────────────────────────┬──────────────────┘
        │                          │                         │
        ▼                          ▼                         ▼
┌───────────────────┐  ┌───────────────────────┐  ┌─────────────────────────────┐
│     MongoDB       │  │         MySQL         │  │   External AI & Unity CLI   │
│ (ar_vr_platform)  │  │    (ar_vr_payment)    │  │                             │
│                   │  │                       │  │  • Gemini / OpenAI / Claude │
│ • Users           │  │ • payment_intents     │  │  • Ollama (local LLM)       │
│ • Products        │  │ • payment_intent_items│  │  • Luma Labs API            │
│ • Requests        │  │ • payment_attempts    │  │  • Unity Editor 6000.6.1f1  │
│ • Orders          │  │ • payment_transactions│  │    - Batch (-executeMethod) │
│ • AgentRuns/Steps │  │ • payment_refunds     │  │    - Live (Aether3DInbox/)  │
│ • GridFS media    │  │ • payment_gateway_    │  └─────────────────────────────┘
│ • GridFS          │  │   events & audit_logs │
│   deliverables    │  │ • Views & 60s Sweeper │
└───────────────────┘  └───────────────────────┘
```

### 2.2 Architectural Data-Flow Diagram (Mermaid)

```mermaid
flowchart TD
    subgraph ClientLayer["Frontend Client Layer (Vanilla HTML/CSS/ES Modules + Three.js)"]
        A1["Customer Portal, Cart & Orders<br>(Customer / Cart / Orders.html)"]
        A2["Admin Operations Dashboard<br>(Admin.html)"]
        A3["AI 3D Workspace<br>(Workspace.html)"]
        A4["Auth Pages<br>(login / sign-up / reset-password)"]
    end

    subgraph SecurityGateways["API Gateway & Security Layer (Express.js)"]
        G1["Helmet CSP & Security Headers"]
        G2["CORS Filter (ALLOWED_ORIGINS)"]
        G3["Rate Limiter (/api 1000/15m | Auth 20/15m)"]
        G4["JWT Auth + requireRole RBAC"]
        G5["HMAC-SHA256 Signing, SSRF Guard & Command Policy"]
    end

    subgraph BackendModules["Backend Modules (Backend/src/Modules/)"]
        M1["User & Product Modules"]
        M2["Media Module (GridFS Showcase)"]
        M3["Request & Order Modules (REQ / ORD / Deliverables)"]
        M4["Payment Module (Intents, Verify, Webhook, Refund)"]
        M5["Chat, Luma & Agent Modules"]
    end

    subgraph Persistence["Dual Database Storage & Execution"]
        MDB[("MongoDB<br>ar_vr_platform + GridFS (media & deliverables)")]
        SQL[("MySQL<br>ar_vr_payment (7 Tables + 2 Views)")]
        FS[("Private Disk<br>Backend/uploads/ & jobs/")]
        UNITY["Unity Editor (Batch CLI / LiveBridge.cs)"]
    end

    ClientLayer --> SecurityGateways
    SecurityGateways --> BackendModules
    M1 & M2 & M3 & M5 --> MDB
    M3 & M4 --> SQL
    M3 & M5 --> FS
    M5 --> UNITY
```

---

## 3. Data Models, MongoDB Schemas & MySQL Payment Schema

### 3.1 `User` (`Backend/src/Modules/User/user.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `name` | String | Required, trimmed |
| `email` | String | Required, unique, lowercase, trimmed |
| `password` | String | Bcrypt hash, `select: false` (never returned in queries) |
| `role` | Enum | `"customer"` (default) \| `"admin"` (only via `seedAdmin.js`) |
| `tokenVersion` | Number | Incremented on logout and password reset to revoke issued JWTs server-side |
| `passwordResetToken` | String | SHA-256 hash of raw reset token, `select: false` |
| `passwordResetExpires` | Date | Expiry timestamp (1 hour), `select: false` |

### 3.2 `Product` (`Backend/src/Modules/Product/product.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `title` | String | Required, trimmed |
| `description` | String | Default `""` |
| `category` | Enum | `"Latest Work"`, `"AR"`, `"VR"`, `"3D Model"`, `"2D Model"`, `"Environment"` |
| `price` | Number | Required, `min: 0` |
| `previewUrl` | String | Public preview URL or `/api/media/<id>` GridFS stream |
| `thumbnailUrl` | String | Optional poster image URL or `/api/media/<id>` |
| `mediaType` | Enum | `"image"` (default) \| `"video"` |
| `mediaFileId` | String | MongoDB GridFS ObjectId string for primary media |
| `thumbnailFileId` | String | MongoDB GridFS ObjectId string for poster image |
| `assetKey` | String | Private storage key, `select: false` (never exposed publicly) |
| `tags` / `format` | String[] | Searchable tags and file formats (e.g. `["GLB", "MP4"]`) |
| `polyCount` | Number | Optional polygon count (`min: 0`) |
| `status` | Enum | `"draft"` (default) \| `"published"` |
| `createdBy` | ObjectId → `User` | Derived from JWT `req.user._id` |

### 3.3 MongoDB GridFS Buckets (`media` & `deliverables`)
- **`media` (`media.files` & `media.chunks`)**: Stores public showcase images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`) and videos (`.mp4`, `.webm`, `.mov`, `.m4v`, up to 100 MB) in 255 KB chunks with HTTP `Range` support.
- **`deliverables` (`deliverables.files` & `deliverables.chunks`)**: Stores private 3D deliverable packages uploaded by admins for specific customer orders (`ORD-...` / `REQ-...`). Never mounted statically; streamed only via RBAC-checked `GET /api/orders/:identifier/delivery/download`.

### 3.4 `Request` (`Backend/src/Modules/Request/request.model.js`)
| Field | Type | Notes |
|---|---|---|
| `requestId` | String | Human-readable unique identifier (`REQ-YYYY-XXXXXX`) |
| `user` | ObjectId → `User` | Customer who submitted the request |
| `fullName` / `workEmail` | String | Contact info |
| `targetPlatform` | String | `meta-quest`, `apple-vision`, `mobile-ar`, `webxr`, `other` |
| `specifications` | String | Detailed client brief |
| `fileName` / `fileKey` | String | Original filename and private server file path (`Backend/uploads/`) |
| `status` | Enum | `Pending` (default), `Accepted`, `InProgress`, `Completed`, `Delivered`, `Rejected` |
| `adminNote` / `quotedPrice` | String / Number | Admin review note and optional quoted price (`min: 0`) |

### 3.5 `Order` (`Backend/src/Modules/Order/order.model.js`)
| Field | Type | Notes |
|---|---|---|
| `orderId` | String | Human-readable unique order ID (`ORD-YYYY-XXXXXX`) |
| `user` | ObjectId → `User` | Owning customer |
| `product` / `request` | ObjectId | Linked `Product` (catalog purchase) or `Request` (`REQ-YYYY-XXXXXX` commission) |
| `quantity` | Number | Item quantity ordered (`min: 1`) |
| `amountPaise` | Number | Authoritative total price stored as safe non-negative integer paise (`₹1.00 = 100 paise`) |
| `amount` | Number | Display rupee value derived from `amountPaise` |
| `status` | Enum | Order lifecycle state (e.g. `Placed`, `InProgress`, `Delivered`, `Cancelled`) |
| `paymentStatus` | String | Payment settlement state synchronized from MySQL `ar_vr_payment` |
| `paymentId` / `transactionId` | String | Cross-database reference IDs linking MongoDB `Order` to MySQL payment records |
| `delivery` | Object | Metadata for private GridFS `deliverables` bucket (`fileId`, `fileName`, `deliveredAt`, `deliveredBy`) |

### 3.6 AI Agent Models (`AgentRun`, `AgentStep`, `Artifact`)
- **`AgentRun`**: Tracks `userId`, `jobId`, `prompt`, `provider`, `providerUsed`, `model`, `status` (`QUEUED`, `RUNNING`, `AWAITING_APPROVAL`, `COMPLETED`, `FAILED`, `CANCELLED`), `stepCount`, `currentStepId`, `messages[]`, `modelOutput` (`glbUrl`, `unityMode`, `prefabPath`, `scenePath`, `assetFolder`, `summary`), and `error`.
- **`AgentStep`**: Tracks `runId`, `index`, `tool` (`plan_model`, `build_model_unity`, `open_in_unity`), `args`, `reason`, `risk` (`LOW` | `MEDIUM` | `HIGH`), `command`, `execSpec`, `commandHash` (SHA-256), `cwd`, `status` (`PROPOSED`, `APPROVED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `DENIED`), `exitCode`, `outputTail`, and `artifacts[]`.
- **`Artifact`**: Tracks `runId`, `stepId`, `kind` (`manifest`, `glb`, `unity-asset`, `log`, `image`), `fileName`, `filePath`, `fileSize`, and `mimeType`.

### 3.7 MySQL Payment Database (`ar_vr_payment` — `Backend/src/Modules/Payment/ar_vr_payment.sql`)

Managed via a `mysql2/promise` connection pool (`Backend/src/config/mysql.js`) with an automatic **60-second expiry sweeper** for stale pending intents and idempotent startup schema/index upgrades (`uq_attempt_idem`, `uq_txn_idem`, and `BIGINT UNSIGNED` `*_paise` columns backfilled from legacy `DECIMAL` columns).

All payment, capture, order, and refund calculations operate strictly on **integer paise** (`Backend/src/Modules/Payment/money.js`), converting to rupees only for display and legacy columns:

| Object | Kind | Purpose |
|---|---|---|
| `payment_intents` | Table | Master payment session header, customer reference, `amount_paise` / `amount_captured_paise` / `amount_refunded_paise`, currency, HMAC signature, and lifecycle status |
| `payment_intent_items` | Table | Normalized cart/product/request line items tied to each payment intent (`quantity`, `unit_price_paise`, `line_amount_paise`, product/request references) |
| `payment_attempts` | Table | Individual gateway payment attempt records per intent with `UNIQUE KEY uq_attempt_idem (idempotency_key)` and `amount_paise` |
| `payment_transactions` | Table | Verified financial settlement records (`transactionId`, `amount_paise`, `refunded_amount_paise`, `UNIQUE KEY uq_txn_idem (idempotency_key)`, gateway status) |
| `payment_refunds` | Table | Admin-initiated full or partial refund entries (`amount_paise`) linked to transactions |
| `payment_gateway_events` | Table | Recorded **signature-verified** webhook gateway event payloads (`uq_gateway_event`) for deduplication & traceability |
| `payment_audit_logs` | Table | Immutable audit trail capturing payment state transitions and administrative actions |
| `v_payment_overview` | SQL View | Consolidated reporting view joining payment intents, item counts, and transaction settlement status |
| `v_revenue_daily` | SQL View | Daily aggregated revenue summary across completed transactions |

> **Inspecting All Orders & Payments in MySQL:**
> ```sql
> USE ar_vr_payment;
> SELECT * FROM v_payment_overview ORDER BY created_at DESC;
> SELECT * FROM v_revenue_daily;
> ```

---

## 4. Core System Workflows

### 4.1 Authentication & Password Recovery

```mermaid
sequenceDiagram
    autonumber
    actor User as Customer / Admin
    participant UI as login.js / modal
    participant API as /api/users/*
    participant DB as MongoDB (Users)
    participant Mail as Nodemailer (SMTP)

    User->>UI: Click "Forgot Password?" & enter email
    UI->>API: POST /api/users/forgot-password { email }
    API->>DB: findOne({ email })
    alt User Found
        API->>API: rawToken = randomBytes(32) -> sha256(rawToken)
        API->>DB: Save hashed token + 1h expiry
        alt SMTP_USER & SMTP_PASS configured
            API->>Mail: Send HTML/text reset email (APP_URL/Login/reset-password.html?token=...)
        else NODE_ENV === "development"
            API-->>UI: Return devResetUrl + log to console
        end
    end
    API-->>UI: 200 OK (Generic message; no devResetUrl in production)
    User->>API: POST /api/users/reset-password/:token { password }
    API->>DB: Match sha256(token) & passwordResetExpires > now
    API->>DB: Update bcrypt password hash & clear reset fields
```

### 4.2 Commission Request & Order Status Lifecycle

```text
  Submit Request (Customer → REQ-YYYY-XXXXXX)
            │
            ▼
       ┌─────────┐
       │ Pending │
       └────┬────┘
            │ Admin reviews specifications & blueprint
     ┌──────┴───────┐
     ▼              ▼
┌──────────┐  ┌──────────┐
│ Accepted │  │ Rejected │
└────┬─────┘  └──────────┘
     │  (Creates/links ORD-YYYY-XXXXXX & syncs payment state)
     ▼
┌────────────┐     ┌───────────┐     ┌───────────┐
│ InProgress │ ──► │ Completed │ ──► │ Delivered │  (Private GridFS deliverable attached)
└────────────┘     └───────────┘     └───────────┘
```

### 4.3 MongoDB GridFS Media & Dynamic Catalog Showcase

1. **Admin Upload (`/admin`)**:
   - Clicking **Add your latest work** / **+ Add Latest Work** (or publishing a `2D Model` / `3D Model`) opens `uploadModelModal`.
   - Frontend uploads the image or `.mp4` video (plus optional video poster) via `POST /api/media/upload` (`multipart/form-data`, `multer.memoryStorage()`).
   - `media.controller.js` streams the buffer into MongoDB `GridFSBucket("media")` and returns `/api/media/<fileId>`.
   - Frontend submits `POST /api/products` with `category`, `previewUrl`, `thumbnailUrl`, `mediaType`, `mediaFileId`, `thumbnailFileId`, and `status: "published"`.
2. **Customer Auto-Load (`/customer`)**:
   - `Customer.js` fetches `GET /api/products?limit=50` and separates items into:
     - `Latest Work` → `#latest-work-grid` (single full-width featured banner when 1 item is published)
     - `2D Model` → `#models-2d-grid` (3-column `auto-fill` grid)
     - `3D Model` / `AR` / `VR` / `Environment` → `#models-3d-grid` (3-column `auto-fill` grid)
   - `GET /api/media/:id` handles HTTP `Range` requests (`206 Partial Content`) so browsers seek and buffer MongoDB-hosted `.mp4` videos smoothly.
3. **Deletion**: Deleting any item in `/admin` deletes both the `Product` document and its GridFS chunks via `deleteGridFsFile()`.

### 4.4 AI Workspace Chat & Luma Generation

- **Gemini Text Chat (`POST /api/chat`)**: Routes prompts through a fallback model chain (`gemini-3.6-flash` → `gemini-flash-latest` → `gemini-3.5-flash` → `gemini-3.5-flash-lite`) if a model returns `429` or `503`.
- **Gemini Vision (`POST /api/chat/analyze-image`)**: Evaluates base64 renders for `topology`, `pbr`, `lighting`, or `prompt` generation.
- **Luma Async Generation (`POST /api/luma/generations` + `GET /api/luma/generations/:id`)**: Starts a Luma job (`uni-1`, `ray-3.2`) and polls until `state: "completed"`, returning a normalized media URL.

### 4.5 Shopping Cart, MySQL Payment Gateway & Order History Flow

```mermaid
sequenceDiagram
    autonumber
    actor Client as Customer
    participant Catalog as Customer.html / Cart.html
    participant PayAPI as /api/payments/*
    participant OrderAPI as /api/orders/*
    participant MySQL as MySQL (ar_vr_payment)
    participant Mongo as MongoDB (Orders)

    Client->>Catalog: Click "Order Model" → Adds item to Cart (/cart)
    Client->>Catalog: Review quantities & click "Proceed to Checkout"
    Catalog->>PayAPI: POST /api/payments/create-intent (items)
    PayAPI->>MySQL: Insert payment_intents + payment_intent_items + audit log
    PayAPI-->>Catalog: Return paymentId & HMAC-SHA256 signature
    Client->>PayAPI: POST /api/payments/verify (paymentId, signature, method)
    PayAPI->>MySQL: Record payment_attempts, payment_transactions & audit log
    PayAPI->>Mongo: Create Order(s) (ORD-YYYY-XXXXXX, paymentStatus, paymentId, transactionId)
    PayAPI-->>Catalog: Confirmed → Clear Cart & redirect to /orders (newest-first)
```

- Direct catalog/commission order helpers (`syncDirectOrdersToMySQL` in `order.controller.js`) also synchronize direct orders into `ar_vr_payment` so MySQL remains an authoritative ledger across every order path.

### 4.6 Private ID-Based 3D Model Delivery (`/admin` → `/orders`)

1. Admin opens **Requests & Orders Operations** in `/admin` (or clicks **Deliver by ID**), selects or enters any target `ORD-YYYY-XXXXXX` or `REQ-YYYY-XXXXXX` identifier, and uploads the final 3D package (`.glb`, `.gltf`, `.zip`, `.fbx`, `.obj`, etc.).
2. `POST /api/orders/:identifier/deliver` saves the binary asset into MongoDB's private **`deliverables` GridFS bucket** and updates the order status to `Delivered`.
3. On `/orders`, the owning customer sees the updated status and a **Download** button that calls `GET /api/orders/:identifier/delivery/download`. Only the owning customer and admins can download the file (`403 FORBIDDEN` for all other users).

---

## 5. Unity 3D Automation Pipeline

### 5.1 Execution Flow
```text
Workspace (3D AI Agent tab) ──► POST /api/agent/runs { prompt, provider, model }
   1. plan_model         AI (Gemini / OpenAI / Claude / Ollama / offline) → manifest.json   [Auto-runs]
   2. build_model_unity  proceduralGlb.js (.glb) + Unity build (Assets/Generated/<jobId>/)  [Allow/Deny]
   3. open_in_unity      Opens Unity Editor on generated scene (skipped in live mode)       [Allow/Deny]
```

### 5.2 Multi-Provider Planner (`Backend/src/Modules/Agent/tools/aiPlanner.js`)
- Supports **Gemini**, **OpenAI** (and OpenAI-compatible endpoints via `OPENAI_BASE_URL`), **Anthropic Claude**, **Ollama** (local), and **Offline** keyword templates (rover, drone, tree, sword, robot, house).
- Validates and clamps AI JSON responses into **Manifest Schema v2** (`schemaVersion: 2`, `assetName`, `parts[]` of `box | sphere | cylinder | capsule` with `[x,y,z]` transforms & PBR materials, and `animations[]` of `spin | bob | swing | slide`).

### 5.3 Unity Hierarchy & Modes (`Unity/Assets/Editor/Aether3D/`)
- Both `proceduralGlb.js` (right-handed glTF) and `ModelBuilder.cs` (left-handed Unity) generate the exact same 3-node-per-part hierarchy so browser WebGL previews match Unity output:
  ```text
  <Asset>
    └─ <part>             (pivot: position + rotation)
         └─ <part>_motion (animated node: spin / bob / swing / slide)
              ├─ <part>_mesh   (primitive mesh carrying scale & PBR material)
              └─ <child pivots ...>
  ```
- **Batch Mode (`Unity.exe -batchmode -nographics`)**: Used when Unity is closed. Runs `Aether3D.ModelBuilder.ExecuteBuild` and writes `<Asset>.prefab`, `Materials/*.mat`, `<Asset>_Idle.anim`, `<Asset>.controller`, `<Asset>.unity`, and `unity_result.json`.
- **Live Mode (`LiveBridge.cs`)**: Used when Unity is already open (`UNITY_MODE=auto` detects running Editor). Backend writes a job into `<UnityProject>/Aether3DInbox/`; `LiveBridge.cs` picks it up within ~1 second and builds directly inside the open Editor scene.

---

## 6. Security Architecture & Gateways

| Layer | What It Does | Key File(s) |
|---|---|---|
| **CSP & Headers** | Helmet security headers; `script-src` drops `'unsafe-inline'` and uses a per-request nonce for `Workspace.html`. `script-src-attr` stays temporary until item 4.14. | `server.js` |
| **CORS** | Allows `ALLOWED_ORIGINS` and same-origin requests only. | `server.js` |
| **Rate Limiting** | `/api`: `1000 / 15 min` (skips `/media/`). `/api/users/*` mutations: `50 / 15 min`. | `server.js` |
| **Auth Cookies & CSRF** | JWT lives in an `httpOnly`, `SameSite=Strict` cookie (`ather_token`, `Secure` in prod/HTTPS). State-changing cookie calls need matching `X-CSRF-Token` header (`ather_csrf`). | `middleware/csrf.js`, `shared/auth.js` |
| **JWT & Revocation** | Accepts `Authorization: Bearer` or `ather_token` cookie only (**never** `?token=`). Checks `tokenVersion` so logout and password reset revoke old tokens immediately. | `middleware/authenticate.js` |
| **Secrets Check** | One shared HMAC helper — no `"ather3d"` fallback. Server refuses to start if `JWT_SECRET`, `MONGO_URI`, `PAYMENT_HMAC_SECRET` (16+ chars), or `PAYMENT_WEBHOOK_SECRET` (16+ chars) is missing. | `server.js`, `payment.secret.js` |
| **Webhooks** | Uses `express.raw()` to verify `x-webhook-signature` against raw bytes with `PAYMENT_WEBHOOK_SECRET`. Bad/missing signatures return `401` before any DB write; events deduplicate by `eventId`. | `payment.routes.js`, `payment.controller.js` |
| **Idempotency & Money** | `/verify` requires a client `idempotencyKey` (8–80 chars) backed by `UNIQUE` indexes. All totals and refunds run in integer paise. | `payment.controller.js`, `money.js` |
| **Atomic Ledger Sync** | Direct orders fail loudly (`503`) if MySQL is down. Writes MySQL first (uncommitted), inserts MongoDB orders, then commits — rolling back on error. | `order.controller.js` |
| **Agent Guard** | Hashes each command (`SHA-256`), runs with `shell: false`, strips secrets from child env, and **refuses startup** if `NODE_ENV=production` and `AGENT_AUTO_APPROVE=true`. | `agent.policy.js`, `server.js` |
| **Structured Logs** | `pino` JSON logs with `X-Request-Id` correlation IDs and automatic `[REDACTED]` masking of passwords, tokens, cookies, card numbers, and CVV. | `config/logger.js` |
| **SSRF / Redirect / XSS** | Allowlisted Luma proxy hosts, single-slash `?next=` validation, `escapeHtml()` / `textContent`, `select: false` on secrets, and private `Backend/uploads/`. | `chat.routes.js`, `login.js`, frontend |

### Security & Quality Roadmap Status

| Item | Status | Summary |
|---|---|---|
| **Rotate secrets** | Done (local) | Rotated `JWT_SECRET`, `PAYMENT_HMAC_SECRET`, `PAYMENT_WEBHOOK_SECRET` — *rotate `GEMINI_API_KEY`, `LUMA_API_KEY`, `MYSQL_PASSWORD`, and `ADMIN_PASSWORD` manually* |
| **4.2** Webhook HMAC | Done | Raw-body signature check; `401` before DB write; dedup + state updates |
| **4.3** Secret helper | Done | Removed `"ather3d"` fallback; shared helper, min 16 chars |
| **4.4** URL tokens | Done | Removed `?token=` from `authenticate.js` |
| **4.5** Cookies, CSRF, CSP | Done | `httpOnly` cookie + CSRF + `tokenVersion` + nonce CSP on `script-src` |
| **4.6** Idempotency keys | Done | Requires 8–80 char key + `UNIQUE` DB indexes |
| **4.7** Ledger sync errors | Done | Fails loudly (`503`) and rolls back on failure |
| **4.9** Auto-approve guard | Done | Blocks `AGENT_AUTO_APPROVE=true` in production |
| **4.10** Integer paise | Done | `BIGINT` `*_paise` columns, `Order.amountPaise`, refund reconciliation test |
| **4.11** Tests & CI | Done | Jest + Supertest suites (`npm test`) + GitHub Actions CI |
| **4.12** Structured logging | Done | `pino` + request IDs + secret redaction |
| **4.1** Card handling | Deferred | Planned for last (demo cleanup or Razorpay/Stripe Checkout) |
| **4.8** Password/lockout | Skipped | Skipped for now |
| **4.13–4.15** Phase 3 | Pending | Docker/portability, splitting `Admin.js`/`AiAgent.js` + inline handlers, doc cleanup |

---

## 7. UI Design System & Theme Tokens

- **Admin Panel (`Admin.css`) & AI Workspace (`Workspace.css`)** — **Sky Blue & White** theme:
  - Primary Sky: `#0284C7` (hover `#0369A1`, light `#38BDF8`, subtle `#E0F2FE`, accent `#0EA5E9`)
  - Canvas & Cards: `#FFFFFF` surfaces with `#E2E8F0` borders and `#0F172A` / `#64748B` typography
  - **Requests & Orders Operations Hub**: Dynamic tabs (**Incoming Requests** / **Customer Orders & Delivery**), live KPI counters, ID/keyword search bar, status filter pills, and clean action buttons without decorative icon clutter.
- **Customer Portal, Cart & Orders (`Customer.css`, `Cart.css`, `Orders.css`)**:
  - **Centered Minimal Navbar** (`customerShared.js`): Clean single-line navigation aligned cleanly in the center with smooth page transitions between `/customer`, `/cart`, and `/orders`.
  - Single full-width featured banner grid for **Latest Work** (`#work .grid-3` with `auto-fit`) and compact 3-column catalog grids for **Latest 2D Models** & **3D Models** (`repeat(auto-fill, minmax(320px, 1fr))`).
- **Auth Pages (`login.css`, `sign-up.css`)**:
  - Full-bleed dark backdrop (`/Assets/Anime1.jpeg` with `#0b1120` fallback) and solid `#0f172a` blurred modal overlay (`backdrop-filter: blur(8px)`).

---

## 8. Tech Stack & Project Structure

**Packages (`package.json`)**:
- **Runtime:** `express`, `mongoose`, `mysql2`, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `dotenv`, `cors`, `helmet`, `express-rate-limit`, `multer`, `nodemailer`, `pino`, `sharp`, `adm-zip`, `tar`, `fbx2gltf`, `@gltf-transform/*`.
- **Dev & Test:** `jest`, `supertest`, `mongodb-memory-server`, `nodemon`.

**Key Additions:**
- `Backend/src/config/logger.js` — `pino` structured logger with `X-Request-Id` middleware & secret redaction.
- `Backend/src/middleware/csrf.js` — Double-submit CSRF cookie middleware & cookie helpers.
- `Backend/src/Modules/Payment/payment.secret.js` — Shared HMAC secret/signature helper (no fallbacks, min 16 chars).
- `Backend/src/Modules/Payment/money.js` — Exact integer paise arithmetic helpers.
- `Backend/tests/` & `jest.config.js` — Automated unit/integration tests (`auth.test.js`, `payments.test.js`, `agentPolicy.test.js`, `logger.test.js`).
- `.github/workflows/ci.yml` — GitHub Actions CI (`npm ci`, `npm test`, `npm audit --audit-level=high`).
- `.env.example` — Committed template documenting required variables with placeholders only.

```text
Major/ (local runtime directory: C:\MajorApp)
├── Assets/                              # Static branding & fallback images
├── Backend/
│   ├── .env                             # Optional backend env overrides (gitignored)
│   ├── .env.example                     # Sample env template
│   ├── uploads/                         # Private blueprint & Unity job directory (gitignored)
│   └── src/
│       ├── server.js                    # Express server, CSP, CORS, rate limiters & routes
│       ├── config/
│       │   ├── db.js                    # MongoDB Mongoose connection
│       │   └── mysql.js                 # MySQL pool (ar_vr_payment) & 60s expiry sweeper
│       ├── middleware/
│       │   ├── authenticate.js          # JWT verify + requireRole
│       │   └── errorHandler.js          # Unified error formatting
│       ├── scripts/
│       │   ├── seedAdmin.js             # One-time admin account seeder
│       │   └── test_everything.js       # Master automated test suite
│       └── Modules/
│           ├── User/                    # user.model.js, user.controller.js, user.routes.js
│           ├── Product/                 # product.model.js, product.controller.js, product.routes.js
│           ├── Media/                   # media.controller.js (GridFS), media.routes.js
│           ├── Request/                 # request.model.js, request.controller.js, request.routes.js
│           ├── Order/                   # order.model.js, order.controller.js, order.routes.js
│           ├── Payment/                 # ar_vr_payment.sql, payment.controller.js, payment.routes.js
│           ├── Chat/                    # chat.routes.js (Gemini chat, Vision & SSRF proxy)
│           ├── Luma/                    # luma.routes.js (Luma status, create, poll)
│           └── Agent/                   # orchestrator, policy, runner, unityBridge, tools/(aiPlanner, proceduralGlb)
├── Front-end/
│   ├── Admin/                           # Admin.html/.css/.js, Workspace.html/.css/.js
│   ├── Customer/                        # Customer.html/.css/.js, Cart.html/.css/.js, Orders.html/.css/.js, customerShared.js
│   ├── Login/                           # login.html/.css/.js, sign-up.html/.css/.js, reset-password.html/.js
│   └── shared/                          # api.js, auth.js, guard.js, tokens.css, ui/toast.js
├── Unity/Assets/Editor/Aether3D/        # ModelBuilder.cs, LiveBridge.cs, ManifestModels.cs
├── Readme/
│   ├── README.md                        # Unified documentation (this file)
│   └── README.docx                      # Word document copy of this documentation
├── package.json
└── .env                                 # Root environment configuration (gitignored)
```

---

## 9. Setup, Installation & Environment Variables

### 9.1 Installation & First Run

> **Windows + OneDrive Note:** Keep `node_modules` and runtime execution in a local non-OneDrive folder such as `C:\MajorApp` (or ensure `mysql2` and dependencies are installed cleanly) to prevent OneDrive sync locks.

```powershell
cd C:\MajorApp
npm install
net start MongoDB
mysql -u root -p < Backend/src/Modules/Payment/ar_vr_payment.sql   # First-time MySQL payment schema setup
node Backend/src/scripts/seedAdmin.js                              # First-time admin setup only
node Backend/src/server.js                                         # Standard start (or: npm run dev)
```

*(Optional)* Copy `Unity/Assets/Editor/Aether3D/*.cs` into `<UnityProject>\Assets\Editor\Aether3D\` for native Unity builds.

### 9.2 Environment Variables (`.env`)

`server.js` loads `Backend/.env` first, then the root `.env` (`Backend/.env` takes priority if a key is set in both).

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `PORT` | — | `5000` | Server port |
| `NODE_ENV` | — | `development` | `production` hides `devResetUrl`; `development` displays clickable reset link in modal |
| `APP_URL` | — | `http://localhost:5000` | Base URL for password reset emails/links |
| `MONGO_URI` | **Yes** | — | MongoDB URI (`mongodb://127.0.0.1:27017/ar_vr_platform`) |
| `MYSQL_HOST` / `MYSQL_PORT` | Payments | `127.0.0.1` / `3306` | MySQL server host & port |
| `MYSQL_USER` / `MYSQL_PASSWORD` | Payments | `root` / `<password>` | MySQL credentials for payment ledger pool |
| `MYSQL_DATABASE` | Payments | `ar_vr_payment` | Target MySQL payment schema |
| `PAYMENT_HMAC_SECRET` | **Yes** | — | Secret key (min 16 chars, distinct from `JWT_SECRET`) used to sign/verify payment intents with HMAC-SHA256 |
| `PAYMENT_WEBHOOK_SECRET` | **Yes** | — | Dedicated secret key (min 16 chars, distinct from `PAYMENT_HMAC_SECRET` & `JWT_SECRET`) used to verify raw-body `x-webhook-signature` headers |
| `LOG_LEVEL` | — | `info` | `pino` log level (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) |
| `JWT_SECRET` | **Yes** | — | Signing key for 8h JWT tokens (server refuses to start if unset) |
| `ALLOWED_ORIGINS` | — | `http://localhost:5000` | Comma-separated CORS origins |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seed | — | Admin account credentials used by `seedAdmin.js` |
| `GEMINI_API_KEY` | Optional | — | Google Gemini API key |
| `GEMINI_AGENT_MODEL` | — | `gemini-flash-latest` | Default Gemini model for 3D planning |
| `LUMA_API_KEY` | Optional | — | Luma Labs API key |
| `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_BASE_URL` | Optional | `gpt-4o-mini` | OpenAI or compatible API (OpenRouter, Groq, LM Studio, etc.) |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Optional | `claude-sonnet-5-5` | Anthropic Claude planner |
| `OLLAMA_URL` / `OLLAMA_MODEL` | Optional | `http://127.0.0.1:11434` | Local Ollama model endpoint |
| `AGENT_DEFAULT_PROVIDER` | — | `gemini` | `gemini` \| `openai` \| `anthropic` \| `ollama` \| `offline` |
| `AGENT_AI_TIMEOUT_MS` | — | `60000` | AI planner timeout (ms) |
| `UNITY_EDITOR_PATH` | Unity | — | Full path to `Unity.exe` |
| `UNITY_PROJECT_PATH` | Unity | — | Path to Unity project folder |
| `UNITY_MODE` | — | `auto` | `auto` \| `batch` \| `live` |
| `UNITY_JOB_TIMEOUT_MS` / `UNITY_LIVE_PICKUP_MS` | — | `600000` / `30000` | Unity batch/live timeouts (ms) |
| `AGENT_MAX_STEPS` / `AGENT_AUTO_APPROVE` | — | `12` / `false` | Max steps & optional auto-approval |
| `SMTP_USER` / `SMTP_PASS` / `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` | Optional | Gmail / `587` | SMTP credentials (e.g., Gmail App Password) for real password reset emails |

---

## 10. Application URLs & User Roles

| URL | Access | Description |
|---|---|---|
| `/` | Public | Redirects to `/Login/login.html` |
| `/login` | Public | Customer / Admin login + Forgot Password modal |
| `/signup` | Public | Customer sign-up |
| `/Login/reset-password.html?token=...` | Public | Set new password from reset token |
| `/customer` | Authenticated | Customer portal (Latest Work, 2D Models, 3D Models, Request Form) |
| `/cart` | Authenticated | Shopping cart & MySQL payment checkout gateway |
| `/orders` | Authenticated | Customer Orders & Request History (newest-first, IDs, private downloads) |
| `/admin` | Admin | Admin dashboard (Latest Work publisher, Catalog manager, Requests & Orders Operations Hub) |
| `/workspace` | Admin | AI Workspace (3D AI Agent, Gemini Chat, Luma Studio, Vision Inspector) |
| `/api/health` | Public | JSON health status including live `mysql` connectivity flag |

- **Customer**: Signs up at `/signup`; browses catalog, adds models to Cart, completes checkout via Payment Gateway, submits custom `REQ-...` commissions, tracks orders newest-first in `/orders`, and downloads private deliverables.
- **Admin**: Created only via `seedAdmin.js`; full access to `/admin`, `/workspace`, GridFS media uploads, catalog CRUD, order/request queue management, private `ORD-...`/`REQ-...` deliveries, payment overview/refunds, AI tools, and Unity automation.

---

## 11. Complete REST API Reference

**Base URL:** `http://localhost:5000/api` · **Auth Header:** `Authorization: Bearer <token>`  
Every response returns `{ success: true, ... }` or `{ success: false, code, message }`.

### 11.1 Health
- **`GET /api/health`** *(Public)* → `200 OK`:
  ```json
  { "success": true, "message": "Ather3D API is running", "mysql": true, "timestamp": "2026-12-18T10:00:00.000Z" }
  ```

### 11.2 Users (`/api/users`)
- **`POST /api/users/signup`** *(Public · Rate-limited)* — Body: `{ "name", "email", "password" }` (min 6 chars) → `201`: sets `httpOnly` `ather_token` & `ather_csrf` cookies and returns `{ success, token, user }`
- **`POST /api/users/login`** *(Public · Rate-limited)* — Body: `{ "email", "password" }` → `200`: sets `httpOnly` `ather_token` & `ather_csrf` cookies and returns `{ success, token, user }`
- **`POST /api/users/logout`** *(Authenticated · CSRF-protected for cookies)* — Increments `user.tokenVersion` to revoke issued JWTs server-side and clears auth/CSRF cookies → `200`: `{ success: true, message }`
- **`GET /api/users/me`** *(Authenticated)* → `200`: `{ success: true, user }` (ensures `ather_csrf` cookie is set)
- **`POST /api/users/forgot-password`** *(Public · Rate-limited)* — Body: `{ "email" }` → `200`: `{ success: true, message }` *(includes `devResetUrl` only when `NODE_ENV=development`)*
- **`POST /api/users/reset-password/:token`** *(Public · Rate-limited)* — Body: `{ "password" }` → `200`: `{ success: true, message }`

### 11.3 Media — MongoDB GridFS (`/api/media`)
- **`POST /api/media/upload`** *(Admin)* — `multipart/form-data` field `file` (max 100 MB; `.png/.jpg/.jpeg/.webp/.gif/.avif/.mp4/.webm/.mov/.m4v`) → `201`:
  ```json
  {
    "success": true,
    "file": { "id": "6b20...", "url": "/api/media/6b20...", "fileName": "...", "contentType": "video/mp4", "size": 1048576, "kind": "video" }
  }
  ```
- **`GET /api/media/:id`** *(Public)* — Streams image or video directly from GridFS; supports `Range: bytes=start-end` (`206 Partial Content`) for `<video>` seeking.
- **`DELETE /api/media/:id`** *(Admin)* → `200`: Deletes file & chunks from GridFS.

### 11.4 Products & Showcase Catalog (`/api/products`)
- **`GET /api/products`** *(Public)* — Query: `page` (1), `limit` (20, max 100), `category` (`Latest Work`, `2D Model`, `3D Model`, `AR`, `VR`, `Environment`), `search`. Returns `{ success, total, page, limit, products }` (`assetKey` always omitted).
- **`GET /api/products/:id`** *(Public)* → `200` (published items only).
- **`POST /api/products`** *(Admin)* — Body:
  ```json
  {
    "title": "Sci-Fi Rover 3D",
    "category": "3D Model",
    "description": "Animated rover showcase",
    "price": 1500,
    "previewUrl": "/api/media/6b20...",
    "thumbnailUrl": "/api/media/6b21...",
    "mediaType": "video",
    "mediaFileId": "6b20...",
    "thumbnailFileId": "6b21...",
    "format": ["GLB", "MP4"],
    "status": "published"
  }
  ```
- **`PUT /api/products/:id`** *(Admin)* — Partial update (`createdBy` protected).
- **`DELETE /api/products/:id`** *(Admin)* — Deletes product and cascades deletion to linked `mediaFileId` / `thumbnailFileId` in GridFS.

### 11.5 Custom Requests (`/api/requests`)
- **`POST /api/requests`** *(Authenticated)* — `multipart/form-data`: `fullName`, `workEmail`, `targetPlatform`, `specifications`, optional `blueprintFile` (max 50 MB) → `201` (assigns `REQ-YYYY-XXXXXX`).
- **`GET /api/requests/mine`** *(Authenticated)* → `200`: `{ success, count, requests }` (newest-first).
- **`GET /api/requests`** *(Admin)* — Query: `page`, `limit`, `status` → `200`: `{ success, total, page, limit, requests }`.
- **`PATCH /api/requests/:id/status`** *(Admin)* — Body: `{ "status": "Accepted", "adminNote": "...", "quotedPrice": 7500 }` → `200`.

### 11.6 Orders & Private Delivery (`/api/orders`)
- **`POST /api/orders`** *(Authenticated)* — Direct single-item/commission order creation; persists atomically with MySQL ledger via `createOrdersWithLedger` (returns `503 PAYMENT_DB_UNAVAILABLE` if MySQL is disconnected).
- **`POST /api/orders/checkout`** *(Authenticated)* — Creates orders from cart items (`quantity`, `amountPaise`, `amount`) and links settlement records atomically via `createOrdersWithLedger`.
- **`GET /api/orders/mine`** *(Authenticated)* → `200`: `{ success, orders }` sorted newest-first (`{ createdAt: -1, _id: -1 }`).
- **`GET /api/orders`** *(Admin)* → `200`: `{ success, orders }` across all customers sorted newest-first.
- **`POST /api/orders/:identifier/deliver`** *(Admin)* — `multipart/form-data` deliverable file; `:identifier` accepts MongoDB ID, `ORD-YYYY-XXXXXX`, or `REQ-YYYY-XXXXXX`. Stores file in private GridFS **`deliverables`** bucket and marks order `Delivered`.
- **`GET /api/orders/:identifier/delivery/download`** *(Owner or Admin)* — Streams the private delivered 3D package (`403 FORBIDDEN` to non-owners).
- **`PATCH /api/orders/:id/status`** *(Admin)* — Updates order status (`Placed`, `InProgress`, `Delivered`, `Cancelled`).

### 11.7 Payments — MySQL Gateway (`/api/payments`)
- **`POST /api/payments/create-intent`** *(Authenticated)* — Creates an HMAC-SHA256 signed payment intent using integer paise (`amountPaise`, `amount`) and writes `payment_intents` + `payment_intent_items` + `payment_audit_logs` in MySQL `ar_vr_payment`.
- **`POST /api/payments/verify`** *(Authenticated)* — Requires client-supplied `idempotencyKey` (8–80 chars, unique-indexed in MySQL); verifies HMAC signature & payment completion, logs `payment_attempts` + `payment_transactions` in MySQL, and creates/updates MongoDB `Order` records. Returns `400` on missing/short key and `409 DUPLICATE_KEY` on replay.
- **`POST /api/payments/webhook`** *(Gateway Webhook · Raw Body HMAC)* — Reads exact raw JSON bytes via `express.raw()` and verifies `x-webhook-signature` using dedicated `PAYMENT_WEBHOOK_SECRET`. Rejects unsigned/mismatched payloads with `401 INVALID_WEBHOOK_SIGNATURE` before any DB write; requires `eventId`/`id` for deduplication and transitions `PENDING`/`PROCESSING` intents (`CAPTURED` / `FAILED`) only after verification.
- **`GET /api/payments/mine`** *(Authenticated)* — Lists the authenticated user's payment history from MySQL.
- **`GET /api/payments`** *(Admin)* — Lists all payment records (`v_payment_overview`) and gateway ledger details.
- **`GET /api/payments/:paymentId`** *(Owner or Admin)* — Returns full payment intent, items, attempts, and transaction details.
- **`POST /api/payments/:paymentId/refund`** *(Admin)* — Initiates refund recording into `payment_refunds` and audit logs.

### 11.8 AI Chat, Luma & Unity Agent *(All Admin Only)*
- **`POST /api/chat`** — Body: `{ "prompt" | "message" | "contents", "model" }` → `200`: `{ success, reply, modelUsed }`.
- **`POST /api/chat/analyze-image`** — Body: `{ "image": "<base64>", "mimeType", "prompt", "task": "topology|pbr|lighting|prompt" }` → `200`.
- **`POST /api/chat/proxy-image`** — Body: `{ "url": "https://storage.cdn-luma.com/..." }` → `200`: `{ success, dataUrl, base64, contentType }`.
- **`GET /api/luma/status`**, **`POST /api/luma/generations`**, **`GET /api/luma/generations/:id`**.
- **`GET /api/agent/health`**, **`GET /api/agent/providers`**.
- **`POST /api/agent/runs`** — Body: `{ "prompt", "provider"?, "model"? }` → `202`: `{ success, data: { runId, run, steps, artifacts, pendingStep } }`.
- **`GET /api/agent/runs`**, **`GET /api/agent/runs/:id`**, **`POST /api/agent/runs/:id/messages`**.
- **`POST /api/agent/runs/:id/steps/:stepId/decision`** — Body: `{ "decision": "allow" | "deny", "note"? }`.
- **`POST /api/agent/runs/:id/retry`**, **`POST /api/agent/runs/:id/cancel`**, **`POST /api/agent/runs/:id/open-unity`**.
- **`GET /api/agent/artifacts/:artifactId`** — Streams `manifest.json` or `model.glb` for run owner.

### 11.9 Standard Error Format & Codes
```json
{ "success": false, "code": "AUTH_REQUIRED", "message": "Authentication token required" }
```
`AUTH_REQUIRED` (401) · `INVALID_WEBHOOK_SIGNATURE` (401) · `CSRF_INVALID` (403) · `FORBIDDEN` (403) · `VALIDATION_FAILED` (400) · `NOT_FOUND` (404) · `DUPLICATE_KEY` (409) · `FILE_TOO_LARGE` (413) · `RATE_LIMIT` (429) · `PAYMENT_DB_UNAVAILABLE` (503) · `UNITY_NOT_FOUND` (400) · `SERVER_ERROR` (500).

---

## 12. Testing & Troubleshooting

### Automated Unit & Integration Tests (Jest + Supertest)
Run without needing live MongoDB or MySQL servers:
```powershell
npm test
```
Runs 4 suites (16 tests) under `Backend/tests/`:
- **`auth.test.js`** — `httpOnly` `SameSite=Strict` cookies, `?token=` rejection, CSRF double-submit enforcement, `tokenVersion` logout revocation, RBAC `403`, and CSP nonce check on `Workspace.html`.
- **`payments.test.js`** — Integer paise math, secret length validation, mandatory 8–80 char `idempotencyKey`, raw-body webhook HMAC (`401` before DB writes + dedup), partial-refund reconciliation (`sum <= amount_captured_paise`), and fail-loud `503` on missing MySQL.
- **`agentPolicy.test.js`** — Blocks `AGENT_AUTO_APPROVE=true` when `NODE_ENV=production`.
- **`logger.test.js`** — Confirms `pino` redacts `password`, `token`, `cardNumber`, `cvv`, `authorization`, and `cookie`.

GitHub Actions CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm test`, and `npm audit --audit-level=high` on pushes and PRs to `main`/`master`.

> **Note:** `mongodb-memory-server` is included in `devDependencies`, though its downloaded `mongod.exe` binary can hit `spawn UNKNOWN` on some Windows/OneDrive setups; `auth.test.js` uses an in-memory `User` store mock with real Supertest + Express middleware so tests run reliably everywhere.

### Manual End-to-End Smoke Script
Ensure MongoDB, MySQL (`ar_vr_payment`), and the Express server are running, then run:
```powershell
cd C:\MajorApp
node Backend/src/scripts/test_everything.js
```
Covers health checks, all HTML pages & Helmet CSP headers, Admin/Customer auth, password reset flow, custom requests & admin queue, public catalog & `assetKey` protection, and RBAC guards. *(Note: the production `devResetUrl` leak check runs automatically when `NODE_ENV=production`.)*

### Common Troubleshooting
- **`MongoDB connection failed (ECONNREFUSED / EACCES)`**: Start MongoDB (`net start MongoDB`) and verify `MONGO_URI` in `.env`.
- **`Cannot find module 'mysql2/promise'`**: Run `npm install` in the active working directory (`C:\MajorApp` or workspace root) so `mysql2` is installed in `node_modules`.
- **MySQL connection or `ar_vr_payment` missing (`mysql: false` in `/api/health`)**: Confirm MySQL service is running, verify `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE=ar_vr_payment` in `.env`, and import `Backend/src/Modules/Payment/ar_vr_payment.sql`.
- **`Port 5000 already in use (EADDRINUSE)`**: Terminate the existing Node process (`Get-NetTCPConnection -LocalPort 5000`) or change `PORT` in `.env`.
- **`429 Too many requests`**: Auth limiter caps non-GET `/api/users/*` requests at 50 per 15 minutes; general `/api` routes allow 1000 requests per 15 minutes (excluding `/media/` streams).
- **Password reset email not arriving**: Set `SMTP_USER` and a Google App Password in `SMTP_PASS` inside `.env` (or use `NODE_ENV=development` for local in-modal reset links) and ensure the target email is signed up in MongoDB.
- **Unity build issues**: Verify `UNITY_EDITOR_PATH` and `UNITY_PROJECT_PATH`, confirm `Assets/Editor/Aether3D/*.cs` compiles cleanly without Console errors, and inspect `GET /api/agent/health`.
