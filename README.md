# Ather3D — AR/VR 3D Models & Spatial AI Platform

**Live Deployment:** [https://ather3d.onrender.com](https://ather3d.onrender.com)  
**API Health Check:** [https://ather3d.onrender.com/api/health](https://ather3d.onrender.com/api/health)

Full documentation has been consolidated into a single reference guide inside [`Readme/`](./Readme/):

- **Markdown:** [`Readme/README.md`](./Readme/README.md)
- **Word Document:** [`Readme/README.docx`](./Readme/README.docx)

## Quick Start

```powershell
cd C:\MajorApp
npm install
Copy-Item .env.example .env                                        # fill in local secrets
net start MongoDB
mysql -u root -p < Backend/src/Modules/Payment/ar_vr_payment.sql   # first time MySQL payments setup
node Backend/src/scripts/seedAdmin.js                              # first time only
npm test                                                           # automated Jest suite
node Backend/src/server.js                                         # or: npm run dev
```

Open **http://localhost:5000** in your browser.

> **Note:** `Readme/README.md` is kept up to date as the single source of truth; regenerate `Readme/README.docx` from it before final submission.
