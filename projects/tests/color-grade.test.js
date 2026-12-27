const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  LUT_MAX_PER_PROJECT, parseCube, refuseLut, lutInUse, publicLuts, workerParams, ensureLutFiles,
} = require('../utils/colorGrade');
const { validatePipeline, videoPipeline, videoOps, imageTools, unsupportedVideoTools } = require('../utils/video');

const grade = (params, position = 0) => ({ position, procedure: 'color_grade', params });
const project = (tools = []) => ({
  _id: 'p', user_id: 'u', tools,
  luts: [{ _id: 'l1', name: 'film.cube', size: 2, key: 'secret-key.cube' }],
  imgs: [{ _id: 'v', media_type: 'video' }, { _id: 'i', media_type: 'image' }],
});
const rows = Array.from({ length: 8 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${i >> 2}`);
const cube = (header = 'LUT_3D_SIZE 2', data = rows) => Buffer.from([header, ...data].join('\n'));

test('valid grades are accepted and invalid ones refused with a reason', () => {
  const check = (params) => validatePipeline([grade(params)], project());
  assert.equal(check({ look: 'sepia', intensity: 50, gamma: 1.2 }), null);
  assert.equal(check({ look: 'none', gamma: 0.8 }), null);
  assert.equal(check({ look: 'custom', lutId: 'l1' }), null);
  for (const params of [
    null, [], {}, { look: 'vhs' }, { look: 'bw', intensity: 101 }, { look: 'bw', intensity: '50' },
    { look: 'bw', gamma: 0 }, { look: 'custom' }, { look: 'custom', lutId: 'other-project' },
    { look: 'bw', lutId: 'l1' },
  ]) assert.equal(typeof check(params), 'string', JSON.stringify(params));
});

test('a client cannot inject file paths through the parameters', () => {
  for (const key of ['lutPath', 'inputImageURI', 'outputImageURI']) {
    assert.match(validatePipeline([grade({ look: 'bw', [key]: '/etc/passwd' })], project()), /Unknown/);
  }
});

test('grades apply to images and videos and the worker gets a path, not an id', () => {
  const p = project([grade({ look: 'custom', lutId: 'l1', intensity: 70 }), { position: 1, procedure: 'speed', params: { factor: 2 } }]);
  const expected = { look: 'custom', intensity: 70, lutPath: './images/users/u/projects/p/luts/l1.cube' };
  assert.deepEqual(videoPipeline(p, 'v')[0].params, expected);
  assert.deepEqual(workerParams(imageTools(p)[0], p), expected);
  assert.equal(p.tools[0].params.lutId, 'l1'); // stored parameters are untouched
  assert.equal(videoOps(p), 2);
  assert.deepEqual(unsupportedVideoTools(p), []);
});

test('frame extraction stays the last step after a grade', () => {
  const extract = { position: 0, procedure: 'extract_frames', params: { mode: 'count', count: 2, format: 'png' } };
  assert.match(validatePipeline([extract, grade({ look: 'bw' }, 1)], project()), /last/);
});

test('cube files: common variations pass, malformed ones are refused', () => {
  assert.deepEqual(parseCube(cube()), { size: 2 });
  assert.deepEqual(parseCube(Buffer.from('\ufeffTITLE "x"\r\n# c\r\nLUT_3D_SIZE 2\r\nDOMAIN_MIN 0.0 0 0\r\nDOMAIN_MAX 1 1 1.0\r\n' + rows.join('\r\n') + '\r\n')), { size: 2 });
  assert.deepEqual(parseCube(cube(undefined, ['-0.01 1.02 1e-3', ...rows.slice(1)])), { size: 2 });
  for (const bad of [
    Buffer.from(''), Buffer.from([0xff, 0xfe, 0x00]), Buffer.from('<html>'), cube('LUT_1D_SIZE 2'), cube('LUT_3D_SIZE 66'),
    cube('LUT_3D_SIZE two'), cube('# no size'), cube(undefined, rows.slice(1)), cube(undefined, [...rows, '0 0 0']),
    cube(undefined, ['255 0 0', ...rows.slice(1)]), cube(undefined, ['NaN 0 0', ...rows.slice(1)]),
    cube('LUT_3D_SIZE 2\nDOMAIN_MAX 2 2 2'),
  ]) assert.ok(parseCube(bad).error, bad.toString().slice(0, 40));
});

test('only premium users add LUTs, within the limit of the project', () => {
  const file = { originalname: 'Film.CUBE' };
  assert.equal(refuseLut({ userType: 'premium', project: project(), file }), null);
  for (const userType of ['anonymous', 'free']) {
    assert.equal(refuseLut({ userType, project: project(), file }).status, 403);
  }
  assert.equal(refuseLut({ userType: 'premium', project: project(), file: undefined }).status, 400);
  assert.equal(refuseLut({ userType: 'premium', project: project(), file: { originalname: 'a.png' } }).status, 400);
  const full = { luts: Array(LUT_MAX_PER_PROJECT).fill({}) };
  assert.match(refuseLut({ userType: 'premium', project: full, file }).message, /at most/);
});

test('a LUT in the pipeline is in use and its storage key is not exposed', () => {
  assert.equal(lutInUse(project([grade({ look: 'custom', lutId: 'l1' })]), 'l1'), true);
  assert.equal(lutInUse(project([grade({ look: 'bw' })]), 'l1'), false);
  assert.deepEqual(publicLuts(project()), [{ _id: 'l1', name: 'film.cube', size: 2 }]);
  assert.deepEqual(publicLuts({}), []); // projects created before LUTs existed
});

test('LUTs are copied once to the shared volume and a failed download leaves nothing', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'luts-'));
  t.after(() => fs.rmSync(root, { recursive: true }));
  const p = project([grade({ look: 'custom', lutId: 'l1' }), grade({ look: 'bw' }, 1)]);
  const target = path.join(root, workerParams(p.tools[0], p).lutPath);

  await assert.rejects(ensureLutFiles(p, { root, download: async () => { throw new Error('storage down'); } }));
  assert.equal(fs.existsSync(target), false);

  const keys = [];
  const download = async (key) => { keys.push(key); return cube(); };
  await ensureLutFiles(p, { root, download });
  await ensureLutFiles(p, { root, download });
  assert.deepEqual(keys, ['secret-key.cube']);
  assert.deepEqual(fs.readFileSync(target), cube());
  assert.deepEqual(fs.readdirSync(path.dirname(target)), ['l1.cube']);
});
