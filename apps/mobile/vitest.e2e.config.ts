import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['__tests__/**/*.e2e.spec.ts', '__tests__/**/*.e2e.spec.tsx'],
    exclude: ['node_modules/**'],
    globals: false,
  },
});
