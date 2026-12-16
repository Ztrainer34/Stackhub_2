import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import NavBar from "@/components/navbar";
import { OnboardingModal } from "@/components/onboarding-modal";
import { getServerAuthState } from "@/lib/auth-server";
import { Toaster } from "@/components/ui/sonner";
import { SiteFooter } from "@/components/site-footer";
import { NavigationLoader } from "@/components/navigation-loader";
import { DEFAULT_OG_IMAGE } from "@/lib/og";
import { HOME_TITLE, SITE_DESCRIPTION, SITE_URL } from "@/lib/seo";
import { GoogleTagManager } from "@next/third-parties/google";
import { GTM_ID, analyticsEnabled, consentDefaultsScript } from "@/lib/analytics";
import { STORAGE_KEY as CONSENT_STORAGE_KEY } from "@/lib/cookie-consent";
import { PostHogBridge } from "@/components/analytics/posthog-bridge";
import { CookieBanner } from "@/components/analytics/cookie-banner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Favicons come from the file conventions in this folder: favicon.ico,
// icon.svg (switches colours with the browser's dark mode) and apple-icon.png.
//
// The fallback for any page that sets no text of its own. Every public page
// should set its own: see lib/seo.ts. openGraph carries no title or
// description, so a shared link shows the page's own <title> and description
// instead of the homepage's.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: HOME_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    siteName: "StackHub",
    type: "website",
    locale: "en_US",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    images: [DEFAULT_OG_IMAGE.url],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authState = await getServerAuthState();

  return (
    <html lang="en" className="h-full">
      {GTM_ID && (
        <head>
          {/* Consent Mode defaults: must run before Tag Manager loads. */}
          <script
            dangerouslySetInnerHTML={{ __html: consentDefaultsScript(CONSENT_STORAGE_KEY) }}
          />
        </head>
      )}
      {GTM_ID && <GoogleTagManager gtmId={GTM_ID} />}
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen flex flex-col`}
      >
        <Providers initialAuthState={authState}>
          <NavBar user={authState.status === 'authenticated' ? authState.user : null} />
          <main className="flex-1">{children}</main>
          <SiteFooter />
          <OnboardingModal />
          <NavigationLoader />
          <Toaster />
          {analyticsEnabled && (
            <>
              <PostHogBridge />
              <CookieBanner />
            </>
          )}
        </Providers>
      </body>
    </html>
  );
}
