import { defineConfig } from 'vite'; import { fileURLToPath } from 'node:url'; import { graft } from './growth.js';
// The studio for the pictures of the board: npx vite build -c tools/board/vite.config.js --outDir <dir>
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)), base: './', build: { target: 'es2022', rollupOptions: { input: fileURLToPath(new URL('studio.html', import.meta.url)) } },
  plugins: [{ name: 'body-plans', enforce: 'pre', transform: (code, id) => (id.endsWith('species/StackedDisc.js') ? graft(code, '/growth.js') : undefined) }, { name: 'clear-air', enforce: 'pre', transform(code, id) { 
    if (id.endsWith('atmosphere/mist.js')) return code.replace('- .26 * exp', '- 0. * exp');                                            // no layer of haze at 70 m
    if (id.endsWith('post/PostFX.js')) return code.replace('smoothstep(.16, .62, r2)', '0.').replace('r2 * .004 + rim', 'rim');         // nor dark corners and a lens's fringes, which are for a view, not a strip
  } }],
});
