// Colour grading in the projects orchestrator: parameter rules, .cube
// validation and the custom LUTs of a project.
// The same rules are enforced again by the workers (Tools/utils/color_grading.py).
// Adapted from PL3-G7/UC-VID-005 (Phase 1).
const fs = require("fs");
const path = require("path");

const TOOL = "color_grade";
const CUSTOM_LOOK = "custom";
const LOOKS = ["none", "sepia", "bw", "high_contrast", "cinematic", CUSTOM_LOOK];
const PARAMS = ["look", "intensity", "gamma", "lutId"];

const MIN_GRID = 2;
const MAX_GRID = 65;
// Real-world LUTs overshoot slightly; anything further is a wrong scale (e.g. 0-255)
const VALUE_TOLERANCE = 0.1;

const positive = (name, def) => {
  const v = parseFloat(process.env[name]);
  return v > 0 ? v : def;
};
const LUT_MAX_BYTES = positive("LUT_MAX_SIZE_MB", 16) * 1024 * 1024;
const LUT_MAX_PER_PROJECT = positive("LUT_MAX_PER_PROJECT", 10);

const inRange = (v, min, max) => typeof v === "number" && v >= min && v <= max;

// Returns null if the parameters are valid for this project, or the reason.
// Unknown keys are refused: parameters reach the workers next to file paths.
function validateColorGradeParams(params, project) {
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return "Colour grade parameters are required";
  }
  const unknown = Object.keys(params).filter((k) => !PARAMS.includes(k));
  if (unknown.length > 0) return `Unknown colour grade parameters: ${unknown.join(", ")}`;
  if (!LOOKS.includes(params.look)) return `Colour look must be one of: ${LOOKS.join(", ")}`;
  if (params.intensity !== undefined && !inRange(params.intensity, 0, 100)) {
    return "Colour grade intensity must be between 0 and 100";
  }
  if (params.gamma !== undefined && !inRange(params.gamma, 0.1, 3)) {
    return "Colour grade gamma must be between 0.1 and 3";
  }
  if (params.look === CUSTOM_LOOK) {
    if (!params.lutId) return "The custom look requires a LUT";
    if (!findLut(project, params.lutId)) return "The selected LUT does not exist in this project";
  } else if (params.lutId !== undefined) {
    return "A LUT can only be used with the custom look";
  }
  return null;
}

function validateColorGrades(tools, project) {
  for (const tool of tools || []) {
    if (tool.procedure !== TOOL) continue;
    const error = validateColorGradeParams(tool.params, project);
    if (error) return error;
  }
  return null;
}

// Checks a 3D .cube file. Returns { size } or { error }.
function parseCube(buffer) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch (_) {
    return { error: "it is not a text file in UTF-8" };
  }
  let size = null;
  let entries = 0;
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    const at = `line ${i + 1}`;

    if (key === "TITLE") continue;
    if (key === "LUT_1D_SIZE") return { error: "1D LUTs are not supported, a 3D LUT is required" };
    if (key === "LUT_3D_SIZE") {
      if (size !== null || parts.length !== 2 || !/^\d+$/.test(parts[1])) {
        return { error: `${at}: invalid LUT_3D_SIZE` };
      }
      size = Number(parts[1]);
      if (size < MIN_GRID || size > MAX_GRID) {
        return { error: `the grid size must be between ${MIN_GRID} and ${MAX_GRID}` };
      }
      continue;
    }
    const ranges = { DOMAIN_MIN: "0,0,0", DOMAIN_MAX: "1,1,1", LUT_3D_INPUT_RANGE: "0,1" };
    if (Object.hasOwn(ranges, key)) {
      if (parts.slice(1).map(Number).join() !== ranges[key]) {
        return { error: `${at}: only the 0 to 1 input range is supported` };
      }
      continue;
    }
    const isNumber = (p) => /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(p);
    if (parts.length !== 3 || !parts.every(isNumber)) {
      return { error: `${at}: expected three numbers` };
    }
    if (size === null) return { error: "LUT_3D_SIZE must come before the data" };
    if (!parts.every((p) => Number(p) >= -VALUE_TOLERANCE && Number(p) <= 1 + VALUE_TOLERANCE)) {
      return { error: `${at}: values must be between 0 and 1` };
    }
    entries += 1;
    if (entries > size ** 3) return { error: `it has more than ${size ** 3} entries` };
  }
  if (size === null) return { error: "LUT_3D_SIZE is missing" };
  if (entries !== size ** 3) return { error: `it has ${entries} entries, expected ${size ** 3}` };
  return { size };
}

// Why a LUT cannot be added to the project, as { status, message }, or null
function refuseLut({ userType, project, file }) {
  if (userType !== "premium") {
    return { status: 403, message: "Custom LUTs are only available to premium users" };
  }
  if (!file) return { status: 400, message: "No LUT file found" };
  if (path.extname(file.originalname || "").toLowerCase() !== ".cube") {
    return { status: 400, message: "Only .cube LUT files are supported" };
  }
  if ((project.luts || []).length >= LUT_MAX_PER_PROJECT) {
    return { status: 400, message: `A project can have at most ${LUT_MAX_PER_PROJECT} LUTs` };
  }
  return null;
}

function findLut(project, lutId) {
  return ((project && project.luts) || []).find((l) => String(l._id) === String(lutId));
}

function lutInUse(project, lutId) {
  return (project.tools || []).some(
    (t) => t.procedure === TOOL && t.params && String(t.params.lutId) === String(lutId)
  );
}

// What the browser needs to know about the LUTs of a project
function publicLuts(project) {
  return (project.luts || []).map((l) => ({ _id: l._id, name: l.name, size: l.size }));
}

// Where a LUT lives in the volume shared with the workers. LUTs never change
// after the upload, so a file that exists is always up to date.
function lutUri(project, lutId) {
  return `./images/users/${project.user_id}/projects/${project._id}/luts/${lutId}.cube`;
}

// Parameters as the workers expect them: the LUT id becomes a file path
function workerParams(tool, project) {
  if (tool.procedure !== TOOL) return tool.params;
  const { lutId, ...params } = tool.params;
  return lutId ? { ...params, lutPath: lutUri(project, lutId) } : params;
}

// Copies the LUTs used by the pipeline to the shared volume before any job is
// sent. `download(key)` returns the contents from the object storage.
async function ensureLutFiles(project, { root, download }) {
  const ids = new Set(
    (project.tools || [])
      .filter((t) => t.procedure === TOOL && t.params.lutId)
      .map((t) => String(t.params.lutId))
  );
  for (const id of ids) {
    const target = path.join(root, lutUri(project, id));
    if (fs.existsSync(target)) continue;
    const contents = await download(findLut(project, id).key);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    // Renamed when complete, so a worker never reads half a file
    const partial = `${target}.${process.pid}.${Date.now()}.part`;
    await fs.promises.writeFile(partial, contents);
    await fs.promises.rename(partial, target);
  }
}

module.exports = {
  LUT_MAX_BYTES,
  LUT_MAX_PER_PROJECT,
  validateColorGrades,
  parseCube,
  refuseLut,
  findLut,
  lutInUse,
  publicLuts,
  lutUri,
  workerParams,
  ensureLutFiles,
};
