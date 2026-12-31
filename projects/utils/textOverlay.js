// Text overlay in the projects orchestrator: parameter rules, profile limits
// and which blocks each image or video receives.
// The same rules are enforced again by the workers (Tools/utils/text_overlay.py).
// Adapted from PL3-G7/UC-VID-004 (Phase 1).
const TOOL = "text_overlay";

const limit = (name, def) => {
  const v = parseInt(process.env[name], 10);
  return v > 0 ? v : def;
};
// Anonymous users cannot add text
const MAX_BLOCKS = {
  free: limit("TEXT_FREE_MAX_BLOCKS", 20),
  premium: limit("TEXT_PREMIUM_MAX_BLOCKS", 500),
};
const MAX_TEXT = 500;
const POSITIONS = ["top", "middle", "bottom"].flatMap((v) =>
  ["left", "center", "right"].map((h) => `${v}-${h}`)
);

const between = (value, low, high) =>
  typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;

// One rule per field of a block. `end: null` means until the end of the video.
const FIELDS = {
  text: [(v) => typeof v === "string" && v.trim() && [...v].length <= MAX_TEXT, `needs between 1 and ${MAX_TEXT} characters`],
  start: [(v) => v === undefined || between(v, 0, 86400), "has an invalid start time"],
  end: [(v) => v === undefined || v === null || between(v, 0, 86400), "has an invalid end time"],
  position: [(v) => v === undefined || POSITIONS.includes(v), "has an unknown position"],
  size: [(v) => v === undefined || between(v, 2, 30), "needs a size between 2 and 30"],
  color: [(v) => v === undefined || (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)), "needs a color in the #rrggbb format"],
  bold: [(v) => v === undefined || typeof v === "boolean", "has an invalid bold option"],
  box: [(v) => v === undefined || typeof v === "boolean", "has an invalid box option"],
  // "all", "videos" or the id of one image or video
  target: [(v) => v === undefined || (typeof v === "string" && /^(all|videos|[0-9a-f]{24})$/i.test(v)), "has an invalid target"],
};

// Returns null, or a message with the reason
function validateTexts(tools) {
  const texts = (tools || []).filter((t) => t.procedure === TOOL);
  if (texts.length > 1) return "Only one text tool is allowed: add the text as another block";
  for (const { params } of texts) {
    const blocks = params && params.blocks;
    if (!Array.isArray(blocks) || blocks.length === 0) return "Text requires at least one block";
    if (Object.keys(params).length > 1) return "Unknown text parameter";
    if (blocks.length > MAX_BLOCKS.premium) return `Text is limited to ${MAX_BLOCKS.premium} blocks`;
    for (const [i, block] of blocks.entries()) {
      if (!block || typeof block !== "object" || Array.isArray(block)) return `Text block ${i + 1} is invalid`;
      if (Object.keys(block).some((key) => !FIELDS[key])) return `Text block ${i + 1} has an unknown parameter`;
      for (const [key, [valid, reason]] of Object.entries(FIELDS)) {
        if (!valid(block[key])) return `Text block ${i + 1} ${reason}`;
      }
      if (typeof block.end === "number" && block.end <= (block.start ?? 0)) {
        return `Text block ${i + 1} must end after it starts`;
      }
    }
  }
  return null;
}

// Why a user of this type cannot store this many blocks, or null
function refuseText(userType, count) {
  const max = MAX_BLOCKS[userType];
  if (!max) return "Create an account to add text to your project";
  if (count > max) {
    const upgrade = userType === "premium" ? "" : ". Premium users can add more";
    return `Your plan allows ${max} text blocks and this project would have ${count}${upgrade}`;
  }
  return null;
}

// The number of text blocks a request wants to store: a new tool, the new
// parameters of a tool, or a list of tools
function requestedBlocks(body) {
  const tools = Array.isArray(body) ? body : [body];
  const count = (tool) => (tool && tool.params && Array.isArray(tool.params.blocks) ? tool.params.blocks.length : 0);
  return tools.reduce((total, tool) => total + count(tool), 0);
}

// The blocks one image or video receives, as the workers expect them
function blocksFor(tool, media) {
  const isVideo = media && media.media_type === "video";
  return tool.params.blocks
    .filter(({ target = "all" }) =>
      target === "all" || (target === "videos" ? isVideo : String(media && media._id) === target))
    .map(({ target, ...block }) => block);
}

module.exports = { TOOL, MAX_BLOCKS, validateTexts, refuseText, requestedBlocks, blocksFor };
