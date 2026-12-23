import type { Metadata } from "next";
import "./globals.css";
import { APP_NAME, BRAND_LINE } from "@/lib/config";

export const metadata: Metadata = { title: APP_NAME, description: `Plan and share ${BRAND_LINE} activities.` };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
