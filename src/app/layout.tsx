import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EnternS LeadHub",
  description: "EnternS internal lead, client and project workspace."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
