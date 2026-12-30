const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_BLOCKS, refuseText, requestedBlocks } = require('../utils/textOverlay');
const { validatePipeline, videoPipeline, videoOps, imageTools, workerParams, unsupportedVideoTools } = require('../utils/video');

const V1 = 'a'.repeat(24), V2 = 'b'.repeat(24), IMG = 'c'.repeat(24);
const text = (...blocks) => ({ position: 0, procedure: 'text_overlay', params: { blocks } });
const project = (tools) => ({
  _id: 'p', user_id: 'u', tools, luts: [],
  imgs: [{ _id: V1, media_type: 'video' }, { _id: V2, media_type: 'video' }, { _id: IMG, media_type: 'image' }],
});
const check = (...blocks) => validatePipeline([text(...blocks)], project([]));

test('valid blocks are accepted and invalid ones refused, naming the block', () => {
  assert.equal(check({ text: 'Ação — 漢字' }), null);
  assert.equal(check({
    text: 'Title', start: 1, end: 2.5, position: 'top-left', size: 8, color: '#FFaa00', bold: true, box: true, target: V1,
  }, { text: 'until the end', start: 3, end: null, target: 'videos' }), null);
  for (const block of [
    null, 'text', {}, { text: '  ' }, { text: 'x'.repeat(501) }, { text: 'a', start: -1 }, { text: 'a', start: '1' },
    { text: 'a', start: 2, end: 2 }, { text: 'a', end: Infinity }, { text: 'a', position: 'centre' },
    { text: 'a', size: 1 }, { text: 'a', color: 'red' }, { text: 'a', box: 'yes' }, { text: 'a', target: '../x' },
    { text: 'a', inputImageURI: '/etc/passwd' },
  ]) assert.match(check({ text: 'ok' }, block), /block 2/, JSON.stringify(block));
});

test('the tool needs blocks, only blocks, and appears once', () => {
  const p = project([]);
  assert.match(validatePipeline([text()], p), /at least one/);
  assert.match(validatePipeline([{ procedure: 'text_overlay', params: { blocks: [{ text: 'a' }], outputImageURI: 'x' } }], p), /Unknown/);
  assert.match(validatePipeline([text({ text: 'a' }), text({ text: 'b' })], p), /Only one/);
});

test('limits depend on the profile', () => {
  assert.match(refuseText('anonymous', 1), /account/);
  assert.equal(refuseText('free', MAX_BLOCKS.free), null);
  assert.match(refuseText('free', MAX_BLOCKS.free + 1), /allows 20 .* 21/);
  assert.equal(refuseText('premium', MAX_BLOCKS.premium), null);
  assert.match(refuseText('premium', MAX_BLOCKS.premium + 1), /500/);
});

test('blocks are counted in a new tool, in its new parameters and in a reordered list', () => {
  const tool = text({ text: 'a' }, { text: 'b' });
  assert.equal(requestedBlocks(tool), 2);
  assert.equal(requestedBlocks({ params: tool.params }), 2);
  assert.equal(requestedBlocks([{ procedure: 'bw', params: {} }, tool]), 2);
  for (const body of [undefined, null, {}, { params: null }, [null]]) assert.equal(requestedBlocks(body), 0);
});

test('each file only receives its own blocks, without the target', () => {
  const p = project([text({ text: 'all' }, { text: 'videos', target: 'videos' }, { text: 'one', target: V1 }, { text: 'img', target: IMG })]);
  const received = (id) => workerParams(p.tools[0], p, id).blocks.map((b) => b.text);
  assert.deepEqual(received(V1), ['all', 'videos', 'one']);
  assert.deepEqual(received(V2), ['all', 'videos']);
  assert.deepEqual(received(IMG), ['all', 'img']);
  assert.ok(workerParams(p.tools[0], p, V1).blocks.every((b) => !('target' in b)));
  assert.deepEqual(unsupportedVideoTools(p), []);
});

test('a video without text of its own is not charged for it', () => {
  const p = project([text({ text: 'one', target: V1 }), { position: 1, procedure: 'speed', params: { factor: 2 } }]);
  assert.deepEqual(videoPipeline(p, V1).map((t) => t.procedure), ['text_overlay', 'speed']);
  assert.deepEqual(videoPipeline(p, V2).map((t) => t.procedure), ['speed']);
  assert.equal(videoOps(p), 3);
  assert.deepEqual(imageTools(p).map((t) => t.procedure), ['text_overlay']);
  assert.deepEqual(workerParams(p.tools[0], p, IMG).blocks, []); // the image tool leaves it unchanged
});
