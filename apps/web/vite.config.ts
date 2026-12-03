import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backendTarget = process.env.VITE_DEV_API_TARGET || 'http://127.0.0.1:3000';
const collabTarget = process.env.VITE_DEV_COLLAB_TARGET || 'http://127.0.0.1:1234';

const gatewayProxy = {
  '/api': {
    target: backendTarget,
    changeOrigin: true,
  },
  '/health': {
    target: backendTarget,
    changeOrigin: true,
  },
  '/collab': {
    target: collabTarget,
    ws: true,
    changeOrigin: true,
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['yjs', 'react', 'react-dom', '@tiptap/core', '@tiptap/pm'] },
  server: {
    host: true,
    port: 5173,
    proxy: gatewayProxy,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: gatewayProxy,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-tiptap': ['@tiptap/react', '@tiptap/starter-kit', '@tiptap/extension-collaboration', '@tiptap/extension-collaboration-caret'],
          'vendor-yjs': ['yjs', '@hocuspocus/provider'],
          'vendor-katex': ['katex'],
          'vendor-syntax': ['lowlight', '@tiptap/extension-code-block-lowlight'],
        },
      },
    },
  },
});
