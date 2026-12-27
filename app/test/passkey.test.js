import assert from "node:assert/strict";
import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { deviceNames, plainKey, plainSignature } from "../lib/passkey.js";
import { hex } from "../lib/network.js";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const HALF = 0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8n;
const signed = (text) => createSign("sha256").update(text).sign(privateKey);

test("a device's signature stays valid in the form Stellar takes", () => {
  // Enough tries to meet short numbers, and both the high and the low twin.
  for (let i = 0; i < 300; i += 1) {
    const plain = plainSignature(signed(`message ${i}`));
    assert.equal(plain.length, 64);
    assert.ok(BigInt(`0x${hex(plain.subarray(32))}`) <= HALF);
    const check = createVerify("sha256").update(`message ${i}`);
    assert.ok(check.verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, plain));
  }
});

test("a signature of another kind is not passed on", () => {
  assert.throws(() => plainSignature(new Uint8Array([0x30, 2, 5, 0])), /unknown kind/);
});

test("the key is the point at the end of its wrapping", () => {
  const key = plainKey(publicKey.export({ type: "spki", format: "der" }));
  assert.equal(key.length, 65);
  assert.equal(key[0], 4);
});

test("devices are named by their kind, with a number only where two are alike", () => {
  const of = (...kinds) => deviceNames(kinds.map((kind) => ({ kind })));
  assert.deepEqual(of("This device"), ["This device"]);
  assert.deepEqual(of("This device", "Security key", "Security key"), ["This device", "Security key 1", "Security key 2"]);
  assert.deepEqual(of(undefined, undefined), ["Device 1", "Device 2"]); // the browser did not say
});
