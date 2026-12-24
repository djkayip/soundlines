import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build can be hosted from any sub-path.
  base: './',
  assetsInclude: ['**/*.geojson', '**/*.tif', '**/*.tiff'],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
