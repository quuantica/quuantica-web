import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import RadioPlayer from '@/components/RadioPlayer';

const texto = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--rq-texto' });
const dial = Barlow_Condensed({ subsets: ['latin'], weight: ['500', '600'], variable: '--rq-dial' });

export const metadata: Metadata = {
  title: { absolute: 'Radio-Quuantica' },
  description: 'Emisoras',
  manifest: '/radio-manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Radio-Q' },
  icons: { icon: '/radio-192.png', apple: '/radio-192.png' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#10262B', width: 'device-width', initialScale: 1 };

export default function EmisorasPage() {
  return <div className={`${texto.variable} ${dial.variable}`}><RadioPlayer /></div>;
}
