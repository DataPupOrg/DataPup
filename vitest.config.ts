import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer')
    }
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}']
  }
})
