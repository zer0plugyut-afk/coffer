import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], weight: ["300", "400", "500", "600", "700", "800"] });
const plex = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });
// Applies the saved theme before paint so dark mode doesn't flash.
const THEME = `try{if(localStorage.getItem("coffer:theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

const DESCRIPTION = "Coffer (Wallet): a confidential wallet on Stellar Testnet. Personal wallet, M-of-N Safe with co-signers, private RFQ swaps with an auto-quoting maker, native Stellar Earn on Blend and DeFindex, and auditor view with selective disclosure. Amounts stay encrypted.";

const OG_ALT = "Coffer — Private wallet, shielded swaps & native vaults on Stellar";

export const metadata: Metadata = {
  title: "Coffer (Wallet): a confidential wallet on Stellar",
  description: DESCRIPTION,
  metadataBase: new URL("https://coffer.up.railway.app"),
  openGraph: {
    title: "Coffer (Wallet)",
    description: DESCRIPTION,
    siteName: "Coffer (Wallet)",
    type: "website",
    url: "/",
    images: [{ url: "/og-image.png?v=3", width: 1200, height: 630, alt: OG_ALT, type: "image/png" }],
  },
  twitter: { card: "summary_large_image", title: "Coffer (Wallet)", description: DESCRIPTION, images: [{ url: "/og-image.png?v=3", alt: OG_ALT }] },
};
export const viewport: Viewport = { themeColor: "#fcfcfd" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.variable} ${plex.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body className="min-h-dvh bg-paper text-ink">{children}</body>
    </html>
  );
}
