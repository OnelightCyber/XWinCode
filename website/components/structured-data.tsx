import type { Question } from "@/lib/faq";
import type { Release } from "@/lib/github";
import { absolute, site } from "@/lib/site";

const context = "https://schema.org";

export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export function AppData({ release }: { release: Release }) {
  return (
    <>
      <JsonLd
        data={{
          "@context": context,
          "@type": "SoftwareApplication",
          name: site.name,
          description: site.description,
          url: site.url,
          image: absolute("/share.jpg"),
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Windows 10, Windows 11",
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          license: "https://spdx.org/licenses/GPL-3.0-or-later.html",
          downloadUrl: release.url,
          sameAs: [site.repo],
          ...(release.version ? { softwareVersion: release.version } : {}),
          ...(release.size ? { fileSize: release.size } : {}),
        }}
      />
      <JsonLd data={{ "@context": context, "@type": "WebSite", name: site.name, url: site.url }} />
    </>
  );
}

export function FaqData({ items }: { items: readonly Question[] }) {
  return (
    <JsonLd
      data={{
        "@context": context,
        "@type": "FAQPage",
        mainEntity: items.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
      }}
    />
  );
}

export function Breadcrumbs({ title, path }: { title: string; path: string }) {
  return (
    <JsonLd
      data={{
        "@context": context,
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: site.name, item: site.url },
          { "@type": "ListItem", position: 2, name: title, item: absolute(path) },
        ],
      }}
    />
  );
}
