import {
  Geist,
  Geist_Mono,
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
} from "next/font/google";

/**
 * The typefaces Settings › Appearance can choose from, self-hosted.
 *
 * Loaded through `next/font`, which downloads the files at build time and
 * serves them from this origin — no request from a clinic's browser to a font
 * CDN, which is not a call a healthcare product should be making on every page
 * view, and not one a customer's DPO should have to explain.
 *
 * `preload: false` on every family is deliberate and load-bearing. All eight are
 * declared on the root layout so any tenant can select any of them, but only one
 * is ever referenced by `--app-font-family`. Without this flag Next would emit a
 * `<link rel="preload">` for all eight and every visitor would download eight
 * typefaces to render one. With it the `@font-face` rules are inert until a
 * glyph actually needs them, so a tenant pays for exactly the font they chose —
 * and a tenant on the default pays for none.
 *
 * Every family covers weights 300-700, because the settings page offers those
 * five for any choice and a family missing one would silently render the nearest
 * instead of what was picked. The variable families cover the range on their own
 * axis; the two static ones (Poppins, IBM Plex Sans) name the five explicitly.
 *
 * Each call's arguments must be literals. `next/font/google` is a compile-time
 * transform, not a function that runs — a shared `const` spread into these
 * objects fails the build with "Unexpected spread", so the repetition below is
 * required rather than careless. Keep the `variable` names in step with
 * `APPEARANCE_FONT_STACKS` in `appearance.ts`.
 */

/**
 * The house typeface: a neutral grotesk in the spirit of Render's Neue
 * Montreal (which is licensed, so not bundled), with a matching mono for
 * labels. Unlike the tenant-selectable families these are preloaded, because
 * the default stylesheet references them on every page.
 */
const geist = Geist({
  subsets: ["latin"],
  variable: "--font-app-geist",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-app-geist-mono",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-app-inter",
  display: "swap",
  preload: false,
});

// Display face for headlines on the render-style pages (login, signup, site).
const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  preload: false,
});

// Mono face for the small uppercase labels, as in the reference UI.
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-label",
  display: "swap",
  preload: false,
});

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-app-poppins",
  display: "swap",
  preload: false,
});

// The variable font, not a list of weights: for a list, Google now serves
// IBM Plex Sans from a `/l/font?kit=…&skey=…` URL that Turbopack cannot
// resolve ("next/font/google queries have exactly one entry"), which failed
// the production build on 02-11-2026. The variable file covers every weight.
const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  variable: "--font-app-ibm-plex-sans",
  display: "swap",
  preload: false,
});

const roboto = Roboto({
  subsets: ["latin"],
  variable: "--font-app-roboto",
  display: "swap",
  preload: false,
});

const openSans = Open_Sans({
  subsets: ["latin"],
  variable: "--font-app-open-sans",
  display: "swap",
  preload: false,
});

const workSans = Work_Sans({
  subsets: ["latin"],
  variable: "--font-app-work-sans",
  display: "swap",
  preload: false,
});

const nunitoSans = Nunito_Sans({
  subsets: ["latin"],
  variable: "--font-app-nunito-sans",
  display: "swap",
  preload: false,
});

const sourceSans3 = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-app-source-sans-3",
  display: "swap",
  preload: false,
});

/** Applied once, on `<body>`, so any family the tenant picks resolves. */
export const appearanceFontClass = [
  geist.variable,
  geistMono.variable,
  inter.variable,
  interTight.variable,
  jetbrainsMono.variable,
  poppins.variable,
  ibmPlexSans.variable,
  roboto.variable,
  openSans.variable,
  workSans.variable,
  nunitoSans.variable,
  sourceSans3.variable,
].join(" ");
