import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { ThemeProvider } from '@/context/ThemeContext';
import { AuthProvider } from '@/context/AuthContext';
import { Toaster } from 'react-hot-toast';

/* Anek Latin (Ek Type, Mumbai; SIL Open Font License). Served with the site, so
   there is no request to Google and no flash of another font. */
const anek = localFont({
  src: '../fonts/AnekLatin.woff2',
  variable: '--font-anek',
  weight: '100 800',
  display: 'swap',
  declarations: [{ prop: 'font-stretch', value: '75% 125%' }],
});

export const metadata: Metadata = {
  title: 'YesEditor: captions for every desi language',
  description: 'Upload a video and get styled, editable captions in Hindi, Tamil, Bengali, Punjabi and more, in native script or Roman. Made by desi creators, for desi creators.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${anek.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AuthProvider>
            {children}
            <Toaster
              position="top-center"
              toastOptions={{
                style: {
                  background: 'var(--card)',
                  color: 'var(--text)',
                  border: '1px solid var(--border)',
                },
              }}
            />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
