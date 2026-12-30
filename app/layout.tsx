import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { Metadata } from 'next';
import { ReactNode } from 'react';
import { organizationJsonLd, jsonLdScript, siteBaseUrl } from "@/lib/shop/settings";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: 'swap',
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(siteBaseUrl()),
  title: {
    default: "Nischal Fancy Store (NFS) — Fancy & Clothing Store in Nepal",
    template: "%s | Nischal Fancy Store"
  },
  description: "Shop fancy and clothing items at Nischal Fancy Store, Nepal. Cash on delivery, eSewa, FonePay and Khalti accepted, with delivery across Nepal.",
  keywords: ["Nischal Fancy Store", "NFS", "fancy store Nepal", "clothing Nepal", "online shopping Nepal", "cash on delivery Nepal", "eSewa shopping"],
  authors: [{ name: "Nischal Fancy Store" }],
  creator: "Nischal Fancy Store",
  publisher: "Nischal Fancy Store",
  alternates: { canonical: "/" },
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: {
    type: "website",
    locale: "en_NP",
    url: "/",
    siteName: "Nischal Fancy Store (NFS)",
    title: "Nischal Fancy Store (NFS)",
    description: "Fancy and clothing items in Nepal — cash on delivery, eSewa, FonePay and Khalti accepted.",
    images: [{ url: "/icon.svg", alt: "Nischal Fancy Store" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Nischal Fancy Store (NFS)",
    description: "Fancy and clothing items in Nepal — cash on delivery, eSewa, FonePay and Khalti accepted.",
    images: ["/icon.svg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION,
  },
};

interface RootLayoutProps {
  children: ReactNode;
}

export default async function RootLayout({ children }: RootLayoutProps): Promise<JSX.Element> {
  // Per-request CSP nonce minted in middleware (x-nonce request header).
  const { headers } = await import('next/headers');
  const nonce = (await headers()).get('x-nonce') || undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icon.svg" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <meta name="theme-color" content="#b91c1c" />
        <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdScript(organizationJsonLd()) }} />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`} suppressHydrationWarning>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}