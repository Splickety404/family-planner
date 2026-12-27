import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative paths let the app work under any GitHub Pages address.
// Two apps share this site: the planner, and World Builder at /worlds/ with its own icon.
export default defineConfig({ base: './', plugins: [react()], build: { rolldownOptions: { input: ['index.html', 'worlds/index.html'] } }, server: { port: 5173, strictPort: true } })
