import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5212,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4212',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:4212',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5212,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4212',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:4212',
        changeOrigin: true,
      },
    },
  },
});
