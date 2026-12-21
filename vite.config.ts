import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Fire TV WebViews can be a few years behind desktop Chrome.
  build: { target: 'chrome66' },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
