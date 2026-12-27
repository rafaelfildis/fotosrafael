import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Minhas fotos',
    short_name: 'Fotos',
    lang: 'pt-BR',
    start_url: '/',
    display: 'standalone',
    background_color: '#e6ebf0',
    theme_color: '#e6ebf0',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
