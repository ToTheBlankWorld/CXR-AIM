import type { Metadata } from "next";
import { Inter, Lora } from "next/font/google";
import "./globals.css";
import ThemeInit from "./theme-init";
import { Toaster } from "@/components/ui/toaster";
import { DialogHost } from "@/components/ui/confirm-dialog";
import SystemStartupGate from "@/components/system/SystemStartupGate";

// Single primary UI family, self-hosted at build time: no runtime
// dependency on an external font CDN (the app must work fully offline
// on the range LAN), no layout shift, no hydration concerns. Monospace
// needs are served by the system mono stack via Tailwind's `font-mono`.
const inter = Inter({
  variable: "--font-sans-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

// Brand serif for the TARIS wordmark only (Stage 4-U: UI headings and all
// other surfaces are Inter). Same offline self-hosting contract as Inter.
const lora = Lora({
  variable: "--font-serif-lora",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "TARIS — Target Alignment, Registration & Impact Scoring",
  description: "TARIS Platform: Target Alignment, Registration & Impact Scoring — Real-time shooting target calibration, binarized bullet-hole contours mapping, and performance analytics telemetry console.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${lora.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeInit />
        <Toaster />
        <DialogHost />
        <SystemStartupGate>
          {children}
        </SystemStartupGate>
      </body>
    </html>
  );
}
