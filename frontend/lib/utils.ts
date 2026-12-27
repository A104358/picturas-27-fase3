import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import JSZip from "jszip";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const MEDIA_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

const extensionOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

const extractZipMedia = async (zipFile: File): Promise<File[]> => {
  const zipContent = await new JSZip().loadAsync(zipFile);
  const mediaFiles: File[] = [];

  for (const [path, fileData] of Object.entries(zipContent.files)) {
    const name = path.split("/").pop() ?? "";
    const type = MEDIA_TYPES[extensionOf(name)];
    // Names starting with a dot are hidden files, e.g. the "._" ones macOS adds
    if (fileData.dir || !type || name.startsWith(".")) continue;
    mediaFiles.push(new File([await fileData.async("blob")], name, { type }));
  }

  return mediaFiles;
};

// The images and videos among the dropped files, including those inside .zip
// files. Goes by extension: the type the browser reports depends on the system
// (on Windows a .zip is "application/x-zip-compressed").
export const getDroppedMedia = async (files: File[]): Promise<File[]> => {
  const media: File[] = [];
  for (const file of files) {
    const extension = extensionOf(file.name);
    if (extension === "zip") {
      // An unreadable zip adds nothing
      media.push(...(await extractZipMedia(file).catch(() => [])));
    } else if (extension in MEDIA_TYPES) {
      media.push(file);
    }
  }
  return media;
};

export const createBlobUrlFromFile = async (file: File) => {
  if (file.stream) {
    const stream = file.stream();
    const blob = await new Response(stream).blob();
    const url = URL.createObjectURL(blob);
    return url;
  }

  throw new Error("File stream not available");
};

export const downloadBlob = (name: string, blobUrl: string) => {
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = name;
  a.click();
  a.remove();
};

export function getImageDimensions(
  imageUrl: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.width, height: img.height });
    img.onerror = (error) =>
      reject(new Error(`Failed to load image: ${error}`));
    img.src = imageUrl;
  });
}

export function rgbToHex(r: number, g: number, b: number): string {
  // Ensure the RGB values are within the range of 0 to 255
  r = Math.max(0, Math.min(255, r));
  g = Math.max(0, Math.min(255, g));
  b = Math.max(0, Math.min(255, b));

  // Convert each component to a hexadecimal string and pad with zero if necessary
  const hexR = r.toString(16).padStart(2, "0");
  const hexG = g.toString(16).padStart(2, "0");
  const hexB = b.toString(16).padStart(2, "0");

  // Combine the hexadecimal components into a single string
  return `#${hexR}${hexG}${hexB}`;
}

export function hexToRgb(
  hex: string,
): { r: number; g: number; b: number } | null {
  // Remove the hash at the start if it's there
  hex = hex.replace(/^#/, "");

  // Check if the hex is valid (either 3 or 6 characters long)
  if (hex.length !== 3 && hex.length !== 6) {
    return null; // Invalid hex format
  }

  // If the hex is 3 characters, expand it to 6 characters
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((char) => char + char)
      .join("");
  }

  // Parse the red, green, and blue values
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  return { r, g, b };
}

export function isValidHexColor(hex: string): boolean {
  // Regular expression to match valid HEX color codes
  const hexPattern = /^#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
  return hexPattern.test(hex);
}
