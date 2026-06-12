import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Le front parle uniquement à NOTRE serveur (/api). En dev, Vite proxe vers
// l'Express local (:8787) qui gère PMU + scrapers. En prod, Express sert dist/.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
})
