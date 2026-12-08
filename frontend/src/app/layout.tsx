import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "MarketMitra AI — Indian Stock Market Intelligence & Quant Terminal",
  description:
    "AI-powered NSE/BSE equity analysis, portfolio diagnostics, IPO GMP tracker, market scanner, and natural-language financial advisor.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased selection:bg-emerald-500/30 selection:text-emerald-950 dark:selection:text-emerald-200">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
