import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative asset paths, so the built page works from any folder of a static host.
  base: './',
  plugins: [react()],
})
