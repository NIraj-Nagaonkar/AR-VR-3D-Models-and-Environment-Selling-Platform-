# Ather3D — Master System Architecture, Setup & API Manual

> End-to-end platform for showcasing, commissioning, generating, and managing AR/VR 3D models, 2D blueprints, and spatial environments—powered by **Node.js, Express, MongoDB (Mongoose + GridFS), Vanilla HTML5/CSS3/ES6+, Three.js, Multi-Provider AI (Gemini / OpenAI / Claude / Ollama), Luma AI, and Unity Editor Automation**.

---

## Table of Contents

1. [Overview & Key Features](#1-overview--key-features)
2. [System Architecture](#2-system-architecture)
3. [Data Models & MongoDB Schemas](#3-data-models--mongodb-schemas)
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

**Ather3D** bridges 3D creators/administrators and customers inside a single unified server (`Backend/src/server.js`) that serves both the hardened REST API and static multi-page portals:

- **Customer Portal (`/customer`)**:
  - **Latest Work Showcase**: Featured full-width banner card loading MongoDB-published showcase images/videos (with fallback to static showcase).
  - **Latest 2D Models & 3D Models**: Auto-populating 3-column card grids streaming images and `.mp4` videos directly from MongoDB GridFS (`/api/media/:id`) with interactive `<video>` playback controls.
  - **Custom AR/VR Request Pipeline**: Commission submission form (`fullName`, `workEmail`, `targetPlatform`, `specifications`, `blueprintFile` up to 50 MB) and live **My Requests** status tracker (`Pending` → `Accepted` → `InProgress` → `Completed` → `Delivered` / `Rejected`) showing admin notes and price quotes.
- **Admin Dashboard (`/admin`)**:
  - **Latest Work Publisher**: Visual **Latest Work** banner card with **Add your latest work** click-to-upload modal and live preview/delete controls backed by MongoDB GridFS.
  - **Model Catalog & Media Manager**: Category tabs (`All Models`, `3D Models`, `2D Models`, `AR Assets`, `VR Environments`, `Digital Twins`), live media previews, and cascading Delete (removes both the `Product` record and its GridFS media chunks).
  - **Incoming Project Requests Queue**: Review client briefs, download private blueprint uploads, accept/reject requests with price quotes and notes.
  - **Account, Session & Security Center**: Profile editor, session telemetry view, and quick navigation to Customer Portal or Workspace.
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
┌───────────────────────────────────────────────────────────────────────────┐
│                         Browser Client Layer                              │
│                                                                           │
│  Login / Sign-up / Reset   │   Customer Portal   │   Admin Dashboard      │
│  (login.html, sign-up)     │   (Customer.html)   │   (Admin.html)         │
│                            │                     │   AI Workspace + 3D    │
└────────────────────────────┴──────────┬──────────┴────────────────────────┘
                                        │  HTTP / JSON / Multipart / Range
                                        ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                    Express.js Server (Port 5000)                          │
│                                                                           │
│  Security Gateways                                                        │
│  ├── Helmet Security Headers & Content Security Policy (CSP)              │
│  ├── CORS Origin Allow-list (ALLOWED_ORIGINS)                             │
│  ├── Rate Limiters (Global: 200/15m · Auth: 20/15m)                       │
│  ├── JWT Auth & RBAC (authenticate / requireRole('admin'))                │
│  └── SSRF Filter (Luma CDN hostname allow-list + private IP block)        │
│                                                                           │
│  Application Modules (Backend/src/Modules/)                               │
│  ├── /api/users     → Auth, JWT, profile, forgot/reset password           │
│  ├── /api/products  → Catalog CRUD (Latest Work, 2D, 3D, AR, VR, Env)     │
│  ├── /api/media     → MongoDB GridFS image/video upload & Range streaming │
│  ├── /api/requests  → Custom commissions & Multer private uploads         │
│  ├── /api/chat      → Gemini chat proxy, Vision audit & image proxy       │
│  ├── /api/luma      → Luma AI async image/video generation                │
│  └── /api/agent     → AI-to-Unity orchestrator, policy, runner & GLB      │
│                                                                           │
│  Static Serving                                                           │
│  ├── / & /Front-end → HTML / CSS / ES Modules                             │
│  └── /Assets        → Fallback images & avatars                           │
└───────┬──────────────────────────┬─────────────────────────┬──────────────┘
        │                          │                         │
        ▼                          ▼                         ▼
┌───────────────────┐  ┌─────────────────────────┐  ┌───────────────────────┐
│     MongoDB       │  │   External / Local AI   │  │   Unity Editor CLI    │
│  (ar_vr_platform) │  │                         │  │   (6000.6.1f1)        │
│                   │  │  • Google Gemini API    │  │                       │
│  • Users          │  │  • OpenAI / Compatible  │  │  • Batch Mode         │
│  • Products       │  │  • Anthropic Claude     │  │    (-executeMethod)   │
│  • Requests       │  │  • Ollama (local LLM)   │  │  • Live Mode          │
│  • AgentRuns      │  │  • Luma Labs API        │  │    (Aether3DInbox/)   │
│  • AgentSteps     │  └─────────────────────────┘  └───────────────────────┘
│  • Artifacts      │
│  • media.files /  │
│    media.chunks   │
│    (GridFS)       │
└───────────────────┘
```

### 2.2 Architectural Data-Flow Diagram (Mermaid)

```mermaid
flowchart TD
    subgraph ClientLayer["Frontend Client Layer (Vanilla HTML/CSS/ES Modules + Three.js)"]
        A1["Customer Portal<br>(Customer.html)"]
        A2["Admin Dashboard<br>(Admin.html)"]
        A3["AI 3D Workspace<br>(Workspace.html)"]
        A4["Auth Pages<br>(login / sign-up / reset-password)"]
    end

    subgraph SecurityGateways["API Gateway & Security Layer (Express.js)"]
        G1["Helmet CSP & Security Headers"]
        G2["CORS Filter (ALLOWED_ORIGINS)"]
        G3["Rate Limiter (Global 200/15m | Auth 20/15m)"]
        G4["JWT Auth + requireRole RBAC"]
        G5["SSRF Proxy Guard & Command Hash Policy"]
    end

    subgraph BackendModules["Backend Modules (Backend/src/Modules/)"]
        M1["User Module"]
        M2["Product Module"]
        M3["Media Module (GridFS)"]
        M4["Request Module"]
        M5["Chat & Luma Modules"]
        M6["Agent Module (Unity Pipeline)"]
    end

    subgraph Persistence["Storage & Execution"]
        DB[("MongoDB<br>ar_vr_platform + GridFS media bucket")]
        FS[("Private Disk<br>Backend/uploads/ & jobs/")]
        UNITY["Unity Editor (Batch CLI / LiveBridge.cs)"]
    end

    ClientLayer --> SecurityGateways
    SecurityGateways --> BackendModules
    M1 & M2 & M3 & M4 & M6 --> DB
    M4 & M6 --> FS
    M6 --> UNITY
```

---

## 3. Data Models & MongoDB Schemas

### 3.1 `User` (`Backend/src/Modules/User/user.model.js`)
| Field | Type | Constraints / Notes |
|---|---|---|
| `name` | String | Required, trimmed |
| `email` | String | Required, unique, lowercase, trimmed |
| `password` | String | Bcrypt hash, `select: false` (never returned in queries) |
| `role` | Enum | `"customer"` (default) \| `"admin"` (only via `seedAdmin.js`) |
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

### 3.3 `Media` GridFS Bucket (`media.files` & `media.chunks`)
- Stores binary images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.avif`) and videos (`.mp4`, `.webm`, `.mov`, `.m4v`, up to 100 MB) in 255 KB chunks with no 16 MB BSON document cap.
- `metadata` stores `{ contentType, originalName, uploadedBy, kind }`.

### 3.4 `Request` (`Backend/src/Modules/Request/request.model.js`)
| Field | Type | Notes |
|---|---|---|
| `user` | ObjectId → `User` | Customer who submitted the request |
| `fullName` / `workEmail` | String | Contact info |
| `targetPlatform` | String | `meta-quest`, `apple-vision`, `mobile-ar`, `webxr`, `other` |
| `specifications` | String | Detailed client brief |
| `fileName` / `fileKey` | String | Original filename and private server file path (`Backend/uploads/`) |
| `status` | Enum | `Pending` (default), `Accepted`, `InProgress`, `Completed`, `Delivered`, `Rejected` |
| `adminNote` / `quotedPrice` | String / Number | Admin review note and optional quoted price (`min: 0`) |

### 3.5 AI Agent Models (`AgentRun`, `AgentStep`, `Artifact`)
- **`AgentRun`**: Tracks `userId`, `jobId`, `prompt`, `provider`, `providerUsed`, `model`, `status` (`QUEUED`, `RUNNING`, `AWAITING_APPROVAL`, `COMPLETED`, `FAILED`, `CANCELLED`), `stepCount`, `currentStepId`, `messages[]`, `modelOutput` (`glbUrl`, `unityMode`, `prefabPath`, `scenePath`, `assetFolder`, `summary`), and `error`.
- **`AgentStep`**: Tracks `runId`, `index`, `tool` (`plan_model`, `build_model_unity`, `open_in_unity`), `args`, `reason`, `risk` (`LOW` | `MEDIUM` | `HIGH`), `command`, `execSpec`, `commandHash` (SHA-256), `cwd`, `status` (`PROPOSED`, `APPROVED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `DENIED`), `exitCode`, `outputTail`, and `artifacts[]`.
- **`Artifact`**: Tracks `runId`, `stepId`, `kind` (`manifest`, `glb`, `unity-asset`, `log`, `image`), `fileName`, `filePath`, `fileSize`, and `mimeType`.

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

### 4.2 Commission Request Status Lifecycle

```text
  Submit Request (Customer)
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
     │
     ▼
┌────────────┐     ┌───────────┐     ┌───────────┐
│ InProgress │ ──► │ Completed │ ──► │ Delivered │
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
- **Luma Async Generation (`POST /api/luma/generations` + `GET /api/luma/generations/:id`)**: Starts a Luma job (`uni-1` / `ray-3.2`) and polls until `state: "completed"`, returning a normalized media URL.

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

| Layer | File / Implementation |
|---|---|
| **Helmet & CSP** | `Backend/src/server.js`: `connectSrc: ["'self'"]`, CDN allowlists (`cdnjs.cloudflare.com`, `cdn.jsdelivr.net`, `fonts.googleapis.com`), Luma `mediaSrc`, `objectSrc: ["'none'"]`, `frameSrc: ["'none'"]` |
| **CORS** | Restricted to `ALLOWED_ORIGINS` (`http://localhost:5000` default) |
| **Rate Limiting** | Global: `200 req / 15 min` · Auth (`/api/users/*`): `20 req / 15 min` |
| **JWT & RBAC** | `authenticate.js`: Verifies Bearer JWT (`8h` expiry) and attaches live `User` from DB; `requireRole("admin")` enforces admin privileges |
| **Agent Policy & Hashing** | `agent.policy.js` & `agent.orchestrator.js`: Computes SHA-256 `commandHash` over `(execSpec, command, cwd)` and executes via `spawn(..., { shell: false })` with `JWT_SECRET`, `GEMINI_API_KEY`, and `LUMA_API_KEY` stripped from child env |
| **SSRF Protection** | `/api/chat/proxy-image`: Allows only `storage.cdn-luma.com`, `cdn.lumalabs.ai`, `assets.lumalabs.ai`, `storage.lumalabs.ai` and blocks private/loopback IP ranges |
| **Open Redirect Defense** | `Front-end/Login/login.js`: Validates `?next=` so only single-leading-slash relative paths are accepted (blocks `//evil.com` and `javascript:...`) |
| **XSS Prevention** | `toast.js`, `login.js`, `reset-password.js`, `Customer.js`, `Admin.js` use `escapeHtml()` / `textContent` and validate media URL protocols (`http:`, `https:`, `/`, `../`) |
| **Data Masking & Private Disk** | `User.password` & `Product.assetKey` have `select: false`; `Backend/uploads/` is never statically mounted |

---

## 7. UI Design System & Theme Tokens

- **Admin Panel (`Admin.css`) & AI Workspace (`Workspace.css`)** — **Sky Blue & White** theme:
  - Primary Sky: `#0284C7` (hover `#0369A1`, light `#38BDF8`, subtle `#E0F2FE`, accent `#0EA5E9`)
  - Canvas & Cards: `#FFFFFF` surfaces with `#E2E8F0` borders and `#0F172A` / `#64748B` typography
- **Customer Portal (`Customer.css`)**:
  - Single full-width featured banner grid for **Latest Work** (`#work .grid-3` with `auto-fit`)
  - Compact 3-column catalog grids for **Latest 2D Models** & **3D Models** (`.grid-3` with `repeat(auto-fill, minmax(320px, 1fr))`) so 1, 2, or N uploaded items maintain uniform card width
- **Auth Pages (`login.css`, `sign-up.css`)**:
  - Full-bleed dark backdrop (`/Assets/Anime1.jpeg` with `#0b1120` fallback) and solid `#0f172a` blurred modal overlay (`backdrop-filter: blur(8px)`)

---

## 8. Tech Stack & Project Structure

**Packages (`package.json`)**: `express`, `mongoose`, `bcryptjs`, `jsonwebtoken`, `dotenv`, `cors`, `helmet`, `express-rate-limit`, `multer`, `nodemailer`, and `nodemon` (`devDependencies`).

```text
Major/ (local runtime directory: C:\MajorApp)
├── Assets/                              # Static branding & fallback images
├── Backend/
│   ├── .env                             # Optional backend env overrides (gitignored)
│   ├── .env.example                     # Sample env template
│   ├── uploads/                         # Private blueprint & Unity job directory (gitignored)
│   └── src/
│       ├── server.js                    # Express server, CSP, CORS, rate limiters & routes
│       ├── config/db.js                 # MongoDB Mongoose connection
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
│           ├── Chat/                    # chat.routes.js (Gemini chat, Vision & SSRF proxy)
│           ├── Luma/                    # luma.routes.js (Luma status, create, poll)
│           └── Agent/                   # orchestrator, policy, runner, unityBridge, tools/(aiPlanner, proceduralGlb)
├── Front-end/
│   ├── Admin/                           # Admin.html/.css/.js, Workspace.html/.css/.js
│   ├── Customer/                        # Customer.html/.css/.js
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

> **Windows + OneDrive Note:** Keep `node_modules` and runtime execution in a local non-OneDrive folder such as `C:\MajorApp` to prevent OneDrive sync locks.

```powershell
cd C:\MajorApp
npm install
net start MongoDB
node Backend/src/scripts/seedAdmin.js   # First-time admin setup only
node Backend/src/server.js              # Production/standard start (or: npm run dev)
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
| `/customer` | Authenticated | Customer portal (Latest Work, 2D Models, 3D Models, Request Form, My Requests) |
| `/admin` | Admin | Admin dashboard (Latest Work publisher, Catalog manager, Request queue) |
| `/workspace` | Admin | AI Workspace (3D AI Agent, Gemini Chat, Luma Studio, Vision Inspector) |
| `/api/health` | Public | JSON health status |

- **Customer**: Signs up at `/signup`; can browse catalog, submit requests, and track status.
- **Admin**: Created only via `seedAdmin.js`; full access to `/admin`, `/workspace`, GridFS media uploads, catalog CRUD, queue decisions, AI, and Unity automation.

---

## 11. Complete REST API Reference

**Base URL:** `http://localhost:5000/api` · **Auth Header:** `Authorization: Bearer <token>`  
Every response returns `{ success: true, ... }` or `{ success: false, code, message }`.

### 11.1 Health
- **`GET /api/health`** *(Public)* → `200 OK`:
  ```json
  { "success": true, "message": "Ather3D API is running", "timestamp": "2026-12-15T08:50:00.000Z" }
  ```

### 11.2 Users (`/api/users`)
- **`POST /api/users/signup`** *(Public · Rate-limited)* — Body: `{ "name", "email", "password" }` (min 6 chars) → `201`: `{ success, token, user }`
- **`POST /api/users/login`** *(Public · Rate-limited)* — Body: `{ "email", "password" }` → `200`: `{ success, token, user }`
- **`GET /api/users/me`** *(Authenticated)* → `200`: `{ success: true, user }`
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
    "price": 0,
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
- **`POST /api/requests`** *(Authenticated)* — `multipart/form-data`: `fullName`, `workEmail`, `targetPlatform`, `specifications`, optional `blueprintFile` (max 50 MB) → `201`.
- **`GET /api/requests/mine`** *(Authenticated)* → `200`: `{ success, count, requests }`.
- **`GET /api/requests`** *(Admin)* — Query: `page`, `limit`, `status` → `200`: `{ success, total, page, limit, requests }`.
- **`PATCH /api/requests/:id/status`** *(Admin)* — Body: `{ "status": "Accepted", "adminNote": "...", "quotedPrice": 7500 }` → `200`.

### 11.6 AI Chat, Luma & Unity Agent *(All Admin Only)*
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

### 11.7 Standard Error Format & Codes
```json
{ "success": false, "code": "AUTH_REQUIRED", "message": "Authentication token required" }
```
`AUTH_REQUIRED` (401) · `FORBIDDEN` (403) · `VALIDATION_FAILED` (400) · `NOT_FOUND` (404) · `DUPLICATE_KEY` (409) · `FILE_TOO_LARGE` (413) · `RATE_LIMIT` (429) · `UNITY_NOT_FOUND` (400) · `SERVER_ERROR` (500).

---

## 12. Testing & Troubleshooting

### Running the Master Test Suite
Ensure MongoDB and the Express server are running, then run:
```powershell
cd C:\MajorApp
node Backend/src/scripts/test_everything.js
```
Covers health checks, all HTML pages & Helmet CSP headers, Admin/Customer auth, password reset flow, custom requests & admin queue, public catalog & `assetKey` protection, and RBAC guards. *(Note: the production `devResetUrl` leak check runs automatically when `NODE_ENV=production`.)*

### Common Troubleshooting
- **`MongoDB connection failed (ECONNREFUSED / EACCES)`**: Start MongoDB (`net start MongoDB`) and verify `MONGO_URI` in `.env`.
- **`Port 5000 already in use (EADDRINUSE)`**: Terminate the existing Node process (`Get-NetTCPConnection -LocalPort 5000`) or change `PORT` in `.env`.
- **`429 Too many login attempts`**: Auth limiter caps `/api/users/*` at 20 requests per 15 minutes per IP; wait 15 minutes or restart the server during local testing.
- **Password reset email not arriving**: Set `SMTP_USER` and a Google App Password in `SMTP_PASS` inside `.env` (or use `NODE_ENV=development` for local in-modal reset links) and ensure the target email is signed up in MongoDB.
- **Unity build issues**: Verify `UNITY_EDITOR_PATH` and `UNITY_PROJECT_PATH`, confirm `Assets/Editor/Aether3D/*.cs` compiles cleanly without Console errors, and inspect `GET /api/agent/health`.
