// Builds the page and starts it as `npm run page` does, and asks for every file that a visitor's
// browser would ask for. No browser and no network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build, preview } from "vite";

test("the page builds, and serves the lists, the proof program and its key", async () => {
  const outDir = mkdtempSync(join(tmpdir(), "asteria-page-"));
  const page = {
    root: fileURLToPath(new URL("../page", import.meta.url)),
    logLevel: "error",
    build: { outDir },
    preview: { port: 0 },
  };
  const { output } = await build(page);
  const server = await preview(page);
  try {
    const files = output.map(({ fileName }) => fileName);
    for (const needed of [/^index\.html$/, /name_proof.*\.wasm$/, /prove.*\.key$/, /ofac/, /practice/, /worker/]) {
      assert.ok(files.some((file) => needed.test(file)), `${needed} is not in the page`);
    }
    for (const file of files) {
      const answer = await fetch(new URL(file, server.resolvedUrls.local[0]));
      assert.equal(answer.status, 200, file);
      assert.ok((await answer.arrayBuffer()).byteLength > 0, file);
    }
  } finally {
    await server.close();
    rmSync(outDir, { recursive: true });
  }
});
