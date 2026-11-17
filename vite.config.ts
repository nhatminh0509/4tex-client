import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Ties the browser-side page cache to this build, so data saved by older code (possibly shaped
  // differently) is not shown after an update.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
