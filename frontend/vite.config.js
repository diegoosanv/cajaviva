import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icono-cajaviva.svg',
        'brand/pey-codi-oscuro.svg',
        'brand/pey-codi-claro.svg'
      ],
      manifest: {
        name: 'CajaViva - Punto de cobro instantaneo',
        short_name: 'CajaViva',
        description:
          'Punto de cobro instantaneo sin comisiones para comercios en Mexico. Impulsado por CoDi via el API de pey.',
        theme_color: '#071124',
        background_color: '#071124',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'es-MX',
        start_url: '/caja',
        icons: [
          {
            src: '/icono-cajaviva.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/webhooks\//, /^\/verify\//]
      }
    })
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/webhooks': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/verify': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    }
  }
});
