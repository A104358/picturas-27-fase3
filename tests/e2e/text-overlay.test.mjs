// End-to-end test of the text overlay against a running application.
//   docker compose up -d --build && node --test tests/e2e/*.test.mjs
// Needs Node 20+ and ffmpeg on the PATH. Creates its own users and projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, download, ffmpeg, solidPng } from './client.mjs';

const folder = mkdtempSync(join(tmpdir(), 'picturas-'));
test.after(() => rmSync(folder, { recursive: true }));
// 6 s of plain gray, with audio
const clip = join(folder, 'gray.mp4');
ffmpeg(['-f', 'lavfi', '-i', 'color=gray:s=320x240:r=10:d=6', '-f', 'lavfi', '-i', 'sine=d=6',
  '-pix_fmt', 'yuv420p', '-shortest', clip]);

const W = 320, H = 240;
// For each frame, whether there is a dark box in the top and in the bottom of the picture
const boxes = (file) => {
  const raw = ffmpeg(['-i', '-', '-vf', `scale=${W}:${H}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], file);
  return Array.from({ length: raw.length / (W * H) }, (_, i) => {
    const frame = raw.subarray(i * W * H, (i + 1) * W * H);
    const dark = (from, to) => frame.subarray(from * W, to * W).filter((v) => v < 90).length > 300;
    return `${dark(0, H / 2) ? 'T' : '-'}${dark(H / 2, H) ? 'B' : '-'}`;
  });
};
const top = { text: 'Ação — 漢字', position: 'top-center', size: 12, box: true };
const bottom = { ...top, position: 'bottom-center' };

test('text follows its times on videos, and each file gets only its own blocks', async () => {
  const c = await Client.create('free');
  await c.upload('img', 'gray.png', solidPng('gray', '320x240'), 'image/png', 204);
  await c.upload('video', 'one.mp4', readFileSync(clip), 'video/mp4', 204);
  await c.upload('video', 'two.mp4', readFileSync(clip), 'video/mp4', 204);
  const { body: { imgs } } = await c.call('GET', c.path, undefined, 200);
  const one = imgs.find((i) => i.name === 'one.mp4');
  await c.text([{ ...top, start: 1, end: 4 }, { ...bottom, start: 3, end: null, target: one._id }], 201);

  const results = await c.apply(3);
  const image = await download(results.find((r) => r.type === 'image').url);
  assert.deepEqual(boxes(image), ['T-']); // images ignore the times
  const videos = await Promise.all(results.filter((r) => r.type === 'video').map(async (r) => boxes(await download(r.url))));
  const at = (frames) => [5, 20, 35, 50].map((i) => frames[i]).join(' ');
  assert.deepEqual(videos.map(at).sort(), ['-- T- T- --', '-- T- TB -B'].sort());
});

test('limits and invalid blocks are refused and leave the project unchanged', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ text: `caption ${i}`, start: i, end: i + 1 }));
  const anonymous = await Client.create('anonymous');
  assert.match((await anonymous.text(many(1), 403)).body, /account/);

  const free = await Client.create('free');
  assert.match((await free.text(many(21), 403)).body, /allows 20/);
  assert.match((await free.text([{ text: 'a', start: 5, end: 2 }], 400)).body, /block 1 must end/);
  await free.text([{ text: 'a', inputImageURI: '/etc/passwd' }], 400);
  for (const c of [anonymous, free]) {
    assert.deepEqual((await c.call('GET', c.path, undefined, 200)).body.tools, []);
  }

  // editing an existing tool has the same limit
  await free.text(many(20), 201);
  const { body: { tools: [tool] } } = await free.call('GET', free.path, undefined, 200);
  await free.call('PUT', `${free.path}/tool/${tool._id}`, { params: { blocks: many(21) } }, 403);
  await free.call('PUT', `${free.path}/tool/${tool._id}`, { params: { blocks: many(3) } }, 204);
  assert.equal((await free.call('GET', free.path, undefined, 200)).body.tools[0].params.blocks.length, 3);

  const premium = await Client.create('premium');
  await premium.text(many(500).map((b) => ({ ...b, text: 'x'.repeat(300) })), 201); // over the default 100 kB
});
