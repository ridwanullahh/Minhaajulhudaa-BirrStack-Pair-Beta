// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// BismiLLAH — CF Pages ZERO-WORKER static frontend (fleet pair contract).
// The static shell ships from Cloudflare Pages (no _worker.js, no functions,
// no prerendered DATA); ALL dynamic data is fetched live at RUNTIME from the
// BirrStack Server pair backend via /app-config.js API_BASE. Forms, auth and
// admin operate client-side against the fleet API (tokens in JSON body).
const SITE = process.env.SITE_BASE || process.env.PUBLIC_SITE_URL || 'https://minhaajulhudaa.pages.dev';

export default defineConfig({
  site: SITE,
  output: 'static',
  integrations: [sitemap()],
  vite: {
    plugins: [tailwindcss()],
  },
  prefetch: false,
});
