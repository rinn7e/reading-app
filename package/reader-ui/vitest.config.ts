import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    // The prelude imports `fp-ts/lib/*` with no extension, which Node
    // cannot resolve outside Vite; the drawer of the overlays imports the
    // prelude, and its CSS
    server: {
      deps: {
        inline: ['fp-ts', '@rinn7e/tea-cup-prelude', '@rinn7e/tea-cup-drawer'],
      },
    },
  },
})
