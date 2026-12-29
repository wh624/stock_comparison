import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:5198',
    channel: process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5198 --strictPort',
    url: 'http://127.0.0.1:5198',
  },
})
