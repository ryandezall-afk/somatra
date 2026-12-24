import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
const localEcosystemCore = path.resolve(__dirname, '../ecosystem-core/src/index.ts');

export default defineConfig(() => {
  return {
    clearScreen: false,
    envPrefix: ['VITE_', 'TAURI_ENV_'],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        ...(fs.existsSync(localEcosystemCore)
          ? { '@pos/ecosystem-core': localEcosystemCore }
          : {}),
      },
    },
    server: {
      port: 1424,
      strictPort: true,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
