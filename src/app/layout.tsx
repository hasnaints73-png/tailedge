import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://tailedge.vercel.app"),
  title: "TailEdge — Institutional Solana Trading, RWA Arb, Perp Funding & CLMM IL Desk",
  description:
    "Institutional Solana trading and financial markets terminal combining CoinGecko Analyst Pro RWA markets, perpetual funding carry, CLMM Fee vs. Impermanent Loss backtesting, and live Jupiter execution.",
  openGraph: {
    title: "TailEdge — Institutional Solana Trading, RWA Arb, Perp Funding & CLMM IL Desk",
    description: "Institutional Solana trading and financial markets terminal combining CoinGecko Analyst Pro RWA markets, perpetual funding carry, CLMM Fee vs. Impermanent Loss backtesting, and live Jupiter execution.",
    url: "https://tailedge.vercel.app",
    siteName: "TailEdge",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "TailEdge — Institutional Solana Trading, RWA Arb, Perp Funding & CLMM IL Desk",
    description: "Institutional Solana trading and financial markets terminal combining CoinGecko Analyst Pro RWA markets, perpetual funding carry, CLMM Fee vs. Impermanent Loss backtesting, and live Jupiter execution.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-[#090A0D] text-[#F4F4F5] font-sans selection:bg-amber-500/30 selection:text-amber-200">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
