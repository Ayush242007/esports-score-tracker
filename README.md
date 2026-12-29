# Esports Score Tracker

A full-featured, mobile-first Progressive Web App (PWA) for tracking esports match scores, scanning Free Fire match-result screenshots with OCR, analyzing performance trends, comparing squads on a ranked leaderboard, and exporting shareable results.

*by ayushtarani*

---

## Features

- **Screenshot-to-Score OCR (Free & Offline):**
  - Upload via file picker, mobile camera/gallery, desktop drag-and-drop, or `Ctrl+V` clipboard paste.
  - Client-side preprocessing (grayscale, contrast enhancement, brightness inversion for dark game UI, top-header placement crop, image hashing for duplicate detection, compressed proof thumbnails).
  - **Editable Confirmation Card** with confidence indicator — never auto-saves without confirmation.
  - **Batch Mode:** scan up to 12 screenshots sequentially with per-image progress, duplicate/overwrite warnings, editable review table, and one-click **Apply All**.
  - **Built-in Demo Mode:** click **Try Sample** or **Demo Batch** to generate realistic Free Fire result screenshots and test OCR immediately.
  - **Optional AI Vision Proxy:** drop in a backend Gemini Vision endpoint later via `VITE_VISION_API_URL` without ever exposing API keys in the frontend.
- **Customizable Scoring Rules:** edit placement points (Ranks 1–12), kill multiplier, and match count (1–12), with built-in presets (*Classic FF 12-pt*, *Aggressive 10-pt*, *Survival 15-pt*). Every saved record stores its own points snapshot so historical scores never change retroactively.
- **Team / Squad Profiles:** change your team name anytime in **Teams** (or tap your team name in the header). Supports multiple saved teams, team tags, logo uploads, 4 main players + 1 substitute, and optional per-player kill tracking.
- **History, Search & Filters:** search by team/session, filter by session name or date, load records back into the tracker, export CSV/PDF, view attached proof screenshots in a lightbox, and delete with **Undo toast**.
- **Backward Compatibility:** automatically reads legacy records from the existing Firebase Realtime Database `/matches` node.
- **Stats Dashboard:** total points, average placement, Booyahs, total kills, best match, points trend chart, placement distribution chart, and per-player MVP leaderboard.
- **Leaderboard:** ranked squad standings with official tie-breakers (**Total Points → Booyahs → Total Kills → Avg Placement**) and CSV export.
- **Exports & Sharing:** download CSV spreadsheets, formatted PDF reports, or neon-themed shareable PNG cards (uses native Web Share API on mobile, download fallback on desktop). All exports include the subtle `by ayushtarani` watermark.
- **Guest Mode + Accounts & Cloud Sync:** works immediately in Guest Mode (autosaved in `localStorage`) with zero setup. Sign in with Google or Email/Password for private per-user cloud sync and one-click guest data merge.
- **Installable PWA & Offline Support:** service worker caches the app shell (and OCR language assets on first use) so tracking works offline and syncs queued saves when back online.

---

## Tech Stack

- **Vite 6 + React 18 + TypeScript** — fast static build suitable for GitHub Pages and custom domains (`base: './'`).
- **Tailwind CSS v4** — dark neon mint (`#00ffcc`) design system preserving mobile-first polish with responsive desktop layout.
- **Firebase v11** — Auth (Google + Email/Password), Realtime Database, Storage (proof screenshots with inline compressed fallback), and Analytics.
- **Tesseract.js v5** — lazy-loaded offline client-side OCR with worker reuse.
- **Recharts** — lightweight responsive trend & distribution charts.
- **jsPDF + jspdf-autotable** — client-side PDF generation.
- **html-to-image** — neon PNG share card generation.
- **vite-plugin-pwa** — installable manifest + Workbox offline caching.
- **Vitest** — unit tests for pure scoring engine, legacy adapter, leaderboard tie-breakers, player stats, and OCR parser.

---

## Run Locally

```bash
npm install
npm run dev
```

Run unit tests:

```bash
npm test
```

Production build & preview:

```bash
npm run build
npm run preview
```

---

## Deploy to GitHub Pages (Automated)

The included [`.github/workflows/static.yml`](.github/workflows/static.yml) workflow automatically runs on every push to `main`:

1. Installs dependencies (`npm ci`)
2. Runs Vitest unit tests (`npm test`)
3. Builds the production bundle into `dist/` (`npm run build`)
4. Copies `CNAME` (if present) into `dist/`
5. Deploys `dist/` to GitHub Pages

Just merge `feat/full-app-upgrade` into `main` to go live automatically.

---

## Firebase Console Setup (One-Time Clicks)

Your existing Firebase web config is already bundled as the default (and listed in `.env.example`), so **Guest Mode works immediately with zero setup**. To enable full per-user cloud sync & proof storage:

1. **Enable Authentication Providers:**
   - Open Firebase Console → your project → **Authentication** → **Sign-in method**.
   - Enable **Google** (choose a support email, Save).
   - Enable **Email/Password** (Save).
2. **Add Authorized Domains:**
   - Authentication → **Settings** → **Authorized domains** → **Add domain**:
     - Your GitHub Pages domain (e.g. `ayush242007.github.io`)
     - Your custom domain (`quickbillcalculator.com`, if used)
3. **Deploy Database & Storage Security Rules:**
   - Either run locally with Firebase CLI:
     ```bash
     npx firebase-tools login
     npx firebase-tools deploy --only database,storage
     ```
   - Or paste the contents of [`database.rules.json`](database.rules.json) into **Realtime Database → Rules** and [`storage.rules`](storage.rules) into **Storage → Rules**.

---

## Screenshot OCR: How It Works & Known Limitations

1. **Preprocessing:** Every uploaded screenshot is SHA-256 hashed (for duplicate detection), scaled, converted to grayscale with contrast boost, and inverted automatically if the image is predominantly dark (common for Free Fire end-screens).
2. **Dual-Pass Recognition:** Tesseract.js scans the enhanced full image first. If team placement isn't found reliably, it runs a second thresholded pass on the top 40% crop where `BOOYAH!` or `#rank / 12` banners appear.
3. **Parsing & Confidence:** Pure regex parser (`src/services/ocr/parser.ts`) extracts rank, total eliminations, and optional per-player kill rows, calculating a 0–100% confidence score.
4. **Known Limitations:**
   - Stylized/neon game fonts, heavy background artwork, low-resolution compressed WhatsApp forwards, or cropped overlays can lower Tesseract.js accuracy.
   - Always review the **Editable Confirmation Card** before clicking Confirm.
   - First offline OCR run downloads the English traineddata (~4 MB) once, then caches it via the service worker.

### Adding Gemini Vision Later (Optional Higher Accuracy)

1. Deploy [`functions-vision-example/index.js`](functions-vision-example/index.js) as a Firebase Cloud Function, Cloudflare Worker, or Node backend endpoint with `GEMINI_API_KEY` set in **server** environment variables.
2. Set `VITE_VISION_API_URL=https://your-endpoint.example.com/vision-ocr` in your build environment (`.env` or GitHub Actions secret/var).
3. Rebuild — the **AI Vision Proxy** selector in **Teams → Preferences** unlocks automatically. If the endpoint is ever unreachable, the app falls back to offline Tesseract.js seamlessly.

---

## Project Structure

```text
src/
├── components/        # AnimatedNumber, AuthModal, BatchScanModal, ConfirmModal, ProofLightbox, ShareCard, TeamAvatar, ToastContainer
├── pages/             # TrackPage, HistoryPage, StatsPage, LeaderboardPage, SettingsPage
├── services/
│   ├── ocr/           # types, preprocess, parser, tesseractProvider, visionProvider
│   ├── export.ts      # CSV, PDF (jsPDF), and PNG share card export
│   ├── firebase.ts    # Auth, RTDB (per-user + legacy /matches), Storage, Analytics
│   └── storage.ts     # localStorage persistence & offline sync queue
├── test/              # Vitest unit tests (scoring & OCR parser)
├── types/             # TypeScript domain models
├── utils/             # scoring.ts, sampleScreenshots.ts, sound.ts
├── App.tsx            # App shell, header, nav, sync orchestration
├── main.tsx           # React mount + PWA service worker registration
└── index.css          # Tailwind v4 dark neon theme
```

---

*by ayushtarani*
