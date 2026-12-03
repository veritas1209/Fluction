import type { Metadata } from "next";
import { Audiowide } from "next/font/google";
import "./globals.css";
import "./button-motion.css";
import InterfaceMotion from '@/components/InterfaceMotion';

const audiowide = Audiowide({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-audiowide",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: "Fluction - AI 이미지 생성",
  description: "상상이 현실이 되는 가장 빠른 방법",
  openGraph: {
    type: "website",
    locale: "ko_KR",
    url: "/",
    siteName: "FLUCTION",
    title: "Fluction - AI 이미지 생성",
    description: "상상이 현실이 되는 가장 빠른 방법",
    images: [
      {
        url: "/og/fluction-share.png?v=1",
        width: 1200,
        height: 630,
        alt: "FLUCTION AI 이미지 생성",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Fluction - AI 이미지 생성",
    description: "상상이 현실이 되는 가장 빠른 방법",
    images: ["/og/fluction-share.png?v=1"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={audiowide.variable}>
        <InterfaceMotion />
        {children}
      </body>
    </html>
  );
}
