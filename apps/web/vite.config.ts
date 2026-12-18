import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    mode === 'practice' && {
      name: 'standalone-practice',
      transformIndexHtml: {
        order: 'pre',
        handler(html: string) {
          return html
            .replace('/src/main.tsx', '/src/playground/entry.tsx')
            .replace(
              '<head>',
              `<head><meta http-equiv="Content-Security-Policy" content="connect-src 'none'; form-action 'none'; object-src 'none'">`,
            );
        },
      },
    },
  ],
}));
