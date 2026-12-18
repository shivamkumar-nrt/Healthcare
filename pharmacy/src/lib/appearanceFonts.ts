import {
  IBM_Plex_Sans,
  Inter,
  Inter_Tight,
  JetBrains_Mono,
  Nunito_Sans,
  Open_Sans,
  Poppins,
  Roboto,
  Source_Sans_3,
  Work_Sans,
} from 'next/font/google';

/**
 * The typefaces Settings › Appearance can choose from, self-hosted.
 *
 * A copy of `frontend/src/lib/appearance-fonts.ts`, and it has to be a copy:
 * `next/font/google` is a compile-time transform, so each app declares its own
 * faces. The declarations are identical on purpose — a clinic that picks Work
 * Sans must get the same Work Sans at the counter as in the EMR, not a
 * near-miss from a CDN.
 *
 * Loaded through `next/font`, which downloads the files at build time and
 * serves them from this origin. That also retires the Google Fonts CDN link
 * this app used to carry for Outfit: a request from a pharmacist's browser to a
 * font CDN on every page view is not a call a healthcare product should be
 * making, and not one a customer's DPO should have to explain.
 *
 * `preload: false` on every family is deliberate. All eight are declared so any
 * tenant can select any of them, but only one is ever referenced by
 * `--app-font-family`; without the flag every visitor would download eight
 * typefaces to render one.
 *
 * Each call's arguments must be literals — a shared `const` spread into these
 * fails the build — so the repetition is required rather than careless. Keep
 * the `variable` names in step with `APPEARANCE_FONT_STACKS` in `appearance.ts`.
 */

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-app-inter',
  display: 'swap',
  // The pharmacy's default face (globals.css), so it is the one worth preloading.
  preload: true,
});

/** Headings only (Render-style theme); not a Settings > Appearance choice. */
const interTight = Inter_Tight({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-app-inter-tight',
  display: 'swap',
  preload: false,
});

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-app-poppins',
  display: 'swap',
  preload: false,
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-app-ibm-plex-sans',
  display: 'swap',
  preload: false,
});

const roboto = Roboto({
  subsets: ['latin'],
  variable: '--font-app-roboto',
  display: 'swap',
  preload: false,
});

const openSans = Open_Sans({
  subsets: ['latin'],
  variable: '--font-app-open-sans',
  display: 'swap',
  preload: false,
});

const workSans = Work_Sans({
  subsets: ['latin'],
  variable: '--font-app-work-sans',
  display: 'swap',
  preload: false,
});

const nunitoSans = Nunito_Sans({
  subsets: ['latin'],
  variable: '--font-app-nunito-sans',
  display: 'swap',
  preload: false,
});

const sourceSans3 = Source_Sans_3({
  subsets: ['latin'],
  variable: '--font-app-source-sans-3',
  display: 'swap',
  preload: false,
});

/**
 * The counter's figure face: invoice numbers, batch codes, quantities and
 * amounts (`font-mono`). Client-specified for the pharmacy alongside Inter.
 * Preloaded, unlike the choosable faces above, because the POS always uses it.
 */
const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-app-jetbrains-mono',
  display: 'swap',
});

/**
 * Applied once, on `<html>`.
 *
 * It has to be `<html>` and not `<body>`: `next/font` declares these variables
 * wherever the class lands, while `--app-font-family` is composed at `:root`
 * from `var(--font-app-<family>)`. A variable declared on `<body>` is not
 * visible to a `var()` on `:root`, which makes that declaration invalid at
 * computed-value time — so `font-family` silently inherits the platform stack
 * and the clinic's chosen typeface never renders. Moving the class up is the
 * whole fix; nothing here sets `font-family` itself.
 */
export const appearanceFontClass = [
  inter.variable,
  interTight.variable,
  poppins.variable,
  ibmPlexSans.variable,
  roboto.variable,
  openSans.variable,
  workSans.variable,
  nunitoSans.variable,
  sourceSans3.variable,
  jetBrainsMono.variable,
].join(' ');
