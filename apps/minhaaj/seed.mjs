// Minhaajulhudaa Lightbase seeder — idempotent, honest (--dry-run supported). BismiLLAH.
// Seeds: ALL 81 spec collections (+ transactions ledger + email_logs), real content
// for all four sub-platforms (school | masjid | charity | travels), platform admin
// rows, settings, prayer-times (today row with camelCase AND snake_case fields).
import { randomUUID } from 'node:crypto';
import { hashPassword } from 'birrstack-server/dist/auth/password.js';
import { Lightbase } from 'birrstack-server';

const PREFIX = 'MINHAAJ';
const baseUrl = process.env[`${PREFIX}_LIGHTBASE_BASE_URL`] ?? process.env.FLEET_LIGHTBASE_BASE_URL
  ?? 'https://beta--lightbase-serve-betalight--skbggd426pg6.code.run';
const projectId = process.env[`${PREFIX}_LIGHTBASE_PROJECT_ID`] ?? 'minhaajulhudaa-beta';
const apiKey = process.env[`${PREFIX}_LIGHTBASE_API_KEY`] ?? '';

const DRY = process.argv.includes('--dry-run');
if (!apiKey && !DRY) {
  console.error('MINHAAJ_LIGHTBASE_API_KEY is required (no values printed).');
  process.exit(1);
}
const lb = DRY ? null : new Lightbase({ baseUrl, projectId, apiKey, allowPrivate: false });

const nowIso = () => new Date().toISOString();
const uid = () => randomUUID();
const slug = (s) => String(s).toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const dayKey = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ═══════════════ collection schemas (typed fields) — 81 spec collections + transactions + email_logs ═══════════════
const SCHEMAS = [
  // shared (4)
  ['platform_admins', { email: 'email', username: 'string', passwordHash: 'string', name: 'string', firstName: 'string', lastName: 'string', role: 'string', platforms: 'json', active: 'boolean' }],
  ['platform_settings', { platform: 'string', key: 'string', value: 'json', type: 'string', category: 'string' }],
  ['audit_logs', { actor: 'string', action: 'string', platform: 'string', collection: 'string', documentId: 'string', ipAddress: 'string', userAgent: 'string', details: 'json', timestamp: 'datetime' }],
  ['contact_submissions', { platform: 'string', name: 'string', email: 'email', phone: 'string', subject: 'string', message: 'text', status: 'string', replyMessage: 'text' }],
  // school (26)
  ['school_pages', { slug: 'string', title: 'string', status: 'string', content: 'json', seoTitle: 'string', seoDescription: 'string', order: 'number' }],
  ['school_blog_posts', { slug: 'string', title: 'string', excerpt: 'string', content: 'text', status: 'string', category: 'string', authorEmail: 'email', publishedAt: 'datetime', readingTimeMinutes: 'number', views: 'number' }],
  ['school_announcements', { title: 'string', message: 'text', type: 'string', audience: 'string', active: 'boolean', startsAt: 'datetime' }],
  ['school_events', { slug: 'string', title: 'string', description: 'text', category: 'string', startDate: 'datetime', location: 'string', isRecurring: 'boolean' }],
  ['school_gallery_albums', { slug: 'string', title: 'string', description: 'string', category: 'string', images: 'json' }],
  ['school_students', { studentId: 'string', firstName: 'string', lastName: 'string', gender: 'string', className: 'string', status: 'string', guardianName: 'string', guardianPhone: 'string', enrollmentDate: 'datetime' }],
  ['school_staff', { staffId: 'string', slug: 'string', name: 'string', firstName: 'string', lastName: 'string', role: 'string', subjects: 'json', email: 'email', status: 'string', joinDate: 'datetime' }],
  ['school_classes', { name: 'string', level: 'string', slug: 'string', active: 'boolean', capacity: 'number', currentEnrollment: 'number' }],
  ['school_programs', { slug: 'string', title: 'string', category: 'string', description: 'text', duration: 'string', requirements: 'json', status: 'string', fee: 'number' }],
  ['school_admission_applications', { applicationId: 'string', status: 'string', studentFirstName: 'string', studentLastName: 'string', appliedClass: 'string', guardianName: 'string', guardianEmail: 'email', submittedAt: 'datetime' }],
  ['school_courses', { slug: 'string', title: 'string', shortDescription: 'string', category: 'string', level: 'string', instructor: 'string', price: 'number', duration: 'string', lessonsCount: 'number', status: 'string', enrolledCount: 'number', rating: 'number' }],
  ['school_lessons', { slug: 'string', courseId: 'string', title: 'string', content: 'text', order: 'number', durationMinutes: 'number' }],
  ['school_quizzes', { slug: 'string', courseId: 'string', title: 'string', questions: 'json', passingScore: 'number' }],
  ['school_assignments', { slug: 'string', courseId: 'string', className: 'string', title: 'string', description: 'text', dueDate: 'datetime', maxScore: 'number' }],
  ['school_enrollments', { courseId: 'string', studentId: 'string', status: 'string', enrolledAt: 'datetime', progress: 'number' }],
  ['school_exam_schedules', { slug: 'string', title: 'string', className: 'string', examDate: 'datetime', status: 'string' }],
  ['school_exam_results', { studentId: 'string', studentName: 'string', subject: 'string', term: 'string', score: 'number', grade: 'string', examId: 'string' }],
  ['school_fees', { name: 'string', classLevel: 'string', amount: 'number', currency: 'string', frequency: 'string', category: 'string', active: 'boolean' }],
  ['school_invoices', { invoiceNumber: 'string', studentId: 'string', studentName: 'string', description: 'string', totalAmount: 'number', paidAmount: 'number', status: 'string', dueDate: 'datetime' }],
  ['school_payments', { reference: 'string', studentId: 'string', studentName: 'string', amount: 'number', method: 'string', status: 'string', platform: 'string' }],
  ['school_products', { slug: 'string', name: 'string', description: 'string', price: 'number', compareAtPrice: 'number', category: 'string', stock: 'number', sku: 'string', status: 'string' }],
  ['school_orders', { orderNumber: 'string', reference: 'string', customerName: 'string', customerEmail: 'email', customerPhone: 'string', status: 'string', paymentStatus: 'string', total: 'number', items: 'json' }],
  ['school_library_books', { slug: 'string', title: 'string', author: 'string', category: 'string', language: 'string', isbn: 'string', available: 'boolean', isDigital: 'boolean' }],
  ['school_wiki_articles', { slug: 'string', title: 'string', content: 'text', category: 'string', status: 'string', views: 'number' }],
  ['school_testimonials', { slug: 'string', authorName: 'string', authorRole: 'string', content: 'text', rating: 'number', status: 'string' }],
  ['school_messages', { subject: 'string', body: 'text', fromRole: 'string', read: 'boolean', sentAt: 'datetime' }],
  // masjid (15)
  ['masjid_pages', { slug: 'string', title: 'string', status: 'string', content: 'json', order: 'number' }],
  ['masjid_announcements', { slug: 'string', title: 'string', message: 'text', active: 'boolean', startsAt: 'datetime' }],
  ['masjid_prayer_times', { date: 'string', fajr: 'string', fajr_iqamah: 'string', dhuhr: 'string', dhuhr_iqamah: 'string', asr: 'string', asr_iqamah: 'string', maghrib: 'string', maghrib_iqamah: 'string', isha: 'string', isha_iqamah: 'string', fajrAdhan: 'string', fajrIqamah: 'string', dhuhrAdhan: 'string', dhuhrIqamah: 'string', asrAdhan: 'string', asrIqamah: 'string', maghribAdhan: 'string', maghribIqamah: 'string', ishaAdhan: 'string', ishaIqamah: 'string', jumuahAdhan: 'string', jumuahIqamah: 'string' }],
  ['masjid_events', { slug: 'string', title: 'string', description: 'text', startDate: 'datetime', location: 'string' }],
  ['masjid_audios', { slug: 'string', title: 'string', speaker: 'string', audioUrl: 'string', category: 'string', date: 'datetime', status: 'string' }],
  ['masjid_videos', { slug: 'string', title: 'string', speaker: 'string', videoUrl: 'string', date: 'datetime', status: 'string' }],
  ['masjid_books', { slug: 'string', title: 'string', author: 'string', description: 'string', category: 'string', coverUrl: 'string', downloadUrl: 'string' }],
  ['masjid_blog_posts', { slug: 'string', title: 'string', excerpt: 'string', content: 'text', status: 'string', authorEmail: 'email', publishedAt: 'datetime' }],
  ['masjid_gallery', { slug: 'string', title: 'string', category: 'string', images: 'json' }],
  ['masjid_donation_campaigns', { slug: 'string', title: 'string', description: 'text', goalAmount: 'number', raisedAmount: 'number', active: 'boolean', createdBy: 'string' }],
  ['masjid_donations', { reference: 'string', donorName: 'string', donorEmail: 'email', amount: 'number', category: 'string', method: 'string', status: 'string', currency: 'string', donatedAt: 'datetime' }],
  ['masjid_donors', { email: 'email', name: 'string', phone: 'string', totalDonated: 'number', donationCount: 'number', status: 'string' }],
  ['masjid_live_streams', { slug: 'string', title: 'string', streamUrl: 'string', streamPlatform: 'string', active: 'boolean' }],
  ['masjid_quran_config', { slug: 'string', name: 'string', active: 'boolean', reciter: 'string', edition: 'string', audioBaseUrl: 'string' }],
  ['masjid_imams', { slug: 'string', name: 'string', title: 'string', bio: 'text', photoUrl: 'string', order: 'number' }],
  // charity (18)
  ['charity_pages', { slug: 'string', title: 'string', status: 'string', content: 'json', order: 'number' }],
  ['charity_campaigns', { slug: 'string', title: 'string', description: 'text', category: 'string', goalAmount: 'number', raisedAmount: 'number', currency: 'string', status: 'string', isUrgent: 'boolean', imageUrl: 'string', endDate: 'datetime' }],
  ['charity_campaign_updates', { slug: 'string', campaignId: 'string', title: 'string', content: 'text', postedAt: 'datetime' }],
  ['charity_donations', { reference: 'string', donorName: 'string', donorEmail: 'email', amount: 'number', category: 'string', campaignId: 'string', method: 'string', status: 'string', currency: 'string', source: 'string', isAnonymous: 'boolean', donatedAt: 'datetime' }],
  ['charity_donors', { email: 'email', slug: 'string', name: 'string', phone: 'string', totalDonated: 'number', donationCount: 'number', status: 'string' }],
  ['charity_recurring_donations', { reference: 'string', donorName: 'string', donorEmail: 'email', amount: 'number', frequency: 'string', status: 'string', nextChargeAt: 'datetime' }],
  ['charity_volunteers', { slug: 'string', name: 'string', email: 'email', phone: 'string', role: 'string', skills: 'json', availability: 'string', motivation: 'text', status: 'string', joinedAt: 'datetime', hoursLogged: 'number' }],
  ['charity_volunteer_roles', { slug: 'string', title: 'string', description: 'text', commitment: 'string', slots: 'number', active: 'boolean' }],
  ['charity_beneficiaries', { slug: 'string', name: 'string', category: 'string', location: 'string', description: 'text', status: 'string' }],
  ['charity_impact_metrics', { metricKey: 'string', metricLabel: 'string', value: 'number', unit: 'string', icon: 'string' }],
  ['charity_success_stories', { slug: 'string', title: 'string', content: 'text', status: 'string', publishedAt: 'datetime' }],
  ['charity_testimonials', { slug: 'string', name: 'string', authorName: 'string', authorRole: 'string', content: 'text', rating: 'number', isFeatured: 'boolean', status: 'string' }],
  ['charity_blog_posts', { slug: 'string', title: 'string', excerpt: 'string', content: 'text', status: 'string', authorEmail: 'email', publishedAt: 'datetime' }],
  ['charity_faq', { slug: 'string', question: 'string', answer: 'text', category: 'string', order: 'number' }],
  ['charity_partners', { slug: 'string', name: 'string', website: 'string', logoUrl: 'string', description: 'string', status: 'string' }],
  ['charity_products', { slug: 'string', title: 'string', name: 'string', description: 'string', price: 'number', stockQuantity: 'number', sku: 'string', status: 'string' }],
  ['charity_orders', { orderNumber: 'string', reference: 'string', customerName: 'string', customerEmail: 'email', status: 'string', total: 'number', items: 'json' }],
  ['charity_reports', { slug: 'string', title: 'string', period: 'string', year: 'number', fileUrl: 'string', summary: 'text' }],
  // travels (18)
  ['travels_pages', { slug: 'string', title: 'string', status: 'string', content: 'json', order: 'number' }],
  ['travels_packages', { slug: 'string', title: 'string', description: 'text', type: 'string', tier: 'string', basePrice: 'number', currency: 'string', durationDays: 'number', includes: 'json', status: 'string', imageUrl: 'string', featured: 'boolean' }],
  ['travels_itineraries', { slug: 'string', packageId: 'string', day: 'number', title: 'string', description: 'text', meals: 'string' }],
  ['travels_bookings', { bookingNumber: 'string', customerId: 'string', packageId: 'string', packageSlug: 'string', customerName: 'string', customerEmail: 'email', customerPhone: 'string', startDate: 'string', travelerCount: 'number', totalAmount: 'number', paidAmount: 'number', status: 'string', paymentStatus: 'string', bookedAt: 'datetime' }],
  ['travels_booking_travelers', { bookingId: 'string', fullName: 'string', passportNumber: 'string', nationality: 'string', age: 'number' }],
  ['travels_payments', { reference: 'string', bookingId: 'string', amount: 'number', method: 'string', status: 'string', paidAt: 'datetime' }],
  ['travels_customers', { email: 'email', name: 'string', phone: 'string', nationality: 'string', totalBookings: 'number', totalSpent: 'number', firstBookingAt: 'datetime', lastBookingAt: 'datetime' }],
  ['travels_documents', { slug: 'string', bookingId: 'string', type: 'string', fileUrl: 'string' }],
  ['travels_pricing_rules', { slug: 'string', name: 'string', packageId: 'string', ruleType: 'string', adjustment: 'number', startDate: 'datetime', endDate: 'datetime', active: 'boolean' }],
  ['travels_availability', { slug: 'string', packageId: 'string', date: 'string', seatsTotal: 'number', seatsBooked: 'number', status: 'string' }],
  ['travels_reviews', { slug: 'string', packageId: 'string', authorName: 'string', rating: 'number', content: 'text', status: 'string', moderatedAt: 'datetime' }],
  ['travels_blog_posts', { slug: 'string', title: 'string', excerpt: 'string', content: 'text', status: 'string', publishedAt: 'datetime' }],
  ['travels_resources', { slug: 'string', title: 'string', resourceType: 'string', fileUrl: 'string', description: 'string' }],
  ['travels_courses', { slug: 'string', title: 'string', description: 'text', status: 'string', price: 'number' }],
  ['travels_lessons', { slug: 'string', courseId: 'string', title: 'string', content: 'text', order: 'number' }],
  ['travels_enrollments', { courseId: 'string', email: 'email', status: 'string' }],
  ['travels_gallery', { slug: 'string', title: 'string', imageUrl: 'string', order: 'number' }],
  ['travels_inquiries', { slug: 'string', name: 'string', email: 'email', phone: 'string', packageSlug: 'string', message: 'text', status: 'string' }],
  // fleet infra (2)
  ['transactions', { reference: 'string', platform: 'string', type: 'string', amount: 'number', currency: 'string', email: 'email', status: 'string', metadata: 'json', providerReference: 'string', provider: 'string', paidAt: 'datetime' }],
  ['email_logs', { to: 'email', subject: 'string', template: 'string', platform: 'string', status: 'string', error: 'string', sentAt: 'datetime' }],
];

// idempotency: unique identity field per collection (overrides over the generic fallback chain)
const IDENTITY_FIELD = {
  masjid_prayer_times: 'date',
  charity_impact_metrics: 'metricKey',
  school_products: 'sku',
  charity_products: 'sku',
  masjid_donors: 'email',
  charity_donors: 'email',
  travels_customers: 'email',
  school_students: 'studentId',
  school_staff: 'staffId',
  school_invoices: 'invoiceNumber',
  school_payments: 'reference',
  school_orders: 'orderNumber',
  charity_orders: 'orderNumber',
  charity_donations: 'reference',
  masjid_donations: 'reference',
  travels_payments: 'reference',
  charity_recurring_donations: 'reference',
  school_admission_applications: 'applicationId',
  travels_bookings: 'bookingNumber',
  platform_admins: 'email',
  platform_settings: 'key',
  school_fees: 'name',
  school_classes: 'name',
  masjid_quran_config: 'slug',
};

const seedDoc = (col, doc) => ({ col, doc: { uid: uid(), createdAt: nowIso(), updatedAt: nowIso(), ...doc } });

function buildSeed() {
  const docs = [];
  const d = (col, doc) => docs.push(seedDoc(col, doc));

  // ── admins (owner directive + seed super admin + a platform-scoped admin for RBAC) ──
  d('platform_admins', {
    email: 'withridwanullah@gmail.com', username: 'withridwanullah',
    passwordHash: '__SCRYPT_ADMIN__', name: 'Withridwanullah', firstName: 'Withridwanullah', lastName: '',
    role: 'super_admin', platforms: ['school', 'masjid', 'charity', 'travels'], active: true,
  });
  d('platform_admins', {
    email: 'admin@minhaajulhudaa.com',
    passwordHash: '__SCRYPT_SEED_ADMIN__', name: 'Minhaajulhudaa Administrator', firstName: 'Minhaajulhudaa', lastName: 'Administrator',
    role: 'super_admin', platforms: ['school', 'masjid', 'charity', 'travels'], active: true,
  });
  d('platform_admins', {
    email: 'schooladmin@minhaajulhudaa.com', username: 'schooladmin',
    passwordHash: '__SCRYPT_SEED_ADMIN__', name: 'School Administrator', firstName: 'School', lastName: 'Administrator',
    role: 'platform_admin', platforms: ['school'], active: true,
  });

  // ── platform settings (4 platform rows + contact rows) ──
  d('platform_settings', { platform: 'school', key: 'site', value: { siteName: 'Minhaajulhudaa Islamic School', tagline: 'Ilm, character, and service upon the Qur\'an and Sunnah', primaryColor: '#05B34D', accentColor: '#F2B91C', contactEmail: 'school@minhaajulhudaa.com' }, type: 'json' });
  d('platform_settings', { platform: 'masjid', key: 'site', value: { siteName: 'Minhaajulhudaa Masjid', tagline: 'A house of ALLAH at the heart of the community', primaryColor: '#05B34D', accentColor: '#F2B91C', contactEmail: 'masjid@minhaajulhudaa.com' }, type: 'json' });
  d('platform_settings', { platform: 'charity', key: 'site', value: { siteName: 'Minhaajulhudaa Charity', tagline: 'Sadaqah that reaches the people', primaryColor: '#F2B91C', accentColor: '#05B34D', contactEmail: 'charity@minhaajulhudaa.com' }, type: 'json' });
  d('platform_settings', { platform: 'travels', key: 'site', value: { siteName: 'Minhaajulhudaa Travels', tagline: 'Umrah and tours with deen-first service', primaryColor: '#05B34D', accentColor: '#F2B91C', contactEmail: 'travels@minhaajulhudaa.com' }, type: 'json' });
  d('platform_settings', { platform: 'school', key: 'contact_school', value: { email: 'school@minhaajulhudaa.com', phone: '+234 800 000 0001', address: 'Minhaajulhudaa Islamic School, Nigeria' }, type: 'json', category: 'contact' });
  d('platform_settings', { platform: 'masjid', key: 'contact_masjid', value: { email: 'masjid@minhaajulhudaa.com', phone: '+234 800 000 0002', address: 'Minhaajulhudaa Masjid, Nigeria' }, type: 'json', category: 'contact' });
  d('platform_settings', { platform: 'charity', key: 'contact_charity', value: { email: 'charity@minhaajulhudaa.com', phone: '+234 800 000 0003', address: 'Minhaajulhudaa Charity, Nigeria' }, type: 'json', category: 'contact' });
  d('platform_settings', { platform: 'travels', key: 'contact_travels', value: { email: 'travels@minhaajulhudaa.com', phone: '+234 800 000 0004', address: 'Minhaajulhudaa Travels, Nigeria' }, type: 'json', category: 'contact' });
  d('platform_settings', { platform: 'general', key: 'contact_general', value: { email: 'info@minhaajulhudaa.com', phone: '+234 800 000 0000', address: 'Minhaajulhudaa, Nigeria' }, type: 'json', category: 'contact' });

  // ── a demo contact submission (admin inbox) ──
  d('contact_submissions', { platform: 'charity', name: 'Hajia Maryam', email: 'maryam@example.com', phone: '+234 801 111 2222', subject: 'Zakaat al-Fitr distribution', message: 'Assalamu alaikum, I would like to support the next zakaat al-Fitr distribution. Please share the details.', status: 'new' });

  // ═══════════════ SCHOOL ═══════════════
  d('school_pages', { slug: 'about', title: 'About Minhaajulhudaa Islamic School', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Minhaajulhudaa Islamic School provides quality Western and Islamic education from nursery to senior secondary level, raising students upon the Qur\'an and Sunnah with academic excellence.' }] }, seoTitle: 'About Minhaajulhudaa School', seoDescription: 'The clear path — Islamic and Western education.', order: 1 });
  d('school_pages', { slug: 'admissions', title: 'Admissions', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Applications open each session. Submit the online admission form and our admissions office will contact you within five working days.' }] }, order: 2 });
  d('school_pages', { slug: 'academics', title: 'Academics', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'From foundational Arabic to the sciences — our curriculum integrates tahfeezh, Islamic studies, and the national curriculum.' }] }, order: 3 });
  d('school_pages', { slug: 'school-history', title: 'Our History', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Established to provide sound Islamic and Western education under the minhaaj of the Qur\'an and Sunnah.' }] }, order: 4 });
  d('school_blog_posts', { slug: 'welcome-to-new-session', title: 'Welcome to the New Academic Session', excerpt: 'Resumption guidelines, expectations, and the calendar for the new session.', content: 'Assalamu alaikum warahmatullah. We welcome all our students and guardians to the new academic session. Classes resume fully this week and the calendar of activities is now available.', category: 'Announcements', status: 'published', publishedAt: nowIso(), readingTimeMinutes: 3, views: 0 });
  d('school_blog_posts', { slug: 'quran-competition-1447', title: 'Annual Qur\'an Recitation Competition', excerpt: 'Highlights from this year\'s competition across all levels.', content: 'Maa shaa ALLAH! This year\'s Qur\'an recitation competition saw outstanding performances across all class levels. Winners were celebrated at the school assembly.', category: 'Events', status: 'published', publishedAt: nowIso(), readingTimeMinutes: 4, views: 0 });
  d('school_blog_posts', { slug: 'why-tahfeezh', title: 'Why the Hifzh Path Matters', excerpt: 'A look at how memorization disciplines the mind and the heart.', content: 'The hifzh program builds memory, discipline, and love for the Book of ALLAH. Here is how we structure it from nursery to secondary.', category: 'Academics', status: 'published', publishedAt: nowIso(), readingTimeMinutes: 5, views: 0 });
  d('school_announcements', { title: 'First Term Examinations Begin', message: 'First term examinations begin next week Monday. Students should complete their revisions and come with full writing materials.', type: 'info', audience: 'all', active: true, startsAt: nowIso() });
  d('school_announcements', { title: 'PTA Meeting', message: 'The Parent-Teacher Association meeting holds this Saturday at 10:00 AM in the school hall.', type: 'success', audience: 'parents', active: true, startsAt: nowIso() });
  d('school_events', { slug: 'mid-term-break', title: 'Mid-Term Break', description: 'Mid-term break for all levels.', category: 'holiday', startDate: nowIso(), isRecurring: false });
  d('school_events', { slug: 'inter-house-sports', title: 'Inter-House Sports', description: 'Annual inter-house sports competition.', category: 'sports', startDate: nowIso(), isRecurring: false });
  d('school_gallery_albums', { slug: 'graduation-day', title: 'Graduation Day', description: 'Graduation ceremony highlights.', category: 'ceremony', images: [] });
  d('school_gallery_albums', { slug: 'science-exhibition', title: 'Science Exhibition', description: 'Students\' science projects exhibition.', category: 'academic', images: [] });
  const classes = [
    ['Nursery 1', 'nursery'], ['Nursery 2', 'nursery'], ['Primary 1', 'primary'], ['Primary 2', 'primary'],
    ['Primary 3', 'primary'], ['JSS 1', 'junior-secondary'], ['SS 1', 'senior-secondary'], ['SS 2', 'senior-secondary'],
  ];
  for (const [name, level] of classes) d('school_classes', { name, level, slug: slug(name), active: true, capacity: 30, currentEnrollment: 0 });
  d('school_staff', { staffId: 'STF/1447/001', slug: 'aisha-abdullah', name: 'Aisha Abdullah', firstName: 'Aisha', lastName: 'Abdullah', role: 'teacher', subjects: ['Qur\'an', 'Islamic Studies'], email: 'aisha@minhaajulhudaa.com', status: 'active', joinDate: nowIso() });
  d('school_staff', { staffId: 'STF/1447/002', slug: 'musa-ibrahim', name: 'Musa Ibrahim', firstName: 'Musa', lastName: 'Ibrahim', role: 'principal', subjects: ['Mathematics'], email: 'principal@minhaajulhudaa.com', status: 'active', joinDate: nowIso() });
  d('school_staff', { staffId: 'STF/1447/003', slug: 'khadijah-suleiman', name: 'Khadijah Suleiman', firstName: 'Khadijah', lastName: 'Suleiman', role: 'teacher', subjects: ['English Language'], email: 'khadijah@minhaajulhudaa.com', status: 'active', joinDate: nowIso() });
  d('school_staff', { staffId: 'STF/1447/004', slug: 'yusuf-adam', name: 'Yusuf Adam', firstName: 'Yusuf', lastName: 'Adam', role: 'admin', subjects: ['Arabic'], email: 'yusuf@minhaajulhudaa.com', status: 'active', joinDate: nowIso() });
  d('school_students', { studentId: 'MHS/1447/001', firstName: 'Fatimah', lastName: 'Bello', gender: 'female', className: 'Primary 1', status: 'active', guardianName: 'Bello Uthman', guardianPhone: '+2348000000001', enrollmentDate: nowIso() });
  d('school_students', { studentId: 'MHS/1447/002', firstName: 'Ahmad', lastName: 'Sani', gender: 'male', className: 'JSS 1', status: 'active', guardianName: 'Sani Ibrahim', guardianPhone: '+2348000000002', enrollmentDate: nowIso() });
  d('school_students', { studentId: 'MHS/1447/003', firstName: 'Maryam', lastName: 'Yusuf', gender: 'female', className: 'Nursery 1', status: 'active', guardianName: 'Yusuf Muhammad', guardianPhone: '+2348000000003', enrollmentDate: nowIso() });
  d('school_programs', { slug: 'hifzh-program', title: 'Hifzh Program', category: 'islamic-studies', description: 'Intensive Qur\'an memorization program with qualified huffaazh.', duration: '3 years', requirements: ['Entry assessment', 'Guardian consent'], status: 'open', fee: 150000 });
  d('school_programs', { slug: 'science-club', title: 'Science Club', category: 'extracurricular', description: 'Weekly hands-on science activities and exhibitions.', status: 'open', fee: 0 });
  d('school_programs', { slug: 'arabic-foundational', title: 'Foundational Arabic', category: 'islamic-studies', description: 'Arabic reading, writing, and grammar foundations.', status: 'open', fee: 50000 });
  d('school_courses', { slug: 'intro-to-tajweed', title: 'Introduction to Tajweed', shortDescription: 'Foundational tajweed rules for beginners.', category: 'islamic-studies', level: 'beginner', instructor: 'Ustadh Musa Ibrahim', price: 0, duration: '6 weeks', lessonsCount: 3, status: 'published', publishedAt: nowIso(), enrolledCount: 0, rating: 5 });
  d('school_courses', { slug: 'basic-mathematics', title: 'Basic Mathematics', shortDescription: 'Number sense and operations for primary levels.', category: 'academic', level: 'beginner', instructor: 'Mallam Yusuf Adam', price: 0, duration: '8 weeks', lessonsCount: 3, status: 'published', publishedAt: nowIso(), enrolledCount: 0, rating: 4.8 });
  d('school_lessons', { slug: 'intro-to-tajweed-l1', courseId: 'intro-to-tajweed', title: 'Makhaarij — Points of Articulation', content: 'The makhaarij are the points from which Arabic letters are pronounced. This lesson covers the five major areas.', order: 1, durationMinutes: 20 });
  d('school_lessons', { slug: 'intro-to-tajweed-l2', courseId: 'intro-to-tajweed', title: 'Ghunnah and Its Ranks', content: 'The ghunnah is a nasal sound held on noon and meem with shaddah. Learn its four ranks.', order: 2, durationMinutes: 18 });
  d('school_lessons', { slug: 'intro-to-tajweed-l3', courseId: 'intro-to-tajweed', title: 'Rules of Noon Saakin', content: 'Izhaar, idghaam, iqlaab, and ikhfaa — the four rules of noon saakin and tanween.', order: 3, durationMinutes: 25 });
  d('school_lessons', { slug: 'basic-mathematics-l1', courseId: 'basic-mathematics', title: 'Place Value', content: 'Understanding ones, tens, and hundreds with concrete examples.', order: 1, durationMinutes: 15 });
  d('school_lessons', { slug: 'basic-mathematics-l2', courseId: 'basic-mathematics', title: 'Addition with Carrying', content: 'Column addition with carrying across place values.', order: 2, durationMinutes: 15 });
  d('school_lessons', { slug: 'basic-mathematics-l3', courseId: 'basic-mathematics', title: 'Simple Word Problems', content: 'Translating short stories into number sentences.', order: 3, durationMinutes: 18 });
  d('school_quizzes', { slug: 'tajweed-quiz-1', courseId: 'intro-to-tajweed', title: 'Tajweed Check — Week 1', questions: [{ q: 'How many major makhaarij areas are there?', options: ['3', '5', '7'], answer: 1 }], passingScore: 60 });
  d('school_assignments', { slug: 'tajweed-recitation-task', courseId: 'intro-to-tajweed', className: 'Primary 3', title: 'Recitation Recording', description: 'Record Surah al-Faatihah applying the rules learned this week.', dueDate: nowIso(), maxScore: 20 });
  d('school_assignments', { slug: 'math-worksheet-2', courseId: 'basic-mathematics', className: 'Primary 1', title: 'Worksheet 2 — Addition', description: 'Complete worksheet 2 in your workbook.', dueDate: nowIso(), maxScore: 10 });
  d('school_enrollments', { courseId: 'intro-to-tajweed', studentId: 'MHS/1447/001', status: 'active', enrolledAt: nowIso(), progress: 40 });
  d('school_enrollments', { courseId: 'basic-mathematics', studentId: 'MHS/1447/001', status: 'active', enrolledAt: nowIso(), progress: 65 });
  d('school_exam_schedules', { slug: 'first-term-exams', title: 'First Term Examinations', className: 'all', examDate: nowIso(), status: 'scheduled' });
  d('school_exam_schedules', { slug: 'quran-assessment', title: 'Qur\'an Assessment', className: 'primary', examDate: nowIso(), status: 'scheduled' });
  d('school_exam_results', { studentId: 'MHS/1447/001', studentName: 'Fatimah Bello', subject: 'Qur\'an', term: 'First Term', score: 92, grade: 'A', examId: 'quran-assessment' });
  d('school_exam_results', { studentId: 'MHS/1447/001', studentName: 'Fatimah Bello', subject: 'Mathematics', term: 'First Term', score: 85, grade: 'A', examId: 'first-term-exams' });
  d('school_exam_results', { studentId: 'MHS/1447/002', studentName: 'Ahmad Sani', subject: 'Islamic Studies', term: 'First Term', score: 78, grade: 'B', examId: 'first-term-exams' });
  d('school_fees', { name: 'Tuition — Primary', classLevel: 'primary', amount: 80000, currency: 'NGN', frequency: 'per-term', category: 'tuition', active: true });
  d('school_fees', { name: 'Tuition — Secondary', classLevel: 'junior-secondary', amount: 95000, currency: 'NGN', frequency: 'per-term', category: 'tuition', active: true });
  d('school_invoices', { invoiceNumber: 'INV-1447-0001', studentId: 'MHS/1447/001', studentName: 'Fatimah Bello', description: 'First term tuition — Primary 1', totalAmount: 80000, paidAmount: 0, status: 'pending', dueDate: nowIso() });
  d('school_invoices', { invoiceNumber: 'INV-1447-0002', studentId: 'MHS/1447/002', studentName: 'Ahmad Sani', description: 'First term tuition — JSS 1', totalAmount: 95000, paidAmount: 0, status: 'pending', dueDate: nowIso() });
  d('school_products', { slug: 'school-uniform-set', name: 'School Uniform Set', description: 'Complete uniform set (shirt, trousers/skirt, tie).', price: 15000, compareAtPrice: 18000, category: 'uniforms', stock: 100, sku: 'MHS-UNI-001', status: 'active' });
  d('school_products', { slug: 'student-diary', name: 'Student Diary', description: 'Official student diary for the session.', price: 2500, category: 'supplies', stock: 200, sku: 'MHS-SUP-002', status: 'active' });
  d('school_library_books', { slug: 'riyad-us-saliheen', title: 'Riyad us-Saliheen', author: 'Imam an-Nawawi', category: 'hadith', language: 'Arabic/English', isbn: '978-9960-850-07-0', available: true, isDigital: true });
  d('school_library_books', { slug: 'basic-science-jss', title: 'Basic Science for JSS', author: 'A. Bello', category: 'textbook', language: 'English', isbn: '978-978-024-001-1', available: true, isDigital: false });
  d('school_wiki_articles', { slug: 'school-history', title: 'School History', content: 'Minhaajulhudaa Islamic School was established to provide sound Islamic and Western education upon the clear path.', category: 'general', status: 'published', views: 0 });
  d('school_wiki_articles', { slug: 'uniform-policy', title: 'Uniform Policy', content: 'The full uniform set is required every school day. Sports wear is permitted on sports days only.', category: 'policy', status: 'published', views: 0 });
  d('school_testimonials', { slug: 'hajia-m-bello', authorName: 'Hajia M. Bello', authorRole: 'Parent', content: 'The teachers are dedicated and the Islamic environment is excellent. BarakALLAHU feekum.', rating: 5, status: 'approved' });
  d('school_testimonials', { slug: 'ust-ibrahim-s', authorName: 'Ust. Ibrahim S.', authorRole: 'Alumnus', content: 'My foundation in Qur\'an and academics came from this school. May ALLAH bless it.', rating: 5, status: 'approved' });
  d('school_messages', { subject: 'Welcome', body: 'Welcome to the Minhaajulhudaa internal messaging system.', fromRole: 'teacher', read: false, sentAt: nowIso() });

  // ═══════════════ MASJID ═══════════════
  d('masjid_pages', { slug: 'about-the-masjid', title: 'About the Masjid', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Minhaajulhudaa Masjid is a house of ALLAH serving the five daily prayers, Jumu\'ah, and classes in Qur\'an and Sunnah.' }] }, order: 1 });
  d('masjid_pages', { slug: 'prayer-info', title: 'Prayer Information', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Iqamah times follow the posted monthly timetable. Jumu\'ah khutbah begins at 1:00 PM.' }] }, order: 2 });
  d('masjid_pages', { slug: 'classes-and-halaqah', title: 'Classes & Halaqah', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Weekend halaqah for children and a weekday tajweed class for sisters — see the announcements for timings.' }] }, order: 3 });
  d('masjid_pages', { slug: 'visit-the-masjid', title: 'Visiting the Masjid', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Visitors are welcome at all prayer times. Please observe the masjid adab.' }] }, order: 4 });
  d('masjid_announcements', { slug: 'jumuah-khateeb-rota', title: 'Jumu\'ah Khateeb Rotation', message: 'The khateeb rotation for this month is posted on the notice board and here. Khutbah begins at 1:00 PM sharp.', active: true, startsAt: nowIso() });
  d('masjid_announcements', { slug: 'ramadan-prep-class', title: 'Ramadan Preparation Class', message: 'A four-week preparation class holds every Sunday after maghrib, in shaa ALLAH.', active: true, startsAt: nowIso() });
  // prayer-times: yesterday + TODAY + tomorrow — camelCase AND snake_case fields on every row
  const ptRow = (date, times) => ({
    date,
    fajr: times.fajr, fajr_iqamah: times.fajrIqamah,
    dhuhr: times.dhuhr, dhuhr_iqamah: times.dhuhrIqamah,
    asr: times.asr, asr_iqamah: times.asrIqamah,
    maghrib: times.maghrib, maghrib_iqamah: times.maghribIqamah,
    isha: times.isha, isha_iqamah: times.ishaIqamah,
    fajrAdhan: times.fajr, fajrIqamah: times.fajrIqamah,
    dhuhrAdhan: times.dhuhr, dhuhrIqamah: times.dhuhrIqamah,
    asrAdhan: times.asr, asrIqamah: times.asrIqamah,
    maghribAdhan: times.maghrib, maghribIqamah: times.maghribIqamah,
    ishaAdhan: times.isha, ishaIqamah: times.ishaIqamah,
    jumuahAdhan: times.jumuahAdhan ?? times.dhuhr, jumuahIqamah: times.jumuahIqamah ?? times.dhuhrIqamah,
  });
  d('masjid_prayer_times', ptRow(dayKey(-1), { fajr: '5:12 AM', fajrIqamah: '5:30 AM', dhuhr: '12:31 PM', dhuhrIqamah: '1:00 PM', asr: '3:47 PM', asrIqamah: '4:15 PM', maghrib: '6:19 PM', maghribIqamah: '6:25 PM', isha: '7:44 PM', ishaIqamah: '8:15 PM' }));
  d('masjid_prayer_times', ptRow(dayKey(0), { fajr: '5:10 AM', fajrIqamah: '5:30 AM', dhuhr: '12:30 PM', dhuhrIqamah: '1:00 PM', asr: '3:45 PM', asrIqamah: '4:15 PM', maghrib: '6:20 PM', maghribIqamah: '6:25 PM', isha: '7:45 PM', ishaIqamah: '8:15 PM' }));
  d('masjid_prayer_times', ptRow(dayKey(1), { fajr: '5:09 AM', fajrIqamah: '5:30 AM', dhuhr: '12:30 PM', dhuhrIqamah: '1:00 PM', asr: '3:44 PM', asrIqamah: '4:15 PM', maghrib: '6:21 PM', maghribIqamah: '6:25 PM', isha: '7:46 PM', ishaIqamah: '8:15 PM' }));
  d('masjid_events', { slug: 'cleaning-day', title: 'Masjid Cleaning Day', description: 'Community cleaning day after fajr — bring your gloves.', startDate: nowIso(), location: 'Main hall' });
  d('masjid_events', { slug: 'guest-khateeb', title: 'Guest Khateeb Jumu\'ah', description: 'A guest khateeb delivers the Jumu\'ah khutbah this week.', startDate: nowIso(), location: 'Main hall' });
  d('masjid_audios', { slug: 'khutbah-importance-of-salah', title: 'The Importance of as-Salah', speaker: 'Imam AbdurRahman', audioUrl: 'https://cdn.minhaajulhudaa.com/masjid/khutbah-importance-of-salah.mp3', category: 'khutbah', date: nowIso(), status: 'active' });
  d('masjid_audios', { slug: 'tafsir-session-surah-al-fatiha', title: 'Tafsir Session — Surah al-Faatihah', speaker: 'Ustadh Ridwanullah', audioUrl: 'https://cdn.minhaajulhudaa.com/masjid/tafsir-al-fatiha.mp3', category: 'tafsir', date: nowIso(), status: 'active' });
  d('masjid_videos', { slug: 'how-to-perform-wudu', title: 'How to Perform Wudu', speaker: 'Imam AbdurRahman', videoUrl: 'https://cdn.minhaajulhudaa.com/masjid/how-to-perform-wudu.mp4', date: nowIso(), status: 'active' });
  d('masjid_videos', { slug: 'story-of-the-companions', title: 'Stories of the Companions', speaker: 'Ustadh Ridwanullah', videoUrl: 'https://cdn.minhaajulhudaa.com/masjid/stories-of-the-companions.mp4', date: nowIso(), status: 'active' });
  d('masjid_books', { slug: 'fortress-of-the-muslim', title: 'Fortress of the Muslim', author: 'Darussalam', description: 'A compact collection of authentic adhkar for daily life.', category: 'adhkar', downloadUrl: 'https://cdn.minhaajulhudaa.com/masjid/fortress-of-the-muslim.pdf' });
  d('masjid_books', { slug: 'three-fundamental-principles', title: 'The Three Fundamental Principles', author: 'Shaykh Muhammad ibn AbdulWahhab', description: 'Thalaathatul-Usool with explanations for beginners.', category: 'aqeedah', downloadUrl: 'https://cdn.minhaajulhudaa.com/masjid/three-fundamental-principles.pdf' });
  d('masjid_blog_posts', { slug: 'adab-of-the-masjid', title: 'The Adab of the Masjid', excerpt: 'Simple manners that preserve the honor of the house of ALLAH.', content: 'Entering with the right foot, praying the greeting of the masjid, and keeping silence during the khutbah are from the adab of the masjid.', status: 'published', publishedAt: nowIso() });
  d('masjid_blog_posts', { slug: 'benefit-of-congregational-prayer', title: 'The Benefit of Congregational Prayer', excerpt: 'Why the prayer in congregation outweighs the prayer alone.', content: 'The prayer in congregation is twenty-seven degrees better than the prayer prayed alone — construct your rows and come early.', status: 'published', publishedAt: nowIso() });
  d('masjid_blog_posts', { slug: 'month-of-the-quran', title: 'Preparing for the Month of the Qur\'an', excerpt: 'Practical steps to meet Ramadan with the Book of ALLAH.', content: 'Begin a daily portion now, review with a partner, and register for the masjid Ramadan tafsir series.', status: 'published', publishedAt: nowIso() });
  d('masjid_gallery', { slug: 'ramadan-night-prayers', title: 'Ramadan Night Prayers', category: 'ramadan', images: [] });
  d('masjid_gallery', { slug: 'new-wudu-facility', title: 'New Wudu Facility', category: 'facilities', images: [] });
  d('masjid_donation_campaigns', { slug: 'masjid-expansion', title: 'Masjid Expansion Project', description: 'Extending the main hall to accommodate the growing Jumu\'ah congregation.', goalAmount: 5000000, raisedAmount: 1250000, active: true });
  d('masjid_donation_campaigns', { slug: 'wudu-facility-renewal', title: 'Wudu Facility Renewal', description: 'Renewing the wudu stations and drainage before Ramadan.', goalAmount: 1500000, raisedAmount: 480000, active: true });
  d('masjid_donations', { reference: 'MAS-DON-SEED-001', donorName: 'Abdullah Ibrahim', donorEmail: 'abdullah.ibrahim@example.com', amount: 50000, category: 'construction', method: 'bank_transfer', status: 'successful', currency: 'NGN', donatedAt: nowIso() });
  d('masjid_donors', { email: 'abdullah.ibrahim@example.com', name: 'Abdullah Ibrahim', phone: '+234 802 333 4444', totalDonated: 50000, donationCount: 1, status: 'active' });
  d('masjid_live_streams', { slug: 'main-hall-stream', title: 'Main Hall Live Stream', streamUrl: 'https://stream.minhaajulhudaa.com/masjid/main-hall', streamPlatform: 'self-hosted', active: true });
  d('masjid_quran_config', { slug: 'quran-playback-config', name: 'Qur\'an Playback Config', active: true, reciter: 'Mishary Rashid Alafasy', edition: 'quran-uthmani', audioBaseUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy' });
  d('masjid_imams', { slug: 'imam-abdurrahman', name: 'Imam AbdurRahman Yusuf', title: 'Resident Imam', bio: 'Leads the five daily prayers and the weekend halaqah. Graduate of Islamic Law.', photoUrl: '', order: 1 });
  d('masjid_imams', { slug: 'ustadh-ridwanullah', name: 'Ustadh Ridwanullah Ibrahim', title: 'Tafsir Teacher', bio: 'Teaches the weekday tafsir class and tajweed for beginners.', photoUrl: '', order: 2 });

  // ═══════════════ CHARITY ═══════════════
  d('charity_pages', { slug: 'about-charity', title: 'About Minhaajulhudaa Charity', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Minhaajulhudaa Charity delivers water, food, orphan support, education, and emergency relief — with a 100% donation policy on designated campaigns.' }] }, order: 1 });
  d('charity_pages', { slug: 'how-we-work', title: 'How We Work', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Every campaign has a published goal, monthly updates, and a financial report. Beneficiaries are verified before disbursement.' }] }, order: 2 });
  d('charity_pages', { slug: 'zakaat-guide', title: 'Zakaat Guide', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Calculate your zakaat (2.5% on qualifying wealth) and designate it at checkout — zakaat funds are distributed within the year.' }] }, order: 3 });
  d('charity_pages', { slug: 'volunteer-with-us', title: 'Volunteer With Us', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'From well-building oversight to weekend food packing — pick a role and we will train you.' }] }, order: 4 });
  d('charity_campaigns', { slug: 'water-well-kano', title: 'Water Well — Kano Community', description: 'A solar-powered borehole serving 400 households with clean water.', category: 'water', goalAmount: 2500000, raisedAmount: 1470000, currency: 'NGN', status: 'active', isUrgent: false });
  d('charity_campaigns', { slug: 'orphans-sponsorship-1447', title: 'Orphan Sponsorship — 1447 Intake', description: 'Monthly sponsorship covering school fees, meals, and healthcare for 60 orphans.', category: 'orphans', goalAmount: 4000000, raisedAmount: 2210000, currency: 'NGN', status: 'active', isUrgent: false });
  d('charity_campaigns', { slug: 'emergency-flood-relief', title: 'Emergency Flood Relief', description: 'Immediate food, shelter kits, and medicine for displaced families.', category: 'shelter', goalAmount: 3000000, raisedAmount: 840000, currency: 'NGN', status: 'active', isUrgent: true, endDate: nowIso() });
  d('charity_campaign_updates', { slug: 'water-well-kano-drilling-started', campaignId: 'water-well-kano', title: 'Drilling has started', content: 'AlhamduliLLAH — drilling reached 60 meters this week. Geophysical survey confirmed a strong aquifer.', postedAt: nowIso() });
  d('charity_campaign_updates', { slug: 'orphans-sponsorship-first-disbursement', campaignId: 'orphans-sponsorship-1447', title: 'First disbursement completed', content: 'School fees for the first 30 children have been paid. Guardians received receipts at the community center.', postedAt: nowIso() });
  d('charity_donations', { reference: 'CHR-DON-SEED-001', donorName: 'Bilkisu Ahmad', donorEmail: 'bilkisu.ahmad@example.com', amount: 150000, category: 'sadaqah', campaignId: 'water-well-kano', method: 'card', status: 'successful', currency: 'NGN', source: 'online', donatedAt: nowIso() });
  d('charity_donations', { reference: 'CHR-DON-SEED-002', donorName: 'Umar Faruk', donorEmail: 'umar.faruk@example.com', amount: 75000, category: 'zakaat', method: 'bank_transfer', status: 'successful', currency: 'NGN', source: 'manual', donatedAt: nowIso() });
  d('charity_donors', { email: 'bilkisu.ahmad@example.com', slug: 'bilkisu-ahmad', name: 'Bilkisu Ahmad', phone: '+234 803 555 6666', totalDonated: 150000, donationCount: 1, status: 'active' });
  d('charity_donors', { email: 'umar.faruk@example.com', slug: 'umar-faruk', name: 'Umar Faruk', phone: '+234 804 777 8888', totalDonated: 75000, donationCount: 1, status: 'active' });
  d('charity_recurring_donations', { reference: 'CHR-REC-SEED-001', donorName: 'Zainab Lawal', donorEmail: 'zainab.lawal@example.com', amount: 20000, frequency: 'monthly', status: 'active', nextChargeAt: nowIso() });
  d('charity_volunteers', { slug: 'sadiya-omar', name: 'Sadiya Omar', email: 'sadiya.omar@example.com', phone: '+234 805 999 0000', role: 'Food packing', skills: ['logistics', 'teaching'], availability: 'Weekends', motivation: 'To serve the community for the sake of ALLAH.', status: 'pending', joinedAt: nowIso(), hoursLogged: 0 });
  d('charity_volunteer_roles', { slug: 'weekend-food-packing', title: 'Weekend Food Packing', description: 'Pack and distribute food parcels every Saturday morning.', commitment: '3 hours weekly', slots: 20, active: true });
  d('charity_volunteer_roles', { slug: 'well-project-oversight', title: 'Well Project Oversight', description: 'Visit project sites, verify progress, and file photo reports.', commitment: 'Twice monthly', slots: 4, active: true });
  d('charity_beneficiaries', { slug: 'kano-rural-community', name: 'Kano Rural Community', category: 'water', location: 'Kano State', description: '400 households without a clean water source within 3km.', status: 'active' });
  d('charity_beneficiaries', { slug: 'idp-families-north-east', name: 'Displaced Families — North East', category: 'emergency', location: 'Borno State', description: 'Displaced families receiving monthly food and shelter kits.', status: 'active' });
  d('charity_impact_metrics', { metricKey: 'wells_built', metricLabel: 'Water Wells Built', value: 34, unit: 'wells', icon: 'droplet' });
  d('charity_impact_metrics', { metricKey: 'orphans_supported', metricLabel: 'Orphans Supported', value: 512, unit: 'children', icon: 'heart' });
  d('charity_impact_metrics', { metricKey: 'food_parcels', metricLabel: 'Food Parcels Distributed', value: 9480, unit: 'parcels', icon: 'package' });
  d('charity_success_stories', { slug: 'aisha-returns-to-school', title: 'Aisha Returns to School', content: 'After her father lost his job, Aisha was close to dropping out. The orphan sponsorship covered her fees and books — she now leads her class in Qur\'an.', status: 'published', publishedAt: nowIso() });
  d('charity_success_stories', { slug: 'clean-water-for-dutse', title: 'Clean Water for Dutse', content: 'The new borehole ended the three-kilometer walk for water. Cholera cases in the ward dropped to zero this season.', status: 'published', publishedAt: nowIso() });
  d('charity_testimonials', { slug: 'hajia-nuhu', name: 'Hajia Nuhu', authorName: 'Hajia Nuhu', authorRole: 'Beneficiary guardian', content: 'The support arrived exactly when we had nothing. May ALLAH reward every donor.', rating: 5, isFeatured: true, status: 'approved' });
  d('charity_testimonials', { slug: 'mallam-igbo', name: 'Mallam Igbo', authorName: 'Mallam Igbo', authorRole: 'Community leader', content: 'They verified our needs first, then delivered — transparent and respectful.', rating: 5, isFeatured: false, status: 'approved' });
  d('charity_blog_posts', { slug: 'your-zakaat-this-year', title: 'Your Zakaat This Year', excerpt: 'Where your zakaat went last cycle, and what is planned next.', content: 'Zakaat funds supported 128 families with direct cash assistance and settled the school fees of 46 children.', status: 'published', publishedAt: nowIso() });
  d('charity_blog_posts', { slug: 'volunteer-diary-dutse', title: 'Volunteer Diary — Dutse', excerpt: 'A week on site with the well crew.', content: 'The crew works from fajr to asr. Community elders rotate the pump maintenance rota.', status: 'published', publishedAt: nowIso() });
  d('charity_blog_posts', { slug: 'ramadan-food-drive', title: 'Ramadan Food Drive', excerpt: 'Our annual drive needs 2,000 parcels this year.', content: 'Each parcel feeds a family of five for ten days. Sponsor a parcel for NGN 18,000.', status: 'published', publishedAt: nowIso() });
  d('charity_faq', { slug: 'is-my-donation-zakaat-eligible', question: 'Is my donation zakaat-eligible?', answer: 'Campaigns marked zakaat are distributed within the hijri year to eligible recipients.', category: 'donations', order: 1 });
  d('charity_faq', { slug: 'do-you-take-admin-fees', question: 'Do you take admin fees?', answer: 'Designated campaigns run on a 100% donation policy. Unrestricted gifts may support operations, and this is always disclosed.', category: 'donations', order: 2 });
  d('charity_faq', { slug: 'can-i-give-anonymously', question: 'Can I give anonymously?', answer: 'Yes — tick “give anonymously” at checkout and your name is hidden from public lists.', category: 'donations', order: 3 });
  d('charity_faq', { slug: 'how-do-i-volunteer', question: 'How do I volunteer?', answer: 'Submit the volunteer form on this site; our team matches you to a role and invites you to orientation.', category: 'volunteering', order: 4 });
  d('charity_partners', { slug: 'global-ummah-relief', name: 'Global Ummah Relief', website: 'https://example.org/global-ummah-relief', description: 'Co-funds water infrastructure projects.', status: 'active' });
  d('charity_partners', { slug: 'kano-state-agency', name: 'Kano State Water Agency', website: 'https://example.gov.ng', description: 'Technical review and borehole licensing partner.', status: 'active' });
  d('charity_products', { slug: 'sadaqah-pack', title: 'Sadaqah Pack — Family of Five', name: 'Sadaqah Pack — Family of Five', description: 'A food parcel sponsored in your name and distributed weekly.', price: 18000, stockQuantity: 500, sku: 'CHR-PRD-001', status: 'active' });
  d('charity_products', { slug: 'plant-a-tree', title: 'Plant a Tree — Sahel Greenbelt', name: 'Plant a Tree — Sahel Greenbelt', description: 'One sapling, planted and watered for a full season.', price: 3500, stockQuantity: 2000, sku: 'CHR-PRD-002', status: 'active' });
  d('charity_orders', { orderNumber: 'CHR-ORD-SEED-001', reference: 'CHR-ORD-SEED-001', customerName: 'Hauwa Sule', customerEmail: 'hauwa.sule@example.com', status: 'awaiting_payment', total: 54000, items: [{ name: 'Sadaqah Pack — Family of Five', price: 18000, quantity: 3 }] });
  d('charity_reports', { slug: 'annual-report-1446', title: 'Annual Financial Report — 1446', period: 'annual', year: 1446, fileUrl: 'https://cdn.minhaajulhudaa.com/charity/reports/annual-1446.pdf', summary: 'Total income NGN 48.2M; program spend 91%; audit filed.' });

  // ═══════════════ TRAVELS ═══════════════
  d('travels_pages', { slug: 'about-travels', title: 'About Minhaajulhudaa Travels', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Deen-first umrah and tour packages: verified hotels near the Haram, knowledgeable group leads, and clear pricing.' }] }, order: 1 });
  d('travels_pages', { slug: 'umrah-guide', title: 'Umrah Guide', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Ihram, talbiyah, tawaf, sa\'i, and halaq — a step-by-step guide with the mas\'alaat you will actually face.' }] }, order: 2 });
  d('travels_pages', { slug: 'visa-and-documents', title: 'Visa & Documents', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'A passport valid for six months, vaccination certificates, and passport photographs — we process the rest.' }] }, order: 3 });
  d('travels_pages', { slug: 'terms-and-conditions', title: 'Terms & Conditions', status: 'published', content: { blocks: [{ type: 'paragraph', text: 'Deposit, balance, cancellation, and refund terms are listed here before you book.' }] }, order: 4 });
  d('travels_packages', { slug: 'umrah-economy-1447', title: 'Umrah Economy — 1447', description: '12 nights in Makkah and Madinah with shared transfers and daily breakfast.', type: 'umrah', tier: 'economy', basePrice: 1450000, currency: 'NGN', durationDays: 12, includes: ['Visa processing', 'Return flights', 'Hotel near Haram (shared)', 'Daily breakfast', 'Group lead'], status: 'active', featured: false });
  d('travels_packages', { slug: 'umrah-premium-ramadan-1447', title: 'Umrah Premium — Ramadan 1447', description: '14 nights, 4-star hotels steps from the Haram, private transport, guided tawaf.', type: 'umrah', tier: 'premium', basePrice: 2950000, currency: 'NGN', durationDays: 14, includes: ['Visa processing', 'Return flights', '4-star Haram-view hotel', 'Private transport', 'Guided rituals', 'Suhoor & iftar'], status: 'active', featured: true });
  d('travels_packages', { slug: 'istanbul-heritage-tour', title: 'Istanbul Islamic Heritage Tour', description: '8 days through the masjids and museums of the Ottoman capital.', type: 'tour', tier: 'standard', basePrice: 1850000, currency: 'NGN', durationDays: 8, includes: ['Visa support', 'Return flights', 'City hotel', 'Daily guided tours'], status: 'active', featured: false });
  d('travels_itineraries', { slug: 'umrah-economy-1447-day1', packageId: 'umrah-economy-1447', day: 1, title: 'Arrival in Jeddah → Makkah', description: 'Meet the group lead, ihram briefing, transfer to the Makkah hotel, first umrah.', meals: 'Dinner' });
  d('travels_itineraries', { slug: 'umrah-economy-1447-day2', packageId: 'umrah-economy-1447', day: 2, title: 'Makkah — Ibadah day', description: 'Fajr at the Haram, free worship, optional ziyarah after asr.', meals: 'Breakfast' });
  d('travels_itineraries', { slug: 'umrah-premium-ramadan-day1', packageId: 'umrah-premium-ramadan-1447', day: 1, title: 'Arrival & Check-in', description: 'Airport meet-and-greet, check-in at the Haram-view hotel, suhoor briefing.', meals: 'Suhoor, Iftar' });
  d('travels_itineraries', { slug: 'istanbul-heritage-day1', packageId: 'istanbul-heritage-tour', day: 1, title: 'Arrival in Istanbul', description: 'Hotel check-in, evening walk to the Blue Masjid for isha.', meals: 'Dinner' });
  d('travels_customers', { email: 'khadija.travels@example.com', name: 'Khadija Bello', phone: '+234 806 121 3131', nationality: 'Nigerian', totalBookings: 1, totalSpent: 1450000, firstBookingAt: nowIso(), lastBookingAt: nowIso() });
  d('travels_pricing_rules', { slug: 'ramadan-peak-umrah', name: 'Ramadan peak season surcharge', packageId: 'umrah-premium-ramadan-1447', ruleType: 'surcharge', adjustment: 10, startDate: nowIso(), endDate: nowIso(), active: true });
  d('travels_pricing_rules', { slug: 'early-bird-umrah-economy', name: 'Early-bird discount (60+ days)', packageId: 'umrah-economy-1447', ruleType: 'discount', adjustment: 5, startDate: nowIso(), endDate: nowIso(), active: true });
  d('travels_availability', { slug: 'umrah-economy-march-departure', packageId: 'umrah-economy-1447', date: dayKey(45), seatsTotal: 40, seatsBooked: 12, status: 'open' });
  d('travels_availability', { slug: 'istanbul-tour-april-departure', packageId: 'istanbul-heritage-tour', date: dayKey(60), seatsTotal: 25, seatsBooked: 3, status: 'open' });
  d('travels_reviews', { slug: 'umrah-economy-review-1', packageId: 'umrah-economy-1447', authorName: 'Ibrahim Kabir', rating: 5, content: 'The group lead knew every mas\'alah we needed. Hotels were clean and close.', status: 'approved', moderatedAt: nowIso() });
  d('travels_reviews', { slug: 'istanbul-tour-review-1', packageId: 'istanbul-heritage-tour', authorName: 'Amina Zakari', rating: 4, content: 'Beautiful tour; the Ayub Sultan visit was the highlight of my year.', status: 'approved', moderatedAt: nowIso() });
  d('travels_blog_posts', { slug: 'packing-for-umrah', title: 'Packing for Umrah — A Short List', excerpt: 'Everything you actually need, and what to leave home.', content: 'Two ihrams, comfortable sandals, a small Qur\'an, medication in original packs, and patience in abundance.', status: 'published', publishedAt: nowIso() });
  d('travels_blog_posts', { slug: 'choosing-your-umrah-package', title: 'Choosing Your Umrah Package', excerpt: 'Economy, standard, or premium — what the differences really mean.', content: 'Distance to the Haram drives most of the price difference. We publish walking times for every hotel we use.', status: 'published', publishedAt: nowIso() });
  d('travels_resources', { slug: 'umrah-checklist-pdf', title: 'Umrah Checklist (PDF)', resourceType: 'pdf', fileUrl: 'https://cdn.minhaajulhudaa.com/travels/umrah-checklist.pdf', description: 'Printable checklist covering documents, clothing, and adhkar.' });
  d('travels_resources', { slug: 'dua-pocket-guide', title: 'Travel Du\'a Pocket Guide', resourceType: 'pdf', fileUrl: 'https://cdn.minhaajulhudaa.com/travels/dua-pocket-guide.pdf', description: 'Authentic travel duas with transliteration.' });
  d('travels_courses', { slug: 'umrah-rituals-course', title: 'Umrah Rituals Crash Course', description: 'Six short lessons covering ihram to halaq with the evidences.', status: 'published', price: 0 });
  d('travels_lessons', { slug: 'umrah-rituals-l1', courseId: 'umrah-rituals-course', title: 'Ihram and the Mawaqit', content: 'Where the mawaqit are, what becomes forbidden in ihram, and the intention.', order: 1 });
  d('travels_lessons', { slug: 'umrah-rituals-l2', courseId: 'umrah-rituals-course', title: 'Tawaf and Sa\'i', content: 'The seven circuits, raml, and the sa\'i between Safa and Marwah.', order: 2 });
  d('travels_gallery', { slug: 'haram-at-fajr', title: 'The Haram at Fajr', imageUrl: 'https://cdn.minhaajulhudaa.com/travels/haram-at-fajr.jpg', order: 1 });
  d('travels_gallery', { slug: 'blue-masjid-interior', title: 'Blue Masjid Interior', imageUrl: 'https://cdn.minhaajulhudaa.com/travels/blue-masjid.jpg', order: 2 });
  d('travels_inquiries', { slug: 'group-inquiry-madrasa-trip', name: 'Ust. AbdulMalik', email: 'abdulmalik@example.com', phone: '+234 807 414 5151', packageSlug: 'umrah-economy-1447', message: 'We want to bring 18 senior students for umrah in the next term break — group rates?', status: 'new' });

  return docs;
}

function identityOf(col, doc) {
  const explicit = IDENTITY_FIELD[col];
  if (explicit && doc[explicit] !== undefined && doc[explicit] !== null && doc[explicit] !== '') return [explicit, doc[explicit]];
  for (const f of ['slug', 'email', 'studentId', 'staffId', 'sku', 'isbn', 'invoiceNumber', 'reference', 'orderNumber', 'applicationId', 'bookingNumber', 'metricKey', 'date', 'name', 'title', 'question', 'subject']) {
    if (doc[f] !== undefined && doc[f] !== null && doc[f] !== '') return [f, doc[f]];
  }
  return null;
}

async function main() {
  const docs = buildSeed();
  const collections = SCHEMAS.length;
  if (DRY) {
    console.log(`[dry-run] would ensure ${collections} collections and seed ${docs.length} documents:`);
    for (const [col] of SCHEMAS) console.log(`  collection: ${col}`);
    for (const { col, doc } of docs.slice(0, 14)) console.log(`  ${col}: ${doc.slug ?? doc.studentId ?? doc.email ?? doc.sku ?? doc.metricKey ?? doc.date ?? doc.name ?? doc.title ?? doc.reference ?? doc.orderNumber ?? doc.staffId ?? doc.applicationId ?? '(doc)'}`);
    console.log(`  ... and ${Math.max(docs.length - 14, 0)} more`);
    console.log('[dry-run] admins would be seeded: withridwanullah@gmail.com (super_admin, ADMIN_PASSWORD), admin@minhaajulhudaa.com (super_admin, ADMIN_SEED_PASSWORD ?? ChangeMe@2026), schooladmin@minhaajulhudaa.com (platform_admin: school)');
    return;
  }

  console.log(`Ensuring ${collections} collections on ${projectId} (${collections - 2} spec collections + transactions ledger + email_logs) ...`);
  let ensureFailed = 0;
  for (const [name, fields] of SCHEMAS) {
    try { await lb.ensureCollection(name, fields); console.log(`  ok: ${name}`); }
    catch (e) { ensureFailed++; console.error(`  FAILED: ${name}: ${String(e?.message ?? e).slice(0, 120)}`); }
  }

  // password hashes (owner directive + seed admin)
  const adminPassword = process.env.ADMIN_PASSWORD ?? 'Laailaaha-illa-ALLAH1';
  const seedAdminPassword = process.env.ADMIN_SEED_PASSWORD ?? 'ChangeMe@2026';
  for (const { col, doc } of docs) {
    if (col === 'platform_admins' && doc.passwordHash === '__SCRYPT_ADMIN__') doc.passwordHash = await hashPassword(adminPassword);
    if (col === 'platform_admins' && doc.passwordHash === '__SCRYPT_SEED_ADMIN__') doc.passwordHash = await hashPassword(seedAdminPassword);
  }

  console.log(`Seeding ${docs.length} documents (idempotent by unique identity fields) ...`);
  let created = 0, skipped = 0, failed = 0;
  for (const { col, doc } of docs) {
    const identity = identityOf(col, doc);
    try {
      if (identity) {
        const [idField, value] = identity;
        const res = await lb.query(col, { filter: { field: idField, op: 'eq', value }, limit: 1 });
        if (res.data?.length) { skipped++; continue; }
      }
      await lb.insert(col, doc);
      created++;
    } catch (e) { failed++; console.error(`  FAILED ${col}/${identity?.[1] ?? '(no identity)'}: ${String(e?.message ?? e).slice(0, 140)}`); }
  }
  console.log(`Seed complete: ensured=${collections} (failed=${ensureFailed}) created=${created} skipped(existing)=${skipped} failed=${failed}`);
}

main().catch((e) => { console.error(String(e?.stack ?? e)); process.exit(1); });
