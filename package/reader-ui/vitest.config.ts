import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    // The prelude imports `fp-ts/lib/*` with no extension, which Node
    // cannot resolve outside Vite
    server: { deps: { inline: ['fp-ts', '@rinn7e/tea-cup-prelude'] } },
  },
})
