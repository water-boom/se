import { defineConfig, type ViteDevServer, type PreviewServer } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { resolveLanOriginForServer } from './lanOrigin';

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
// Only advertise a LAN address Vite actually listens on, never a build machine's address.
function serveLanOrigin(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/__noter_lan_origin', (req, res) => {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    if (!local) {
      res.end(JSON.stringify(''));
      return;
    }
    void resolveLanOriginForServer(server)
      .then((origin) => {
        res.end(JSON.stringify(origin || ''));
      })
      .catch(() => {
        res.end(JSON.stringify(''));
      });
  });
}

export default defineConfig({
  envDir: fileURLToPath(new URL('../../', import.meta.url)),
  plugins: [react(), { name: 'noter-lan-origin', configureServer: serveLanOrigin, configurePreviewServer: serveLanOrigin }],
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
    // The workspace/share import boundaries determine chunks. Manual grouping
    // had placed common React dependencies in the editor vendor, which made
    // the sign-in screen download Tiptap and Yjs before authentication.
  },
});
