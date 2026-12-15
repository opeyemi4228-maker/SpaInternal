import '@fontsource-variable/montserrat';
import '../src/styles.css';
import '../src/login.css';
import '../src/dashboard.css';
import '../src/commerce.css';
import Providers from './providers';

export const metadata = {
  title: { default: 'ESB Brand · Internal', template: '%s · ESB Brand' },
  description: 'ESB Brand internal platform: Derma Aesthetics & Pharmaceuticals, Skincare Kitchen, Rejuvenating Spa & Aesthetics, Dental Clinic and Skin Institute.',
  applicationName: 'ESB Brand Internal',
  icons: { icon: { url: '/favicon.svg', type: 'image/svg+xml' } },
  manifest: '/manifest.webmanifest',
  robots: { index: false, follow: false },
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#1d4a42' };

// Applies the saved light/dark theme before the first paint, so dark mode never flashes white.
const themeScript = `try{var t=JSON.parse(localStorage.getItem('rjv-ops-prefs')||'{}').theme;if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <div id="root">
          <Providers>{children}</Providers>
        </div>
      </body>
    </html>
  );
}
