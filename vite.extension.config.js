import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const dir = import.meta.dirname

export default defineConfig({
  root: resolve(dir, 'extension'),
  publicDir: resolve(dir, 'extension/public'),
  base: './',
  build: {
    outDir: resolve(dir, 'dist-extension'),
    emptyOutDir: true,
    target: 'chrome120',
    rollupOptions: {
      input: {
        dashboard: resolve(dir, 'extension/dashboard.html'),
        sidepanel: resolve(dir, 'extension/sidepanel.html'),
        popup: resolve(dir, 'extension/popup.html'),
        background: resolve(dir, 'extension/src/background.js'),
        content: resolve(dir, 'extension/src/content.js'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background' || chunk.name === 'content'
            ? '[name].js'
            : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
})
