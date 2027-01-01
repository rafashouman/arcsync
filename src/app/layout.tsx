import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import "./globals.css";
import AnalyticsConsentSync from '@/src/components/AnalyticsConsentSync';
import AppNavigation from '@/src/components/AppNavigation';
import { getCurrentUser } from '@/src/libs/authSession';
import { INSTALL_LISTENER } from '@/src/libs/installListener';

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

function getMetadataBase() {
  try {
    return process.env.PUBLIC_APP_URL ? new URL(process.env.PUBLIC_APP_URL) : undefined;
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  title: "Arcsync | Agendamento de publicações",
  description: "Planeje, organize e agende suas publicações para Instagram, Facebook, TikTok e YouTube com o Arcsync.",
  applicationName: "Arcsync",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  manifest: "/site.webmanifest",
  appleWebApp: { capable: true, title: "Arcsync", statusBarStyle: "black" },
  openGraph: {
    siteName: "Arcsync",
    images: [{ url: "/Image-Social.png", width: 500, height: 500, alt: "Arcsync" }],
  },
};

export const viewport: Viewport = { themeColor: "#080b12" };

async function UserAnalyticsConsentSync() {
  const user = await getCurrentUser();
  if (!user) return null;
  return <AnalyticsConsentSync granted={Boolean(user.analyticsConsent)} />;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=localStorage.getItem('arcsync-theme')==='light'?'light':'dark'}catch{}try{document.documentElement.dataset.sidebar=localStorage.getItem('arcsync-sidebar')||(innerWidth<1200?'collapsed':'expanded')}catch{}" + INSTALL_LISTENER }}/></head>
      <body className="min-h-full flex flex-col">
        <AppNavigation />
        <div id="page-content" tabIndex={-1}>{children}</div>
        <Suspense fallback={null}>
          <UserAnalyticsConsentSync />
        </Suspense>
        <Script
          src="https://www.googletagmanager.com/gtm.js?id=GTM-P8MB87PK"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            var analyticsConsent = 'denied';
            try {
              if (localStorage.getItem('arcsync-analytics-consent') === 'granted') {
                analyticsConsent = 'granted';
              }
            } catch {}
            gtag('consent', 'default', {
              analytics_storage: analyticsConsent
            });
            gtag('js', new Date());
            gtag('config', 'G-JW630EJ2RD');
          `}
        </Script>
      </body>
    </html>
  );
}
