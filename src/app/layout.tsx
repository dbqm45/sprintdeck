import type { Metadata } from "next";
import { en } from "@/messages/en";
import "./globals.css";

export const metadata: Metadata = {
  title: en.app.name,
  description: en.app.tagline,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
