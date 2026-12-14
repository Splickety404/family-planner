import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative paths let the app work under any GitHub Pages address.
export default defineConfig({ base: './', plugins: [react()], server: { port: 5173, strictPort: true } })
