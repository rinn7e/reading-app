import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The release the build stamps (`vite.config.ts`), for the modules the
  // tests import
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
    __APP_COMMIT__: JSON.stringify(null),
    __BUILD_DATE__: JSON.stringify('2026-01-01T00:00:00.000Z'),
  },
  test: {
    environment: 'jsdom',
    // The prelude imports `fp-ts/lib/*` with no extension, which Node
    // cannot resolve outside Vite; the drawer imports the prelude, and its
    // CSS
    server: {
      deps: {
        inline: ['fp-ts', '@rinn7e/tea-cup-prelude', '@rinn7e/tea-cup-drawer'],
      },
    },
  },
})
