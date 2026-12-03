import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base: the build works on a subdomain and in a subfolder of a site.
// No inlined assets: the Content-Security-Policy in index.html does not allow data: fonts.
export default defineConfig({ base: './', plugins: [react()], build: { chunkSizeWarningLimit: 700, assetsInlineLimit: 0 } })
