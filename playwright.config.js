import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:5198/stock_comparison/',
    channel: process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  },
  webServer: {
    command: 'npm run build:pages && npm run preview -- --mode pages --base /stock_comparison/ --host 127.0.0.1 --port 5198 --strictPort',
    url: 'http://127.0.0.1:5198/stock_comparison/',
  },
})
