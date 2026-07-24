import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

// Single source of truth for the Vite build and the Vitest test runner.
// `defineConfig` from `vitest/config` is a superset of Vite's own config, so
// `vite build` / `vite dev` simply ignore the `test` block.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // CSS is intentionally NOT processed in tests (jsdom does not apply
    // styles), which keeps the Tailwind pipeline out of the test path.
    css: false,
    clearMocks: true,
    restoreMocks: true,
  },
});
