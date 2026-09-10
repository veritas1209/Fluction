import type { Metadata } from "next";
import { Audiowide } from "next/font/google";
import "./globals.css";

const audiowide = Audiowide({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-audiowide",
});

export const metadata: Metadata = {
  title: "Fluction - AI 이미지 생성",
  description: "상상이 현실이 되는 가장 빠른 방법",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <head>
        <link
          rel="preload"
          href="/assets/fluction-sphere-points-v1.bin"
          as="fetch"
          crossOrigin="anonymous"
        />
      </head>
      <body className={audiowide.variable}>
        {children}
      </body>
    </html>
  );
}
