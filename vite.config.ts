import { defineConfig } from "vite";

// The deploy workflow sets VITE_BASE from the repository name:
// a repo named <owner>.github.io is served from "/", any other repo from "/<repo>/".
export default defineConfig({
  base: process.env.VITE_BASE ?? "/-/",
});
