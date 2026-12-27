import type { Metadata, Viewport } from 'next';
import { Schibsted_Grotesk } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const font = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font', display: 'swap' });

export const metadata: Metadata = {
  title: 'Minhas fotos',
  description: 'Galeria particular de fotos',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e6ebf0' },
    { media: '(prefers-color-scheme: dark)', color: '#111a24' },
  ],
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={font.variable}>
      <body>{children}</body>
    </html>
  );
}
