import type { Metadata } from 'next';
import { headers } from 'next/headers';
import './globals.css';
import { appearanceFontClass } from '@/lib/appearanceFonts';
import { COUNTER_DESCRIPTOR, fetchBrandIdentityForHost } from '@/lib/brandIdentity';
import { ThemeProvider } from '@/lib/themeContext';
import AppBackdrop from '@/components/AppBackdrop';
import MotionEffects from '@/components/MotionEffects';

/**
 * The browser tab, named by the clinic rather than by whoever typed this file.
 *
 * It used to read "Twacha Pharmacy ERP - Klinivate" for every tenant, which is
 * one customer's name shown to all the others. Resolved on the server so the
 * tab is right on the first paint - a title corrected by a client fetch
 * flickers, and is the one piece of chrome a pharmacist sees before anything
 * else has rendered.
 */
export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get('host');
  const identity = await fetchBrandIdentityForHost(host);
  return {
    title: `${identity.metaTitle} ${COUNTER_DESCRIPTOR}`,
    description: `Point of sale, inventory and compliance for ${identity.appName}`,
  };
}

/**
 * The `next/font` variables sit on `<html>`.
 *
 * `--app-font-family` is composed at `:root` from `var(--font-app-<family>)`,
 * so the variables have to be declared on `<html>` for the typeface chosen in
 * the pharmacy's Settings › Appearance to render. Since 23-11-2026 the pharmacy
 * is styled on its own, independent of the EMR, so it no longer mirrors the
 * frontend's `<body>` placement (which leaves the chosen font unapplied there).
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`light ${appearanceFontClass}`}>
      <body className="bg-background text-foreground min-h-screen">
        <ThemeProvider>
          <AppBackdrop />
          <MotionEffects />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
