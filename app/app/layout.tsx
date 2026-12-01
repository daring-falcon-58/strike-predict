import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Strike — daily SOL/BTC prediction markets",
  description:
    "Bet on where SOL / BTC closes. Markets priced by the pm-AMM, resolved automatically by Pyth, tradeable in one tap with a burner wallet. Solana devnet only.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
