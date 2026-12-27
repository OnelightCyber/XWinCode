import type { Metadata } from "next";
import { absolute, site } from "@/lib/site";

export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const image = { url: absolute("/share.jpg"), width: 1200, height: 630, alt: "XWinCode on Windows, with a SwiftUI app beside its live iPhone preview" };
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: absolute(path) },
    openGraph: { type: "website", siteName: site.name, title, description, url: absolute(path), locale: "en_US", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
