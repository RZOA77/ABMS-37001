import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { defineConfig } from 'vite'
import { nitro } from 'nitro/vite'
import viteReact from '@vitejs/plugin-react'

// Order matters: the React plugin must come after the Start plugin.
export default defineConfig({
  plugins: [tanstackStart(), nitro(), viteReact()],
  build: {
    // Security checklist item 10: no browser source maps in production.
    sourcemap: false,
  },
})
