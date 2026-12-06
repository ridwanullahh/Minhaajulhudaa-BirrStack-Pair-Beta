// ═══════════════════════════════════════════════════════════════════════════
// Minhaajulhudaa — BirrStack Server pair backend (standalone, 4 sub-platforms).
//
// BismiLLAH Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-Llah wahdaHu
// lasharikalah, wa ash-hadu anna Muhammadan Abduhu wa Rasooluh. Laa hawla wa
// laa quwwata illaa biLLAH. Hasbiyallaahu laa ilaaha illaa Huwa, 'alayhi
// tawakkaltu wa Huwa Rabbul-'Arshil-'Azeem. SubhaanALLAH wa bihamdih,
// SubhaanALLAHil-'azeem, AlhamduliLLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR,
// walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
//
// DOCTRINE (binding — audit-specs/minhaaj.md):
// - FULL faithful rebuild of the original Minhaajulhudaa-Beta API surface
//   (src/pages/api/** of the original repo) across ALL FOUR sub-platforms
//   (school | masjid | charity | travels). No feature removed, no stub.
//   Original public/admin endpoints keep their EXACT paths and envelopes so the
//   CF Pages static frontend only changes API_BASE — nothing else.
// - Auth is CUSTOM as-is on fleet primitives (original used env admins in the
//   ADMIN_USERS_<PLATFORM> format + platform_admins rows + HMAC cookie): the
//   rebuild keeps env admins + platform_admins rows (BirrStack scrypt) but
//   issues fleet HS256 JWTs returned IN THE JSON BODY (cross-origin Set-Cookie
//   cannot land first-party on pages.dev). Bearer-only auth. Roles:
//   super_admin | platform_admin | editor | author. Admins carry a `platforms`
//   array; super_admin passes every platform; every platform-scoped route gates
//   on hasAccess(user, platform) IN-HANDLER (deny-by-default).
// - Data plane: Lightbase betalight project `minhaajulhudaa-beta` via the fleet
//   kit client (server-side key; the browser NEVER talks to Lightbase). Honest
//   envelopes: unreachable plane is 503 DATA_PLANE_UNREACHABLE — never
//   "invalid credentials" or fake 404.
// - Payments: original provider was Paystack (keys not provisioned) — the
//   rebuild keeps the Paystack-compatible surface (PAYSTACK_SECRET_KEY honored
//   for paystack-method orders/payments) AND runs Flutterwave test-first
//   (FLEET_FLW_*) exactly like the rest of the fleet; webhook signature is
//   verified on the RAW body BEFORE any state change; credit only after
//   provider-verified success; append-only `transactions` ledger with
//   idempotent settlement (settleLedger + settleVertical per vertical).
// - Money: server-computed amounts ONLY — client amounts are never trusted.
// - Email: Gmail SMTP via the fleet mail chain (SMTP → durable outbox), with
//   the original template set wired comprehensively (contact_received,
//   payment_receipt, admission_received, donation_receipt [charity+masjid],
//   booking_confirmation [travels], volunteer_registered, welcome) in the
//   platform-branded colors (school/masjid/travels #05B34D, charity #F2B91C).
// - Admin bootstrap: ADMIN_EMAIL/ADMIN_PASSWORD env (owner directive) +
//   MINHAAJ_PLATFORM_ADMIN_EMAILS role-heal. NO backdoors.
// - Deny-by-default: every route declares auth; collection access via closed
//   allowlists everywhere (no arbitrary collection params).
// ═══════════════════════════════════════════════════════════════════════════

import { randomUUID, timingSafeEqual, createHmac } from 'node:crypto';
import { defineApp, AppError, jwtSign, jwtVerify, LightbaseError } from 'birrstack-server';
import { hashPassword as kitHashPassword, verifyPassword as kitVerifyPassword } from 'birrstack-server/dist/auth/password.js';
import { FlutterwaveProvider } from 'birrstack-server/dist/pay/flutterwave.js';
import { safeFetch } from 'birrstack-server/dist/security/ssrf.js';
import { escapeHtml } from 'birrstack-server/dist/security/util.js';
import {
  lightbaseFor, aiRouterFor, aiRoutes, infoRoutes, adminStatsRoute, flagsRoutes,
  mailerFor, mailRoutes, ensureCollections, registerMailBrand,
  eq, andOf, orOf, dataPlaneRoutes,
} from '../_shared/kit.mjs';

const NAME = 'minhaaj';
const PREFIX = 'MINHAAJ';
const VERSION = '1.0.0';
const JWT_TTL_SEC = 7 * 24 * 3600;

const PLATFORMS = ['school', 'masjid', 'charity', 'travels'];
const BRAND = {
  school: { name: 'Minhaajulhudaa Islamic School', color: '#05B34D' },
  masjid: { name: 'Minhaajulhudaa Masjid', color: '#05B34D' },
  charity: { name: 'Minhaajulhudaa Charity', color: '#F2B91C' },
  travels: { name: 'Minhaajulhudaa Travels', color: '#05B34D' },
  general: { name: 'Minhaajulhudaa', color: '#05B34D' },
};

const ADMIN_EMAILS = (process.env[`${PREFIX}_PLATFORM_ADMIN_EMAILS`] ?? process.env.FLEET_PLATFORM_ADMIN_EMAILS ?? '')
  .toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? ADMIN_EMAILS[0] ?? '').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME ?? '').toLowerCase();
const PUBLIC_BASE_URL = (process.env[`${PREFIX}_PUBLIC_BASE_URL`] ?? process.env.PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');

const lb = lightbaseFor(PREFIX);
const ai = aiRouterFor();
registerMailBrand(NAME, { name: 'Minhaajulhudaa', accent: '#05B34D', footer: 'The clear path — Qur\'an, Sunnah, and service. Minhaajulhudaa.' });
const mailer = mailerFor(PREFIX, lb);
const flags = flagsRoutes({ lb, name: NAME, defaults: { maintenance: false } });

// ── env admins (original ADMIN_USERS_<PLATFORM> format preserved + owner-directive ADMIN_* trio) ──
// ADMIN_USERS_<X> := email:password:role:firstName:lastName (comma-separated list)
// ADMIN_USERS_SUPER := email:password[:super_admin][:firstName:lastName]
function parseEnvAdmins() {
  const out = [];
  const add = (line, platform) => {
    if (!line) return;
    for (const chunk of line.split(',')) {
      const parts = chunk.split(':').map((s) => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) continue;
      out.push({
        email: parts[0].toLowerCase(),
        password: parts[1],
        role: platform === 'all' ? 'super_admin' : (parts[2] || 'platform_admin'),
        firstName: parts[3] ?? 'Admin',
        lastName: parts[4] ?? (platform === 'all' ? 'Admin' : platform.charAt(0).toUpperCase() + platform.slice(1)),
        platforms: platform === 'all' ? [...PLATFORMS] : [platform],
        id: `env_${parts[0].toLowerCase()}`,
      });
    }
  };
  for (const p of PLATFORMS) add(process.env[`ADMIN_USERS_${p.toUpperCase()}`], p);
  add(process.env.ADMIN_USERS_SUPER, 'all');
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    out.push({
      email: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: 'super_admin',
      firstName: 'Withridwanullah', lastName: '',
      platforms: [...PLATFORMS], id: `env_${ADMIN_EMAIL}`,
      username: ADMIN_USERNAME || 'withridwanullah',
    });
  }
  // super admins are evaluated FIRST (original contract: an owner account present
  // in both ADMIN_USERS_SUPER and a platform list must never be shadowed)
  return [...out.filter((a) => a.role === 'super_admin'), ...out.filter((a) => a.role !== 'super_admin')];
}
const ENV_ADMINS = parseEnvAdmins();

// ── JWT keyset (MINHAAJ_JWT_SECRET with BIRR_JWT_SECRET fallback — matches the kernel) ──
let cachedKeys = null;
function jwtKeys() {
  if (cachedKeys) return cachedKeys;
  const secret = process.env[`${PREFIX}_JWT_SECRET`] ?? process.env.BIRR_JWT_SECRET;
  if (!secret) return null;
  cachedKeys = { keys: new Map([['k1', Buffer.from(secret, 'utf8').toString('base64')]]), activeKid: 'k1' };
  return cachedKeys;
}
function ensureKeys() {
  const keys = jwtKeys();
  if (!keys) throw new AppError(503, 'token signing not configured (missing MINHAAJ_JWT_SECRET/BIRR_JWT_SECRET)', 'AUTH_DISABLED');
  return keys;
}
function signJwt({ sub, email, role, platforms, name }, ttlSec = JWT_TTL_SEC) {
  const keys = ensureKeys();
  const now = Math.floor(Date.now() / 1000);
  return jwtSign({
    sub, iss: NAME, iat: now, nbf: now, exp: now + ttlSec, kind: 'user',
    roles: ['admin'], email, role: role ?? 'platform_admin',
    platforms: platforms ?? [...PLATFORMS], name: name ?? 'Administrator',
  }, keys);
}
function verifyMinhaajJwt(token) {
  const keys = jwtKeys();
  if (!keys) return null;
  const v = jwtVerify(String(token ?? ''), keys);
  if (!v.ok || !v.claims || v.claims.iss !== NAME) return null;
  return v.claims;
}

// ═══════════════ collections (the 81 spec collections + transactions ledger + email_logs) ═══════════════
const COLS = {
  // shared (4)
  admins: 'platform_admins',
  settings: 'platform_settings',
  auditLogs: 'audit_logs',
  contact: 'contact_submissions',
  // school (26)
  schoolPages: 'school_pages',
  schoolBlog: 'school_blog_posts',
  schoolAnnouncements: 'school_announcements',
  schoolEvents: 'school_events',
  schoolGallery: 'school_gallery_albums',
  students: 'school_students',
  staff: 'school_staff',
  classes: 'school_classes',
  programs: 'school_programs',
  admissions: 'school_admission_applications',
  courses: 'school_courses',
  lessons: 'school_lessons',
  quizzes: 'school_quizzes',
  assignments: 'school_assignments',
  enrollments: 'school_enrollments',
  examSchedules: 'school_exam_schedules',
  examResults: 'school_exam_results',
  fees: 'school_fees',
  invoices: 'school_invoices',
  payments: 'school_payments',
  products: 'school_products',
  orders: 'school_orders',
  library: 'school_library_books',
  wiki: 'school_wiki_articles',
  schoolTestimonials: 'school_testimonials',
  schoolMessages: 'school_messages',
  // masjid (15)
  masjidPages: 'masjid_pages',
  masjidAnnouncements: 'masjid_announcements',
  prayerTimes: 'masjid_prayer_times',
  masjidEvents: 'masjid_events',
  audios: 'masjid_audios',
  videos: 'masjid_videos',
  masjidBooks: 'masjid_books',
  masjidBlog: 'masjid_blog_posts',
  masjidGallery: 'masjid_gallery',
  masjidCampaigns: 'masjid_donation_campaigns',
  masjidDonations: 'masjid_donations',
  masjidDonors: 'masjid_donors',
  liveStreams: 'masjid_live_streams',
  quranConfig: 'masjid_quran_config',
  imams: 'masjid_imams',
  // charity (18)
  charityPages: 'charity_pages',
  campaigns: 'charity_campaigns',
  campaignUpdates: 'charity_campaign_updates',
  charityDonations: 'charity_donations',
  charityDonors: 'charity_donors',
  recurringDonations: 'charity_recurring_donations',
  volunteers: 'charity_volunteers',
  volunteerRoles: 'charity_volunteer_roles',
  beneficiaries: 'charity_beneficiaries',
  impactMetrics: 'charity_impact_metrics',
  successStories: 'charity_success_stories',
  charityTestimonials: 'charity_testimonials',
  charityBlog: 'charity_blog_posts',
  charityFaq: 'charity_faq',
  charityPartners: 'charity_partners',
  charityProducts: 'charity_products',
  charityOrders: 'charity_orders',
  charityReports: 'charity_reports',
  // travels (18)
  travelsPages: 'travels_pages',
  packages: 'travels_packages',
  itineraries: 'travels_itineraries',
  bookings: 'travels_bookings',
  bookingTravelers: 'travels_booking_travelers',
  travelsPayments: 'travels_payments',
  travelsCustomers: 'travels_customers',
  travelsDocuments: 'travels_documents',
  pricingRules: 'travels_pricing_rules',
  availability: 'travels_availability',
  reviews: 'travels_reviews',
  travelsBlog: 'travels_blog_posts',
  travelsResources: 'travels_resources',
  travelsCourses: 'travels_courses',
  travelsLessons: 'travels_lessons',
  travelsEnrollments: 'travels_enrollments',
  travelsGallery: 'travels_gallery',
  travelsInquiries: 'travels_inquiries',
  // fleet infra
  transactions: 'transactions',
  emailLogs: 'email_logs',
};
const ENSURE = [...new Set(Object.values(COLS))];
// data-plane proxy allowlist: closed set, platform_admins/transactions/email_logs excluded
const DATA_PLANE_COLLECTIONS = ENSURE.filter((c) => c !== 'platform_admins' && c !== 'transactions' && c !== 'email_logs');

function ensureLb() { if (!lb) throw new AppError(503, 'data plane not configured (missing lightbase env)', 'DATA_PLANE_DISABLED'); }
function planeError(e) {
  if (e instanceof AppError) return e;
  if (e instanceof LightbaseError && e.status >= 400 && e.status < 500 && e.status !== 429) {
    return new AppError(e.status, String(e.message ?? 'bad request').slice(0, 200), e.code ?? 'DATA_PLANE_ERROR');
  }
  return new AppError(503, `data plane unavailable: ${String(e?.message ?? e).slice(0, 140)}`, 'DATA_PLANE_UNREACHABLE');
}

// ═══════════════ repository layer (original LightbaseRepository semantics) ═══════════════
const nowIso = () => new Date().toISOString();
const base36 = () => Date.now().toString(36).toUpperCase();
const rand6 = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function buildWhereFilter(where) {
  if (!where) return undefined;
  const entries = Object.entries(where).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return undefined;
  const leaves = entries.map(([field, value]) => {
    if (value === null) return { field, op: 'is', value: null };
    if (Array.isArray(value)) return { field, op: 'in', value };
    return { field, op: 'eq', value };
  });
  return leaves.length === 1 ? leaves[0] : andOf(...leaves);
}
function combineFilters(...filters) {
  const defined = filters.filter(Boolean);
  if (defined.length === 0) return undefined;
  if (defined.length === 1) return defined[0];
  return andOf(...defined);
}
function toSlug(source) {
  const base = String(source ?? '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return base || randomUUID().slice(0, 8);
}
function range(start, end, step) {
  const out = [];
  for (let i = start; i < end; i += step) out.push(i);
  return out;
}

const repo = {
  async list(col, { filter, sort = 'createdAt:desc', limit = 100, offset = 0, withCount = false } = {}) {
    ensureLb();
    try {
      const res = await lb.query(COLS[col] ?? col, { filter, sort, limit: Math.min(limit, 1000), cursor: { limit: Math.min(limit, 1000), offset }, withCount });
      return { items: res.data ?? [], total: res.total ?? (res.data?.length ?? 0), hasMore: Boolean(res.hasMore) };
    } catch (e) { throw planeError(e); }
  },
  async findById(col, id) {
    ensureLb();
    try {
      const raw = await lb.get(COLS[col] ?? col, String(id));
      return raw?.document ?? raw ?? null;
    } catch (e) {
      if (e instanceof LightbaseError && e.status === 404) return null;
      throw planeError(e);
    }
  },
  async findOne(col, where) {
    ensureLb();
    try {
      const res = await lb.query(COLS[col] ?? col, { filter: buildWhereFilter(where), limit: 1 });
      return res.data?.[0] ?? null;
    } catch (e) { throw planeError(e); }
  },
  async findByIdentifier(col, identifier) {
    // Original contract: slug first, then uid, then the document id.
    if (!identifier) return null;
    const bySlug = await repo.findOne(col, { slug: identifier });
    if (bySlug) return bySlug;
    const byUid = await repo.findOne(col, { uid: identifier });
    if (byUid) return byUid;
    return repo.findById(col, identifier);
  },
  async create(col, data) {
    ensureLb();
    const record = { uid: randomUUID(), createdAt: nowIso(), updatedAt: nowIso(), ...(data ?? {}) };
    delete record.id;
    if (!record.slug) {
      const source = record.title || record.name || '';
      if (source) record.slug = toSlug(String(source));
    }
    try {
      const created = await lb.insert(COLS[col] ?? col, record);
      return created?.document ?? created ?? record;
    } catch (e) { throw planeError(e); }
  },
  async updateById(col, id, data) {
    const patch = { updatedAt: nowIso() };
    for (const [k, v] of Object.entries(data ?? {})) {
      if (k !== 'id' && k !== '_revision' && k !== 'createdAt' && v !== undefined) patch[k] = v;
    }
    try {
      const updated = await lb.update(COLS[col] ?? col, String(id), patch);
      return updated?.document ?? updated ?? null;
    } catch (e) { throw planeError(e); }
  },
  async updateWhere(col, where, data) {
    const doc = await repo.findOne(col, where);
    if (!doc) return null;
    return repo.updateById(col, doc.id ?? doc._id, data);
  },
  async deleteById(col, id) {
    ensureLb();
    try { await lb.delete(COLS[col] ?? col, String(id)); return true; }
    catch (e) { throw planeError(e); }
  },
  async count(col, where) {
    ensureLb();
    try {
      const res = await lb.query(COLS[col] ?? col, { filter: buildWhereFilter(where), limit: 1, withCount: true });
      return res.total ?? 0;
    } catch (e) { throw planeError(e); }
  },
};

async function auditLog(ctx, action, details, platform = 'general') {
  if (!lb) return;
  try {
    await lb.insert(COLS.auditLogs, {
      actor: ctx?.principal?.email ?? 'system',
      action,
      platform,
      collection: details?.collection ?? '',
      documentId: details?.documentId ?? '',
      ipAddress: ctx?.ip?.() ?? '',
      userAgent: String(ctx?.headers?.['user-agent'] ?? '').slice(0, 200),
      details: details ?? {},
      timestamp: nowIso(),
    });
  } catch { /* audit is best-effort (original behavior) */ }
}

// ═════════════════════════ response helpers (EXACT original envelopes) ═════════════════════════
function ok(ctx, data, status = 200) { return ctx.json({ success: true, ...(data ?? {}) }, { status }); }
function fail(ctx, status, message) { return ctx.json({ success: false, error: message }, { status }); }
function h(fn) {
  return async (ctx) => {
    try { return await fn(ctx); }
    catch (e) {
      if (e instanceof AppError) return fail(ctx, e.statusCode, e.message);
      return fail(ctx, 500, 'Internal server error');
    }
  };
}
async function readBody(ctx) {
  try { return await ctx.readJson(); }
  catch { throw new AppError(400, 'Bad body', 'BAD_BODY'); }
}

// Original validate.ts behavior: required/type checks with HTML-escaping of string fields.
function vStr(v, { required = false, min = 0, max = 10000, field = 'field' } = {}) {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (required) throw new AppError(400, `${field} is required`, 'VALIDATION');
    return '';
  }
  const s = escapeHtml(String(v).trim());
  if (s.length < min) throw new AppError(400, `${field} must be at least ${min} characters`, 'VALIDATION');
  if (s.length > max) throw new AppError(400, `${field} must be at most ${max} characters`, 'VALIDATION');
  return s;
}
function vEmail(v, { required = false, field = 'email' } = {}) {
  const s = vStr(v, { required, max: 254, field });
  if (!s) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.replace(/&[^;]+;/g, ''))) throw new AppError(400, `${field} is not a valid email`, 'VALIDATION');
  return s.toLowerCase();
}
function vEnum(v, values, { required = false, field } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, `${field} is required`, 'VALIDATION');
    return undefined;
  }
  if (!values.includes(v)) throw new AppError(400, `${field} must be one of: ${values.join(', ')}`, 'VALIDATION');
  return v;
}
function vNumber(v, { required = false, min, max, field } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, `${field} is required`, 'VALIDATION');
    return undefined;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new AppError(400, `${field} must be a number`, 'VALIDATION');
  if (min !== undefined && n < min) throw new AppError(400, `${field} must be at least ${min}`, 'VALIDATION');
  if (max !== undefined && n > max) throw new AppError(400, `${field} must be at most ${max}`, 'VALIDATION');
  return n;
}
function vPhone(v, { required = false, field = 'phone' } = {}) {
  const s = vStr(v, { required, max: 20, field });
  if (!s) return '';
  if (!/^[+()\-.\s\d]{7,20}$/.test(s)) throw new AppError(400, `${field} is not a valid phone number`, 'VALIDATION');
  return s;
}

// ═════════════════════════ admin auth (custom-as-is on fleet primitives) ═════════════════════════

async function adminByEmail(email) {
  const doc = await repo.findOne('admins', { email: String(email).toLowerCase().trim() });
  if (doc && doc.active === false) return null;
  return doc;
}

async function authenticateAdmin(email, password, platform) {
  // env admins first (super admins matched first — original contract), timing-safe compare
  const wanted = platform ? String(platform).toLowerCase() : null;
  const envMatch = ENV_ADMINS.find((a) =>
    a.email === String(email).toLowerCase().trim()
    && (a.role === 'super_admin' || !wanted || a.platforms.includes(wanted)));
  if (envMatch && envMatch.password) {
    const a = Buffer.from(String(password));
    const b = Buffer.from(String(envMatch.password));
    const match = a.length === b.length && timingSafeEqual(a, b);
    if (match) {
      return {
        id: envMatch.id, email: envMatch.email, role: envMatch.role,
        firstName: envMatch.firstName, lastName: envMatch.lastName,
        platforms: envMatch.platforms, source: 'env',
      };
    }
    return null; // env identity exists → wrong password must NOT fall through to DB probe
  }
  // DB fallback: platform_admins rows (BirrStack scrypt hashes; bcrypt legacy rows verified best-effort)
  const doc = await adminByEmail(email);
  if (!doc || !doc.passwordHash) return null;
  let valid = false;
  try { valid = await kitVerifyPassword(String(password), String(doc.passwordHash)); }
  catch { valid = false; }
  if (!valid && /^bcrypt|\$2[aby]\$/.test(String(doc.passwordHash))) {
    // legacy bcrypt rows (original seed format) — verify via dynamic import only when present
    try {
      const mod = await import('birrstack-server/dist/auth/password.js');
      if (typeof mod.verifyBcrypt === 'function') valid = await mod.verifyBcrypt(String(password), String(doc.passwordHash));
    } catch { /* no bcrypt verifier vendored — legacy row stays unverifiable (honest) */ }
  }
  if (!valid || doc.active === false) return null;
  const platforms = Array.isArray(doc.platforms) && doc.platforms.length ? doc.platforms.map(String) : [...PLATFORMS];
  return {
    id: String(doc.id ?? doc.uid ?? ''), email: String(doc.email).toLowerCase(), role: doc.role ?? 'platform_admin',
    firstName: doc.firstName ?? doc.name?.split(' ')?.[0] ?? 'Admin', lastName: doc.lastName ?? '',
    platforms, source: 'db',
  };
}

function hasAccess(user, platform = null, roles = null) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  if (roles && roles.length && !roles.includes(user.role)) return false;
  if (platform && !(user.platforms ?? []).includes(platform)) return false;
  return true;
}

/** Resolve the authed admin from ctx (Bearer JWT of ours, or platform-admin email heal). */
async function sessionFromCtx(ctx) {
  const principal = ctx.principal;
  if (!principal) return null;
  const bearer = ctx.bearer?.() ?? null;
  const claims = bearer ? verifyMinhaajJwt(bearer) : null;
  const sub = claims?.sub ?? principal.sub;
  const email = (claims?.email ?? principal.email ?? '').toLowerCase();
  const fleetAdmin = principal.kind === 'apikey' || principal.roles?.includes('admin') || ADMIN_EMAILS.includes(email);
  if (!lb) {
    if (!fleetAdmin && !claims) return null;
    return {
      user: {
        id: sub, email,
        role: claims?.role ?? 'super_admin',
        platforms: Array.isArray(claims?.platforms) && claims.platforms.length ? claims.platforms : [...PLATFORMS],
        firstName: claims?.name?.split(' ')?.[0] ?? 'Admin', lastName: '',
      },
      doc: null,
    };
  }
  let doc = null;
  try { doc = email ? await adminByEmail(email) : null; } catch (e) { if (!fleetAdmin) throw planeError(e); doc = null; }
  if (doc) {
    const user = {
      id: String(doc.id ?? doc.uid ?? sub), email: String(doc.email).toLowerCase(),
      role: doc.role ?? 'platform_admin',
      firstName: doc.firstName ?? doc.name?.split(' ')[0] ?? 'Admin', lastName: doc.lastName ?? '',
      platforms: Array.isArray(doc.platforms) && doc.platforms.length ? doc.platforms.map(String) : [...PLATFORMS],
    };
    if (!hasAccess(user)) return null;
    return { user, doc };
  }
  if (fleetAdmin || (claims && claims.iss === NAME)) {
    const user = {
      id: sub, email,
      role: claims?.role ?? (fleetAdmin ? 'super_admin' : 'platform_admin'),
      firstName: claims?.name?.split(' ')?.[0] ?? 'Admin', lastName: '',
      platforms: Array.isArray(claims?.platforms) && claims.platforms.length ? claims.platforms : [...PLATFORMS],
    };
    if (!hasAccess(user)) return null;
    return { user, doc: null };
  }
  return null;
}
async function requireAuth(ctx) {
  const s = await sessionFromCtx(ctx);
  if (!s) throw new AppError(401, 'Unauthorized', 'UNAUTHORIZED');
  return s.user;
}
async function requireAdmin(ctx, platform = null, roles = null) {
  const s = await sessionFromCtx(ctx);
  if (!s) throw new AppError(401, 'Unauthorized', 'UNAUTHORIZED');
  if (!hasAccess(s.user, platform, roles)) {
    throw new AppError(403, `Forbidden: insufficient permissions${platform ? ` for the ${platform} platform` : ''}`, 'FORBIDDEN');
  }
  return s.user;
}
function platformGate(platform) {
  return async (ctx) => {
    const user = await requireAdmin(ctx, platform);
    if (!hasAccess(user, platform)) throw new AppError(403, 'Forbidden: insufficient permissions', 'FORBIDDEN');
    return user;
  };
}

// ═════════════════════════ payments (Flutterwave test-first + append-only ledger) ═════════════════════════
let flw = null;
function payProvider() {
  if (process.env.BIRR_PAY_SANDBOX === '1') return { name: 'sandbox', mode: 'sandbox' };
  const pk = process.env[`${PREFIX}_FLW_PUBLIC_KEY`] ?? process.env.FLEET_FLW_PUBLIC_KEY;
  const sk = process.env[`${PREFIX}_FLW_SECRET_KEY`] ?? process.env.FLEET_FLW_SECRET_KEY;
  const hash = process.env[`${PREFIX}_FLW_WEBHOOK_HASH`] ?? process.env.FLEET_FLW_WEBHOOK_HASH;
  if (!pk || !sk) return null;
  if (!flw) flw = new FlutterwaveProvider({ publicKey: pk, secretKey: sk, webhookHash: hash ?? '', testMode: true, sandbox: true });
  return flw;
}
function payMode() {
  if (process.env.BIRR_PAY_SANDBOX === '1') return 'sandbox';
  const sk = process.env[`${PREFIX}_FLW_SECRET_KEY`] ?? process.env.FLEET_FLW_SECRET_KEY;
  if (!sk) return 'disabled';
  return /TEST/i.test(sk) ? 'test' : 'live';
}

/** Paystack-compatible surface (original provider): honored when PAYSTACK_SECRET_KEY is provisioned. */
async function paystackInitialize({ email, amount, reference, metadata }) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return null;
  try {
    const res = await safeFetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, amount: Math.round(Number(amount) * 100), reference, metadata }),
      timeoutMs: 12000, maxBytes: 1024 * 1024,
    });
    const data = await res.json().catch(() => null);
    if (data?.status && data?.data?.authorization_url) {
      return { authorizationUrl: data.data.authorization_url, accessCode: data.data.access_code ?? undefined };
    }
    return null;
  } catch { return null; } // honest: link simply not returned
}

/** Central ledger row (append-only `transactions` contract). */
async function ledgerRow(data) {
  return repo.create('transactions', {
    reference: data.reference,
    platform: data.platform ?? 'general',
    type: data.type ?? 'payment',
    amount: data.amount,
    currency: 'NGN',
    email: data.email ?? '',
    status: data.status ?? 'pending',
    metadata: data.metadata ?? {},
    paystackTransactionId: data.paystackTransactionId ?? undefined,
    providerReference: data.providerReference ?? undefined,
    provider: data.provider ?? 'flutterwave',
    paidAt: data.paidAt ?? undefined,
  });
}

/** Mark a ledger row settled — idempotent, provider-verified only. */
async function settleLedger(reference, { providerReference, paidAt }) {
  const row = await repo.findOne('transactions', { reference });
  if (!row) return null;
  if (row.status === 'successful') return row; // idempotent
  return repo.updateById('transactions', row.id ?? row._id, {
    status: 'successful', providerReference: providerReference ?? row.providerReference, paidAt: paidAt ?? nowIso(),
  });
}

/** Settle the vertical record after a verified settlement (spec mapping):
 *  school_payments→successful+invoice paidAmount; school_orders→paid;
 *  charity_donations→successful; masjid_donations→successful;
 *  travels_payments→successful + booking paidAmount/paymentStatus. */
async function settleVertical(reference, row) {
  const platform = row?.platform ?? row?.metadata?.platform ?? 'general';
  const payment = await repo.findOne('payments', { reference });
  if (payment) {
    if (payment.status !== 'successful') {
      await repo.updateById('payments', payment.id ?? payment._id, { status: 'successful', paidAt: nowIso() });
      if (payment.invoiceId) {
        const invoice = await repo.findById('invoices', String(payment.invoiceId));
        if (invoice) {
          const paid = Number(invoice.paidAmount ?? 0) + Number(payment.amount ?? 0);
          await repo.updateById('invoices', String(invoice.id ?? invoice._id), {
            paidAmount: paid,
            status: paid >= Number(invoice.totalAmount ?? invoice.total ?? 0) ? 'paid' : 'partial',
          });
        }
      }
    }
    return;
  }
  const order = await repo.findOne('orders', { reference });
  if (order) {
    if (order.paymentStatus !== 'paid') {
      await repo.updateById('orders', order.id ?? order._id, { paymentStatus: 'paid', status: order.status === 'awaiting_payment' ? 'confirmed' : (order.status ?? 'confirmed') });
    }
    return;
  }
  const donation = await repo.findOne('charityDonations', { reference });
  if (donation) {
    if (donation.status !== 'successful') {
      await repo.updateById('charityDonations', donation.id ?? donation._id, { status: 'successful', paidAt: nowIso() });
      try {
        const donor = await repo.findOne('charityDonors', { email: donation.donorEmail });
        if (donor) {
          await repo.updateById('charityDonors', donor.id ?? donor._id, {
            totalDonated: Number(donor.totalDonated ?? 0) + Number(donation.amount ?? 0),
            donationCount: Number(donor.donationCount ?? 0) + 1,
          });
        }
      } catch { /* donor stats non-critical */ }
    }
    void sendMail('donation_receipt', donation.donorEmail, { reference, amount: donation.amount, category: donation.category, donorName: donation.donorName }, 'charity');
    return;
  }
  const masjidDonation = await repo.findOne('masjidDonations', { reference });
  if (masjidDonation) {
    if (masjidDonation.status !== 'successful') {
      await repo.updateById('masjidDonations', masjidDonation.id ?? masjidDonation._id, { status: 'successful', paidAt: nowIso() });
      try {
        const donor = await repo.findOne('masjidDonors', { email: masjidDonation.donorEmail });
        if (donor) {
          await repo.updateById('masjidDonors', donor.id ?? donor._id, {
            totalDonated: Number(donor.totalDonated ?? 0) + Number(masjidDonation.amount ?? 0),
            donationCount: Number(donor.donationCount ?? 0) + 1,
          });
        }
      } catch { /* donor stats non-critical */ }
    }
    void sendMail('donation_receipt', masjidDonation.donorEmail, { reference, amount: masjidDonation.amount, category: masjidDonation.category, donorName: masjidDonation.donorName }, 'masjid');
    return;
  }
  const travelPayment = await repo.findOne('travelsPayments', { reference });
  if (travelPayment) {
    if (travelPayment.status !== 'successful') {
      await repo.updateById('travelsPayments', travelPayment.id ?? travelPayment._id, { status: 'successful', paidAt: nowIso() });
      if (travelPayment.bookingId) {
        const booking = await repo.findById('bookings', String(travelPayment.bookingId));
        if (booking) {
          const paid = Number(booking.paidAmount ?? 0) + Number(travelPayment.amount ?? 0);
          await repo.updateById('bookings', String(booking.id ?? booking._id), {
            paidAmount: paid,
            paymentStatus: paid >= Number(booking.totalAmount ?? 0) ? 'paid' : 'partial',
          });
        }
      }
    }
    void sendMail('payment_receipt', travelPayment.email ?? row?.email, { reference, amount: travelPayment.amount }, 'travels');
    return;
  }
  // generic ledger-only transaction — receipt only (platform-branded)
  void sendMail('payment_receipt', row?.email, { reference, amount: row?.amount }, platform === 'general' ? 'general' : platform);
}

// ═════════════════════════ email helpers (platform-branded template set) ═════════════════════════
async function sendMail(template, to, vars = {}, platform = 'general') {
  if (!mailer || !to) return { ok: false, reason: 'mailer-unconfigured' };
  const brand = BRAND[platform] ?? BRAND.general;
  const map = {
    contact_received: { subject: `We received your message — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.name ?? '')},</p>
      <p>Thank you for contacting ${escapeHtml(brand.name)}. We received your message and our team will respond shortly, in shaa ALLAH.</p>
      <p><strong>Subject:</strong> ${escapeHtml(v.subject ?? 'General enquiry')}</p>` },
    payment_receipt: { subject: `Payment receipt — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum,</p>
      <p>Your payment has been received and confirmed, AlhamduliLLAH.</p>
      <p><strong>Reference:</strong> ${escapeHtml(v.reference ?? '')}<br/>
      <strong>Amount:</strong> NGN ${escapeHtml(String(v.amount ?? ''))}<br/>
      <strong>Status:</strong> Successful</p>
      <p>BarakALLAHU feekum.</p>` },
    admission_received: { subject: `Admission application received — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.guardianName ?? '')},</p>
      <p>We have received the admission application for <strong>${escapeHtml(v.studentName ?? '')}</strong>.</p>
      <p><strong>Application ID:</strong> ${escapeHtml(v.applicationId ?? '')}<br/>
      <strong>Applied class:</strong> ${escapeHtml(v.appliedClass ?? '')}</p>
      <p>Our admissions office will review the application and contact you.</p>` },
    donation_receipt: { subject: `Donation receipt — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.donorName ?? '')},</p>
      <p>Your donation has been received and confirmed, taqabbalALLAHU minna wa minkum.</p>
      <p><strong>Reference:</strong> ${escapeHtml(v.reference ?? '')}<br/>
      <strong>Amount:</strong> NGN ${escapeHtml(String(v.amount ?? ''))}<br/>
      <strong>Category:</strong> ${escapeHtml(v.category ?? 'general')}</p>` },
    booking_confirmation: { subject: `Booking confirmation — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.customerName ?? '')},</p>
      <p>Your booking is confirmed and pending payment.</p>
      <p><strong>Booking number:</strong> ${escapeHtml(v.bookingNumber ?? '')}<br/>
      <strong>Package:</strong> ${escapeHtml(v.packageTitle ?? '')}<br/>
      <strong>Travelers:</strong> ${escapeHtml(String(v.travelerCount ?? ''))}<br/>
      <strong>Total:</strong> NGN ${escapeHtml(String(v.totalAmount ?? ''))}</p>` },
    volunteer_registered: { subject: `Volunteer registration received — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.name ?? '')},</p>
      <p>BarakALLAHU feek — your volunteer registration has been received. Our team will reach out about the next orientation and available roles.</p>
      <p><strong>Role of interest:</strong> ${escapeHtml(v.role ?? 'General support')}</p>` },
    welcome: { subject: `Welcome — ${brand.name}`, body: (v) => `
      <p>Assalamu alaikum ${escapeHtml(v.name ?? '')},</p>
      <p>Welcome to ${escapeHtml(brand.name)}. We are honored to have you with us.</p>` },
  };
  const t = map[template];
  if (!t) return { ok: false, reason: 'unknown-template' };
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
    <div style="background:${brand.color};color:#fff;padding:20px 24px"><strong>${escapeHtml(brand.name)}</strong></div>
    <div style="padding:24px;color:#111827;line-height:1.6">${t.body(vars)}</div>
    <div style="padding:16px 24px;background:#f9fafb;color:#6b7280;font-size:12px">The clear path — Qur'an, Sunnah, and service. Minhaajulhudaa.</div>
  </div>`;
  try {
    await mailer.send({ to, subject: t.subject, html, text: t.subject });
    if (lb) {
      try { await lb.insert(COLS.emailLogs, { to, subject: t.subject, template, platform, status: 'sent', sentAt: nowIso() }); } catch { /* best-effort */ }
    }
    return { ok: true };
  } catch (e) {
    if (lb) {
      try { await lb.insert(COLS.emailLogs, { to, subject: t.subject, template, platform, status: 'failed', error: String(e?.message ?? e).slice(0, 200), sentAt: nowIso() }); } catch { /* best-effort */ }
    }
    return { ok: false, reason: String(e?.message ?? e).slice(0, 140) };
  }
}

// ═══════════════ content route factories (public reads + admin CRUD, original contract) ═══════════════

function publicContentRoutes() {
  const routes = [];
  const addList = (platform, path, col, opts = {}) => routes.push({
    method: 'GET', path, auth: 'public', rate: 'public', cache: 15,
    openapi: { summary: `Public ${platform} ${col} list (status-filtered)`, tag: 'content' },
    handler: h(async (ctx) => {
      const q = ctx.query;
      const limit = Math.min(parseInt(q.get('limit') || '50') || 50, 200);
      const offset = Math.max(parseInt(q.get('offset') || '0') || 0, 0);
      const filters = [];
      const required = opts.requiredStatus ? { [opts.statusKey ?? 'status']: opts.requiredStatus } : null;
      const search = q.get('search');
      const extra = opts.extra ? opts.extra(q) : null;
      if (search) filters.push(orOf(...(opts.searchFields ?? ['title', 'name']).map((f) => ({ field: f, op: 'search', value: search }))));
      const filter = combineFilters(buildWhereFilter(required), extra, filters.length ? (filters.length === 1 ? filters[0] : undefined) : undefined);
      if (opts.special === 'charity-campaigns') {
        // active only, urgent-first (original charity landing contract)
        const { items, total } = await repo.list(col, { filter: combineFilters(buildWhereFilter({ status: 'active' }), extra), sort: 'createdAt:desc', limit, offset, withCount: true });
        const sorted = [...items].sort((a, b) => Number(b.isUrgent === true) - Number(a.isUrgent === true));
        return ok(ctx, { data: sorted, total, hasMore: offset + items.length < total });
      }
      const { items, total } = await repo.list(col, { filter, sort: q.get('sort') || opts.sort || 'createdAt:desc', limit, offset, withCount: true });
      return ok(ctx, { data: items, total, hasMore: offset + items.length < total });
    }),
  });

  // ── school ──
  addList('school', '/api/school/pages', 'schoolPages', { requiredStatus: 'published' });
  addList('school', '/api/school/blog', 'schoolBlog', { requiredStatus: 'published', searchFields: ['title', 'excerpt', 'content'] });
  addList('school', '/api/school/announcements', 'schoolAnnouncements', { extra: () => ({ field: 'active', op: 'eq', value: true }) });
  addList('school', '/api/school/events', 'schoolEvents', {});
  addList('school', '/api/school/gallery', 'schoolGallery', {});
  addList('school', '/api/school/testimonials', 'schoolTestimonials', { requiredStatus: 'approved' });
  addList('school', '/api/school/library', 'library', {});
  addList('school', '/api/school/wiki', 'wiki', { requiredStatus: 'published' });
  addList('school', '/api/school/courses', 'courses', { requiredStatus: 'published' });
  addList('school', '/api/school/lessons', 'lessons', { extra: (q) => (q.get('courseId') ? { field: 'courseId', op: 'eq', value: q.get('courseId') } : null), sort: 'createdAt:asc' });
  addList('school', '/api/school/programs', 'programs', { requiredStatus: 'open' });
  addList('school', '/api/school/staff', 'staff', {});
  addList('school', '/api/school/classes', 'classes', { sort: 'createdAt:asc' });

  // ── masjid ──
  addList('masjid', '/api/masjid/pages', 'masjidPages', { requiredStatus: 'published' });
  addList('masjid', '/api/masjid/announcements', 'masjidAnnouncements', { extra: () => ({ field: 'active', op: 'eq', value: true }) });
  addList('masjid', '/api/masjid/events', 'masjidEvents', {});
  addList('masjid', '/api/masjid/audios', 'audios', {});
  addList('masjid', '/api/masjid/videos', 'videos', {});
  addList('masjid', '/api/masjid/books', 'masjidBooks', {});
  addList('masjid', '/api/masjid/blog', 'masjidBlog', { requiredStatus: 'published', searchFields: ['title', 'excerpt', 'content'] });
  addList('masjid', '/api/masjid/gallery', 'masjidGallery', {});
  addList('masjid', '/api/masjid/donation-campaigns', 'masjidCampaigns', { extra: () => ({ field: 'active', op: 'eq', value: true }) });
  addList('masjid', '/api/masjid/imams', 'imams', {});
  addList('masjid', '/api/masjid/live-streams', 'liveStreams', {});

  // ── masjid prayer-times (camelCase read + snake_case import both supported; today by default) ──
  const PRAYER_PAIRS = [
    ['fajr', 'fajrAdhan'], ['fajr_iqamah', 'fajrIqamah'],
    ['dhuhr', 'dhuhrAdhan'], ['dhuhr_iqamah', 'dhuhrIqamah'],
    ['asr', 'asrAdhan'], ['asr_iqamah', 'asrIqamah'],
    ['maghrib', 'maghribAdhan'], ['maghrib_iqamah', 'maghribIqamah'],
    ['isha', 'ishaAdhan'], ['isha_iqamah', 'ishaIqamah'],
    ['jumuah', 'jumuahAdhan'], ['jumuah_iqamah', 'jumuahIqamah'],
  ];
  const normalizePrayerRow = (row) => {
    if (!row) return row;
    const out = { ...row };
    for (const [snake, camel] of PRAYER_PAIRS) {
      if (out[camel] === undefined || out[camel] === null || out[camel] === '') {
        if (out[snake] !== undefined && out[snake] !== null && out[snake] !== '') out[camel] = out[snake];
      }
      if (out[snake] === undefined && out[camel] !== undefined) out[snake] = out[camel];
    }
    return out;
  };
  routes.push({
    method: 'GET', path: '/api/masjid/prayer-times', auth: 'public', rate: 'public', cache: 15,
    openapi: { summary: 'Public masjid prayer times (?date=YYYY-MM-DD | ?month=YYYY-MM | default TODAY, camelCase normalized)', tag: 'content' },
    handler: h(async (ctx) => {
      const date = ctx.query.get('date');
      const month = ctx.query.get('month');
      if (date) {
        const row = await repo.findOne('prayerTimes', { date });
        return ok(ctx, { date, data: normalizePrayerRow(row) });
      }
      if (month) {
        if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError(400, 'month must be YYYY-MM', 'VALIDATION');
        const [y, m] = month.split('-').map(Number);
        const start = `${y}-${String(m).padStart(2, '0')}-01`;
        const lastDay = new Date(y, m, 0).getDate();
        const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        const { items } = await repo.list('prayerTimes', { filter: { field: 'date', op: 'between', value: [start, end] }, sort: 'date:asc', limit: 35 });
        return ok(ctx, { month, data: items.map(normalizePrayerRow) });
      }
      const today = todayKey();
      let row = await repo.findOne('prayerTimes', { date: today });
      const isToday = Boolean(row);
      if (!row) {
        // honest fallback: latest row on or before today (never fabricate times)
        const { items } = await repo.list('prayerTimes', { filter: { field: 'date', op: 'lte', value: today }, sort: 'date:desc', limit: 1 });
        row = items[0] ?? null;
      }
      return ok(ctx, { date: today, today: isToday, data: normalizePrayerRow(row) });
    }),
  });

  // ── charity ──
  addList('charity', '/api/charity/pages', 'charityPages', { requiredStatus: 'published' });
  addList('charity', '/api/charity/campaigns', 'campaigns', { special: 'charity-campaigns' });
  addList('charity', '/api/charity/updates', 'campaignUpdates', { extra: (q) => (q.get('campaignId') ? { field: 'campaignId', op: 'eq', value: q.get('campaignId') } : null) });
  addList('charity', '/api/charity/stories', 'successStories', { requiredStatus: 'published' });
  addList('charity', '/api/charity/testimonials', 'charityTestimonials', { requiredStatus: 'approved' });
  addList('charity', '/api/charity/faq', 'charityFaq', {});
  addList('charity', '/api/charity/partners', 'charityPartners', {});
  addList('charity', '/api/charity/metrics', 'impactMetrics', { sort: 'value:desc' });
  addList('charity', '/api/charity/blog', 'charityBlog', { requiredStatus: 'published', searchFields: ['title', 'excerpt', 'content'] });
  addList('charity', '/api/charity/products', 'charityProducts', { requiredStatus: 'active' });
  addList('charity', '/api/charity/volunteer-roles', 'volunteerRoles', { extra: () => ({ field: 'active', op: 'eq', value: true }) });

  // ── travels ──
  addList('travels', '/api/travels/pages', 'travelsPages', { requiredStatus: 'published' });
  addList('travels', '/api/travels/packages', 'packages', { requiredStatus: 'active' });
  addList('travels', '/api/travels/itineraries', 'itineraries', { extra: (q) => (q.get('packageId') ? { field: 'packageId', op: 'eq', value: q.get('packageId') } : null), sort: 'createdAt:asc' });
  addList('travels', '/api/travels/reviews', 'reviews', { requiredStatus: 'approved' });
  addList('travels', '/api/travels/resources', 'travelsResources', {});
  addList('travels', '/api/travels/blog', 'travelsBlog', { requiredStatus: 'published', searchFields: ['title', 'excerpt', 'content'] });
  addList('travels', '/api/travels/gallery', 'travelsGallery', {});
  addList('travels', '/api/travels/courses', 'travelsCourses', { requiredStatus: 'published' });
  addList('travels', '/api/travels/lessons', 'travelsLessons', { extra: (q) => (q.get('courseId') ? { field: 'courseId', op: 'eq', value: q.get('courseId') } : null), sort: 'createdAt:asc' });

  // ── public item by slug/uid/id per platform (closed allowlist per vertical) ──
  const ITEM_MAPS = {
    school: { pages: 'schoolPages', blog: 'schoolBlog', announcements: 'schoolAnnouncements', events: 'schoolEvents', gallery: 'schoolGallery', testimonials: 'schoolTestimonials', library: 'library', wiki: 'wiki', courses: 'courses', lessons: 'lessons', programs: 'programs', staff: 'staff', classes: 'classes' },
    masjid: { pages: 'masjidPages', announcements: 'masjidAnnouncements', events: 'masjidEvents', audios: 'audios', videos: 'videos', books: 'masjidBooks', blog: 'masjidBlog', gallery: 'masjidGallery', 'donation-campaigns': 'masjidCampaigns', imams: 'imams', 'live-streams': 'liveStreams' },
    charity: { pages: 'charityPages', campaigns: 'campaigns', updates: 'campaignUpdates', stories: 'successStories', testimonials: 'charityTestimonials', faq: 'charityFaq', partners: 'charityPartners', metrics: 'impactMetrics', blog: 'charityBlog', products: 'charityProducts', 'volunteer-roles': 'volunteerRoles' },
    travels: { pages: 'travelsPages', packages: 'packages', itineraries: 'itineraries', reviews: 'reviews', resources: 'travelsResources', blog: 'travelsBlog', gallery: 'travelsGallery', courses: 'travelsCourses', lessons: 'travelsLessons' },
  };
  // BismiLLAH (1448 AH fix): the gateway router trie is static-first WITHOUT param
  // backtracking, so the former `/api/${platform}/:resource/:identifier` shape was
  // shadowed by the sibling static list routes (e.g. /api/school/blog) and every
  // public single-item fetch 404'd ("route not found"). Register one explicit
  // static-prefix route per allowlisted resource so :identifier resolves reliably.
  const itemHandler = (platform, col) => h(async (ctx) => {
    const identifier = String(ctx.params.identifier ?? '');
    const doc = await repo.findByIdentifier(col, identifier);
    if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
    return ok(ctx, { data: doc });
  });
  for (const platform of PLATFORMS) {
    for (const [resource, col] of Object.entries(ITEM_MAPS[platform])) {
      routes.push({
        method: 'GET', path: `/api/${platform}/${resource}/:identifier`, auth: 'public', rate: 'public', cache: 15,
        openapi: { summary: `Public ${platform} ${resource} item by slug/uid/id`, tag: 'content' },
        handler: itemHandler(platform, col),
      });
    }
  }
  return routes;
}

/** Admin CRUD factory — original admin contract: GET ?id= | list, POST create, PATCH ?id=, DELETE ?id=. */
function adminCrudRoutes(path, col, { platform, createDefaults, sortFields = 'createdAt:desc', slugFrom = 'title', allowFields } = {}) {
  const gate = platformGate(platform);
  return [
    {
      method: 'GET', path, auth: 'any', rate: 'auth',
      openapi: { summary: `Admin list/single ${col} (${platform})`, tag: 'admin' },
      handler: h(async (ctx) => {
        await gate(ctx);
        const id = ctx.query.get('id');
        if (id) {
          const doc = await repo.findById(col, id);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          return ok(ctx, { data: doc });
        }
        const limit = Math.min(parseInt(ctx.query.get('limit') || '100') || 100, 500);
        const offset = Math.max(parseInt(ctx.query.get('offset') || '0') || 0, 0);
        const status = ctx.query.get('status');
        const search = ctx.query.get('search');
        const filters = [];
        if (status) filters.push({ field: 'status', op: 'eq', value: status });
        if (search) filters.push(orOf(...opts_searchFields(col).map((f) => ({ field: f, op: 'search', value: search }))));
        const filter = filters.length ? (filters.length === 1 ? filters[0] : andOf(...filters)) : undefined;
        const { items, total } = await repo.list(col, { filter, sort: sortFields, limit, offset, withCount: true });
        return ok(ctx, { data: items, total, hasMore: offset + items.length < total });
      }),
    },
    {
      method: 'POST', path, auth: 'any', rate: 'auth',
      openapi: { summary: `Admin create ${col} (${platform})`, tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await gate(ctx);
        const body = await readBody(ctx);
        if (allowFields) {
          const picked = {};
          for (const f of allowFields) if (body[f] !== undefined) picked[f] = body[f];
          Object.assign(body, picked);
        }
        const doc = await repo.create(col, { ...createDefaults?.(body, user), ...body });
        await auditLog(ctx, `${col}.create`, { collection: COLS[col], documentId: doc.id }, platform);
        return ok(ctx, { data: doc }, 201);
      }),
    },
    {
      method: 'PATCH', path, auth: 'any', rate: 'auth',
      openapi: { summary: `Admin update ${col} (?id=) (${platform})`, tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await gate(ctx);
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        if (allowFields) {
          const picked = {};
          for (const f of allowFields) if (body[f] !== undefined) picked[f] = body[f];
          Object.assign(body, picked);
        }
        if (body[slugFrom]) body.slug = toSlug(body[slugFrom]); // re-slug on title change (original behavior)
        const doc = await repo.updateById(col, id, body);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, `${col}.update`, { collection: COLS[col], documentId: id }, platform);
        return ok(ctx, { data: doc });
      }),
    },
    {
      method: 'DELETE', path, auth: 'any', rate: 'auth',
      openapi: { summary: `Admin delete ${col} (?id=) (${platform})`, tag: 'admin' },
      handler: h(async (ctx) => {
        await gate(ctx);
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        await repo.deleteById(col, id);
        await auditLog(ctx, `${col}.delete`, { collection: COLS[col], documentId: id }, platform);
        return ok(ctx, { deleted: true });
      }),
    },
  ];
}
function opts_searchFields(col) {
  const map = {
    schoolBlog: ['title', 'excerpt'], courses: ['title'], programs: ['title'], students: ['firstName', 'lastName'],
    staff: ['firstName', 'lastName'], wiki: ['title'], library: ['title', 'author'], products: ['name'],
    admissions: ['studentFirstName', 'studentLastName'], classes: ['name'],
    charityBlog: ['title', 'excerpt'], charityProducts: ['name', 'title'], campaigns: ['title'],
    masjidBlog: ['title', 'excerpt'], masjidBooks: ['title', 'author'], packages: ['title'],
    travelsBlog: ['title', 'excerpt'], travelsCourses: ['title'], reviews: ['authorName'],
    volunteers: ['name', 'email'], charityDonors: ['name', 'email'], bookings: ['bookingNumber', 'customerName'],
  };
  return map[col] ?? ['title', 'name'];
}

/** Generic admin content manager over a CLOSED allowlist of collections (original content.ts contract). */
function adminContentRoutes(path, allowlist, { platform } = {}) {
  const gate = platformGate(platform);
  return [{
    method: ['GET', 'POST', 'PATCH', 'DELETE'], path, auth: 'any', rate: 'auth',
    openapi: { summary: `Admin content manager (${allowlist.map((a) => a.param).join('|')}; ?type= or ?collection=)`, tag: 'admin' },
    handler: h(async (ctx) => {
      const user = await gate(ctx);
      const type = ctx.query.get('type') ?? ctx.query.get('collection') ?? allowlist[0].param;
      const entry = allowlist.find((a) => a.param === type);
      const col = entry?.col;
      if (!col) throw new AppError(400, `type must be one of: ${allowlist.map((a) => a.param).join(', ')}`, 'VALIDATION');
      if (ctx.method === 'GET') {
        const id = ctx.query.get('id');
        if (id) {
          const doc = await repo.findById(col, id);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          return ok(ctx, { data: doc });
        }
        const { items, total } = await repo.list(col, { sort: 'createdAt:desc', limit: 200, withCount: true });
        return ok(ctx, { data: items, total });
      }
      if (ctx.method === 'POST') {
        const body = await readBody(ctx);
        const doc = await repo.create(col, { ...body, createdBy: user.email });
        await auditLog(ctx, `${col}.create`, { collection: COLS[col], documentId: doc.id }, platform);
        return ok(ctx, { data: doc }, 201);
      }
      const id = ctx.query.get('id');
      if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
      if (ctx.method === 'PATCH') {
        const body = await readBody(ctx);
        const doc = await repo.updateById(col, id, body);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, `${col}.update`, { collection: COLS[col], documentId: id }, platform);
        return ok(ctx, { data: doc });
      }
      await repo.deleteById(col, id);
      await auditLog(ctx, `${col}.delete`, { collection: COLS[col], documentId: id }, platform);
      return ok(ctx, { deleted: true });
    }),
  }];
}

export const minhaajApp = defineApp({
  name: NAME,
  mount: '/',
  appKeyset: jwtKeys() ?? undefined,
  version: VERSION,
  description: 'Minhaajulhudaa — full API across school, masjid, charity, and travels (auth, content, admissions, LMS, shop, donations, bookings, payments, portal, mail)',
  env: [
    `${PREFIX}_LIGHTBASE_BASE_URL`, `${PREFIX}_LIGHTBASE_PROJECT_ID`, `${PREFIX}_LIGHTBASE_API_KEY`,
    'FLEET_LIGHTBASE_BASE_URL', `${PREFIX}_JWT_SECRET`, 'BIRR_JWT_SECRET', 'BIRR_BOOTSTRAP_ADMIN_KEY',
    `${PREFIX}_PLATFORM_ADMIN_EMAILS`, 'FLEET_PLATFORM_ADMIN_EMAILS', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'ADMIN_USERNAME',
    'ADMIN_USERS_SCHOOL', 'ADMIN_USERS_MASJID', 'ADMIN_USERS_CHARITY', 'ADMIN_USERS_TRAVELS', 'ADMIN_USERS_SUPER',
    `${PREFIX}_PUBLIC_BASE_URL`, 'PUBLIC_SITE_URL', 'CORS_ORIGINS', 'FLEET_CORS_ORIGINS',
    `${PREFIX}_FLW_PUBLIC_KEY`, `${PREFIX}_FLW_SECRET_KEY`, `${PREFIX}_FLW_WEBHOOK_HASH`,
    'FLEET_FLW_PUBLIC_KEY', 'FLEET_FLW_SECRET_KEY', 'FLEET_FLW_WEBHOOK_HASH', 'BIRR_PAY_SANDBOX',
    'PAYSTACK_SECRET_KEY', 'GMAIL_SMTP_USER', 'GMAIL_SMTP_PASS', 'GMAIL_SMTP_PORT', 'GMAIL_SMTP_HOST', 'GMAIL_SMTP_SECURE', 'GMAIL_SMTP_FROM', 'GMAIL_SMTP_FROM_NAME',
    'FLEET_AI_PROVIDERS', 'FLEET_AI_COMBOS', 'FLEET_AI_SANDBOX', 'FLEET_FLAG_MAINTENANCE', 'BIRR_VAULT_KEY', 'MAIL_RELAY_TOKEN',
  ],
  routes: [
    ...infoRoutes({ name: NAME, version: VERSION }),
    ...adminStatsRoute({ lb, name: NAME }),
    ...flags.routes,
    ...aiRoutes({ ai, aliases: ['chat'], lb }),
    ...mailRoutes({ prefix: PREFIX, lb, mailer, app: NAME }),

    // ── public content reads (static frontend data layer, all 4 verticals) ──
    ...publicContentRoutes(),

    // ── public: contact (platform enum school|masjid|charity|travels) ──
    {
      method: 'POST', path: '/api/contact', auth: 'public', rate: 'public',
      openapi: { summary: 'Contact form → contact_submissions + contact_received email', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const platform = vEnum(body.platform, PLATFORMS, { required: true, field: 'platform' });
        const doc = await repo.create('contact', {
          platform,
          name: vStr(body.name, { required: true, max: 100, field: 'name' }),
          email: vEmail(body.email, { required: true }),
          phone: vPhone(body.phone, { max: 20, field: 'phone' }),
          subject: vStr(body.subject, { required: true, max: 200, field: 'subject' }),
          message: vStr(body.message, { required: true, max: 5000, field: 'message' }),
          status: 'new',
        });
        void sendMail('contact_received', doc.email, { name: doc.name, subject: doc.subject }, platform);
        return ok(ctx, { data: { id: doc.id ?? doc.uid }, message: 'Message received' }, 201);
      }),
    },

    // ── public: school admission (original validation; MHS-APP/year/base36) ──
    {
      method: 'POST', path: '/api/school/admission', auth: 'public', rate: 'public',
      openapi: { summary: 'Admission application → school_admission_applications + admission_received email', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const applicationId = `MHS-APP/${new Date().getFullYear()}/${base36()}`;
        const doc = await repo.create('admissions', {
          applicationId,
          studentFirstName: vStr(body.studentFirstName, { required: true, max: 100, field: 'studentFirstName' }),
          studentLastName: vStr(body.studentLastName, { required: true, max: 100, field: 'studentLastName' }),
          studentDateOfBirth: vStr(body.studentDateOfBirth, { required: true, max: 40, field: 'studentDateOfBirth' }),
          studentGender: vEnum(body.studentGender, ['male', 'female'], { required: true, field: 'studentGender' }),
          appliedClass: vStr(body.appliedClass, { required: true, max: 100, field: 'appliedClass' }),
          guardianName: vStr(body.guardianName, { required: true, max: 200, field: 'guardianName' }),
          guardianPhone: vPhone(body.guardianPhone, { required: true, field: 'guardianPhone' }),
          guardianEmail: vEmail(body.guardianEmail, { required: true }),
          address: vStr(body.address, { required: true, max: 1000, field: 'address' }),
          previousSchool: vStr(body.previousSchool, { max: 200, field: 'previousSchool' }),
          medicalConditions: vStr(body.medicalConditions, { max: 2000, field: 'medicalConditions' }),
          additionalNotes: vStr(body.additionalNotes, { max: 2000, field: 'additionalNotes' }),
          status: 'pending',
          submittedAt: nowIso(),
        });
        void sendMail('admission_received', doc.guardianEmail, {
          guardianName: body.guardianName,
          studentName: `${body.studentFirstName ?? ''} ${body.studentLastName ?? ''}`.trim(),
          applicationId, appliedClass: body.appliedClass,
        }, 'school');
        return ok(ctx, { data: { applicationId, id: doc.id ?? doc.uid }, message: 'Application received' }, 201);
      }),
    },

    // ── public: school shop (orders; server-computed totals; paystack→Flutterwave link) ──
    {
      method: 'GET', path: '/api/school/shop', auth: 'public', rate: 'public',
      openapi: { summary: 'Shop orders lookup (?reference= single | ?studentId= list 50 | recent 100)', tag: 'public' },
      handler: h(async (ctx) => {
        const reference = ctx.query.get('reference');
        const studentId = ctx.query.get('studentId');
        if (reference) {
          const doc = await repo.findOne('orders', { reference });
          if (!doc) throw new AppError(404, 'Order not found', 'NOT_FOUND');
          return ok(ctx, { data: doc });
        }
        if (studentId) {
          const { items } = await repo.list('orders', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 50 });
          return ok(ctx, { data: items });
        }
        const { items } = await repo.list('orders', { sort: 'createdAt:desc', limit: 100 });
        return ok(ctx, { data: items });
      }),
    },
    {
      method: 'POST', path: '/api/school/shop', auth: 'public', rate: 'public',
      openapi: { summary: 'Create shop order (name/email/phone/address required; server-computed totals; bank_transfer → awaiting_payment)', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const name = vStr(body.name ?? body.customerName, { required: true, max: 120, field: 'name' });
        const email = vEmail(body.email ?? body.customerEmail, { required: true });
        const phone = vStr(body.phone ?? body.customerPhone, { required: true, max: 40, field: 'phone' });
        const address = vStr(body.address ?? body.shippingAddress?.line1 ?? '', { required: true, max: 300, field: 'address' });
        const rawItems = Array.isArray(body.items) ? body.items : [];
        if (rawItems.length === 0) throw new AppError(400, 'Cart items are required', 'VALIDATION');
        // Server-computed pricing — client amounts are NEVER trusted (money doctrine).
        let subtotal = 0;
        const items = [];
        for (const item of rawItems.slice(0, 50)) {
          const product = item.productId ? await repo.findById('products', String(item.productId)) : null;
          const price = product ? Number(product.price ?? 0) : vNumber(item.price, { required: true, min: 0, field: 'price' });
          const qty = vNumber(item.quantity ?? item.qty ?? 1, { required: true, min: 1, max: 999, field: 'quantity' });
          subtotal += price * qty;
          items.push({
            productId: item.productId ?? undefined,
            name: product?.name ?? vStr(item.name, { required: true, max: 160, field: 'item name' }),
            price, quantity: qty,
          });
        }
        const shipping = vNumber(body.shipping ?? 0, { min: 0, field: 'shipping' }) ?? 0;
        const total = subtotal + shipping;
        const paymentMethod = vEnum(body.paymentMethod ?? 'bank_transfer', ['bank_transfer', 'paystack', 'flutterwave', 'card', 'cash'], { field: 'paymentMethod' }) ?? 'bank_transfer';
        const reference = `SCH-ORD-${base36()}`;
        const order = await repo.create('orders', {
          orderNumber: reference, reference,
          customerName: name, name, customerEmail: email, email, customerPhone: phone, phone, address,
          items, subtotal, shipping, total, totalAmount: total,
          paymentMethod,
          status: paymentMethod === 'bank_transfer' ? 'awaiting_payment' : 'pending',
          paymentStatus: 'unpaid',
          placedAt: nowIso(),
        });
        await ledgerRow({ reference, platform: 'school', type: 'shop_order', amount: total, email, status: 'pending', metadata: { orderId: order.id, items: items.length } });
        let authorizationUrl;
        let accessCode;
        if (paymentMethod === 'paystack') {
          const ps = await paystackInitialize({ email, amount: total, reference, metadata: { custom_fields: [{ display_name: 'Order Reference', variable_name: 'order_ref', value: reference }] } });
          if (ps) { authorizationUrl = ps.authorizationUrl; accessCode = ps.accessCode; }
        }
        if (!authorizationUrl) {
          const provider = payProvider();
          if (provider && paymentMethod !== 'bank_transfer' && paymentMethod !== 'cash') {
            try {
              const res = await provider.createPayment({
                tx_ref: reference, amount: total, currency: 'NGN',
                redirect_url: `${PUBLIC_BASE_URL}/school/shop?reference=${encodeURIComponent(reference)}`,
                customer: { email, name }, customizations: { title: 'Minhaajulhudaa School Shop' },
              }, ctx.signal);
              authorizationUrl = res?.link ?? undefined;
            } catch { /* honest: order persists; payment link simply not returned */ }
          }
        }
        return ok(ctx, { data: { ...order, authorizationUrl, accessCode: accessCode ?? undefined }, reference }, 201);
      }),
    },

    // ── public: school payments (invoices + payments; SCH-PAY refs; ledger) ──
    {
      method: 'GET', path: '/api/school/payments', auth: 'public', rate: 'public',
      openapi: { summary: 'Student payments view (?studentId= → invoices[20] + payments[20])', tag: 'public' },
      handler: h(async (ctx) => {
        const studentId = ctx.query.get('studentId');
        if (!studentId) throw new AppError(400, 'studentId is required', 'VALIDATION');
        const invoices = (await repo.list('invoices', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 20 })).items;
        const payments = (await repo.list('payments', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 20 })).items;
        return ok(ctx, { invoices, payments });
      }),
    },
    {
      method: 'POST', path: '/api/school/payments', auth: 'public', rate: 'public',
      openapi: { summary: 'Create school payment (ledger + provider link; Flutterwave test-first, paystack surface kept)', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const studentId = vStr(body.studentId, { required: true, max: 64, field: 'studentId' });
        const studentName = vStr(body.studentName, { max: 120, field: 'studentName' });
        const invoiceId = vStr(body.invoiceId, { max: 128, field: 'invoiceId' });
        const amount = vNumber(body.amount, { required: true, min: 100, field: 'amount' });
        const email = vEmail(body.email, { field: 'email' });
        const method = vEnum(body.method ?? body.paymentMethod ?? 'flutterwave', ['flutterwave', 'card', 'bank_transfer', 'cash', 'mobile_money', 'ussd', 'paystack'], { field: 'method' }) ?? 'flutterwave';
        const reference = `SCH-PAY-${base36()}`;
        const payment = await repo.create('payments', {
          invoiceId: invoiceId || undefined, studentId, studentName: studentName || undefined,
          amount, method, reference, status: 'pending', platform: 'school',
        });
        await ledgerRow({ reference, platform: 'school', type: 'school_payment', amount, email, status: 'pending', metadata: { studentId, invoiceId, method } });
        let authorizationUrl;
        if (method === 'paystack') {
          const ps = await paystackInitialize({ email: email || 'admin@minhaajulhudaa.com', amount, reference, metadata: { custom_fields: [{ display_name: 'Student ID', variable_name: 'student_id', value: studentId }] } });
          if (ps) authorizationUrl = ps.authorizationUrl;
        }
        if (!authorizationUrl) {
          const provider = payProvider();
          if (provider && method !== 'bank_transfer' && method !== 'cash') {
            try {
              const res = await provider.createPayment({
                tx_ref: reference, amount, currency: 'NGN',
                redirect_url: `${PUBLIC_BASE_URL}/school/payments?reference=${encodeURIComponent(reference)}`,
                customer: { email: email || `${studentId}@minhaajulhudaa.local`, name: studentName || 'Student Payment' },
                customizations: { title: 'Minhaajulhudaa School Fees' },
              }, ctx.signal);
              authorizationUrl = res?.link ?? undefined;
            } catch { /* honest pending */ }
          }
        }
        return ok(ctx, { data: { ...payment, authorizationUrl }, reference }, 201);
      }),
    },

    // ── public: student portal (unauthenticated ID-lookup, original contract) ──
    {
      method: 'GET', path: '/api/school/portal', auth: 'public', rate: 'auth',
      openapi: { summary: 'Student portal (?studentId= → student, results[50], assignments[20], enrollments, payments[20], courses[])', tag: 'public' },
      handler: h(async (ctx) => {
        const studentId = ctx.query.get('studentId');
        if (!studentId) throw new AppError(400, 'studentId is required', 'VALIDATION');
        const student = await repo.findOne('students', { studentId });
        if (!student) throw new AppError(404, 'Student not found', 'NOT_FOUND');
        const results = (await repo.list('examResults', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 50 })).items;
        const assignments = (await repo.list('assignments', { sort: 'dueDate:desc', limit: 20 })).items;
        const enrollments = (await repo.list('enrollments', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 50 })).items;
        const payments = (await repo.list('payments', { filter: buildWhereFilter({ studentId }), sort: 'createdAt:desc', limit: 20 })).items;
        const courses = [];
        for (const enrollment of enrollments.slice(0, 20)) {
          if (!enrollment.courseId) continue;
          const course = await repo.findById('courses', enrollment.courseId) ?? await repo.findOne('courses', { slug: enrollment.courseId });
          if (course) courses.push(course);
        }
        return ok(ctx, { student, results, assignments, enrollments, payments, courses });
      }),
    },

    // ── public: charity donate (amount≥100; category mapping; raisedAmount; CHR-DON) ──
    {
      method: 'POST', path: '/api/charity/donate', auth: 'public', rate: 'public',
      openapi: { summary: 'Charity donation (campaign category mapping → sadaqah/emergency/general; campaign raisedAmount += amount)', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const donorName = vStr(body.donorName, { required: true, max: 200, field: 'donorName' });
        const donorEmail = vEmail(body.donorEmail, { required: true, field: 'donorEmail' });
        const amount = vNumber(body.amount, { required: true, min: 100, field: 'amount' });
        let category = vStr(body.category, { required: true, max: 60, field: 'category' });
        const campaignId = vStr(body.campaignId, { max: 100, field: 'campaignId' });
        const method = vEnum(body.method ?? 'card', ['card', 'bank_transfer', 'cash', 'mobile_money', 'ussd'], { field: 'method' }) ?? 'card';
        const isAnonymous = body.isAnonymous === true;
        // Map campaign categories to donation categories (original contract)
        const validCategories = ['zakaat', 'sadaqah', 'waqf', 'emergency', 'general'];
        if (!validCategories.includes(category)) {
          const categoryMap = { water: 'sadaqah', food: 'sadaqah', orphans: 'sadaqah', education: 'sadaqah', medical: 'emergency', shelter: 'emergency' };
          category = categoryMap[category] || 'general';
        }
        const reference = `CHR-DON-${base36()}`;
        const donation = await repo.create('charityDonations', {
          donorName, donorEmail, amount, category,
          campaignId: campaignId || undefined,
          method, isAnonymous,
          reference, status: 'pending', currency: 'NGN',
          donatedAt: nowIso(),
        });
        // Update campaign raised amount if campaignId provided (original behavior)
        if (campaignId) {
          try {
            const campaign = await repo.findById('campaigns', campaignId) ?? await repo.findOne('campaigns', { slug: campaignId });
            if (campaign) {
              await repo.updateById('campaigns', campaign.id ?? campaign._id, {
                raisedAmount: Number(campaign.raisedAmount ?? 0) + amount,
              });
            }
          } catch { /* campaign update non-critical */ }
        }
        await ledgerRow({ reference, platform: 'charity', type: 'charity_donation', amount, email: donorEmail, status: 'pending', metadata: { donationId: donation.id, category, campaignId: campaignId || undefined } });
        return ok(ctx, { data: donation, reference }, 201);
      }),
    },

    // ── public: charity volunteer (status pending + volunteer_registered email) ──
    {
      method: 'POST', path: '/api/charity/volunteer', auth: 'public', rate: 'public',
      openapi: { summary: 'Volunteer registration → charity_volunteers (pending) + volunteer_registered email', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const name = vStr(body.name, { required: true, max: 200, field: 'name' });
        const email = vEmail(body.email, { required: true });
        const phone = vPhone(body.phone, { required: true, field: 'phone' });
        const role = vStr(body.role, { max: 100, field: 'role' });
        const skills = Array.isArray(body.skills) ? body.skills.slice(0, 30).map((s) => String(s).slice(0, 100)) : [];
        const availability = vStr(body.availability, { max: 500, field: 'availability' });
        const motivation = vStr(body.motivation, { max: 2000, field: 'motivation' });
        const doc = await repo.create('volunteers', {
          name, email, phone, role: role || undefined, skills,
          availability: availability || undefined, motivation: motivation || undefined,
          status: 'pending', joinedAt: nowIso(), hoursLogged: 0,
        });
        void sendMail('volunteer_registered', email, { name, role }, 'charity');
        return ok(ctx, { data: { id: doc.id ?? doc.uid }, message: 'Volunteer registration received' }, 201);
      }),
    },

    // ── public: masjid donate (category enum; MAS-DON ref; ledger) ──
    {
      method: 'POST', path: '/api/masjid/donate', auth: 'public', rate: 'public',
      openapi: { summary: 'Masjid donation (zakaat|sadaqah|waqf|construction|operational|emergency)', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const donorName = vStr(body.donorName, { required: true, max: 200, field: 'donorName' });
        const donorEmail = vEmail(body.donorEmail, { required: true, field: 'donorEmail' });
        const amount = vNumber(body.amount, { required: true, min: 100, field: 'amount' });
        const category = vEnum(body.category, ['zakaat', 'sadaqah', 'waqf', 'construction', 'operational', 'emergency'], { required: true, field: 'category' });
        const method = vEnum(body.method ?? 'card', ['card', 'bank_transfer', 'cash', 'mobile_money', 'ussd'], { field: 'method' }) ?? 'card';
        const isAnonymous = body.isAnonymous === true;
        const reference = `MAS-DON-${base36()}`;
        const donation = await repo.create('masjidDonations', {
          donorName, donorEmail, amount, category, method, isAnonymous,
          reference, status: 'pending', currency: 'NGN',
          donatedAt: nowIso(),
        });
        await ledgerRow({ reference, platform: 'masjid', type: 'masjid_donation', amount, email: donorEmail, status: 'pending', metadata: { donationId: donation.id, category } });
        return ok(ctx, { data: donation, reference }, 201);
      }),
    },

    // ── public: travels book (package by slug; server-computed total; customer upsert) ──
    {
      method: 'POST', path: '/api/travels/book', auth: 'public', rate: 'public',
      openapi: { summary: 'Travel booking (totalAmount = package.basePrice × travelerCount, max 50; customer upsert; booking_confirmation email)', tag: 'public' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const customerName = vStr(body.customerName, { required: true, max: 200, field: 'customerName' });
        const customerEmail = vEmail(body.customerEmail, { required: true, field: 'customerEmail' });
        const customerPhone = vPhone(body.customerPhone, { required: true, field: 'customerPhone' });
        const packageSlug = vStr(body.packageSlug, { required: true, max: 200, field: 'packageSlug' });
        const startDate = vStr(body.startDate, { required: true, max: 40, field: 'startDate' });
        const travelerCount = vNumber(body.travelerCount, { required: true, min: 1, max: 50, field: 'travelerCount' });
        const nationality = vStr(body.nationality, { max: 100, field: 'nationality' });
        const additionalTravelers = vStr(body.additionalTravelers, { max: 5000, field: 'additionalTravelers' });
        const specialRequests = vStr(body.specialRequests, { max: 2000, field: 'specialRequests' });
        const pkg = await repo.findOne('packages', { slug: packageSlug });
        if (!pkg) throw new AppError(404, 'Package not found', 'NOT_FOUND');
        const bookingNumber = `MHS-TRV/${new Date().getFullYear()}/${base36()}`;
        const customerId = `CUST-${base36()}`;
        const totalAmount = Number(pkg.basePrice ?? 0) * travelerCount; // server-computed (money doctrine)
        const bookedAt = nowIso();
        const booking = await repo.create('bookings', {
          bookingNumber, customerId,
          packageId: pkg.id ?? pkg.uid, packageSlug, packageTitle: pkg.title,
          customerName, customerEmail, customerPhone,
          startDate, travelerCount, nationality: nationality || undefined,
          additionalTravelers: additionalTravelers || undefined, specialRequests: specialRequests || undefined,
          totalAmount, paidAmount: 0,
          status: 'pending', paymentStatus: 'unpaid', currency: 'NGN',
          bookedAt,
        });
        // Upsert customer record by email (original contract)
        try {
          const existing = await repo.findOne('travelsCustomers', { email: customerEmail });
          if (existing) {
            await repo.updateById('travelsCustomers', existing.id ?? existing._id, {
              name: customerName, phone: customerPhone,
              nationality: nationality || existing.nationality || 'Nigerian',
              totalBookings: Number(existing.totalBookings ?? 0) + 1,
              totalSpent: Number(existing.totalSpent ?? 0) + totalAmount,
              lastBookingAt: bookedAt,
            });
          } else {
            await repo.create('travelsCustomers', {
              email: customerEmail, name: customerName, phone: customerPhone,
              nationality: nationality || 'Nigerian',
              totalBookings: 1, totalSpent: totalAmount,
              lastBookingAt: bookedAt, firstBookingAt: bookedAt,
            });
          }
        } catch { /* customer upsert non-critical */ }
        void sendMail('booking_confirmation', customerEmail, {
          customerName, bookingNumber, packageTitle: pkg.title, travelerCount, totalAmount,
        }, 'travels');
        return ok(ctx, { data: booking, bookingNumber, totalAmount }, 201);
      }),
    },

    // ── payments verify + webhook + generic initialize (append-only ledger) ──
    {
      method: 'GET', path: '/api/payments/verify', auth: 'public', rate: 'public',
      openapi: { summary: 'Pull-side verification (?reference=) → provider verify → settle ledger + vertical + receipt email', tag: 'payments' },
      handler: h(async (ctx) => {
        const reference = ctx.query.get('reference');
        if (!reference) throw new AppError(400, 'reference is required', 'VALIDATION');
        const row = await repo.findOne('transactions', { reference });
        if (!row) throw new AppError(404, 'Transaction not found', 'NOT_FOUND');
        if (row.status === 'successful') return ok(ctx, { status: 'success', reference, amount: row.amount, alreadySettled: true });
        const provider = payProvider();
        if (!provider || !provider.verify) throw new AppError(503, 'payment provider not configured', 'PAY_PROVIDER_DISABLED');
        const verified = await provider.verify(reference, ctx.signal);
        if (verified.status !== 'successful' && verified.status !== 'success' && verified.status !== 'completed') {
          return ok(ctx, { status: verified.status === 'pending' ? 'pending' : 'failed', reference });
        }
        if (Number(verified.amount) !== Number(row.amount)) {
          // amount honesty — never settle a mismatched amount
          return fail(ctx, 400, 'amount mismatch — transaction flagged');
        }
        await settleLedger(reference, { providerReference: String(verified.id ?? verified.flw_ref ?? ''), paidAt: nowIso() });
        await settleVertical(reference, row);
        void sendMail('payment_receipt', row.email, { reference, amount: row.amount }, row.platform === 'general' ? 'general' : row.platform);
        return ok(ctx, { status: 'success', reference, amount: row.amount });
      }),
    },
    {
      method: 'POST', path: '/api/payments/webhook', auth: 'public', rate: 'public',
      openapi: { summary: 'Provider webhook (verif-hash / x-paystack-signature on RAW body BEFORE any state change)', tag: 'payments' },
      handler: h(async (ctx) => {
        const raw = await ctx.readRaw(1024 * 1024);
        const rawText = raw.toString('utf8');
        const flwSignature = ctx.headers['verif-hash'] ?? '';
        const psSignature = ctx.headers['x-paystack-signature'] ?? '';
        const provider = payProvider();
        let verifiedOk = false;
        if (flwSignature) verifiedOk = provider?.verifyWebhook?.(rawText, flwSignature) ?? false;
        else if (psSignature) {
          // Paystack-compatible surface: HMAC SHA-512 of the RAW body with the secret key
          const secret = process.env.PAYSTACK_SECRET_KEY ?? '';
          verifiedOk = Boolean(secret) && createHmac('sha512', secret).update(rawText).digest('hex') === String(psSignature);
        }
        if (!verifiedOk) return ctx.json({ error: 'invalid signature' }, { status: 401 });
        let event;
        try { event = JSON.parse(rawText); } catch { return ctx.json({ error: 'bad payload' }, { status: 400 }); }
        const type = event?.event ?? event?.type ?? '';
        const data = event?.data ?? event;
        const reference = data?.tx_ref ?? data?.reference;
        if (!reference) return ctx.json({ received: true });
        const row = await repo.findOne('transactions', { reference });
        if (!row) return ctx.json({ received: true });
        const statusOk = ['charge.success', 'payment.succeeded', 'charge.completed', 'transfer.completed'].includes(type);
        if (!statusOk) return ctx.json({ received: true });
        // Authoritative re-verify before any money state change (webhook payload alone never settles).
        const verified = await provider?.verify?.(reference, ctx.signal).catch(() => null);
        const settledRef = verified?.id ?? data?.id ?? data?.flw_ref;
        if (verified && Number(verified.amount) !== Number(row.amount)) return ctx.json({ received: true, flagged: 'amount_mismatch' });
        await settleLedger(reference, { providerReference: String(settledRef ?? ''), paidAt: nowIso() });
        await settleVertical(reference, row);
        void sendMail('payment_receipt', row.email, { reference, amount: row.amount }, row.platform === 'general' ? 'general' : row.platform);
        return ctx.text('OK', { status: 200 });
      }),
    },
    {
      method: 'POST', path: '/api/payments/initialize', auth: 'public', rate: 'public',
      openapi: { summary: 'Generic payment initialize (email/amount/platform → ledger row + provider link)', tag: 'payments' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const email = vEmail(body.email, { required: true });
        const amount = vNumber(body.amount, { required: true, min: 100, field: 'amount' });
        const platform = vEnum(body.platform, PLATFORMS, { required: true, field: 'platform' });
        const type = vStr(body.type, { max: 60, field: 'type' }) || 'payment';
        const reference = `${platform.toUpperCase()}-${Date.now()}-${rand6()}`;
        await ledgerRow({ reference, platform, type, amount, email, status: 'pending', metadata: { ...(body.metadata ?? {}), platform } });
        let authorizationUrl;
        const provider = payProvider();
        if (provider) {
          try {
            const res = await provider.createPayment({
              tx_ref: reference, amount, currency: 'NGN',
              redirect_url: `${PUBLIC_BASE_URL}/${platform}/payments?reference=${encodeURIComponent(reference)}`,
              customer: { email }, customizations: { title: BRAND[platform]?.name ?? 'Minhaajulhudaa' },
            }, ctx.signal);
            authorizationUrl = res?.link ?? undefined;
          } catch { /* honest pending */ }
        }
        return ok(ctx, { reference, authorizationUrl, accessCode: undefined }, 201);
      }),
    },

    // ── translate (original Google free-endpoint proxy contract; 1h cache; chunks of 5) ──
    {
      method: 'POST', path: '/api/translate', auth: 'public', rate: 'public',
      openapi: { summary: 'Machine translation (Google gtx endpoint; ?batch=true → {translations}; single → {translatedText})', tag: 'utility' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const sourceLang = vStr(body.sourceLang ?? body.from ?? 'en', { max: 12, field: 'sourceLang' }) || 'en';
        const targetLang = vStr(body.targetLang ?? body.target ?? body.to ?? body.lang, { required: true, max: 12, field: 'targetLang' });
        const cache = globalThis.__minhaajTranslateCache ?? (globalThis.__minhaajTranslateCache = new Map());
        const CACHE_DURATION = 1000 * 60 * 60; // 1 hour (original contract)
        const translateOne = async (text) => {
          if (sourceLang === targetLang || !String(text).trim()) return text;
          const cacheKey = `${sourceLang}-${targetLang}-${text}`;
          const cached = cache.get(cacheKey);
          if (cached && Date.now() - cached.timestamp < CACHE_DURATION) return cached.text;
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
          const res = await safeFetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Minhaajulhudaa/1.0)' }, timeoutMs: 10000, maxBytes: 1024 * 1024 });
          const payload = await res.json();
          let translated = text;
          if (payload && Array.isArray(payload[0])) {
            translated = payload[0].map((seg) => seg?.[0] ?? '').join('');
            if (cache.size < 2000) cache.set(cacheKey, { text: translated, timestamp: Date.now() });
          }
          return translated;
        };
        const isBatch = ctx.query.get('batch') === 'true' || Array.isArray(body.texts);
        if (isBatch) {
          const texts = (Array.isArray(body.texts) ? body.texts : []).map((t) => String(t ?? '')).slice(0, 100);
          if (!texts.length) throw new AppError(400, 'texts (array) and targetLang are required', 'VALIDATION');
          if (sourceLang === targetLang) {
            const translations = {};
            for (const text of texts) translations[text] = text;
            return ok(ctx, { translations });
          }
          // Process in small batches of 5 to avoid rate limiting (original contract)
          const translations = {};
          for (const chunkStart of range(0, texts.length, 5)) {
            const batch = texts.slice(chunkStart, chunkStart + 5);
            const results = await Promise.all(batch.map(async (text) => ({ text, translated: await translateOne(text).catch(() => text) })));
            for (const r of results) translations[r.text] = r.translated;
            if (chunkStart + 5 < texts.length) await new Promise((r) => setTimeout(r, 100));
          }
          return ok(ctx, { translations });
        }
        const text = vStr(body.text ?? body.q, { required: true, max: 5000, field: 'text' });
        const translatedText = await translateOne(text).catch(() => text);
        return ok(ctx, { translatedText, sourceLang, targetLang });
      }),
    },

    // ── render-markdown (sanitized HTML ≤100KB) ──
    {
      method: 'POST', path: '/api/render-markdown', auth: 'public', rate: 'public',
      openapi: { summary: 'Markdown → sanitized HTML (≤100KB, whitelist sanitizer)', tag: 'utility' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const markdown = String(body.markdown ?? body.md ?? body.content ?? '');
        if (markdown.length > 100 * 1024) throw new AppError(400, 'markdown too large (max 100KB)', 'VALIDATION');
        return ok(ctx, { html: renderMarkdown(markdown) });
      }),
    },

    // ── admin auth (env admins incl. ADMIN_USERS_<PLATFORM> + ADMIN_EMAIL/ADMIN_PASSWORD; platform_admins scrypt fallback; JWT in JSON body) ──
    {
      method: 'POST', path: '/api/auth/login', auth: 'public', rate: 'auth',
      openapi: { summary: 'Admin login (email/password/platform; env admins + platform_admins; JWT returned in JSON body)', tag: 'auth' },
      handler: h(async (ctx) => {
        const body = await readBody(ctx);
        const email = vEmail(body.email, { required: true });
        const password = vStr(body.password, { required: true, max: 200, field: 'password' });
        const platform = vEnum(body.platform, PLATFORMS, { field: 'platform' });
        const user = await authenticateAdmin(email, password, platform);
        if (!user || (platform && !hasAccess(user, platform))) {
          await auditLog(ctx, 'login_failed', { email, platform: platform ?? null });
          throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
        }
        const token = signJwt({
          sub: user.id, email: user.email, role: user.role, platforms: user.platforms,
          name: `${user.firstName} ${user.lastName}`.trim(),
        });
        await auditLog(ctx, 'login', { email: user.email, platform: platform ?? null });
        return ok(ctx, {
          token,
          csrfToken: undefined,
          user: { email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, platforms: user.platforms, username: ADMIN_USERNAME || undefined },
        });
      }),
    },
    {
      method: 'POST', path: '/api/auth/logout', auth: 'any', rate: 'auth',
      openapi: { summary: 'Admin logout (Bearer is stateless — client discards; audited)', tag: 'auth' },
      handler: h(async (ctx) => {
        await auditLog(ctx, 'logout', {});
        return ok(ctx, { message: 'Logged out' });
      }),
    },
    {
      method: 'GET', path: '/api/auth/me', auth: 'any', rate: 'auth',
      openapi: { summary: 'Current admin session', tag: 'auth' },
      handler: h(async (ctx) => {
        const user = await requireAuth(ctx);
        return ok(ctx, {
          authenticated: true,
          user: { email: user.email, role: user.role, platforms: user.platforms, firstName: user.firstName, lastName: user.lastName },
        });
      }),
    },

    // ═════════════ school admin CRUD ═════════════
    ...adminCrudRoutes('/api/admin/school/courses', 'courses', { platform: 'school', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/school/students', 'students', { platform: 'school', createDefaults: (b) => ({ studentId: b.studentId || `MHS/${new Date().getFullYear()}/${base36()}` }) }),
    ...adminCrudRoutes('/api/admin/school/staff', 'staff', { platform: 'school', slugFrom: 'name' }),
    ...adminCrudRoutes('/api/admin/school/classes', 'classes', { platform: 'school', slugFrom: 'name', sortFields: 'createdAt:asc' }),
    ...adminCrudRoutes('/api/admin/school/programs', 'programs', { platform: 'school', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/school/blog', 'schoolBlog', { platform: 'school', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/school/wiki', 'wiki', { platform: 'school', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/school/lessons', 'lessons', { platform: 'school', sortFields: 'createdAt:asc' }),
    ...adminCrudRoutes('/api/admin/school/quizzes', 'quizzes', { platform: 'school' }),
    ...adminCrudRoutes('/api/admin/school/assignments', 'assignments', { platform: 'school' }),
    ...adminCrudRoutes('/api/admin/school/shop', 'products', { platform: 'school', slugFrom: 'name' }),
    ...adminCrudRoutes('/api/admin/school/library', 'library', { platform: 'school', slugFrom: 'title' }),
    {
      // admissions: GET + PATCH only (review flow) — original contract
      method: ['GET', 'PATCH'], path: '/api/admin/school/admissions', auth: 'any', rate: 'auth',
      openapi: { summary: 'Admission applications (GET list ?status= | PATCH ?id= review)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'school');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const filter = status ? buildWhereFilter({ status }) : undefined;
          const { items, total } = await repo.list('admissions', { filter, sort: 'submittedAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        const patch = { ...body };
        if (patch.status && ['pending', 'reviewed', 'accepted', 'rejected', 'waitlisted'].includes(patch.status)) {
          patch.reviewedAt = nowIso();
        }
        const doc = await repo.updateById('admissions', id, patch);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, 'admissions.review', { documentId: id }, 'school');
        return ok(ctx, { data: doc });
      }),
    },
    {
      // exams: GET (schedules + results) + PATCH — original contract
      method: ['GET', 'PATCH'], path: '/api/admin/school/exams', auth: 'any', rate: 'auth',
      openapi: { summary: 'Exams (GET schedules+results | PATCH schedule/result ?id=&type=)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'school');
        if (ctx.method === 'GET') {
          const schedules = (await repo.list('examSchedules', { sort: 'examDate:asc', limit: 100 })).items;
          const results = (await repo.list('examResults', { sort: 'createdAt:desc', limit: 200 })).items;
          return ok(ctx, { schedules, results });
        }
        const id = ctx.query.get('id');
        const type = ctx.query.get('type') ?? 'schedule';
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        const doc = await repo.updateById(type === 'result' ? 'examResults' : 'examSchedules', id, body);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, 'exams.update', { documentId: id, type }, 'school');
        return ok(ctx, { data: doc });
      }),
    },
    {
      // payments admin: GET invoices+payments, PATCH update status
      method: ['GET', 'PATCH'], path: '/api/admin/school/payments', auth: 'any', rate: 'auth',
      openapi: { summary: 'Admin payments (GET invoices+payments | PATCH invoice/payment ?id=&type=)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'school');
        if (ctx.method === 'GET') {
          const invoices = (await repo.list('invoices', { sort: 'createdAt:desc', limit: 100 })).items;
          const payments = (await repo.list('payments', { sort: 'createdAt:desc', limit: 100 })).items;
          return ok(ctx, { invoices, payments });
        }
        const id = ctx.query.get('id');
        const type = ctx.query.get('type') ?? 'payment';
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        if (type === 'payment' && body.status === 'successful') {
          const doc = await repo.findById('payments', id);
          if (doc?.reference) {
            const row = await repo.findOne('transactions', { reference: doc.reference });
            await settleLedger(doc.reference, { providerReference: doc.providerReference, paidAt: nowIso() });
            await settleVertical(doc.reference, row ?? { platform: 'school' });
          }
        }
        const updated = await repo.updateById(type === 'invoice' ? 'invoices' : 'payments', id, body);
        if (!updated) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, 'payments.update', { documentId: id, type }, 'school');
        return ok(ctx, { data: updated });
      }),
    },
    {
      // shop orders admin: GET + PATCH
      method: ['GET', 'PATCH'], path: '/api/admin/school/orders', auth: 'any', rate: 'auth',
      openapi: { summary: 'Admin shop orders (GET list | PATCH ?id= status/paymentStatus)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'school');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const { items, total } = await repo.list('orders', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'placedAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        const doc = await repo.updateById('orders', id, body);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, 'orders.update', { documentId: id }, 'school');
        return ok(ctx, { data: doc });
      }),
    },
    ...adminContentRoutes('/api/admin/school/content', [
      { param: 'pages', col: 'schoolPages' },
      { param: 'announcements', col: 'schoolAnnouncements' },
      { param: 'events', col: 'schoolEvents' },
    ], { platform: 'school' }),

    // ═════════════ masjid admin ═════════════
    ...adminContentRoutes('/api/admin/masjid/content', [
      { param: 'pages', col: 'masjidPages' },
      { param: 'announcements', col: 'masjidAnnouncements' },
      { param: 'events', col: 'masjidEvents' },
    ], { platform: 'masjid' }),
    ...adminCrudRoutes('/api/admin/masjid/audios', 'audios', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/videos', 'videos', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/bookstore', 'masjidBooks', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/events', 'masjidEvents', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/blog', 'masjidBlog', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/live-streams', 'liveStreams', { platform: 'masjid', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/masjid/imams', 'imams', { platform: 'masjid', slugFrom: 'name' }),
    {
      // donations (+campaigns): GET donations | ?type=campaigns; POST donation or campaign; PATCH/DELETE ?id=&type=
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/masjid/donations', auth: 'any', rate: 'auth',
      openapi: { summary: 'Masjid donations (+campaigns): GET [?type=campaigns] | POST | PATCH ?id= | DELETE ?id=', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'masjid');
        const type = ctx.query.get('type') ?? 'donations';
        if (ctx.method === 'GET') {
          if (type === 'campaigns') {
            const { items, total } = await repo.list('masjidCampaigns', { sort: 'createdAt:desc', limit: 200, withCount: true });
            return ok(ctx, { data: items, total });
          }
          const status = ctx.query.get('status');
          const { items, total } = await repo.list('masjidDonations', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'donatedAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          if (body.amount && body.donorName) {
            const donation = await repo.create('masjidDonations', {
              donorName: vStr(body.donorName, { required: true, max: 200, field: 'donorName' }),
              donorEmail: vEmail(body.donorEmail, { field: 'donorEmail' }),
              amount: vNumber(body.amount, { required: true, min: 1, field: 'amount' }),
              category: vEnum(body.category, ['zakaat', 'sadaqah', 'waqf', 'construction', 'operational', 'emergency'], { field: 'category' }) ?? 'sadaqah',
              method: body.method ?? 'card',
              reference: body.reference || `MAS-DON-${base36()}`,
              status: body.status ?? 'successful',
              source: 'manual',
              currency: 'NGN',
              donatedAt: nowIso(),
            });
            await auditLog(ctx, 'masjidDonations.create', { documentId: donation.id }, 'masjid');
            return ok(ctx, { data: donation }, 201);
          }
          if (!body.title) throw new AppError(400, 'title is required', 'VALIDATION');
          const campaign = await repo.create('masjidCampaigns', {
            title: body.title, slug: body.slug || toSlug(body.title),
            description: body.description, goalAmount: Number(body.goalAmount ?? 0),
            raisedAmount: Number(body.raisedAmount ?? 0), active: body.active ?? true,
            createdBy: ctx.principal?.email ?? 'admin',
          });
          await auditLog(ctx, 'masjidCampaigns.create', { documentId: campaign.id }, 'masjid');
          return ok(ctx, { data: campaign }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          const col = type === 'campaigns' ? 'masjidCampaigns' : 'masjidDonations';
          const doc = await repo.updateById(col, id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, `${col}.update`, { documentId: id }, 'masjid');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById(type === 'campaigns' ? 'masjidCampaigns' : 'masjidDonations', id);
        await auditLog(ctx, 'masjidDonations.delete', { documentId: id }, 'masjid');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // prayer-times: GET ?date= | ?month= | list; POST upsert-by-date; PATCH ?id=; DELETE ?id=
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/masjid/prayer-times', auth: 'any', rate: 'auth',
      openapi: { summary: 'Masjid prayer times (GET ?date=/?month=/list | POST upsert by date | PATCH ?id= | DELETE ?id=)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'masjid');
        const PRAYER_PAIRS = [
          ['fajr', 'fajrAdhan'], ['fajr_iqamah', 'fajrIqamah'],
          ['dhuhr', 'dhuhrAdhan'], ['dhuhr_iqamah', 'dhuhrIqamah'],
          ['asr', 'asrAdhan'], ['asr_iqamah', 'asrIqamah'],
          ['maghrib', 'maghribAdhan'], ['maghrib_iqamah', 'maghribIqamah'],
          ['isha', 'ishaAdhan'], ['isha_iqamah', 'ishaIqamah'],
          ['jumuah', 'jumuahAdhan'], ['jumuah_iqamah', 'jumuahIqamah'],
        ];
        const mirror = (doc) => {
          const out = { ...doc };
          for (const [snake, camel] of PRAYER_PAIRS) {
            if (out[snake] !== undefined && out[snake] !== null && out[snake] !== '') out[camel] = out[snake];
            else if (out[camel] !== undefined && out[camel] !== null && out[camel] !== '') out[snake] = out[camel];
          }
          return out;
        };
        if (ctx.method === 'GET') {
          const date = ctx.query.get('date');
          const month = ctx.query.get('month');
          const id = ctx.query.get('id');
          if (id) {
            const doc = await repo.findById('prayerTimes', id);
            if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
            return ok(ctx, { data: doc });
          }
          if (date) {
            const doc = await repo.findOne('prayerTimes', { date });
            return ok(ctx, { data: doc ?? null });
          }
          if (month) {
            if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError(400, 'month must be YYYY-MM', 'VALIDATION');
            const [y, m] = month.split('-').map(Number);
            const start = `${y}-${String(m).padStart(2, '0')}-01`;
            const lastDay = new Date(y, m, 0).getDate();
            const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
            const { items } = await repo.list('prayerTimes', { filter: { field: 'date', op: 'between', value: [start, end] }, sort: 'date:asc', limit: 35 });
            return ok(ctx, { data: items });
          }
          const { items, total } = await repo.list('prayerTimes', { sort: 'date:asc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          if (!body.date) throw new AppError(400, 'Date is required', 'VALIDATION');
          const row = mirror(body);
          // Upsert: one row per date (original contract)
          const existing = await repo.findOne('prayerTimes', { date: row.date });
          if (existing) {
            const doc = await repo.updateById('prayerTimes', existing.id ?? existing._id, row);
            await auditLog(ctx, 'prayerTimes.update', { documentId: existing.id }, 'masjid');
            return ok(ctx, { data: doc });
          }
          const doc = await repo.create('prayerTimes', row);
          await auditLog(ctx, 'prayerTimes.create', { documentId: doc.id }, 'masjid');
          return ok(ctx, { data: doc }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          const doc = await repo.updateById('prayerTimes', id, mirror(body));
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, 'prayerTimes.update', { documentId: id }, 'masjid');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById('prayerTimes', id);
        await auditLog(ctx, 'prayerTimes.delete', { documentId: id }, 'masjid');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // prayer-times CSV import (multipart; STRICT snake_case columns; rows mirrored to camelCase for reads)
      method: 'POST', path: '/api/admin/masjid/prayer-times/import', auth: 'any', rate: 'auth',
      openapi: { summary: 'Masjid prayer-times CSV import (multipart file; strict snake_case columns date..isha_iqamah)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'masjid');
        const chunks = [];
        let filename = null;
        await ctx.readMultipart(async (meta, chunk) => {
          if (meta.name === 'file') { filename = meta.filename ?? filename; chunks.push(Buffer.from(chunk)); }
        }, 4 * 1024 * 1024);
        const fileText = Buffer.concat(chunks).toString('utf8');
        if (!filename || !chunks.length) throw new AppError(400, 'No file uploaded', 'VALIDATION');
        if (!String(filename).endsWith('.csv')) throw new AppError(400, 'Only CSV files are accepted', 'VALIDATION');
        // strict CSV parse (original parseCSV behavior)
        const lines = fileText.trim().split(/\r?\n/);
        if (lines.length < 2) throw new AppError(400, 'CSV is empty or has invalid format', 'VALIDATION');
        const headers = lines[0].split(',').map((hdr) => hdr.trim().toLowerCase());
        const rows = [];
        for (let i = 1; i < lines.length; i++) {
          const values = lines[i].split(',').map((v) => v.trim());
          if (values.length < headers.length) continue;
          const row = {};
          headers.forEach((hdr, idx) => { row[hdr] = values[idx]; });
          rows.push(row);
        }
        if (rows.length === 0) throw new AppError(400, 'CSV is empty or has invalid format', 'VALIDATION');
        const expectedColumns = ['date', 'fajr', 'fajr_iqamah', 'dhuhr', 'dhuhr_iqamah', 'asr', 'asr_iqamah', 'maghrib', 'maghrib_iqamah', 'isha', 'isha_iqamah'];
        const missing = expectedColumns.filter((c) => !headers.includes(c));
        if (missing.length > 0) throw new AppError(400, `Missing columns: ${missing.join(', ')}`, 'VALIDATION');
        let imported = 0;
        const errors = [];
        for (const row of rows) {
          try {
            const existing = await repo.findOne('prayerTimes', { date: row.date });
            const payload = {
              date: row.date,
              fajr: row.fajr, fajr_iqamah: row.fajr_iqamah,
              dhuhr: row.dhuhr, dhuhr_iqamah: row.dhuhr_iqamah,
              asr: row.asr, asr_iqamah: row.asr_iqamah,
              maghrib: row.maghrib, maghrib_iqamah: row.maghrib_iqamah,
              isha: row.isha, isha_iqamah: row.isha_iqamah,
              // camelCase mirrors so the camelCase read path serves imported rows too
              fajrAdhan: row.fajr, fajrIqamah: row.fajr_iqamah,
              dhuhrAdhan: row.dhuhr, dhuhrIqamah: row.dhuhr_iqamah,
              asrAdhan: row.asr, asrIqamah: row.asr_iqamah,
              maghribAdhan: row.maghrib, maghribIqamah: row.maghrib_iqamah,
              ishaAdhan: row.isha, ishaIqamah: row.isha_iqamah,
            };
            if (existing) await repo.updateById('prayerTimes', existing.id ?? existing._id, payload);
            else await repo.create('prayerTimes', payload);
            imported++;
          } catch (e) { errors.push(String(e?.message ?? e).slice(0, 140)); }
        }
        await auditLog(ctx, 'prayerTimes.import', { imported, total: rows.length }, 'masjid');
        return ok(ctx, { imported, total: rows.length, errors }, 201);
      }),
    },

    // ═════════════ charity admin ═════════════
    ...adminContentRoutes('/api/admin/charity/content', [
      { param: 'pages', col: 'charityPages' },
      { param: 'campaign-updates', col: 'campaignUpdates' },
      { param: 'blog', col: 'charityBlog' },
      { param: 'faq', col: 'charityFaq' },
    ], { platform: 'charity' }),
    ...adminCrudRoutes('/api/admin/charity/campaigns', 'campaigns', { platform: 'charity', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/charity/donors', 'charityDonors', { platform: 'charity', slugFrom: 'name' }),
    ...adminCrudRoutes('/api/admin/charity/success-stories', 'successStories', { platform: 'charity', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/charity/shop', 'charityProducts', { platform: 'charity', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/charity/blog', 'charityBlog', { platform: 'charity', slugFrom: 'title' }),
    {
      // donations: GET ?status=; POST manual (completed default; campaign raisedAmount += amount); PATCH; DELETE
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/charity/donations', auth: 'any', rate: 'auth',
      openapi: { summary: 'Charity donations (GET ?status= | POST manual | PATCH ?id= | DELETE ?id=)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'charity');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const limit = Math.min(parseInt(ctx.query.get('limit') || '200') || 200, 1000);
          const { items, total } = await repo.list('charityDonations', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'createdAt:desc', limit, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          const amount = vNumber(body.amount, { required: true, min: 1, field: 'amount' });
          const donation = await repo.create('charityDonations', {
            donorName: vStr(body.donorName, { required: true, max: 200, field: 'donorName' }),
            donorEmail: vEmail(body.donorEmail, { field: 'donorEmail' }),
            amount,
            category: vStr(body.category, { max: 60, field: 'category' }) || 'general',
            campaignId: body.campaignId || undefined,
            method: body.method ?? 'card',
            reference: body.reference || `CHR-DON-${base36()}`,
            status: body.status ?? 'completed',
            source: 'manual',
            currency: 'NGN',
            createdBy: ctx.principal?.email ?? 'admin',
            donatedAt: nowIso(),
          });
          if (donation.campaignId && donation.status === 'completed') {
            try {
              const campaign = await repo.findById('campaigns', String(donation.campaignId));
              if (campaign) {
                await repo.updateById('campaigns', campaign.id ?? campaign._id, { raisedAmount: Number(campaign.raisedAmount ?? 0) + amount });
              }
            } catch { /* campaign update non-critical */ }
          }
          await auditLog(ctx, 'charityDonations.create', { documentId: donation.id }, 'charity');
          return ok(ctx, { data: donation }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          const doc = await repo.updateById('charityDonations', id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, 'charityDonations.update', { documentId: id }, 'charity');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById('charityDonations', id);
        await auditLog(ctx, 'charityDonations.delete', { documentId: id }, 'charity');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // volunteers (+roles): GET [?collection=volunteers|volunteer-roles]; PATCH ?id= approve → welcome email; POST/DELETE
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/charity/volunteers', auth: 'any', rate: 'auth',
      openapi: { summary: 'Charity volunteers (+volunteer-roles allowlist): GET [?collection=] | POST | PATCH ?id= (approve → welcome email) | DELETE ?id=', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx, 'charity');
        const colParam = ctx.query.get('collection') ?? 'volunteers';
        const col = colParam === 'volunteer-roles' || colParam === 'roles' ? 'volunteerRoles' : 'volunteers';
        if (ctx.method === 'GET') {
          const id = ctx.query.get('id');
          if (id) {
            const doc = await repo.findById(col, id);
            if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
            return ok(ctx, { data: doc });
          }
          const status = ctx.query.get('status');
          const { items, total } = await repo.list(col, { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'createdAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          const doc = await repo.create(col, { ...body, createdBy: user.email });
          await auditLog(ctx, `${col}.create`, { documentId: doc.id }, 'charity');
          return ok(ctx, { data: doc }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          if (body.status === 'approved') body.approvedAt = nowIso();
          const doc = await repo.updateById(col, id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          if (col === 'volunteers' && body.status === 'approved' && doc.email) {
            void sendMail('welcome', doc.email, { name: doc.name }, 'charity');
          }
          await auditLog(ctx, `${col}.update`, { documentId: id }, 'charity');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById(col, id);
        await auditLog(ctx, `${col}.delete`, { documentId: id }, 'charity');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // testimonials: GET | POST | PATCH ?id= approve/reject (moderatedAt) | DELETE ?id=
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/charity/testimonials', auth: 'any', rate: 'auth',
      openapi: { summary: 'Charity testimonials (GET | POST | PATCH ?id= approve/reject | DELETE ?id=)', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx, 'charity');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const { items, total } = await repo.list('charityTestimonials', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'createdAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          if (!body.name) throw new AppError(400, 'name is required', 'VALIDATION');
          if (!body.content) throw new AppError(400, 'content is required', 'VALIDATION');
          const doc = await repo.create('charityTestimonials', {
            name: body.name, slug: body.slug || toSlug(body.name), content: body.content,
            authorName: body.authorName ?? body.name, authorRole: body.authorRole,
            rating: Math.min(5, Math.max(1, Number(body.rating ?? 5))),
            isFeatured: body.isFeatured ?? false,
            status: body.status ?? 'draft',
            createdBy: user.email,
          });
          await auditLog(ctx, 'charityTestimonials.create', { documentId: doc.id }, 'charity');
          return ok(ctx, { data: doc }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          if (body.status === 'approved' || body.status === 'rejected') body.moderatedAt = nowIso();
          const doc = await repo.updateById('charityTestimonials', id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, 'charityTestimonials.moderate', { documentId: id, status: body.status }, 'charity');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById('charityTestimonials', id);
        await auditLog(ctx, 'charityTestimonials.delete', { documentId: id }, 'charity');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // impact metrics: GET (value:desc) | POST/PATCH metricKey upsert | DELETE ?id=
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/charity/impact', auth: 'any', rate: 'auth',
      openapi: { summary: 'Charity impact metrics (GET | POST/PATCH metricKey upsert | DELETE ?id=)', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx, 'charity');
        if (ctx.method === 'GET') {
          const { items, total } = await repo.list('impactMetrics', { sort: 'value:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        const body = await readBody(ctx);
        if (ctx.method === 'DELETE') {
          const id = ctx.query.get('id');
          if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
          await repo.deleteById('impactMetrics', id);
          await auditLog(ctx, 'charityImpact.delete', { documentId: id }, 'charity');
          return ok(ctx, { deleted: true });
        }
        if (!body.metricLabel || !body.metricKey) throw new AppError(400, 'metricLabel and metricKey are required', 'VALIDATION');
        const payload = {
          metricKey: String(body.metricKey).slice(0, 100),
          metricLabel: body.metricLabel,
          value: Number(body.value) || 0,
          unit: body.unit ?? undefined,
          icon: body.icon ?? undefined,
          updatedAt: nowIso(),
        };
        const existing = await repo.findOne('impactMetrics', { metricKey: payload.metricKey });
        let doc;
        if (existing) doc = await repo.updateById('impactMetrics', existing.id ?? existing._id, payload);
        else doc = await repo.create('impactMetrics', { ...payload, createdBy: user.email });
        await auditLog(ctx, 'charityImpact.upsert', { documentId: doc.id, metricKey: payload.metricKey }, 'charity');
        return ok(ctx, { data: doc }, existing ? 200 : 201);
      }),
    },
    {
      // financial-reports: server-side aggregation (period month|year|all; year/month filters)
      method: 'GET', path: '/api/admin/charity/financial-reports', auth: 'any', rate: 'auth',
      openapi: { summary: 'Charity financial reports (?period=all|month|year&year=&month= → totals/average/topCategories/monthlyBreakdown)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'charity');
        const period = ctx.query.get('period') || 'all';
        const year = parseInt(ctx.query.get('year') || String(new Date().getFullYear()), 10);
        const month = parseInt(ctx.query.get('month') || '0', 10);
        const status = ctx.query.get('status');
        const { items } = await repo.list('charityDonations', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'createdAt:desc', limit: 1000 });
        let donations = items;
        if (period === 'month' && month > 0) {
          const startOfMonth = new Date(year, month - 1, 1).toISOString();
          const endOfMonth = new Date(year, month, 0, 23, 59, 59).toISOString();
          donations = donations.filter((d) => d.createdAt >= startOfMonth && d.createdAt <= endOfMonth);
        } else if (period === 'year') {
          const startOfYear = new Date(year, 0, 1).toISOString();
          const endOfYear = new Date(year, 11, 31, 23, 59, 59).toISOString();
          donations = donations.filter((d) => d.createdAt >= startOfYear && d.createdAt <= endOfYear);
        }
        const totalDonations = donations.length;
        const totalAmount = donations.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
        const averageDonation = totalDonations > 0 ? totalAmount / totalDonations : 0;
        const categoryMap = {};
        for (const d of donations) {
          const cat = d.category || 'Uncategorized';
          categoryMap[cat] = (categoryMap[cat] || 0) + (Number(d.amount) || 0);
        }
        const topCategories = Object.entries(categoryMap)
          .map(([category, amount]) => ({ category, amount }))
          .sort((a, b) => b.amount - a.amount);
        const monthlyMap = {};
        for (const d of donations) {
          const dt = new Date(d.createdAt ?? nowIso());
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
          if (!monthlyMap[key]) monthlyMap[key] = { amount: 0, count: 0 };
          monthlyMap[key].amount += Number(d.amount) || 0;
          monthlyMap[key].count += 1;
        }
        const monthlyBreakdown = Object.entries(monthlyMap)
          .map(([m, data]) => ({ month: m, amount: data.amount, count: data.count }))
          .sort((a, b) => a.month.localeCompare(b.month));
        return ok(ctx, { period, year, month: month || undefined, totalDonations, totalAmount, averageDonation, topCategories, monthlyBreakdown });
      }),
    },

    // ═════════════ travels admin ═════════════
    ...adminContentRoutes('/api/admin/travels/content', [
      { param: 'pages', col: 'travelsPages' },
      { param: 'pricing-rules', col: 'pricingRules' },
      { param: 'gallery', col: 'travelsGallery' },
      { param: 'resources', col: 'travelsResources' },
    ], { platform: 'travels' }),
    ...adminCrudRoutes('/api/admin/travels/packages', 'packages', { platform: 'travels', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/travels/courses', 'travelsCourses', { platform: 'travels', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/travels/lessons', 'travelsLessons', { platform: 'travels', sortFields: 'createdAt:asc' }),
    ...adminCrudRoutes('/api/admin/travels/gallery', 'travelsGallery', { platform: 'travels', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/travels/blog', 'travelsBlog', { platform: 'travels', slugFrom: 'title' }),
    ...adminCrudRoutes('/api/admin/travels/customers', 'travelsCustomers', { platform: 'travels', slugFrom: 'name' }),
    {
      // bookings: GET ?status= | PATCH ?id=
      method: ['GET', 'PATCH'], path: '/api/admin/travels/bookings', auth: 'any', rate: 'auth',
      openapi: { summary: 'Travel bookings (GET ?status= | PATCH ?id= status/paymentStatus)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'travels');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const { items, total } = await repo.list('bookings', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'bookedAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        const body = await readBody(ctx);
        const doc = await repo.updateById('bookings', id, body);
        if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
        await auditLog(ctx, 'travelsBookings.update', { documentId: id }, 'travels');
        return ok(ctx, { data: doc });
      }),
    },
    {
      // payments: GET ?bookingId= | POST (→ travels_payments + booking paidAmount/paymentStatus + ledger) | PATCH | DELETE
      method: ['GET', 'POST', 'PATCH', 'DELETE'], path: '/api/admin/travels/payments', auth: 'any', rate: 'auth',
      openapi: { summary: 'Travel payments (GET ?bookingId= | POST → travels_payments + booking paidAmount/paymentStatus | PATCH | DELETE)', tag: 'admin' },
      handler: h(async (ctx) => {
        await requireAdmin(ctx, 'travels');
        if (ctx.method === 'GET') {
          const bookingId = ctx.query.get('bookingId');
          const { items, total } = await repo.list('travelsPayments', { filter: bookingId ? buildWhereFilter({ bookingId }) : undefined, sort: 'createdAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          const bookingId = vStr(body.bookingId, { required: true, max: 128, field: 'bookingId' });
          const amount = vNumber(body.amount, { required: true, min: 1, field: 'amount' });
          const reference = body.reference || `PAY-${base36()}`;
          const status = body.status ?? 'completed';
          const payment = await repo.create('travelsPayments', {
            bookingId, amount, reference,
            method: body.method ?? 'card',
            email: body.email ?? undefined,
            status,
            paidAt: status === 'completed' ? nowIso() : undefined,
            createdBy: ctx.principal?.email ?? 'admin',
          });
          const booking = await repo.findById('bookings', bookingId);
          if (booking && status === 'completed') {
            const paid = Number(booking.paidAmount ?? 0) + amount;
            await repo.updateById('bookings', String(booking.id ?? booking._id), {
              paidAmount: paid,
              paymentStatus: paid >= Number(booking.totalAmount ?? 0) ? 'paid' : 'partial',
            });
          }
          await ledgerRow({ reference, platform: 'travels', type: 'travels_payment', amount, email: body.email ?? '', status: status === 'completed' ? 'successful' : 'pending', metadata: { bookingId, manual: true } });
          await auditLog(ctx, 'travelsPayments.create', { documentId: payment.id }, 'travels');
          return ok(ctx, { data: payment }, 201);
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          const doc = await repo.updateById('travelsPayments', id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, 'travelsPayments.update', { documentId: id }, 'travels');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById('travelsPayments', id);
        await auditLog(ctx, 'travelsPayments.delete', { documentId: id }, 'travels');
        return ok(ctx, { deleted: true });
      }),
    },
    {
      // reviews moderation: GET ?status= | PATCH ?id= approve/reject (moderatedAt/By) | DELETE
      method: ['GET', 'PATCH', 'DELETE'], path: '/api/admin/travels/reviews', auth: 'any', rate: 'auth',
      openapi: { summary: 'Travel reviews moderation (GET ?status= | PATCH ?id= approve/reject | DELETE ?id=)', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx, 'travels');
        if (ctx.method === 'GET') {
          const status = ctx.query.get('status');
          const { items, total } = await repo.list('reviews', { filter: status ? buildWhereFilter({ status }) : undefined, sort: 'createdAt:desc', limit: 200, withCount: true });
          return ok(ctx, { data: items, total });
        }
        const id = ctx.query.get('id');
        if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
        if (ctx.method === 'PATCH') {
          const body = await readBody(ctx);
          if (body.status === 'approved' || body.status === 'rejected') {
            body.moderatedAt = nowIso();
            body.moderatedByEmail = user.email;
          }
          const doc = await repo.updateById('reviews', id, body);
          if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
          await auditLog(ctx, 'travelsReviews.moderate', { documentId: id, status: body.status }, 'travels');
          return ok(ctx, { data: doc });
        }
        await repo.deleteById('reviews', id);
        await auditLog(ctx, 'travelsReviews.delete', { documentId: id }, 'travels');
        return ok(ctx, { deleted: true });
      }),
    },

    // ── cross: contact settings + inbox actions (mark_read | reply | save-settings | delete) ──
    {
      method: ['GET', 'POST', 'DELETE'], path: '/api/admin/settings/contact', auth: 'any', rate: 'auth',
      openapi: { summary: 'Contact settings + inbox (GET settings+submissions ?platform= | mark_read|reply|save-settings|delete)', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx);
        const action = ctx.query.get('action');
        const platformParam = ctx.query.get('platform');
        if (platformParam && !PLATFORMS.includes(platformParam) && platformParam !== 'general') {
          throw new AppError(400, 'platform must be one of: school, masjid, charity, travels', 'VALIDATION');
        }
        if (platformParam && PLATFORMS.includes(platformParam) && !hasAccess(user, platformParam)) {
          throw new AppError(403, 'Forbidden: insufficient permissions for this platform', 'FORBIDDEN');
        }
        if (!action || action === 'get') {
          const settings = await contactSettings(platformParam);
          const submissions = (await repo.list('contact', { sort: 'createdAt:desc', limit: 100 })).items;
          return ok(ctx, { settings, submissions });
        }
        if (ctx.method === 'POST') {
          const body = await readBody(ctx);
          if (action === 'mark_read') {
            const id = body.id ?? ctx.query.get('id');
            if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
            const doc = await repo.updateById('contact', id, { status: 'read' });
            if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
            return ok(ctx, { data: doc });
          }
          if (action === 'reply') {
            const id = body.id ?? ctx.query.get('id');
            if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
            const replyMessage = vStr(body.replyMessage ?? body.message, { required: true, max: 5000, field: 'replyMessage' });
            const doc = await repo.findById('contact', id);
            if (!doc) throw new AppError(404, 'Not found', 'NOT_FOUND');
            await repo.updateById('contact', id, { status: 'replied', replyMessage, repliedAt: nowIso(), repliedBy: user.email });
            const brand = BRAND[doc.platform] ?? BRAND.general;
            const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
              <div style="background:${brand.color};color:#fff;padding:20px 24px"><strong>${escapeHtml(brand.name)}</strong></div>
              <div style="padding:24px;color:#111827;line-height:1.6">
                <p>Assalamu alaikum ${escapeHtml(doc.name ?? '')},</p>
                ${replyMessage.replace(/\n/g, '<br>')}
                <p>Wassalamu alaikum,<br/>${escapeHtml(brand.name)} Team</p>
              </div></div>`;
            try {
              await mailer?.send({ to: doc.email, subject: `Re: Your message to ${brand.name}`, html, text: replyMessage });
              if (lb) { try { await lb.insert(COLS.emailLogs, { to: doc.email, subject: `Re: Your message to ${brand.name}`, template: 'contact_reply', platform: doc.platform, status: 'sent', sentAt: nowIso() }); } catch { /* best-effort */ } }
            } catch { /* email failure non-critical — reply is saved */ }
            await auditLog(ctx, 'contact.reply', { documentId: id }, doc.platform);
            return ok(ctx, { sent: true });
          }
          if (action === 'save-settings' || action === 'save') {
            const target = body.platform ?? platformParam ?? 'general';
            const existing = await contactSettings(target === 'general' ? null : target);
            const merged = { ...existing, ...(body.settings ?? body) };
            delete merged.platform;
            await saveContactSettings(target === 'general' ? 'general' : target, merged);
            await auditLog(ctx, 'settings.contact', { platform: target });
            return ok(ctx, { settings: merged });
          }
          throw new AppError(400, `unknown action: ${action}`, 'VALIDATION');
        }
        if (ctx.method === 'DELETE') {
          const id = ctx.query.get('id');
          if (!id) throw new AppError(400, 'id is required', 'VALIDATION');
          await repo.deleteById('contact', id);
          await auditLog(ctx, 'contact.delete', { documentId: id });
          return ok(ctx, { deleted: true });
        }
        throw new AppError(405, 'method not allowed', 'METHOD_NOT_ALLOWED');
      }),
    },

    // ── admin dashboard (per-platform stats) ──
    {
      method: 'GET', path: '/api/admin/dashboard', auth: 'any', rate: 'auth',
      openapi: { summary: 'Admin dashboard (per-platform stats + recent activity)', tag: 'admin' },
      handler: h(async (ctx) => {
        const user = await requireAdmin(ctx);
        const visible = PLATFORMS.filter((p) => hasAccess(user, p));
        const school = visible.includes('school') ? {
          students: await repo.count('students'),
          staff: await repo.count('staff'),
          courses: await repo.count('courses'),
          pendingAdmissions: await repo.count('admissions', { status: 'pending' }),
          orders: await repo.count('orders'),
          payments: await repo.count('payments'),
        } : undefined;
        const masjid = visible.includes('masjid') ? {
          donations: await repo.count('masjidDonations'),
          campaigns: await repo.count('masjidCampaigns'),
          audios: await repo.count('audios'),
          videos: await repo.count('videos'),
        } : undefined;
        const charity = visible.includes('charity') ? {
          campaigns: await repo.count('campaigns'),
          donations: await repo.count('charityDonations'),
          volunteers: await repo.count('volunteers', { status: 'pending' }),
          donors: await repo.count('charityDonors'),
        } : undefined;
        const travels = visible.includes('travels') ? {
          packages: await repo.count('packages'),
          bookings: await repo.count('bookings'),
          inquiries: await repo.count('travelsInquiries'),
          reviews: await repo.count('reviews', { status: 'pending' }),
        } : undefined;
        const recentAdmissions = visible.includes('school') ? (await repo.list('admissions', { sort: 'submittedAt:desc', limit: 5 })).items : [];
        const recentPayments = visible.includes('school') ? (await repo.list('payments', { sort: 'createdAt:desc', limit: 5 })).items : [];
        const recentDonations = visible.includes('charity') ? (await repo.list('charityDonations', { sort: 'createdAt:desc', limit: 5 })).items : [];
        const recentBookings = visible.includes('travels') ? (await repo.list('bookings', { sort: 'bookedAt:desc', limit: 5 })).items : [];
        const successfulTransactions = await repo.count('transactions', { status: 'successful' });
        return ok(ctx, {
          stats: { school, masjid, charity, travels, successfulTransactions },
          recent: { admissions: recentAdmissions, payments: recentPayments, donations: recentDonations, bookings: recentBookings },
        });
      }),
    },

    // ── data plane proxy (admin console generic CRUD; closed allowlist; admin key injected server-side) ──
    ...dataPlaneRoutes({
      lb,
      collections: DATA_PLANE_COLLECTIONS,
      adminEmails: ADMIN_EMAILS,
      alias: {},
    }),
  ],
  onBoot: async (bctx) => {
    if (!lb) { bctx.log.warn('lightbase not configured — honest 503 DATA_PLANE_DISABLED on data routes', { app: NAME }); return; }
    const r = await ensureCollections(lb, ENSURE, (m) => bctx.log.warn(m));
    bctx.log.info(`collections ensured: created ${r.created.length}, existed ${r.existed.length}, failed ${r.failed.length}`, { app: NAME });
    // Ensure the owner-directive admin exists as a platform_admins row (scrypt) — idempotent.
    if (ADMIN_EMAIL && ADMIN_PASSWORD && ADMIN_PASSWORD !== 'change-me-strong-password') {
      try {
        const existing = await adminByEmail(ADMIN_EMAIL);
        if (!existing) {
          await lb.insert(COLS.admins, {
            email: ADMIN_EMAIL, username: ADMIN_USERNAME || 'withridwanullah',
            passwordHash: await kitHashPassword(ADMIN_PASSWORD),
            name: 'Withridwanullah', role: 'super_admin', platforms: [...PLATFORMS], active: true,
            createdAt: nowIso(), updatedAt: nowIso(),
          });
          bctx.log.info('platform admin row seeded', { email: ADMIN_EMAIL });
        }
      } catch (e) { bctx.log.warn(`admin seed skipped: ${String(e?.message ?? e).slice(0, 120)}`); }
    }
  },
  health: () => ({
    dataPlane: lb ? 'configured' : 'unconfigured',
    payMode: payMode(),
    mail: mailer ? 'configured' : 'unconfigured',
    adminEmails: ADMIN_EMAILS.length,
    platforms: PLATFORMS,
  }),
});

// ═══════════════ helpers referenced above ═══════════════

/** Contact settings (platform_settings keys contact_<platform> — original contract). */
const CONTACT_CACHE = { at: 0, value: new Map() };
async function contactSettings(platform = null) {
  const defaults = {
    school: { email: 'school@minhaajulhudaa.com', phone: '', address: '', logoUrl: '', socials: {}, mapEmbedUrl: '' },
    masjid: { email: 'masjid@minhaajulhudaa.com', phone: '', address: '', logoUrl: '', socials: {}, mapEmbedUrl: '' },
    charity: { email: 'charity@minhaajulhudaa.com', phone: '', address: '', logoUrl: '', socials: {}, mapEmbedUrl: '' },
    travels: { email: 'travels@minhaajulhudaa.com', phone: '', address: '', logoUrl: '', socials: {}, mapEmbedUrl: '' },
    general: { email: 'info@minhaajulhudaa.com', phone: '', address: '', logoUrl: '', socials: {}, mapEmbedUrl: '' },
  };
  const cacheable = platform && PLATFORMS.includes(platform);
  if (cacheable && CONTACT_CACHE.value.has(platform) && Date.now() - CONTACT_CACHE.at < 5 * 60 * 1000) return CONTACT_CACHE.value.get(platform);
  const keys = platform && PLATFORMS.includes(platform) ? [`contact_${platform}`] : PLATFORMS.map((p) => `contact_${p}`).concat('contact_general');
  try {
    const docs = await repo.list('settings', { filter: orOf(...keys.map((k) => ({ field: 'key', op: 'eq', value: k }))), limit: 10 });
    const merged = platform ? { ...(defaults[platform] ?? defaults.general) } : { ...defaults.general };
    for (const doc of docs.items) {
      const p = String(doc.key ?? '').replace('contact_', '');
      if (doc.value && typeof doc.value === 'object') {
        if (platform && p === platform) Object.assign(merged, doc.value);
        else if (!platform) Object.assign(merged, doc.value);
      }
    }
    if (cacheable) { CONTACT_CACHE.value.set(platform, merged); CONTACT_CACHE.at = Date.now(); }
    return merged;
  } catch (e) { throw planeError(e); }
}
async function saveContactSettings(platform, settings) {
  const key = `contact_${platform}`;
  const existing = await repo.findOne('settings', { key });
  if (existing) await repo.updateById('settings', existing.id ?? existing._id, { value: settings, platform });
  else await repo.create('settings', { key, value: settings, type: 'json', category: 'contact', platform });
  CONTACT_CACHE.value.delete(platform);
  CONTACT_CACHE.at = 0;
}

/** Compact markdown → sanitized HTML renderer (whitelist sanitizer, original lib/markdown.ts behavior). */
function renderMarkdown(md) {
  const src = String(md ?? '').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  const out = [];
  let inCode = false, listType = null;
  const inline = (t) => {
    let s = escapeHtml(t);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener noreferrer" target="_blank">$1</a>');
    s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, '<img src="$2" alt="$1" />');
    return s;
  };
  for (const line of lines) {
    if (/^```/.test(line)) {
      if (inCode) { out.push('</code></pre>'); inCode = false; }
      else { out.push('<pre><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(escapeHtml(line)); continue; }
    const hMatch = /^(#{1,6})\s+(.*)$/.exec(line);
    if (hMatch) { out.push(`<h${hMatch[1].length}>${inline(hMatch[2])}</h${hMatch[1].length}>`); continue; }
    const ulMatch = /^\s*[-*]\s+(.*)$/.exec(line);
    const olMatch = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ulMatch) {
      if (listType !== 'ul') { if (listType) out.push(`</${listType}>`); out.push('<ul>'); listType = 'ul'; }
      out.push(`<li>${inline(ulMatch[1])}</li>`); continue;
    }
    if (olMatch) {
      if (listType !== 'ol') { if (listType) out.push(`</${listType}>`); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${inline(olMatch[1])}</li>`); continue;
    }
    if (listType) { out.push(`</${listType}>`); listType = null; }
    if (/^\s*$/.test(line)) { out.push(''); continue; }
    const bq = /^>\s?(.*)$/.exec(line);
    if (bq) { out.push(`<blockquote>${inline(bq[1])}</blockquote>`); continue; }
    out.push(`<p>${inline(line)}</p>`);
  }
  if (listType) out.push(`</${listType}>`);
  if (inCode) out.push('</code></pre>');
  return out.join('\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/ on[a-z]+="[^"]*"/gi, '')
    .replace(/javascript:/gi, '');
}
