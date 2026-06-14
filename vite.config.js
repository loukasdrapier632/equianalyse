import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Le front parle uniquement à NOTRE serveur (/api). En dev, Vite proxe vers
// l'Express local (:8787) qui gère PMU + scrapers. En prod, Express sert dist/.
export default defineConfig({
  plugins: [react()],
  server: {
    // Écoute sur toutes les interfaces (IPv4 + IPv6) : sinon Vite ne bind que [::1]
    // et localhost résolu en 127.0.0.1 (Chrome/Windows) ne répond pas. Expose aussi
    // sur le réseau local (test iPhone via l'IP du PC).
    host: true,
    proxy: {
      // 127.0.0.1 (pas localhost) pour viser l'Express en IPv4 de façon fiable.
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
})
