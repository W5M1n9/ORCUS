import { classifyLicense, webpSize } from "./import-pets.mjs";
import assert from "node:assert/strict";
import test from "node:test";

function riff(chunks) {
  return Buffer.concat([Buffer.from("RIFF", "latin1"), Buffer.alloc(4), Buffer.from("WEBP", "latin1"), ...chunks]);
}

function chunk(kind, payload) {
  const head = Buffer.alloc(8);
  head.write(kind, "latin1");
  head.writeUInt32LE(payload.length, 4);
  // A chunk with an odd payload size is padded to an even one.
  return Buffer.concat([head, payload, Buffer.alloc(payload.length & 1)]);
}

const u24 = (n) => {
  const b = Buffer.alloc(3);
  b.writeUIntLE(n, 0, 3);
  return b;
};

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

test("webpSize reads the canvas from each header chunk kind, across padded chunks", () => {
  const vp8x = riff([
    chunk("ICCP", Buffer.from("abc")),
    chunk("VP8X", Buffer.concat([Buffer.from([0]), Buffer.alloc(3), u24(1535), u24(1871)])),
  ]);
  assert.deepEqual(webpSize(vp8x), { width: 1536, height: 1872 });

  // VP8L: 14-bit (width - 1) then 14-bit (height - 1) after the 0x2f signature.
  const vp8l = riff([chunk("VP8L", Buffer.concat([Buffer.from([0x2f]), u32(1535 | (2287 << 14))]))]);
  assert.deepEqual(webpSize(vp8l), { width: 1536, height: 2288 });

  // VP8: a 3-byte frame tag and the start code, then 14-bit width and height.
  const vp8 = riff([
    chunk("VP8 ", Buffer.concat([Buffer.alloc(3), Buffer.from([0x9d, 0x01, 0x2a]), u32((1872 << 16) | 1536)])),
  ]);
  assert.deepEqual(webpSize(vp8), { width: 1536, height: 1872 });

  assert.throws(() => webpSize(Buffer.from("not a webp file, nothing to see here....")), /not a WebP file/);
  assert.throws(() => webpSize(riff([chunk("ICCP", Buffer.from("abc"))])), /without an image chunk/);
});

test("license texts are classed by what they allow", () => {
  assert.equal(classifyLicense("CC BY-NC 4.0"), "open");
  assert.equal(classifyLicense("MIT License"), "open");
  assert.equal(classifyLicense("Non-commercial use only. Commercial use is prohibited."), "noncommercial");
  assert.equal(classifyLicense("仅限非商业使用，禁止商用。"), "noncommercial");
  assert.equal(classifyLicense("Personal non-commercial fan use"), "restricted");
  assert.equal(classifyLicense("Unknown license; public Codex Pets upload"), "restricted");
  assert.equal(
    classifyLicense("Non-commercial personal use only; redistribution and derivatives require permission."),
    "restricted",
  );
  assert.equal(classifyLicense(""), "unclear");
  assert.equal(classifyLicense(undefined), "unclear");
});
