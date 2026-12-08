import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No `images.remotePatterns`. Nothing uses next/image, and the previous
  // wildcard (`hostname: "**"`) let anyone make /_next/image fetch and resize
  // arbitrary URLs on our Vercel image-optimisation quota. If next/image is
  // ever introduced for logos, allow-list those hosts explicitly.

  // PostHog (EU) through our own domain, so ad blockers that block
  // posthog.com don't drop events. See lib/analytics.ts. middleware.ts skips
  // /ingest so these requests don't touch Supabase.
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://eu-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://eu.i.posthog.com/:path*",
      },
    ];
  },
  // PostHog's API paths end with a slash; don't redirect them.
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
