import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/e2e/**/*.e2e.spec.ts', 'src/e2e/**/*.e2e.spec.tsx'],
    exclude: ['node_modules/**'],
    globals: false,
  },
});
