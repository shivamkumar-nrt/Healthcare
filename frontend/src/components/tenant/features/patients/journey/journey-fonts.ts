import { IBM_Plex_Mono, IBM_Plex_Sans, Poppins } from "next/font/google";

/**
 * Page-scoped fonts for the Patient Journey record, matching the approved
 * `patient-journey-compact.html` mockup: IBM Plex Sans for body copy, Poppins
 * for headings/controls, IBM Plex Mono for dates, grades and amounts.
 *
 * Exposed as CSS variables and applied under `.journey-scope` rather than
 * swapping the global app font — every other screen keeps its own typography.
 */
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-journey-display",
  display: "swap",
});

// The variable font, not a list of weights: for a list, Google now serves
// IBM Plex Sans from a `/l/font?kit=…&skey=…` URL that Turbopack cannot
// resolve ("next/font/google queries have exactly one entry"), which failed
// the production build on 02-11-2026. The variable file covers every weight.
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  variable: "--font-journey-body",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-journey-mono",
  display: "swap",
});

export const journeyFontClass = `${poppins.variable} ${plexSans.variable} ${plexMono.variable}`;
