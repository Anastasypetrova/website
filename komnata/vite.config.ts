import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs in `npm run worker:dev` on port 8787.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
