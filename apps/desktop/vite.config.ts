import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    electron([
      {
        entry: 'electron/main.ts',
        vite: {
          build: {
            emptyOutDir: false,
            // The plugin merges library format arrays with its ESM default.
            // Use one explicit CommonJS output for both watch and production.
            lib: { entry: 'electron/main.ts' },
            rolldownOptions: {
              external: ['node-pty', 'uiohook-napi', '@vscode/ripgrep', 'quickjs-emscripten', '@xterm/headless'],
              output: [{ format: 'cjs', entryFileNames: 'main.cjs', chunkFileNames: '[name]-[hash].cjs' }],
            },
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart: ({ reload }) => reload(),
        vite: {
          build: {
            emptyOutDir: false,
            lib: { entry: 'electron/preload.ts' },
            rolldownOptions: {
              output: [{ format: 'cjs', entryFileNames: 'preload.cjs', codeSplitting: false }],
            },
          },
        },
      },
    ]),
  ],
})
