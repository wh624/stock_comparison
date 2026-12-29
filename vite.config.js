import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { quotesMiddleware } from './server/quotes.js'

function registerQuotes(server) {
  server.middlewares.use(quotesMiddleware)
}

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'renderer', test: /node_modules[\\/]zrender[\\/]/ },
            { name: 'charts', test: /node_modules[\\/]echarts[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    vue(),
    {
      name: 'stock-quotes',
      apply: (_, { mode }) => mode !== 'pages',
      configureServer: registerQuotes,
      configurePreviewServer: registerQuotes,
    },
  ],
})
