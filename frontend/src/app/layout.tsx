import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Inter: a clean, professional, globally-used UI typeface (GitHub, Vercel, Linear).
const inter = Inter({
  variable: "--font-app",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "CXR-AIM Platform: Shooting Target Acquisition & Analytics",
  description: "Real-time shooting target calibration, binarized bullet-hole contours mapping, and performance analytics telemetry console.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
