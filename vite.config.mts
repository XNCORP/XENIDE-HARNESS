import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

const PROD_CSP = "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src 'self' data:;";

function prodCspPlugin() {
  return {
    name: 'xenide-prod-csp',
    apply: 'build' as const,
    transformIndexHtml(html: string) {
      return html.replace(
        /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*"\s*\/?>/i,
        `<meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />`
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), prodCspPlugin()],
  base: './',
  resolve: {
    alias: {
      electron: path.resolve(__dirname, 'tests/mocks/electron.ts'),
      'monaco-editor/esm': path.resolve(__dirname, 'node_modules/monaco-editor/esm'),
    },
  },
  optimizeDeps: {
    exclude: ['monaco-editor'],
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-lucide': ['lucide-react'],
        },
      },
    },
  },
  test: {
    setupFiles: ['./tests/setup.ts'],
  },
});
