// BismiLLAH — client-side API layer (Minhaajulhudaa CF Pages static frontend).
// The browser talks ONLY to the BirrStack Server pair backend (API_BASE from
// app-config.js, injected at build from the CF Pages settings env contract).
// Auth: fleet JWT persisted client-side (cross-origin Set-Cookie never lands
// first-party on pages.dev). ONE global re-auth path: onUnauthorized().

declare global {
  interface Window {
    __APP_CONFIG__?: { API_BASE?: string; SITE_BASE?: string };
  }
}

const cfg = typeof window !== 'undefined' ? window.__APP_CONFIG__ ?? {} : {};
export const API_BASE = (cfg.API_BASE ?? (import.meta.env?.API_BASE as string) ?? '').replace(/\/+$/, '');
export const SITE_BASE = (cfg.SITE_BASE ?? '').replace(/\/+$/, '');
const TOKEN_KEY = 'minhaaj_admin_token';

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode */ }
}

let unauthorizedHandler: (() => void) | null = null;
export function onUnauthorized(fn: () => void) { unauthorizedHandler = fn; }

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR') { super(message); }
}

async function handle(res: Response) {
  let body: any = null;
  try { body = await res.json(); } catch { body = null; }
  if (res.status === 401 && unauthorizedHandler) {
    setToken(null);
    unauthorizedHandler();
  }
  if (!res.ok) {
    // Fleet error envelope is {"error":{"code","message","requestId"}} — extract
    // the nested message (never stringify the object itself, which yields
    // "[object Object]"). Plain {"error":"..."} or {"message":"..."} still supported.
    const msg = typeof body?.error === 'string' ? body.error : (body?.error?.message ?? body?.message) ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, String(msg), body?.error?.code ?? body?.code ?? 'ERROR');
  }
  return body;
}

export async function apiGet<T = any>(path: string): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return handle(await fetch(`${API_BASE}${path}`, { headers }));
}

export async function apiPost<T = any>(path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.auth !== false) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  return handle(await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

export async function apiPatch<T = any>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return handle(await fetch(`${API_BASE}${path}`, { method: 'PATCH', headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

export async function apiDelete<T = any>(path: string): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return handle(await fetch(`${API_BASE}${path}`, { method: 'DELETE', headers }));
}

export async function apiUpload<T = any>(path: string, formData: FormData): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return handle(await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: formData }));
}

// ── render helpers (shared by hydrated pages) ──
export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export function skeletonCards(n = 6, cls = ''): string {
  let out = '';
  for (let i = 0; i < n; i++) out += `<div class="card animate-pulse ${cls}" style="min-height:180px"><div class="h-4 bg-gray-200 rounded w-3/4 mb-3"></div><div class="h-3 bg-gray-200 rounded w-full mb-2"></div><div class="h-3 bg-gray-200 rounded w-5/6"></div></div>`;
  return out;
}
export function emptyState(msg: string): string {
  return `<div class="card p-12 text-center"><p style="color: var(--color-muted);">${esc(msg)}</p></div>`;
}
export function errorState(err: unknown): string {
  const msg = err instanceof ApiError && err.status >= 500 ? 'Service temporarily unavailable — please try again shortly.' : (err instanceof ApiError ? err.message : 'Something went wrong loading this content.');
  return `<div class="card p-8 text-center" role="alert"><p style="color:#b91c1c;font-weight:600">${esc(msg)}</p></div>`;
}

// Render markdown via the fleet API (/api/render-markdown). Falls back to
// escaped plain-text paragraphs when the service is unreachable — honest,
// still-readable degradation (no raw HTML injection client-side).
export async function renderMd(markdown: string): Promise<string> {
  const text = String(markdown ?? '');
  if (!text.trim()) return '';
  try {
    const res = await apiPost<{ success: boolean; html: string }>('/api/render-markdown', { markdown: text }, { auth: false });
    if (res && typeof res.html === 'string') return res.html;
  } catch { /* fall through */ }
  return '<p>' + text.split(/\n{2,}/).map((p) => esc(p).replace(/\n/g, '<br/>')).join('</p><p>') + '</p>';
}

// Read a slug from the current static URL path: /school/news/<slug> → <slug>
export function slugFromPath(prefixRegex: RegExp): string {
  const m = window.location.pathname.match(prefixRegex);
  return m && m[1] ? decodeURIComponent(m[1]) : '';
}

// Standard currency formatting for hydrated pages
export function fmtMoney(amount: number | string | undefined | null): string {
  const n = Number(amount ?? 0);
  if (!isFinite(n) || n === 0) return '₦0';
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(n);
}
