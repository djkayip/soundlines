import { defineConfig } from 'vite';
import { relay } from './server/local.js';

export default defineConfig({
  // Relative base so the build can be hosted from any sub-path.
  base: './',
  // `npm run dev` lets visitors on this network meet, through the same rules as the relay on the web.
  plugins: [{ name: 'relay', configureServer({ httpServer }) { if (httpServer) relay(httpServer); } }],
  assetsInclude: ['**/*.geojson', '**/*.tif', '**/*.tiff'],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
