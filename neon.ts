import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Neon's addresses go into a file of their own. The app reads .env, whose DATABASE_URL has to be the restricted role
  // (see .env.example); Neon hands out the owner of the database, for whom the separation of businesses does not hold.
  envFiles: [".env.neon"],
  // Declare your Neon services here
  auth: false,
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
