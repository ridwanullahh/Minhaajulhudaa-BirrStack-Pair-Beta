// BismiLLAH — shared rich-content widgets for hydrated archive/view pages.
// Reuses the fleet API layer (api-fleet.ts) and the platform design tokens
// (card/badge/btn classes + CSS variables). Zero workers, zero new deps.

import { apiGet, esc, skeletonCards, emptyState, errorState } from './api-fleet';

// ── formatting ──
export function readingTime(text?: string): number {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200) || 1);
}

export function fmtDate(d?: string, long = false): string {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-US', long
    ? { year: 'numeric', month: 'long', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
}

// ── richer cards ──
export function blogCard(post: any, basePath: string): string {
  const mins = readingTime(post.content || post.excerpt);
  return `
  <article class="card card-hover overflow-hidden flex flex-col">
    <a href="${basePath}/${esc(post.slug)}" class="block aspect-[16/9] bg-[rgb(5,179,77,0.08)] overflow-hidden">
      ${post.featuredImageUrl
        ? `<img src="${esc(post.featuredImageUrl)}" alt="${esc(post.title)}" class="w-full h-full object-cover" loading="lazy" />`
        : `<div class="w-full h-full flex items-center justify-center"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color: var(--color-primary);"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div>`}
    </a>
    <div class="p-6 flex flex-col flex-1">
      <div class="flex flex-wrap items-center gap-2 mb-3">
        ${post.category ? `<span class="badge badge-accent">${esc(post.category)}</span>` : ''}
        <span class="badge" style="background: var(--color-surface); border: 1px solid var(--color-border); color: var(--color-muted);">${esc(fmtDate(post.publishedAt || post.createdAt))}</span>
        <span class="badge" style="background: var(--color-surface); border: 1px solid var(--color-border); color: var(--color-muted);">${mins} min read</span>
      </div>
      <h2 class="font-bold mb-2 line-clamp-2"><a href="${basePath}/${esc(post.slug)}">${esc(post.title)}</a></h2>
      <p class="text-sm mb-4 line-clamp-3 flex-1" style="color: var(--color-muted);">${esc(post.excerpt || String(post.content ?? '').slice(0, 140))}</p>
      <a href="${basePath}/${esc(post.slug)}" class="btn btn-outline w-full">Read More</a>
    </div>
  </article>`;
}

export function eventCard(ev: any, basePath: string): string {
  const upcoming = ev.startDate ? new Date(ev.startDate).getTime() >= Date.now() - 86400000 : true;
  return `
  <a href="${basePath}/${esc(ev.slug || ev.id)}" class="card card-hover overflow-hidden block flex flex-col">
    <div class="aspect-[16/9] bg-[rgb(5,179,77,0.08)] flex items-center justify-center overflow-hidden">
      ${ev.imageUrl
        ? `<img src="${esc(ev.imageUrl)}" alt="${esc(ev.title)}" class="w-full h-full object-cover" loading="lazy" />`
        : `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color: var(--color-primary);"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`}
    </div>
    <div class="p-6 flex-1">
      <div class="flex flex-wrap gap-2 mb-3">
        <span class="badge ${upcoming ? 'badge-primary' : ''}" style="${upcoming ? '' : 'background: var(--color-surface); border: 1px solid var(--color-border); color: var(--color-muted);'}">${upcoming ? 'Upcoming' : 'Past'} · ${esc(fmtDate(ev.startDate) || 'TBA')}</span>
        ${ev.location ? `<span class="badge" style="background: var(--color-surface); border: 1px solid var(--color-border); color: var(--color-muted);">${esc(ev.location)}</span>` : ''}
      </div>
      <h2 class="font-bold mb-2">${esc(ev.title)}</h2>
      ${ev.description ? `<p class="text-sm line-clamp-3" style="color: var(--color-muted);">${esc(ev.description)}</p>` : ''}
    </div>
  </a>`;
}

export function campaignCard(c: any, basePath: string, cta = 'Donate'): string {
  const raised = Number(c.raisedAmount ?? 0);
  const goal = Number(c.goalAmount ?? 0);
  const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;
  return `
  <div class="card card-hover overflow-hidden flex flex-col">
    <div class="aspect-[16/9] bg-[rgb(5,179,77,0.08)] flex items-center justify-center overflow-hidden">
      ${c.imageUrl
        ? `<img src="${esc(c.imageUrl)}" alt="${esc(c.title)}" class="w-full h-full object-cover" loading="lazy" />`
        : `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color: var(--color-primary);"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`}
    </div>
    <div class="p-6 flex flex-col flex-1">
      <div class="flex flex-wrap gap-2 mb-3">
        ${c.category ? `<span class="badge badge-primary">${esc(c.category)}</span>` : ''}
        ${c.isUrgent ? `<span class="badge" style="background: rgb(220,38,38,0.12); color: #b91c1c;">Urgent</span>` : ''}
      </div>
      <h2 class="font-bold mb-2">${esc(c.title)}</h2>
      ${c.description ? `<p class="text-sm mb-4 line-clamp-3 flex-1" style="color: var(--color-muted);">${esc(c.description)}</p>` : '<div class="flex-1"></div>'}
      <div class="w-full h-2 rounded-full mb-2" style="background: var(--color-border);">
        <div class="h-2 rounded-full" style="width: ${pct}%; background: var(--color-primary);"></div>
      </div>
      <div class="flex items-center justify-between text-xs mb-4">
        <span class="font-medium">${new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact' }).format(raised)} raised</span>
        <span style="color: var(--color-muted);">of ${new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact' }).format(goal)} · ${pct}%</span>
      </div>
      <a href="${basePath}/${esc(c.slug || c.id)}" class="btn btn-primary w-full">${esc(cta)}</a>
    </div>
  </div>`;
}

// ── share buttons (static intent links — no workers, no keys) ──
export function shareRow(title: string, path: string): string {
  const url = (typeof location !== 'undefined' ? location.origin : '') + path;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const btn = 'inline-flex items-center justify-center w-9 h-9 rounded-lg border transition-colors';
  const style = 'background: var(--color-surface); border-color: var(--color-border); color: var(--color-muted);';
  return `
  <div class="share-row flex flex-wrap items-center gap-2" data-share-url="${esc(url)}">
    <span class="text-xs font-semibold uppercase tracking-wide mr-1" style="color: var(--color-muted);">Share</span>
    <a class="${btn}" style="${style}" href="https://wa.me/?text=${t}%20${u}" target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp" title="WhatsApp"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5 13.9c-.2.6-1.2 1.1-1.7 1.2-.4 0-.9.2-3.1-.7-2.6-1.1-4.3-3.7-4.4-3.9-.1-.2-1-1.4-1-2.6 0-1.2.6-1.8.9-2 .2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.4.2.5.7 1.8.8 1.9.1.1.1.3 0 .5-.3.6-.7.9-.5 1.3.7 1.2 1.6 2 2.8 2.6.3.2.5.1.7-.1l.9-1c.2-.2.4-.3.6-.2l2 1c.2.1.4.2.4.4 0 .1 0 .7-.2 1.5z"/></svg></a>
    <a class="${btn}" style="${style}" href="https://twitter.com/intent/tweet?text=${t}&url=${u}" target="_blank" rel="noopener noreferrer" aria-label="Share on X" title="X (Twitter)"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.3 22H3.2l7.3-8.3L1.5 2h6.4l4.4 5.9L18.9 2zm-1.1 18h1.7L7.1 3.7H5.3L17.8 20z"/></svg></a>
    <a class="${btn}" style="${style}" href="https://www.facebook.com/sharer/sharer.php?u=${u}" target="_blank" rel="noopener noreferrer" aria-label="Share on Facebook" title="Facebook"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M14 9h3l-.5 3H14v10h-3.5V12H8V9h2.5V7c0-2.5 1.5-4 4-4H17v3h-1.5c-1 0-1.5.5-1.5 1.5V9z"/></svg></a>
    <a class="${btn}" style="${style}" href="https://t.me/share/url?url=${u}&text=${t}" target="_blank" rel="noopener noreferrer" aria-label="Share on Telegram" title="Telegram"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 4.6 19 19.3c-.2 1-.8 1.2-1.6.8l-4.5-3.3-2.1 2.1c-.2.2-.4.4-.9.4l.3-4.6L18.7 7c.4-.3-.1-.5-.6-.2L7.7 13.3l-4.4-1.4c-1-.3-1-1 .2-1.4L20.4 3.4c.8-.3 1.7.2 1.5 1.2z"/></svg></a>
    <button type="button" class="${btn} copy-link-btn" style="${style}" aria-label="Copy link" title="Copy link"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
  </div>`;
}

export function bindShareRow(root: ParentNode): void {
  root.querySelectorAll('.share-row .copy-link-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = (btn.closest('.share-row') as HTMLElement | null)?.dataset.shareUrl || location.href;
      try {
        await navigator.clipboard.writeText(url);
        (window as any).showToast?.('Link copied to clipboard', 'success');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = url; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); (window as any).showToast?.('Link copied to clipboard', 'success'); } catch { /* noop */ }
        ta.remove();
      }
    });
  });
}

// ── generic hydratable archive: search + chips/tabs + load-more ──
export interface ArchiveCfg {
  endpoint: string;
  basePath: string;
  listId: string;
  fbId: string;
  toolbarId: string;
  card: (item: any) => string;
  searchText: (item: any) => string;
  chips?: (item: any) => string;
  tabs?: { key: string; label: string; match: (item: any) => boolean }[];
  sort?: (a: any, b: any) => number;
  pageSize?: number;
}

const chipIdle = 'cursor-pointer';
const chipStyle = 'background: var(--color-surface); border: 1px solid var(--color-border); color: var(--color-muted);';

export async function hydrateArchive(cfg: ArchiveCfg): Promise<void> {
  const list = document.getElementById(cfg.listId) as HTMLElement;
  const fb = document.getElementById(cfg.fbId) as HTMLElement;
  const toolbar = document.getElementById(cfg.toolbarId) as HTMLElement;
  list.innerHTML = skeletonCards(6);
  let all: any[] = [];
  try {
    const res = await apiGet<{ success: boolean; data: any[] }>(cfg.endpoint);
    all = res.data ?? [];
  } catch (err) {
    list.innerHTML = '';
    fb.innerHTML = errorState(err);
    return;
  }
  if (cfg.sort) all.sort(cfg.sort);

  let tab = cfg.tabs?.[0]?.key ?? '';
  let chip = '';
  let query = '';
  let shown = cfg.pageSize ?? 9;

  const matches = (it: any) => {
    if (tab) { const t = cfg.tabs!.find((x) => x.key === tab); if (t && !t.match(it)) return false; }
    if (chip && cfg.chips && cfg.chips(it) !== chip) return false;
    if (query) {
      const hay = cfg.searchText(it).toLowerCase();
      if (!query.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  };

  const render = () => {
    const filtered = all.filter(matches);
    const visible = filtered.slice(0, shown);
    list.innerHTML = visible.map(cfg.card).join('');
    const rest = filtered.length - visible.length;
    const moreBtn = document.getElementById('archive-more');
    if (moreBtn) {
      moreBtn.parentElement?.classList.toggle('hidden', rest <= 0);
      moreBtn.textContent = `Load more (${rest} remaining)`;
    }
    fb.innerHTML = all.length && !filtered.length
      ? emptyState('Nothing matches your search or filter. Try different terms.')
      : (!all.length ? emptyState('Nothing published here yet — please check back soon.') : '');
  };

  // toolbar: tabs + chip filters + search
  const chipSet = cfg.chips ? [...new Set(all.map(cfg.chips).filter(Boolean))] : [];
  toolbar.innerHTML = `
    <div class="flex flex-col md:flex-row md:items-center gap-3 mb-6">
      <div class="relative flex-1">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="absolute left-3 top-1/2 -translate-y-1/2" style="color: var(--color-muted);"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="archive-search" type="search" placeholder="Search…" class="w-full rounded-xl border px-10 py-2.5 text-sm"
          style="background: var(--color-surface); border-color: var(--color-border); color: var(--color-foreground);" aria-label="Search" />
      </div>
      <div class="flex flex-wrap gap-2" id="archive-chips">
        ${cfg.tabs ? cfg.tabs.map((t, i) => `<button type="button" data-tab="${esc(t.key)}" class="badge badge-primary ${i === 0 ? '' : 'opacity-80'} ${chipIdle}">${esc(t.label)}</button>`).join('') : ''}
        <button type="button" data-chip="" class="badge badge-primary ${chipIdle}">All</button>
        ${chipSet.map((c) => `<button type="button" data-chip="${esc(c)}" class="badge ${chipIdle}" style="${chipStyle}">${esc(c)}</button>`).join('')}
      </div>
    </div>`;

  const searchEl = toolbar.querySelector('#archive-search') as HTMLInputElement | null;
  let deb: ReturnType<typeof setTimeout> | undefined;
  searchEl?.addEventListener('input', () => {
    clearTimeout(deb);
    deb = setTimeout(() => { query = searchEl.value.trim(); shown = cfg.pageSize ?? 9; render(); }, 200);
  });
  toolbar.querySelectorAll('#archive-chips [data-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      tab = (b as HTMLElement).dataset.tab ?? '';
      toolbar.querySelectorAll('#archive-chips [data-tab]').forEach((x) => x.classList.toggle('opacity-80', x !== b));
      shown = cfg.pageSize ?? 9; render();
    });
  });
  toolbar.querySelectorAll('#archive-chips [data-chip]').forEach((b) => {
    b.addEventListener('click', () => {
      chip = (b as HTMLElement).dataset.chip ?? '';
      toolbar.querySelectorAll('#archive-chips [data-chip]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('badge-primary', on);
        (x as HTMLElement).style.cssText = on ? '' : chipStyle;
      });
      shown = cfg.pageSize ?? 9; render();
    });
  });

  render();
}

// ── related-items strip on view pages ──
export async function mountRelated(opts: {
  mountId: string;
  endpoint: string;
  exclude: string;
  label: string;
  card: (item: any, basePath: string) => string;
  basePath: string;
  getSlug: (item: any) => string;
  linkAll?: string;
}): Promise<void> {
  const mount = document.getElementById(opts.mountId);
  if (!mount) return;
  try {
    const res = await apiGet<{ success: boolean; data: any[] }>(opts.endpoint);
    const items = (res.data ?? []).filter((it) => opts.getSlug(it) !== opts.exclude).slice(0, 3);
    if (!items.length) { mount.remove(); return; }
    mount.innerHTML = `
      <div class="flex items-center justify-between mb-6">
        <h2 class="text-xl md:text-2xl font-bold">${esc(opts.label)}</h2>
        ${opts.linkAll ? `<a href="${esc(opts.linkAll)}" class="text-sm font-medium" style="color: var(--color-primary);">View all</a>` : ''}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">${items.map((it) => opts.card(it, opts.basePath)).join('')}</div>`;
  } catch {
    mount.remove();
  }
}

// ── BismiLLAH — platform-scoped quick-search ──
// Moved from the root navigator (which now shows ONLY platform cards): each
// PLATFORM homepage hosts a scoped "find your way" search that routes to that
// platform's existing pages. Pure client-side route matching — no API, no worker.
export const PLATFORM_SEARCH_ROUTES: Record<string, { label: string; path: string; keywords: string }[]> = {
  masjid: [
    { label: 'Qur\'an Reader', path: '/masjid/quran', keywords: 'quran koran surah ayah recite memorize tajweed read' },
    { label: 'Prayer Times & Masjid', path: '/masjid', keywords: 'prayer salah salat times iqamah adhan fajr dhuhr asr maghrib isha jumuah' },
    { label: 'Masjid Events', path: '/masjid/events', keywords: 'events program halaqah khutbah gathering lecture upcoming' },
    { label: 'Masjid Blog & Articles', path: '/masjid/blog', keywords: 'blog article reminder khutbah summary news post' },
    { label: 'Audio Library', path: '/masjid/audios', keywords: 'audio listen lectures recitation mp3 khutbah sound' },
    { label: 'Video Library', path: '/masjid/videos', keywords: 'video watch lectures recordings youtube' },
    { label: 'Islamic Library', path: '/masjid/library', keywords: 'library books resources pdf reading' },
    { label: 'Donate (Masjid funds)', path: '/masjid/donate', keywords: 'donate donation sadaqah zakaat zakat waqf construction masjid fund give' },
    { label: 'Live Stream', path: '/masjid', keywords: 'live stream broadcast jumuah watch' },
    { label: 'About the Masjid', path: '/masjid/about', keywords: 'about imam history contact' },
  ],
  charity: [
    { label: 'Charity Campaigns', path: '/charity/campaigns', keywords: 'campaign donate charity relief orphan water food emergency give sadaqah urgent' },
    { label: 'Impact Stories', path: '/charity/stories', keywords: 'stories impact beneficiaries testimonials changed lives success' },
    { label: 'Charity Blog', path: '/charity/blog', keywords: 'blog article field report transparency update' },
    { label: 'How to Help', path: '/charity/how-to-help', keywords: 'volunteer help support charity ways contribute' },
    { label: 'Impact Report', path: '/charity/impact', keywords: 'impact metrics numbers report results' },
    { label: 'Testimonials', path: '/charity/testimonials', keywords: 'testimonials reviews beneficiaries quotes' },
    { label: 'About the Charity', path: '/charity/about', keywords: 'about charity mission amanah policy' },
    { label: 'FAQ', path: '/charity/faq', keywords: 'faq questions answers zakaat eligibility' },
  ],
  travels: [
    { label: 'Hajj & Umrah Packages', path: '/travels/hajj-umrah', keywords: 'hajj umrah package mecca makkah medinah madinah pilgrimage' },
    { label: 'Tours', path: '/travels/tours', keywords: 'tours trips travel package visit sightseeing' },
    { label: 'Book a Trip', path: '/travels/book', keywords: 'book booking reserve flight visa trip reservation' },
    { label: 'Travel Guides', path: '/travels/guide', keywords: 'guide visa tips manasik ritual checklist' },
    { label: 'Travels Blog', path: '/travels/blog', keywords: 'travel blog article tips news post' },
    { label: 'Customer Reviews', path: '/travels/reviews', keywords: 'reviews testimonials pilgrims ratings' },
    { label: 'Gallery', path: '/travels/gallery', keywords: 'gallery photos pictures kaaba medinah' },
    { label: 'About Travels', path: '/travels/about', keywords: 'about travels agency contact amanah' },
  ],
  school: [
    { label: 'Admission', path: '/school/admission', keywords: 'admission enroll apply form fees school requirements' },
    { label: 'Courses', path: '/school/courses', keywords: 'courses subjects curriculum learn classes' },
    { label: 'Programs', path: '/school/programs', keywords: 'programs islamic memorization tahfeez integrated' },
    { label: 'Classes', path: '/school/classes', keywords: 'classes grade levels teachers enrollment capacity' },
    { label: 'School News', path: '/school/news', keywords: 'school news updates blog announcements' },
    { label: 'Calendar', path: '/school/calendar', keywords: 'calendar term dates holidays schedule' },
    { label: 'Library', path: '/school/library', keywords: 'library books resources reading' },
    { label: 'Shop & Payments', path: '/school/shop', keywords: 'shop buy uniform books pay payments fees' },
    { label: 'Student Portal', path: '/school/student-portal', keywords: 'student portal login results grades' },
    { label: 'Gallery', path: '/school/gallery', keywords: 'gallery photos pictures campus' },
  ],
};

export function mountQuickSearch(
  platform: keyof typeof PLATFORM_SEARCH_ROUTES,
  ids: { input: string; suggest: string; form: string },
): void {
  const routes = PLATFORM_SEARCH_ROUTES[platform] ?? [];
  const inputEl = document.getElementById(ids.input) as HTMLInputElement | null;
  const suggestEl = document.getElementById(ids.suggest);
  const formEl = document.getElementById(ids.form) as HTMLFormElement | null;
  if (!inputEl || !suggestEl || !formEl) return;

  const match = (q: string) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return routes
      .map((r) => ({ r, score: words.filter((w) => (r.label + ' ' + r.keywords).toLowerCase().includes(w)).length }))
      .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 6).map((x) => x.r);
  };
  const render = (list: typeof routes) => {
    suggestEl.innerHTML = list.map((r) => `
      <a href="${r.path}" class="flex items-center gap-2 p-3 rounded-xl border text-sm transition-colors" style="border-color: var(--color-border); background: var(--color-surface);">
        <span class="font-medium truncate">${esc(r.label)}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="ml-auto shrink-0 opacity-40"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
      </a>`).join('');
  };
  render(routes.slice(0, 6));
  let deb: ReturnType<typeof setTimeout> | undefined;
  inputEl.addEventListener('input', () => {
    clearTimeout(deb);
    deb = setTimeout(() => {
      const hits = match(inputEl.value.trim());
      render(hits.length ? hits : routes.slice(0, 6));
    }, 120);
  });
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const hits = match(inputEl.value.trim());
    if (hits.length) window.location.href = hits[0].path;
    else { render(routes.slice(0, 6)); inputEl.focus(); }
  });
}
