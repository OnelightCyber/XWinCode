import { anchor, getChangelog } from "@/lib/changelog";
import { getRelease, isOut } from "@/lib/github";
import { STORIES } from "@/lib/releases";
import { absolute, site } from "@/lib/site";

export const dynamic = "force-static";

const escape = (text: string) => text.replace(/[<>&"]/g, (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[character] ?? character);

export async function GET() {
  const release = await getRelease();
  const items = getChangelog()
    .filter((entry) => entry.date && isOut(release, entry.version))
    .map((entry) => {
      const link = absolute(`/changelog#${anchor(entry.version)}`);
      const story = STORIES[entry.version];
      return `<item><title>${escape(`${site.name} ${entry.version}${story ? `: ${story.title}` : ""}`)}</title><link>${link}</link><guid>${link}</guid><pubDate>${new Date(`${entry.date}T12:00:00Z`).toUTCString()}</pubDate><description>${escape(story?.summary ?? "")}</description></item>`;
    });
  const feed = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${site.name} changelog</title><link>${absolute("/changelog")}</link><atom:link href="${absolute("/changelog.xml")}" rel="self" type="application/rss+xml"/><description>${escape(site.description)}</description><language>en</language>${items.join("")}</channel></rss>`;
  return new Response(feed, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
