import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    const isProd = mode === 'production';
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), tailwindcss()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      esbuild: {
        // Drop console.log in production for smaller bundle
        drop: isProd ? ['console', 'debugger'] : [],
      },
      build: {
        // Increase chunk size warning limit (jspdf is legitimately large)
        chunkSizeWarningLimit: 600,
        // Use esbuild for faster, smaller minification
        minify: 'esbuild',
        target: 'es2020',
        rollupOptions: {
          output: {
            // Manual chunk splitting for better caching & parallel loading
            manualChunks(id) {
              // Keep Vite's preload & CommonJS helpers in react-vendor so entry doesn't depend on lazy pdf/xlsx chunks
              if (id.includes('preload-helper') || id.includes('commonjsHelpers')) return 'react-vendor';
              if (!id.includes('node_modules')) return;
              // React core
              if (id.includes('/react/') || id.includes('\\react\\') || id.includes('/react-dom/') || id.includes('\\react-dom\\')) return 'react-vendor';
              // Supabase in its own chunk
              if (id.includes('@supabase')) return 'supabase';
              // PDF generation (heavy, lazy-loaded ONLY on export/print)
              if (id.includes('jspdf') || id.includes('autotable') || id.includes('html2canvas') || id.includes('dompurify')) return 'pdf';
              // Excel export (heavy, lazy-loaded ONLY on export)
              if (id.includes('xlsx')) return 'xlsx';
              // Google AI (lazy-loaded ONLY on AI assist)
              if (id.includes('@google/genai')) return 'genai';
            }
          }
        }
      }
    };
});
