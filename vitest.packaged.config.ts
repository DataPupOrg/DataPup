import { defineConfig } from 'vitest/config'

// Runs against the app that electron-builder leaves in dist.
export default defineConfig({
  test: {
    include: ['e2e/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000
  }
})
