import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LoaderCircle, Palette, Trash2, Upload } from "lucide-react";
import { ToolbarButton } from "./toolbar-button";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Slider } from "../ui/slider";
import { useToast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/error-messages";
import { useProjectLuts } from "@/lib/mutations/projects";
import { ColorGradeToolParams, ColorLook } from "@/lib/tool-types";
import { useProjectInfo, useUnsavedChanges } from "@/providers/project-provider";
import { useSession } from "@/providers/session-provider";

const defaults: ColorGradeToolParams = { look: "none", intensity: 100, gamma: 1 };

const looks: { value: ColorLook; label: string }[] = [
  { value: "none", label: "None (gamma only)" },
  { value: "sepia", label: "Sepia" },
  { value: "bw", label: "Black & white" },
  { value: "high_contrast", label: "High contrast" },
  { value: "cinematic", label: "Cinematic" },
];

export default function ColorGradeTool({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [params, setParams] = useState<ColorGradeToolParams>(defaults);
  const fileInput = useRef<HTMLInputElement>(null);
  const project = useProjectInfo();
  const session = useSession();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { setHasUnsavedChanges } = useUnsavedChanges();
  const { add, remove } = useProjectLuts(
    session.user._id,
    project._id,
    session.token,
    searchParams.get("owner") ?? session.user._id,
    searchParams.get("share") ?? undefined,
  );

  const luts = project.luts ?? [];
  const isPremium = session.user.type === "premium";
  const busy = add.isPending || remove.isPending;
  const saved = project.tools.find((t) => t.procedure === "color_grade")?.params as
    | ColorGradeToolParams
    | undefined;
  // Compared by value: adding or deleting a LUT reloads the project, and that
  // must not discard what is being edited
  const savedKey = JSON.stringify(saved ?? null);
  const savedParams = useRef(defaults);

  useEffect(() => {
    savedParams.current = { ...defaults, ...JSON.parse(savedKey) };
    setParams(savedParams.current);
  }, [savedKey]);

  useEffect(() => {
    if (!open) setParams(savedParams.current); // closing discards the edits
  }, [open]);

  // The panel closes when the window loses focus, which includes opening the
  // file dialog. The edits are kept here and the panel reopens after the import.
  const paramsBeforeImport = useRef(defaults);

  const update = (changes: Partial<ColorGradeToolParams>) => {
    setParams((value) => ({ ...value, ...changes }));
    setHasUnsavedChanges(true);
  };

  // The select holds either a built-in look or the id of a LUT
  const selectLook = (value: string) =>
    luts.some((lut) => lut._id === value)
      ? update({ look: "custom", lutId: value })
      : update({ look: value as ColorLook, lutId: undefined });

  const showError = (error: unknown) =>
    toast({ ...getErrorMessage("project-update", error), variant: "destructive" });

  function uploadLut(file?: File) {
    if (!file) return;
    add.mutate(
      { file, projectVersion: project.version },
      {
        onSuccess: ({ lut }) => {
          setOpen(true);
          update({ ...paramsBeforeImport.current, look: "custom", lutId: lut._id });
        },
        onError: showError,
      },
    );
  }

  function removeLut(lutId: string) {
    remove.mutate(
      { lutId, projectVersion: project.version },
      {
        onSuccess: () => update({ look: "none", lutId: undefined }),
        onError: showError,
      },
    );
  }

  const noEffect =
    (params.look === "none" || params.intensity === 0) && params.gamma === 1;

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".cube"
        className="hidden"
        aria-label="LUT file"
        onChange={(e) => {
          uploadLut(e.target.files?.[0]);
          e.target.value = ""; // the same file can be chosen again
        }}
      />
      <ToolbarButton
        open={open}
        setOpen={setOpen}
        icon={Palette}
        label="Colour grade"
        disabled={disabled}
        isDefault={noEffect && !saved}
        saveDisabled={noEffect || busy}
        tool={{ procedure: "color_grade", params }}
        onDefault={() => {
          setParams(defaults);
          setHasUnsavedChanges(false);
        }}
      >
        <div className="space-y-3 max-w-72">
          <Label htmlFor="grade-look">Look</Label>
          <div className="flex gap-1">
            <select
              id="grade-look"
              className="w-full min-w-0 rounded border bg-background p-2 text-sm"
              value={params.lutId ?? params.look}
              onChange={(e) => selectLook(e.target.value)}
            >
              {looks.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
              {luts.length > 0 && (
                <optgroup label="Custom LUTs">
                  {luts.map((lut) => (
                    <option key={lut._id} value={lut._id}>
                      {lut.name} ({lut.size}³)
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {params.lutId && params.lutId !== saved?.lutId && (
              <Button
                variant="outline"
                size="icon"
                aria-label="Delete this LUT from the project"
                disabled={busy}
                onClick={() => removeLut(params.lutId!)}
              >
                <Trash2 />
              </Button>
            )}
          </div>

          <Button
            variant="outline"
            className="h-8 w-full text-xs"
            disabled={!isPremium || busy}
            onClick={() => {
              paramsBeforeImport.current = params;
              fileInput.current?.click();
            }}
          >
            {add.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />}
            Import LUT (.cube)
          </Button>
          {!isPremium && (
            <p className="text-xs text-muted-foreground">
              Importing LUTs is available to premium users.
            </p>
          )}

          <Label>Intensity: {params.intensity}%</Label>
          <Slider
            aria-label="Intensity"
            min={0}
            max={100}
            step={1}
            value={[params.intensity]}
            disabled={params.look === "none"}
            onValueChange={([intensity]) => update({ intensity })}
          />
          <Label>Gamma: {params.gamma.toFixed(2)}</Label>
          <Slider
            aria-label="Gamma"
            min={0.1}
            max={3}
            step={0.05}
            value={[params.gamma]}
            onValueChange={([gamma]) => update({ gamma: Number(gamma.toFixed(2)) })}
          />
          <p className="text-xs text-muted-foreground">
            Applies to every image and video of the project. Gamma is applied before the look.
          </p>
        </div>
      </ToolbarButton>
    </>
  );
}
