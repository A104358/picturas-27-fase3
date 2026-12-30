/* eslint-disable @next/next/no-img-element */
import { isVideo, ProjectImage } from "@/lib/projects";
import { TextBlock } from "@/lib/tool-types";

export const appliesTo = ({ target }: TextBlock, media: ProjectImage) =>
  target === "all" || (target === "videos" ? isVideo(media) : target === media._id);

const alignment = { left: "flex-start", center: "center", right: "flex-end" } as const;
const vertical = {
  top: { top: "4%" },
  middle: { top: "50%", transform: "translateY(-50%)" },
  bottom: { bottom: "4%" },
} as const;

const isDark = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 110;
};

/**
 * The selected image or video with the text drawn by the browser, to place and
 * time blocks without waiting. Follows Tools/utils/text_overlay.py.
 */
export default function TextSketch({
  media,
  blocks,
  time,
  onTime,
}: {
  media: ProjectImage;
  blocks: TextBlock[];
  time: number;
  onTime: (time: number) => void;
}) {
  const video = isVideo(media);
  const shown = blocks.filter(
    (block) =>
      appliesTo(block, media) &&
      (!video || (block.start <= time && time < (block.end ?? Infinity))),
  );
  const positions = [...new Set(shown.map((block) => block.position))];

  return (
    <div className="flex justify-center rounded bg-black">
      <div className="relative">
        {video ? (
          <video
            src={media.url}
            controls
            className="block max-h-72 max-w-full"
            onTimeUpdate={(e) => onTime(e.currentTarget.currentTime)}
            onSeeking={(e) => onTime(e.currentTarget.currentTime)}
          />
        ) : (
          <img src={media.url} alt={media.name} className="block max-h-72 max-w-full" />
        )}
        <div
          data-testid="text-sketch"
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{ containerType: "size" }}
        >
          {positions.map((position) => {
            const [v, h] = position.split("-") as [keyof typeof vertical, keyof typeof alignment];
            return (
              <div
                key={position}
                className="absolute inset-x-[4%] flex flex-col"
                style={{ ...vertical[v], alignItems: alignment[h], textAlign: h }}
              >
                {shown
                  .filter((block) => block.position === position)
                  .map((block, i) => (
                    <span
                      key={i}
                      className="whitespace-pre-wrap break-words"
                      style={{
                        fontFamily: "'DejaVu Sans', Verdana, sans-serif",
                        fontSize: `${block.size}cqh`,
                        fontWeight: block.bold ? 700 : 400,
                        lineHeight: 1.17,
                        padding: "0.35em",
                        maxWidth: "100%",
                        color: block.color,
                        background: block.box ? "rgb(0 0 0 / 59%)" : undefined,
                        WebkitTextStroke: block.box
                          ? undefined
                          : `0.12em ${isDark(block.color) ? "white" : "black"}`,
                        paintOrder: "stroke fill",
                      }}
                    >
                      {block.text}
                    </span>
                  ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
