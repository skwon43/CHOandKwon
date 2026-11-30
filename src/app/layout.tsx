import type { Metadata } from "next";
import type { ReactNode } from "react";
import { defaultLocale, messages } from "../i18n/messages";
import "./globals.css";

const content = messages[defaultLocale];

export const metadata: Metadata = {
  title: content.productName,
  description: content.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={defaultLocale}>
      <body>{children}</body>
    </html>
  );
}
