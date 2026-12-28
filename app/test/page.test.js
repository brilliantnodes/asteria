// Builds the page and starts it as `npm run page` does, and asks for every file that a visitor's
// browser would ask for. No browser and no network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build, preview } from "vite";
import { statusOf } from "../page/parts/next.js";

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

test("the officer reads each investor's status in words", () => {
  const LATER = BigInt(Math.floor(Date.now() / 1000) + 1000);
  const file = (more) => ({ standing: 0, asked_at: 0n, screened_at: 0n, valid_until: 0n, ...more });
  const says = (more) => statusOf(file(more));
  assert.equal(says({ asked_at: 5n }), "Asked, waits for the agent");
  assert.equal(says({ asked_at: 5n, screened_at: 6n }), "Asked, waits for the officer");
  assert.equal(says({ standing: 1, valid_until: LATER }), "Approved");
  assert.equal(says({ standing: 1, valid_until: 9n }), "Approval ended");
  assert.equal(says({ standing: 1, valid_until: LATER, asked_at: 5n }), "Approved, and asked again: waits for the agent");
  assert.equal(says({ standing: 2 }), "Refused");
  assert.equal(says({ standing: 3, asked_at: 5n }), "Frozen");
});
