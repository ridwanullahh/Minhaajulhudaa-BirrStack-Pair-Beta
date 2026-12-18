# Content Types → 50x Improvements (Task 7-mjh-rich)

> Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalah, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH.

**Hijri date: 5 Rajab 1448 AH** (Gregorian 2026-12-14). Scope: homepage + main inner pages made genuinely rich, data-driven client-side (no baking, zero CF workers, no secrets). Shared helpers live in `frontend/src/lib/content-widgets.ts`; everything reuses the existing card/badge/btn tokens and the fleet API layer (`api-fleet.ts`). Zero features removed; `masjid/quran.astro` untouched.

| Content type | Pages touched | 50x improvements this go |
|---|---|---|
| **Homepage (platform gateway)** | `frontend/src/pages/index.astro` | Quick-search bar routing to 23 real platform pages (curated keyword index, suggestions + Enter routing); platform gateway cards now carry **live counts** (upcoming events, article counts, campaign totals, ₦ raised) fetched client-side via `Promise.all`; prayer-times mini-widget (5 salah + iqamah line); latest-announcements strip; latest-articles grid (6, aggregated across masjid/charity/travels/school blogs, most-recent first, platform + reading-time chips); donation-campaigns spotlight (urgent-first, progress bars); skeleton → empty → error states on every section; accessibility (`id="main-content"`, aria-live) |
| **Blog posts (Masjid / Charity / Travels / School)** | `masjid/blog/index.astro`, `charity/blog/index.astro`, `travels/blog/index.astro`, `school/news/index.astro` | Richer cards (featured image, category badge, date, computed reading time, excerpt); client-side debounced search across title/excerpt/content/category; category filter chips; load-more pagination (9/page); honest empty/no-match states; richer error states |
| **Blog post single (Masjid / Charity / Travels)** | `masjid/blog/view.astro`, `charity/blog/view.astro`, `travels/blog/view.astro` | Reading-time badge + long-form date in meta row; share row (WhatsApp / X / Facebook / Telegram / copy-link — static intent links, clipboard fallback, toast); related-articles strip (top 3, excluding current, graceful removal when none) |
| **Masjid events (archive)** | `masjid/events/index.astro` | Upcoming/Past tabs (startDate-aware), search across title/description/location, richer cards with Upcoming/Past + location badges, load-more, better empty states |
| **Masjid event (single)** | `masjid/events/view.astro` | **Add-to-calendar** (.ics generated client-side, no worker); share row; related-events strip |
| **Announcements** | homepage strip + bug fix in `masjid/index.astro` | Homepage strip shows active announcements (title, **`message`** field — fixed the bug where the code read a non-existent `content` field so message bodies never rendered); dates via `startsAt` |
| **Donation campaigns (charity)** | `charity/campaigns/index.astro` | Urgent badge + category chips + search + load-more; compact ₦ formatting; urgent-then-progress sort |
| **Donation campaign (single)** | `charity/campaigns/view.astro` | Share row appended (existing donate modal + campaign updates untouched) |
| **Impact stories** | `charity/stories/index.astro`, `charity/stories/view.astro` | Archive: search + category chips + load-more + date badges + read-CTA; single: formatted date + category, share row, more-stories strip (existing donate CTA preserved) |
| **School news (single)** | `school/news/view.astro` | Already rich (share via Web Share API/copy, helpful-vote, related-by-category) — verified, left intact |
| **Prayer times** | homepage mini-widget | Reuses `/api/masjid/prayer-times` (same API the masjid pages use), iqamah line, skeleton/error states |

## Contract notes

- All hydration remains client-side against `window.__APP_CONFIG__.API_BASE` (`/api/masjid/*`, `/api/charity/*`, `/api/travels/*`, `/api/school/blog`) — no data baked into the static build, no workers, no client-side secrets.
- Archive pattern (`hydrateArchive`) fetches the collection once, then filters/searches/paginates client-side; view-page share links are static intent URLs; `.ics` is a data: URI download.
- Known gaps carried from Task 6 evidence: `/api/render-markdown` 404 on this deployment (plain-text fallback still renders), `pages/about` 404s are seeded-content gaps, `/api/school/news` does not exist (school news correctly uses `/api/school/blog`).

> Wa alhamdu liLLAHI Rabbil-'alameen. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. Laa hawla wa laa quwwata illaa biLLAH.

---

## Navigator policy & per-platform homepages (Task 12-minhaaj-50x)

> Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu lasharikalah, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa laa quwwata illaa biLLAH.

**Hijri date: 9 Rajab 1448 AH** (Gregorian 2026-12-18). Owner directive: the ROOT navigator is a platform gateway, not a content surface — the content previews added on 5 Rajab moved INTO the platform homepages rather than being deleted. Zero features removed; `masjid/quran.astro` untouched; all hydration still client-side live API (no baking, zero workers).

### Root navigator policy (`frontend/src/pages/index.astro`)

- Shows ONLY the four platform navigation cards (Masjid / Charity / Travels / School) inside the branded selection modal: logo, tagline, cards, minimal footer, floating theme toggle. Clean, beautiful, focused.
- Kept as part of the cards themselves (not a separate section): the **live gateway counts** under each card (upcoming masjid events, article counts, campaign totals + ₦ raised, travels guides, school news) — they describe the platform links, so they stay.
- Removed from this page (moved, not deleted): quick-search, prayer-times mini-widget, announcements strip, aggregated latest-articles grid, campaigns spotlight.

### Where each moved feature now lives

| Feature moved off the navigator | New home | Implementation notes |
|---|---|---|
| Quick-search | **Every platform homepage** (`masjid/`, `charity/`, `travels/`, `school/` `index.astro`) | Scoped per platform: shared `mountQuickSearch(platform, …)` + `PLATFORM_SEARCH_ROUTES` in `content-widgets.ts`; curated keyword index routes to that platform's existing pages; suggestions grid + Enter routing; pure client-side route matching |
| Prayer-times mini-widget | Masjid homepage | The existing richer widget kept; now also shows the **Iqamah line** (Fajr/Isha) it carried on the navigator |
| Announcements strip | Masjid homepage (converted from stacked list to horizontal strip) + **School homepage** (new strip: `/api/school/announcements`, active-only) | Active-only filtering, `message` field, `startsAt`/`createdAt` dates, min-width swipe cards on mobile |
| Aggregated latest-articles grid | Masjid homepage ("Latest Articles & Reminders", `/api/masjid/blog` via shared `blogCard`) | Charity/travels/school keep their own already-live grids (stories/campaigns, guides, news) |
| Donation-campaigns spotlight | Charity homepage | Urgent-first then closest-to-goal sort; shared `campaignCard` with progress bars + "Donate to this cause" CTA; masjid-funds donation note carried over |

### Per-platform homepage feature set (50x, this go)

| Platform | Features on `index.astro` |
|---|---|
| **Masjid** | Live-stream banner (`/api/masjid/live-streams`, active-only, pulsing LIVE badge, "Watch Now" deep link — **hidden entirely when the API has no active stream or errors**, never a false LIVE claim); scoped quick-search; prayer-times widget (5 salah + iqamah + sunrise/sunset); announcements strip; upcoming events grid; latest-articles grid; donation-campaigns (progress bars); contribute CTA |
| **Charity** | Scoped quick-search; live impact metrics; campaigns spotlight (urgent-first, progress bars, donate CTA, masjid-funds note); stories of impact grid; give-today CTA |
| **Travels** | Scoped quick-search; featured packages (live, Book Now deep links to `/travels/book?package=`); what-pilgrims-say reviews; travel-guides blog grid; **new booking CTA** ("Ready to Make the Journey?" → `/travels/book` + contact) |
| **School** | Hero + stats + mission/vision + values (static, kept); scoped quick-search; live programs & classes grids; **new announcements strip** (`/api/school/announcements`); latest-news grid; parent testimonials; admissions CTA |

### Contract notes (unchanged + additions)

- Every new section hydrates client-side from the fleet API via `api-fleet.ts` (`/api/masjid/live-streams`, `/api/school/announcements` newly consumed on homepages); skeleton → content → empty → error state discipline preserved everywhere; the live-stream banner is the one intentionally silent-empty element (no banner when nothing is live).
- Root navigator still fetches only the six list endpoints it already used for gateway counts — no new navigator API surface.

> SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
