import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// https://vite.dev/config/
// The build inlines all scripts and styles into one self-contained dist/index.html.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
})
