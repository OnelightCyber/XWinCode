import type { MetadataRoute } from "next";
import { absolute } from "@/lib/site";

export const dynamic = "force-static";

const edited = "2026-12-27";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { path: "/", priority: 1 },
    { path: "/xcode-for-windows", priority: 0.9 },
    { path: "/setup", priority: 0.9 },
    { path: "/changelog", priority: 0.7 },
  ].map(({ path, priority }) => ({ url: absolute(path), lastModified: edited, priority }));
}
