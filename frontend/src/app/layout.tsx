import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["500", "600", "700"],
});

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
      <body className={`${plusJakartaSans.variable} ${jetBrainsMono.variable} antialiased selection:bg-sky-500/30 selection:text-sky-950 dark:selection:text-sky-200`}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
