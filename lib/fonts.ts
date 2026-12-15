import { Bricolage_Grotesque, Figtree } from "next/font/google";

// Figtree: friendly, highly legible UI/body face. Bricolage Grotesque:
// characterful display face for headings. Both are variable fonts, so one
// file each covers every weight. Shared because global-error.tsx renders its
// own <html> and needs the same fonts as the root layout.
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

/** Classes for <html> that define the font variables globals.css uses. */
export const FONT_VARIABLES = `${figtree.variable} ${bricolage.variable}`;
