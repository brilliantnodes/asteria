import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // the built page works from any folder
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  worker: { format: "es" }, // so that it loads a list only when it needs it
  build: { outDir: "../../dist", emptyOutDir: true, target: "es2022" },
});
