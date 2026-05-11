# HMG Editor

Promptable concept segmentation tool — text, exemplars, and clicks across images and videos. Frontend deploys to Vercel, GPU backend runs on Colab.

## Architecture

```
   Vercel (Next.js)              Colab (GPU + ngrok)
  ┌──────────────────┐          ┌──────────────────────┐
  │   HMG Editor     │  HTTPS   │  FastAPI + SAM 3     │
  │   - text PCS     │ ───────► │  - 848M params       │
  │   - exemplar PCS │  CORS    │  - T4 GPU            │
  │   - click PVS    │          │  - all endpoints     │
  │   - video track  │          │                      │
  └──────────────────┘          └──────────────────────┘
```

The Vercel app is **frontend only**. No API routes, no server functions, no GPU on Vercel. Vercel hosts the UI; the UI calls your Colab+ngrok URL directly. CORS on the backend is already wide-open so this works without any proxy.

## Part 1 — Deploy frontend to Vercel

### Option A: GitHub + Vercel (recommended)

```bash
# in the hmg-editor folder
git init
git add .
git commit -m "init: hmg editor"
gh repo create hmg-editor --private --source=. --push
```

Then on https://vercel.com:
1. New Project → Import the `hmg-editor` repo
2. Framework preset: **Next.js** (auto-detected)
3. Build command, output directory: leave defaults
4. Deploy

You get a URL like `https://hmg-editor.vercel.app`. Done.

### Option B: Vercel CLI

```bash
npm i -g vercel
cd hmg-editor
npm install
vercel
```

Follow the prompts. First deployment takes ~30 seconds.

### Local dev

```bash
cd hmg-editor
npm install
npm run dev
# http://localhost:3000
```

## Part 2 — Run the SAM 3 backend on Colab

The backend files (`sam3_backend.py`, `sam3_colab_cells.py`) are in the parent `outputs/` folder, not inside `hmg-editor/`. Don't commit them to the Vercel repo.

1. Open a new Colab notebook → Runtime → T4 GPU
2. Add Colab Secrets (sidebar → key icon):
   - `HF_TOKEN` — from huggingface.co/settings/tokens. **Also accept the SAM 3 license** at huggingface.co/facebook/sam3 first.
   - `NGROK_AUTHTOKEN` — from dashboard.ngrok.com/get-started/your-authtoken
3. Upload `sam3_backend.py` to the Colab session
4. Copy each cell from `sam3_colab_cells.py` into Colab cells, run in order
5. The last cell prints a public URL: `https://xxxx-xx-xx-xxx-xxx.ngrok-free.app` — copy it

## Part 3 — Connect

1. Open your deployed Vercel URL
2. Paste the ngrok URL into the **Backend URL** field
3. Click **Connect** — should show `Connected · CUDA · Tesla T4`
4. The URL is saved to localStorage so you only paste it once per browser

## What's in the UI

- **Image mode** — text PCS (open vocab phrases), exemplar PCS (drag boxes around examples), click PVS (positive/negative point refinement)
- **Video mode** — text PCS across all frames with masklet IDs, click-based tracking from any frame, timeline scrubber + playback
- **Live overlay** — colored masks per instance, dashed bounding boxes with IDs, hover-to-highlight
- **Persistent backend URL** — saved to localStorage so the field auto-fills next visit

## Gotchas

- **Free Colab disconnects after ~12h idle.** Refresh the notebook, restart the runtime, paste the new ngrok URL into the frontend. Same flow as your Fujiki tool.
- **First request is slow.** ~3.4 GB of weights download on first use. The pre-warm cell does this at startup so the first user request is fast.
- **Video clips ≤30s** for free T4. Longer works but takes minutes.
- **CORS** is already permissive in the backend (`allow_origins=["*"]`), so your Vercel domain works without changes.

## Files

```
hmg-editor/
├── app/
│   ├── page.tsx          ← main UI
│   ├── layout.tsx
│   └── globals.css
├── package.json
├── next.config.js
├── tailwind.config.js
├── postcss.config.js
├── tsconfig.json
└── .gitignore

(parent dir — for Colab, do NOT commit to the Vercel repo)
sam3_backend.py
sam3_colab_cells.py
```
