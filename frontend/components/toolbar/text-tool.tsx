import { useEffect, useRef, useState } from "react";
import { FileUp, Plus, Trash2, Type } from "lucide-react";
import { ToolbarButton } from "./toolbar-button";
import TextSketch, { appliesTo } from "./text-sketch";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Slider } from "../ui/slider";
import { useToast } from "@/hooks/use-toast";
import { parseCaptions } from "@/lib/captions";
import { isVideo } from "@/lib/projects";
import { TextBlock, TextOverlayParams } from "@/lib/tool-types";
import { cn } from "@/lib/utils";
import { useCurrentImage, useProjectInfo, useUnsavedChanges } from "@/providers/project-provider";
import { useSession } from "@/providers/session-provider";

// Same limits as the projects service, which has the last word
const MAX_BLOCKS = { anonymous: 0, free: 20, premium: 500 };
const MAX_TEXT = 500;

const newBlock: TextBlock = {
  text: "Text",
  start: 0,
  end: null,
  position: "bottom-center",
  size: 6,
  color: "#ffffff",
  bold: false,
  box: false,
  target: "all",
};

const positions = ["top", "middle", "bottom"].flatMap((v) =>
  ["left", "center", "right"].map((h) => `${v}-${h}` as TextBlock["position"]),
);

const round = (n: number) => Math.round(n * 100) / 100;

const blockError = ({ text, start, end }: TextBlock) =>
  !text.trim()
    ? "has no text"
    : [...text].length > MAX_TEXT
      ? `has more than ${MAX_TEXT} characters`
      : start < 0
        ? "starts before 0"
        : end !== null && end <= start
          ? "must end after it starts"
          : null;

export default function TextTool({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [blocks, setBlocks] = useState<TextBlock[]>([]);
  const [selected, setSelected] = useState(0);
  const [time, setTime] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const project = useProjectInfo();
  const current = useCurrentImage();
  const session = useSession();
  const { toast } = useToast();
  const { setHasUnsavedChanges } = useUnsavedChanges();

  const saved = project.tools.find((t) => t.procedure === "text_overlay")?.params as
    | TextOverlayParams
    | undefined;
  const savedKey = JSON.stringify(saved?.blocks ?? []);
  useEffect(() => {
    setBlocks((JSON.parse(savedKey) as TextBlock[]).map((block) => ({ ...newBlock, ...block })));
    setSelected(0);
    setTime(0);
  }, [open, savedKey]);

  const maxBlocks = MAX_BLOCKS[session.user.type];
  const hasVideos = project.imgs.some((img) => isVideo(img));
  const block = blocks[selected];
  const duration = current?.video?.duration;

  const change = (next: TextBlock[], select = selected) => {
    setBlocks(next);
    setSelected(Math.max(0, Math.min(select, next.length - 1)));
    setHasUnsavedChanges(true);
  };
  const update = (changes: Partial<TextBlock>) =>
    change(blocks.map((item, i) => (i === selected ? { ...item, ...changes } : item)));

  async function importCaptions(file?: File) {
    if (!file) return;
    try {
      const captions = parseCaptions(await file.arrayBuffer());
      const total = blocks.length + captions.length;
      if (total > maxBlocks) {
        throw new Error(
          `The file has ${captions.length} captions, for a total of ${total} blocks. Your plan allows ${maxBlocks}.`,
        );
      }
      // Captions belong to one video: the one being edited
      const target = current && isVideo(current) ? current._id : "videos";
      change([...blocks, ...captions.map((caption) => ({ ...newBlock, ...caption, target }))], blocks.length);
      toast({ title: `${captions.length} captions imported` });
    } catch (error) {
      toast({
        title: "The captions could not be imported",
        description: (error as Error).message,
        variant: "destructive",
      });
    }
  }

  const invalid = blocks.findIndex((item) => blockError(item));
  const problem =
    blocks.length > maxBlocks
      ? `Your plan allows ${maxBlocks} text blocks.`
      : invalid >= 0
        ? `Block ${invalid + 1} ${blockError(blocks[invalid])}.`
        : null;
  const neverShown =
    block && current && duration !== undefined && appliesTo(block, current) && block.start >= duration;

  return (
    <ToolbarButton
      open={open}
      setOpen={setOpen}
      icon={Type}
      label="Text and captions"
      dialog="Titles and captions become part of the exported images and videos."
      disabled={disabled}
      requiresAccount
      isDefault={blocks.length === 0 && !saved}
      saveDisabled={blocks.length === 0 || problem !== null}
      tool={{ procedure: "text_overlay", params: { blocks } }}
      onDefault={() => {
        setBlocks([]);
        setHasUnsavedChanges(false);
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          {current && (
            <TextSketch media={current} blocks={blocks} time={time} onTime={setTime} />
          )}
          <p className="text-xs text-muted-foreground">
            Approximate and without the other effects. Use Preview for the exact result.
            {hasVideos &&
              " Times count from the beginning of the video after any trim or speed change placed before the text."}
          </p>
          <div className="flex gap-1">
            <Button
              variant="outline"
              className="h-8 text-xs"
              disabled={blocks.length >= maxBlocks}
              onClick={() =>
                change([...blocks, { ...newBlock, start: round(time) }], blocks.length)
              }
            >
              <Plus /> Add text
            </Button>
            {hasVideos && (
              <Button
                variant="outline"
                className="h-8 text-xs"
                onClick={() => fileInput.current?.click()}
              >
                <FileUp /> Import captions (.srt, .vtt)
              </Button>
            )}
            <input
              ref={fileInput}
              type="file"
              accept=".srt,.vtt"
              className="hidden"
              aria-label="Captions file"
              onChange={(e) => {
                importCaptions(e.target.files?.[0]);
                e.target.value = ""; // the same file can be chosen again
              }}
            />
          </div>
          <div className="max-h-40 overflow-y-auto rounded border" role="listbox" aria-label="Text blocks">
            {blocks.length === 0 && (
              <p className="p-2 text-xs text-muted-foreground">No text yet.</p>
            )}
            {blocks.map((item, i) => (
              <button
                key={i}
                type="button"
                role="option"
                aria-selected={i === selected}
                className={cn(
                  "flex w-full gap-2 px-2 py-1 text-left text-xs",
                  i === selected && "bg-accent",
                  blockError(item) && "text-red-500",
                )}
                onClick={() => setSelected(i)}
              >
                {hasVideos && (
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.start.toFixed(1)}–{item.end === null ? "end" : item.end.toFixed(1)}
                  </span>
                )}
                <span className="truncate">{item.text || "(no text)"}</span>
              </button>
            ))}
          </div>
        </div>

        {block && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label htmlFor="text-content">
                Block {selected + 1} of {blocks.length}
              </Label>
              <Button
                variant="outline"
                size="icon"
                className="size-7"
                aria-label="Delete this block"
                onClick={() => change(blocks.filter((_, i) => i !== selected))}
              >
                <Trash2 />
              </Button>
            </div>
            <textarea
              id="text-content"
              rows={3}
              className="w-full rounded border bg-background p-2 text-sm"
              value={block.text}
              onChange={(e) => update({ text: e.target.value })}
            />

            {hasVideos && (
              <div className="grid grid-cols-2 gap-2">
                {(["start", "end"] as const).map((field) => (
                  <div key={field} className="space-y-1">
                    <Label htmlFor={`text-${field}`}>
                      {field === "start" ? "Start (s)" : "End (s)"}
                    </Label>
                    <Input
                      id={`text-${field}`}
                      type="number"
                      min={0}
                      step={0.1}
                      placeholder={field === "end" ? "until the end" : "0"}
                      value={block[field] ?? ""}
                      onChange={(e) =>
                        update(
                          field === "start"
                            ? { start: Number(e.target.value) }
                            : { end: e.target.value === "" ? null : Number(e.target.value) },
                        )
                      }
                    />
                    {current && isVideo(current) && (
                      <Button
                        variant="outline"
                        className="h-6 w-full text-xs"
                        onClick={() => update({ [field]: round(time) })}
                      >
                        Use {time.toFixed(1)} s
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-4">
              <div className="space-y-1">
                <Label>Position</Label>
                <div className="grid w-24 grid-cols-3 gap-1" role="radiogroup" aria-label="Position">
                  {positions.map((position) => (
                    <button
                      key={position}
                      type="button"
                      role="radio"
                      aria-checked={block.position === position}
                      aria-label={position.replace("-", " ")}
                      className={cn(
                        "h-5 rounded border",
                        block.position === position ? "bg-primary" : "bg-background hover:bg-accent",
                      )}
                      onClick={() => update({ position })}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="text-color">Color</Label>
                <input
                  id="text-color"
                  type="color"
                  className="block h-8 w-12 rounded border bg-background"
                  value={block.color}
                  onChange={(e) => update({ color: e.target.value })}
                />
              </div>
              <div className="space-y-1 text-sm">
                {(["bold", "box"] as const).map((field) => (
                  <label key={field} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={block[field]}
                      onChange={(e) => update({ [field]: e.target.checked })}
                    />
                    {field === "bold" ? "Bold" : "Dark box"}
                  </label>
                ))}
              </div>
            </div>

            <Label>Size: {block.size}% of the height</Label>
            <Slider
              aria-label="Size"
              min={2}
              max={30}
              step={1}
              value={[block.size]}
              onValueChange={([size]) => update({ size })}
            />

            <div className="space-y-1">
              <Label htmlFor="text-target">Show in</Label>
              <select
                id="text-target"
                className="w-full rounded border bg-background p-2 text-sm"
                value={block.target}
                onChange={(e) => update({ target: e.target.value })}
              >
                <option value="all">All images and videos</option>
                {(hasVideos || block.target === "videos") && <option value="videos">All videos</option>}
                {project.imgs.map((img) => (
                  <option key={img._id} value={img._id}>
                    Only {img.name}
                  </option>
                ))}
                {/* e.g. from a preset, or a file that was deleted */}
                {!["all", "videos"].includes(block.target) &&
                  !project.imgs.some((img) => img._id === block.target) && (
                    <option value={block.target}>A file that is not in this project</option>
                  )}
              </select>
            </div>
            {neverShown && (
              <p className="text-xs text-amber-600">
                This block starts after the end of the video ({duration.toFixed(1)} s).
              </p>
            )}
          </div>
        )}
      </div>
      {problem && <p className="text-xs text-red-500">{problem}</p>}
    </ToolbarButton>
  );
}
