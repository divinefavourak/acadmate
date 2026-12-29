import { Bricolage_Grotesque } from "next/font/google";

/**
 * Headline face for the public pages and sign-in. Chunky and a little quirky,
 * close to the weight of the logo's wordmark; body text stays in Outfit. Put
 * `display.variable` on a wrapper and use the font-display class inside it.
 */
export const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
