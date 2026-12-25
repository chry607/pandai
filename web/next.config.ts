import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  devIndicators: { position: "bottom-right" }, // the left corner holds the account and sign-out
  cacheComponents: true,
  partialPrefetching: true,
  // The page's address before the redesign, still in people's bookmarks.
  redirects: async () => [
    { source: "/setter/tokens", destination: "/tokens", permanent: true },
  ],
  // The documentation of the packages, read at run time by lib/reference.ts.
  outputFileTracingIncludes: {
    "/{docs,docs/**,search,api/docs,api/docs/**}": ["./content/docs.sqlite"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
      // The docs (content/) come in as text.
      "*.md": { type: "text" },
    },
  },
};

export default nextConfig;
