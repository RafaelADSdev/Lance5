import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const port = loadEnv(mode, process.cwd(), 'PORT').PORT || 4173;
  return {
    plugins: [react()],
    build: { rolldownOptions: { input: ['index.html', 'resenha.html'] } },
    server: {
      proxy: { '/api': 'http://127.0.0.1:' + port },
    },
  };
});
