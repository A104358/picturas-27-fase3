// End-to-end test of the colour grade against a running application.
//   docker compose up -d --build && node --test tests/e2e/*.test.mjs
// Needs Node 20+ and ffmpeg on the PATH. Creates its own users and projects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // the local certificate is self-signed
const BASE = process.env.PICTURAS_URL ?? 'https://localhost:8080';
const VIDEO = new URL('../../samples/video/sample_6s.mov', import.meta.url).pathname;

const ffmpeg = (args, input) => execFileSync('ffmpeg', ['-v', 'error', ...args], { input, maxBuffer: 1 << 28 });
const solidPng = (color) => ffmpeg(['-f', 'lavfi', '-i', `color=${color}:s=64x48`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']);
const firstPixel = (file) => [...ffmpeg(['-i', '-', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], file).subarray(0, 3)];
const near = (actual, expected, tolerance) =>
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= tolerance), `${actual} is not close to ${expected}`);
// A LUT that swaps red and blue
const swapCube = 'LUT_3D_SIZE 2\n' + Array.from({ length: 8 }, (_, i) => `${i >> 2} ${(i >> 1) & 1} ${i & 1}`).join('\n');

class Client {
  static async create(type) {
    const client = new Client();
    const { body } = await client.call('POST', '/users', type === 'anonymous'
      ? { type }
      : { type, name: 'e2e', email: `${randomUUID()}@example.test`, password: randomUUID() }, 201);
    client.token = body.jwt;
    client.user = body.user._id;
    const project = await client.call('POST', `/projects/${client.user}`, { name: 'e2e' }, 201);
    client.path = `/projects/${client.user}/${project.body._id}`;
    client.version = project.body.version ?? 0;
    return client;
  }

  async call(method, path, body, expected) {
    const form = body instanceof FormData;
    const res = await fetch(`${BASE}/api-gateway${path}`, {
      method,
      headers: {
        ...(this.token && { Authorization: `Bearer ${this.token}` }),
        ...(this.version !== undefined && { 'X-Project-Version': String(this.version) }),
        ...(body && !form && { 'Content-Type': 'application/json' }),
      },
      body: form ? body : body && JSON.stringify(body),
    });
    const text = await res.text();
    if (expected) assert.equal(res.status, expected, `${method} ${path}: ${text}`);
    const version = Number(res.headers.get('x-project-version') ?? NaN);
    if (res.ok && Number.isFinite(version)) this.version = version;
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* plain text */ }
    return { status: res.status, body: parsed };
  }

  upload(route, name, contents, type, expected) {
    const form = new FormData();
    form.append(route === 'img' ? 'image' : route, new Blob([contents], { type }), name);
    return this.call('POST', `${this.path}/${route}`, form, expected);
  }

  grade(params, expected) {
    return this.call('POST', `${this.path}/tool`, { procedure: 'color_grade', params }, expected);
  }

  // Applies the pipeline and waits for `count` results
  async apply(count) {
    await this.call('POST', `${this.path}/process`, {}, 201);
    for (let i = 0; i < 120; i++) {
      const { body } = await this.call('GET', `${this.path}/process/url`);
      if (body.imgs?.length === count) return body.imgs;
      await new Promise((r) => setTimeout(r, 500));
    }
    return assert.fail('Timed out waiting for the results');
  }
}
const download = async (url) => Buffer.from(await (await fetch(url)).arrayBuffer());

test('a custom LUT gives the same colours on an image and on a video', async () => {
  const c = await Client.create('premium');
  await c.upload('img', 'orange.png', solidPng('0xC86432'), 'image/png', 204);
  await c.upload('video', 'clip.mov', readFileSync(VIDEO), 'video/quicktime', 204);
  const { body: lut } = await c.upload('lut', 'swap.cube', swapCube, 'text/plain', 201);
  assert.equal(lut.size, 2);

  await c.grade({ look: 'custom', lutId: lut._id, intensity: 100, gamma: 1 }, 201);
  const results = await c.apply(2);

  const image = await download(results.find((r) => r.type === 'image').url);
  near(firstPixel(image), [50, 100, 200], 2);
  const video = await download(results.find((r) => r.type === 'video').url);
  near(firstPixel(video), firstPixel(readFileSync(VIDEO)).reverse(), 12); // H.264 is lossy

  // the project exposes the LUT, and it cannot be deleted while in use
  const { body: project } = await c.call('GET', c.path, undefined, 200);
  assert.deepEqual(project.luts, [lut]);
  await c.call('DELETE', `${c.path}/lut/${lut._id}`, undefined, 400);
  await c.call('DELETE', `${c.path}/tool/${project.tools[0]._id}`, undefined, 204);
  await c.call('DELETE', `${c.path}/lut/${lut._id}`, undefined, 204);
  assert.deepEqual((await c.call('GET', c.path, undefined, 200)).body.luts, []);
});

test('an anonymous user can apply a built-in look, chained with another tool', async () => {
  const c = await Client.create('anonymous');
  await c.upload('img', 'orange.png', solidPng('0xC86432'), 'image/png', 204);
  await c.call('POST', `${c.path}/tool`, { procedure: 'border', params: { borderWidth: 4, r: 255, g: 0, b: 0 } }, 201);
  await c.grade({ look: 'bw', intensity: 100, gamma: 1 }, 201);
  const [result] = await c.apply(1);
  near(firstPixel(await download(result.url)), [76, 76, 76], 2); // the red border was graded too
});

test('invalid requests are refused and leave the project unchanged', async () => {
  const c = await Client.create('free');
  const forbidden = await c.upload('lut', 'swap.cube', swapCube, 'text/plain', 403);
  assert.match(forbidden.body, /premium/);
  await c.grade({ look: 'vhs' }, 400);
  await c.grade({ look: 'bw', lutPath: '/etc/passwd' }, 400);
  await c.grade({ look: 'custom', lutId: '000000000000000000000000' }, 400);

  const p = await Client.create('premium');
  const broken = await p.upload('lut', 'broken.cube', 'LUT_3D_SIZE 2\n0 0 0\n', 'text/plain', 400);
  assert.match(broken.body, /1 entries, expected 8/);
  await p.upload('lut', 'photo.png', solidPng('red'), 'image/png', 400);
  await p.upload('lut', 'huge.cube', Buffer.alloc(17 * 1024 * 1024, '#'), 'text/plain', 413);

  for (const client of [c, p]) {
    const { body } = await client.call('GET', client.path, undefined, 200);
    assert.deepEqual([body.tools, body.luts], [[], []]);
  }
});
