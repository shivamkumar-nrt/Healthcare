import { Poppins } from "next/font/google";

/**
 * Wizard-scoped font (exposed as a CSS variable) so the reception booking
 * wizard keeps the reference look wherever it is mounted — the routed screen
 * and the OPD calendar's empty-slot dialog — without changing the global app
 * font.
 */
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

export const receptionFontClass = poppins.variable;
