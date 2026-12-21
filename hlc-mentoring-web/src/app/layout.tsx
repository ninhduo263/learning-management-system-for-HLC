import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import MainLayout from "@/components/MainLayout";
import PwaManager from "@/components/PwaManager";

// Nunito: nét tròn, to, rõ (hướng giới trẻ) và đủ dấu tiếng Việt nhờ subset "vietnamese" (không rơi về font hệ thống).
// Một họ font duy nhất cho toàn bộ giao diện; font biến thiên nên có đủ độ đậm cho tiêu đề và số liệu.
const brandFont = Nunito({ subsets: ["latin", "vietnamese"], variable: "--font-brand", display: "swap", preload: false });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1172BA",
};

export const metadata: Metadata = {
  title: "HLC System",
  applicationName: "HLC System",
  description: "Hệ thống quản trị hoạt động HLC",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "HLC System",
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
  openGraph: {
    title: "HLC System",
    description: "Hệ thống quản trị hoạt động HLC",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={brandFont.variable}>
      <body className={brandFont.className}>
        <Providers>
          <MainLayout>
            {children}
          </MainLayout>
          <PwaManager />
        </Providers>
      </body>
    </html>
  );
}
