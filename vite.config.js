import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = `http://localhost:${process.env.API_PORT || 8787}`;

export default defineConfig({
  plugins: [react()],
  server: { port: 5180, open: true, proxy: { '/api': { target: API, changeOrigin: false } } },
  preview: { port: 5181, proxy: { '/api': { target: API, changeOrigin: false } } },
});
