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
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
