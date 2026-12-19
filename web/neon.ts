import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    // Browser origins allowed to open Realtime subscriptions: exact origins, no wildcards.
    // Previews work only on the dev branch's stable address, not on per-deploy URLs.
    realtime: {
      allowedOrigins: [
        "http://localhost:3000",
        "https://pandai-alpha.vercel.app", // production
        "https://pandai-git-dev-reuters-projects.vercel.app", // latest preview of the dev branch
      ],
    },
  },
  auth: true,
  functions: {
    hello: { name: "Hello World", source: "./hello.ts" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
