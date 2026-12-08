import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// One rule for every crawler, AI crawlers included: StackHub wants to be read
// and cited. Private pages (login, settings, the editor...) are not blocked
// here but carry a noindex tag, because a blocked page's noindex is never seen.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/auth/", "/simple"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
