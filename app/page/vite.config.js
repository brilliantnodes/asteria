import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // the built page works from any folder
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: { outDir: "../../dist", emptyOutDir: true, target: "es2022" },
});
