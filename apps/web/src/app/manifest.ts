import type { MetadataRoute } from 'next';
import { PRODUCT_NAME } from '@northkit/core';

// Installable on phones as a PWA (the offline inspection runner arrives in Sprint 3).
// A manifest can't read CSS variables: the colours mirror the Industrial page (--colour-bg,
// warm off-white) and the charcoal sidebar (K39); the icons keep Hi-Vis Yellow as identity. The icons are made from the BrandCentre mark (northkit/logo).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: PRODUCT_NAME,
    short_name: PRODUCT_NAME,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F4F3EF',
    theme_color: '#252D32',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
