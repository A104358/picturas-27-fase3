export interface BinarizationToolParams {
  threshold: number; // 0-255
}

export interface BorderToolParams {
  borderWidth: number;
  r: number;
  g: number;
  b: number;
}

export interface BrightnessToolParams {
  brightness: number; // 0.0 - 2.0 (1.0 normal image)
}

export interface ContrastToolParams {
  contrastFactor: number; // 0.0 - 2.0 (1.0 normal image)
}

export interface CropToolParams {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ResizeToolParams {
  width: number;
  height: number;
}

export interface RotateToolParams {
  degrees: number; // 0 - 360
}

// Trim (time cut, video only), in seconds
export interface TrimToolParams {
  start: number;
  end: number;
  // the video this trim belongs to: trim times only make sense per video
  imgId: string;
}

// Playback speed (video only), from 0.25x to 5x
export interface SpeedToolParams {
  factor: number;
  // the video this speed change belongs to
  imgId: string;
}

export interface SaturationToolParams {
  saturationFactor: number; // 0.0 - 2.0 (1.0 normal image)
}

export type ExpandMode = "reflect" | "edge" | "solid" | "generative";

export type ExpandAiParams = {
  // UI atual
  percent?: number; // 1..200

  top: number;
  right: number;
  bottom: number;
  left: number;

  // modos
  mode?: ExpandMode;

  // solid only
  color?: string;

  // RF40 generative
  prompt?: string;
  negativePrompt?: string;
  seed?: number;
  steps?: number;
  guidance?: number;
};

export interface ExtractFramesParams {
  mode: "count" | "interval";
  count: number;
  interval: number;
  format: "png" | "jpeg";
}

export type ColorLook =
  | "none"
  | "sepia"
  | "bw"
  | "high_contrast"
  | "cinematic"
  | "custom";

export interface ColorGradeToolParams {
  look: ColorLook;
  intensity: number; // 0 - 100, strength of the look
  gamma: number; // 0.1 - 3 (1 = unchanged)
  lutId?: string; // only with the custom look
}

// A title or caption. Its times refer to the video after the trims and speed
// changes that come before the text in the pipeline; images ignore them.
export interface TextBlock {
  text: string;
  start: number; // seconds
  end: number | null; // null = until the end
  position: `${"top" | "middle" | "bottom"}-${"left" | "center" | "right"}`;
  size: number; // percentage of the picture height
  color: string; // #rrggbb
  bold: boolean;
  box: boolean; // dark box behind the text
  target: string; // "all", "videos" or the id of one image or video
}

export interface TextOverlayParams {
  blocks: TextBlock[];
}

export type ToolParams =
  | BinarizationToolParams
  | BorderToolParams
  | BrightnessToolParams
  | ContrastToolParams
  | CropToolParams
  | ResizeToolParams
  | RotateToolParams
  | SaturationToolParams
  | TrimToolParams
  | SpeedToolParams
  | ExpandAiParams
  | ExtractFramesParams
  | ColorGradeToolParams
  | TextOverlayParams
  | object;

export type ToolNames =
  | "border"
  | "brightness"
  | "contrast"
  | "cut"
  | "scale"
  | "saturation"
  | "binarization"
  | "rotate"
  | "resize"
  | "watermark"
  | "cut_ai"
  | "upgrade_ai"
  | "bg_remove_ai"
  | "text_ai"
  | "obj_ai"
  | "people_ai"
  | "expand_ai"
  | "trim"
  | "speed"
  | "subtitles"
  | "extract_frames"
  | "color_grade"
  | "text_overlay"
  | "project";
