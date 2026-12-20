# Aether3D Workshop & Needle Engine

## Supported uploads (`POST /api/workshop`, admin only)

| Kind | Upload | Player | Use for |
| --- | --- | --- | --- |
| `glb` | `.glb`, `.fbx`, or `.unitypackage` | Workshop Three.js viewer | Products and objects: part info, colours/finishes, live effects (including auto-detected ocean waves), saved looks, Setup tab |
| `needle-glb` | Scene `.glb` exported by Needle Engine (`assets/` folder) | `Front-end/Customer/workshop/needle.html` (`<needle-engine>`) | Animated scenes: Animator, Timeline, particles, Shader Graph materials |
| `needle-build` | Zipped Needle production build (`dist/` containing `index.html`) | Served inside iframe via signed ticket URL | Full scenes including custom TypeScript components |

Existing Workshop models without `kind` default to `glb` (no migration needed).

## Setup
```bash
npm install
```
Restart the server and hard-refresh `/Customer/Workspace.html`.

Optional `.env` variables:
- `WORKSHOP_TICKET_HOURS=4`
- `WORKSHOP_MAX_BUILD_MB=500`
- `WORKSHOP_BUILDS_DIR=Backend/uploads/workshop-builds`
- `WORKSHOP_MAX_UPLOAD_MB=200`
- `WORKSHOP_MAX_TEXTURE=2048`

## Notes for Unity / Needle exports
- Set `base: './'` in the Needle project's `vite.config` so relative assets resolve under ticket URLs.
- For AR / VR buttons inside Needle scenes, add Needle's `WebXR` component and open the site over HTTPS on phones/headsets.
- Only upload builds you trust — `needle-build` scripts execute inside a same-origin iframe (with `NEEDLE_CSP`).
