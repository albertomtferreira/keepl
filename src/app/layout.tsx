import type { Metadata } from "next";
import type { Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";

import { DevServiceWorkerCleanup } from "@/components/pwa/dev-service-worker-cleanup";
import { AuthProvider } from "@/lib/auth/auth-context";
import { themeScript } from "@/lib/theme/theme";
import { I18nProvider } from "@/lib/i18n/i18n-context";

import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: "Keepl",
  title: {
    default: "Keepl",
    template: "%s | Keepl",
  },
  description:
    "A private relationship and memory manager for keeping people close.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Keepl",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f3ea" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0c10" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jakarta.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <DevServiceWorkerCleanup />
        <AuthProvider>
          <I18nProvider>{children}</I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
