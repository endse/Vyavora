import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, 'src');

export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      '@': srcRoot,
      // Its built files are CommonJS, which the browser build cannot take apart.
      '@vyavora/contracts': path.resolve(__dirname, '../../packages/contracts/src/index.ts'),
      'next/link': path.resolve(srcRoot, 'lib/next-link-shim.tsx'),
      'next/navigation': path.resolve(srcRoot, 'lib/next-navigation-shim.tsx'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
