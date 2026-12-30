// node --experimental-strip-types --test tests/*.test.mjs   (Node 22.6+)
import test from "node:test";
import assert from "node:assert/strict";
import { parseCaptions } from "../lib/captions.ts";

const parse = (text) => parseCaptions(new TextEncoder().encode(text));

test("reads SRT with accents, several lines, styling, BOM and Windows line endings", () => {
  const srt = "\ufeff1\n00:00:01,000 --> 00:00:04,500\n<i>Olá,</i> ação\n漢字\n\n2\n01:02:03,004 --> 01:02:05,000\n{\\an8}a < b & c\n";
  for (const text of [srt, srt.replaceAll("\n", "\r\n")]) {
    assert.deepEqual(parse(text), [
      { text: "Olá, ação\n漢字", start: 1, end: 4.5 },
      { text: "a < b & c", start: 3723.004, end: 3725 },
    ]);
  }
});

test("reads VTT with a header, notes, styles, names, settings and short times", () => {
  assert.deepEqual(parse(`WEBVTT - Title
Kind: captions

STYLE
::cue { color: red }

NOTE a comment

intro
00:01.500 --> 00:03.000 align:start position:10%
<v Ana>Tom &amp; Jerry</v>

00:03.000 --> 00:04.000
<00:03.500>second`), [
    { text: "Tom & Jerry", start: 1.5, end: 3 },
    { text: "second", start: 3, end: 4 },
  ]);
});

test("captions without text are skipped", () => {
  assert.equal(parse("1\n00:00:01,000 --> 00:00:02,000\n\n2\n00:00:02,000 --> 00:00:03,000\nx").length, 1);
});

test("refuses other encodings, bad syntax and bad times, with the reason", () => {
  assert.throws(() => parseCaptions(Uint8Array.from([0x31, 0x0a, 0xe7, 0xe3, 0x6f])), /UTF-8/); // Latin-1
  assert.throws(() => parse("1\n00:00:01,000 -> 00:00:02,000\nx"), /Line 2/);
  assert.throws(() => parse("1\n00:00:01,000 --> 00:00:02,000\nok\n\n2\n00:99:01,000 --> 00:00:02,000\nx"), /Line 6/);
  assert.throws(() => parse("one\n00:00:01,000 --> 00:00:02,000\nx"), /Line/);
  assert.throws(() => parse("1\n00:00:05,000 --> 00:00:02,000\nx"), /Line 2: the caption ends before/);
  assert.throws(() => parse("just text"), /Line/);
  for (const empty of ["", "WEBVTT\n", "\n\n"]) assert.throws(() => parse(empty), /no captions/);
});
