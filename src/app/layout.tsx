import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RepoSense",
  description: "Ask natural-language questions about any GitHub repository.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
