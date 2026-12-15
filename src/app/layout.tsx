import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], weight: ["300", "400", "500", "600", "700", "800"] });
const plex = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });
// Applies the saved theme before paint so dark mode doesn't flash.
const THEME = `try{if(localStorage.getItem("coffer:theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

const DESCRIPTION = "Coffer (Wallet): a confidential wallet on Stellar Testnet. Personal wallet, M-of-N Safe with co-signers, private RFQ swaps with an auto-quoting maker, Earn on Morpho via NEAR Intents (Tidepool testnet), and auditor view with selective disclosure. Amounts stay encrypted.";

export const metadata: Metadata = {
  title: "Coffer (Wallet): a confidential wallet on Stellar",
  description: DESCRIPTION,
  openGraph: { title: "Coffer (Wallet)", description: DESCRIPTION, siteName: "Coffer (Wallet)", type: "website" },
  twitter: { card: "summary", title: "Coffer (Wallet)", description: DESCRIPTION },
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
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
