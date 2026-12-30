// Shared by the end-to-end tests: media helpers and a client of the public API.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // the local certificate is self-signed
const BASE = process.env.PICTURAS_URL ?? 'https://localhost:8080';
export const VIDEO = new URL('../../samples/video/sample_6s.mov', import.meta.url).pathname;

export const ffmpeg = (args, input) => execFileSync('ffmpeg', ['-v', 'error', ...args], { input, maxBuffer: 1 << 28 });
export const solidPng = (color, size = '64x48') => ffmpeg(['-f', 'lavfi', '-i', `color=${color}:s=${size}`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']);
export const firstPixel = (file) => [...ffmpeg(['-i', '-', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], file).subarray(0, 3)];
export const near = (actual, expected, tolerance) =>
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= tolerance), `${actual} is not close to ${expected}`);
export class Client {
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

  text(blocks, expected) {
    return this.call('POST', `${this.path}/tool`, { procedure: 'text_overlay', params: { blocks } }, expected);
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
export const download = async (url) => Buffer.from(await (await fetch(url)).arrayBuffer());
