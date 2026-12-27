import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Reveals } from "@/components/reveals";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";
import { getRelease, getStars } from "@/lib/github";
import { site } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.origin),
  title: { default: site.title, template: `%s | ${site.name}` },
  description: site.description,
  applicationName: site.name,
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = { themeColor: "#09090b", colorScheme: "dark" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [stars, release] = await Promise.all([getStars(), getRelease()]);
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-control focus:bg-lit focus:px-4 focus:py-2 focus:text-on-lit"
        >
          Skip to content
        </a>
        <SiteNav stars={stars} release={release} />
        <main id="main">{children}</main>
        <SiteFooter release={release} />
        <Reveals />
      </body>
    </html>
  );
}
