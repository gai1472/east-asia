import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  base: './', // 確保本機與 GitHub Pages 子路徑皆可正確加載靜態資源
  server: {
    host: '0.0.0.0', // 允許區域網路其他裝置（如手機）透過 IP 連線
    port: 3000,
  },
});
