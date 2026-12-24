import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Chat requests go to the local API server, which holds the API keys.
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
});
