# Somatra — Fitness & Complete Health (`@pos/ecosystem-core`)

**Somatra** is a flagship, device-agnostic Fitness & Complete Health companion app built for the **Power of Simple** ecosystem. It pairs 100% official YouTube embedded workouts with multi-wearable sleep, HRV, strain, and vitals intelligence across Apple Watch, Fitbit / Health Connect, Oura Ring, and standard Bluetooth fitness bands.

---

## Highlights

- **24-Screen Flagship Architecture across 6 Flows:** Onboarding & Wearable Pairing (`01–04`), YouTube Discovery & Search (`05–08`), Official YouTube Embedded Player + Live Telemetry HUD & Pause/Quick-Swap Overlays (`09–12`), Analytics & Strain Balance (`13–16`), Saved Playlists, Challenges & Open-Core Server Settings (`17–20`), and Sleep Hypnogram, Pattern Review, Vitals Hub & Liquid Hydration (`21–24`).
- **100% YouTube ToS Compliant:** Uses the official YouTube Embedded Player (`youtube-nocookie.com/embed/...`) with native controls intact. Stores only YouTube Video IDs and public metadata in `fitness_videos` — never downloads, caches, or strips streams. The YouTube workout library is 100% free.
- **Device-Agnostic Wearable Capability Matrix:** Dynamically unlocks or gracefully frosts sensor-dependent cards (`HRV`, `SpO2`, `Sleep Stages`, `Wrist Temp`, `VO2 Max`, `Respiratory Rate`, `cEDA Stress`, `ECG/AFib`, `Breathing Disturbances`) in real time based on active hardware.
- **Open-Core & Self-Hosting First:** Consumes `@pos/ecosystem-core` for unified Power of Simple login, encrypted QR Phone Sign-In, and runtime **"Use Custom Server"** switching. Switching to a Self-Hosted Supabase server clears active cloud sessions and **automatically unlocks Somatra Pro** health intelligence (`useEntitlement('pro') === true`).

---

## Quick Start (Local Development)

```bash
cd somatra
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:1424`. You can sign in with your Power of Simple account, click **Use Custom Server**, or tap **Interactive Demo Mode** (and the top-right **`24 Screens`** switcher) to test every flow immediately.

---

## Self-Hosting with Your Own Supabase Instance

1. Create a Supabase project (cloud or self-hosted Docker stack).
2. Run the ecosystem base migration (`ecosystem-supabase/001_ecosystem_init.sql`) if not already applied, then run **`ecosystem-supabase/004_somatra_fitness.sql`** in the Supabase SQL Editor.
   - Creates `fitness_videos`, `fitness_workout_logs`, `fitness_sleep_sessions`, `fitness_health_vitals`, `fitness_daily_wellness`, and `fitness_saved_playlists`.
   - Enforces strict Row Level Security (`auth.uid() = user_id`) on every user table (`fitness_videos` readable by authenticated users).
3. Point Somatra to your Supabase instance using **either**:
   - **Runtime UI (Zero rebuild required):** Open Somatra → tap **Use Custom Server** on Screen `01` (Welcome) or Screen `20` (Settings & Pro) → toggle **Self-Hosted Server** → paste your Supabase URL and Anon Key → click **Apply Server Mode**.
   - **Environment Variables:** Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` before running `npm run build`.

---

## Scripts

- `npm run dev` — Start Vite dev server on port `1424`
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run unit tests (`tsx --test`) covering Wearable Capability Matrix, `useEntitlement('pro')` self-host bypass, YouTube compliance helpers, and Custom Server session clearing
- `npm run build` — Production typecheck + Vite bundle into `dist/`
- `npm run tauri` — Run/build Tauri v2 desktop & mobile native shells
