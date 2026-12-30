// Reads .srt and .vtt caption files. The text blocks they become are checked
// again by the projects service when the tool is saved.
// Adapted from PL3-G7/UC-VID-004 (Phase 1).

export interface Caption {
  text: string;
  start: number; // seconds
  end: number;
}

const TIME = String.raw`(?:(\d{1,3}):)?([0-5]?\d):([0-5]\d)[.,](\d{3})`;
const TIMING = new RegExp(String.raw`^\s*${TIME}\s+-->\s+${TIME}(?:\s.*)?$`);

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&lrm;": "\u200e", "&rlm;": "\u200f",
};

const seconds = ([h, m, s, ms]: (string | undefined)[]) =>
  Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;

// Drops styling, which blocks define on their own: <i>, <v Name>, {\an8}
const plainText = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/<\/?[a-z\d][^<>]*>/gi, "")
    .replace(/\{\\[^{}]*\}/g, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (entity) => ENTITIES[entity])
    .trim();

/** Throws an Error with the reason if the file cannot be used. */
export function parseCaptions(contents: ArrayBuffer | Uint8Array): Caption[] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(contents); // also drops the BOM
  } catch {
    throw new Error("The file is not encoded in UTF-8. Save it as UTF-8 and try again.");
  }
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const isVtt = /^WEBVTT(\s|$)/.test(lines[0]);

  const captions: Caption[] = [];
  let i = isVtt ? 1 : 0;
  while (isVtt && i < lines.length && lines[i].trim()) i++; // header

  while (i < lines.length) {
    if (!lines[i].trim()) {
      i++;
      continue;
    }
    const first = i;
    while (i < lines.length && lines[i].trim()) i++;
    const block = lines.slice(first, i);
    if (isVtt && /^(NOTE|STYLE|REGION)(\s|$)/.test(block[0])) continue;

    // The number (or name) of the caption is optional
    const at = TIMING.test(block[0]) ? 0 : 1;
    const timing = block[at]?.match(TIMING);
    if (!timing || (!isVtt && at === 1 && !/^\s*\d+\s*$/.test(block[0]))) {
      throw new Error(`Line ${first + at + 1}: expected the times of a caption, such as 00:00:01,000 --> 00:00:04,000.`);
    }
    const start = seconds(timing.slice(1, 5));
    const end = seconds(timing.slice(5, 9));
    if (end <= start) throw new Error(`Line ${first + at + 1}: the caption ends before it starts.`);
    const content = plainText(block.slice(at + 1));
    if (content) captions.push({ text: content, start, end });
  }
  if (captions.length === 0) throw new Error("The file has no captions.");
  return captions;
}
