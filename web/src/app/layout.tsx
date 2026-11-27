import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import 'noon-ui/tokens.css';
import 'noon-ui/base.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Obelisk', template: '%s · Obelisk' },
  description: '할 일과 일정을 적어 두면, 미뤘을 때 무엇이 밀리는지 미리 보여 줍니다.',
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
};

// Applies the saved theme before first paint (no flash).
const themeScript = `try{var t=localStorage.getItem('obelisk-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
