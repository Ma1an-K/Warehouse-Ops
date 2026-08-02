import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Frontend suite only. The Supabase DB/integration tests live under
    // supabase/tests/ and run via `npm run test:db` (node env, live local stack).
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
