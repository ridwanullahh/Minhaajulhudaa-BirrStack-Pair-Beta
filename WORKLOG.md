# Minhaajulhudaa Pair Repo — WORKLOG (Append-Only)

> BismiLLAH Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalah, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.

Every agent: read before work, append after work (Task ID / Agent / Task / Work Log / Stage Summary).

---

## Task 1 — Z.ai Code (coordinator) — 2025-11-30 — Repo boot
Scaffolded standalone BirrStack Server pair backend: vendored core (packages/birrstack-server, dist committed), fleet kit (apps/_shared/kit.mjs verbatim), vendored nodemailer, root Dockerfile (node:22-alpine, non-root, healthcheck), env contract. Core_Working_Protocol.md installed. Backend build follows.

## Task 4-a — Z.ai Code (frontend pair agent) — 2025-11-30 — Navigator order + platform preloader rebuild
Task: (1) navigator/index platform cards reordered Masjid first (Masjid, School, Charity, Travels); (2) platform preloader rebuilt brand-appropriate for Minhaajulhudaa (green #05B34D / gold #F2B91C), mobile+desktop, reduced-motion safe, no stuck overlays.
Work Log: Verified live state first — index.astro renders Object.values(PLATFORMS) so card order came from frontend/src/lib/constants.ts (was school, masjid, charity, travels; School first confirmed). Consumers audited (index.astro, Header.astro switcher, Footer.astro key lookups) — order-only impact, no behavioral coupling. Smallest edit: moved masjid entry above school in PLATFORMS. Preloader located at frontend/src/components/PageLoader.astro (single mount point: BaseLayout.astro right after <body>; BirrPay-style generic "C" mark splash + bar). Rebuilt component in place (same ids/classes mh-bar, mh-splash, mh-hide, mh-done, mh-off and same proven lifecycle JS: load-hide + 2.5s/8s failsafes, bfcache pageshow, link/submit restart): splash now mirrors the favicon brand mark (green gradient tile, gold 8-point star, open Qur'an, gold bismillah strokes + crescent), shows "Minhaajulhudaa" + tagline + bismillah + four verticals (Masjid, School, Charity, Travels) + gold/green shimmer; CSS-only motion (mh-breathe, mh-sweep) disabled under prefers-reduced-motion; fixed overlays only (zero layout shift); fluid clamp() sizing for mobile; role="status" aria-label for AT. Verification: bun install + bun run build:astro (astro build) — 74 pages built, complete, no errors; NOT run build-pages.mjs (requires API_BASE / would rewrite public/app-config.js — untouched, confirmed via git). dist/index.html DOM order verified: href="/masjid", href="/school", href="/charity", href="/travels"; preloader markup + scoped CSS (keyframes, html.dark overrides, reduced-motion) verified in dist. bun.lock restored to committed state after install. No API endpoints, data logic, auth, or routing touched. Nothing deployed.
Stage Summary: 2 files changed (frontend/src/lib/constants.ts, frontend/src/components/PageLoader.astro) + WORKLOG append; committed with adhkar message; pushed to origin main.


## 1448 AH — Production API backend env cutover
- AlHaneef (Production) CF Pages deployment env API_BASE updated programmatically (plain-text, editable in CF Pages settings UI) from the Render fleet mount to the BirrStack Server Beta1 Koyeb instance (https://birrstack-server-beta1-ridwanullah-4b4ce8aa.cloud.mistral.run) — realtime via env only: no baking, no prerendering, no build snapshot, zero CF workers. Data plane: Lightbase Betalight code.run instance via runtime env.


## 1448 AH — Production API backend env cutover
- AlHaneef (Production) CF Pages deployment env API_BASE updated programmatically (plain-text, editable in CF Pages settings UI) from the Render fleet mount to the BirrStack Server Beta1 Koyeb instance (https://birrstack-server-beta1-ridwanullah-4b4ce8aa.cloud.mistral.run) — realtime via env only: no baking, no prerendering, no build snapshot, zero CF workers. Data plane: Lightbase Betalight code.run instance via runtime env.
