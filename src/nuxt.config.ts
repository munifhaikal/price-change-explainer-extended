// Price Change Explainer Extended: Nuxt 4 single project (pages + server API). Production build:
// `npm run build` then `npm start` (node .output/server/index.mjs). Settings come from the
// environment (see ../.env.example), never from this file.
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: false, // signed-in business pages; the server renders the shell and the API does the work
  modules: ['@nuxt/eslint'],
  devtools: { enabled: false },
  telemetry: false,
  app: {
    head: {
      title: 'Price Change Explainer',
      htmlAttrs: { lang: 'en' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Supplier price submissions, approvals and explained product cost changes' },
        { name: 'robots', content: 'noindex' },
      ],
      script: [{ src: '/theme.js' }],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  css: ['~/assets/main.css'],
  typescript: { strict: true },
  nitro: {
    preset: 'node-server',
    // node:sqlite is part of Node.js itself (22.13+), so nothing native has to be bundled
    externals: { external: ['node:sqlite'] },
  },
  vite: { build: { sourcemap: false } },
})
