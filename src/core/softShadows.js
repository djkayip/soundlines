import { ShaderChunk } from 'three';
import { quality } from './quality.js';

/**
 * Three has given up PCFSoftShadowMap; what it calls PCFShadowMap looks at five spots, too few for a wide soft edge.
 * Here there are as many as the device can afford, spread evenly, so the edge is soft without grain.
 */
export function softenShadows() {
  const { taps } = quality, five = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[^;]*;/;
  if (taps === 5) return;
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  if (!five.test(chunk)) { console.warn('soft shadows: three has changed, its own filter is used'); return; }
  ShaderChunk.shadowmap_pars_fragment = chunk.replace(five, `shadow = 0.;
    for (int i = 0; i < ${taps}; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, ${taps}, phi) * radius, shadowCoord.z));
    shadow /= ${taps}.;`);
}
