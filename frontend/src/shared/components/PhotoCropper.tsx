import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Button } from "@/shared/components/Button";
import { Dialog } from "@/shared/components/Dialog";
import { Slider } from "@/shared/components/Slider";

const VIEW = 256; // the frame, in CSS pixels
const OUT = 512; // the saved photo, square, in pixels
const ZOOM_MAX = 400; // per cent
const NUDGE = 8; // arrow keys move the photo this far

type Offset = { x: number; y: number };

/** Keeps the photo covering the whole frame. */
function clampOffset(offset: Offset, width: number, height: number): Offset {
  return {
    x: Math.min(0, Math.max(VIEW - width, offset.x)),
    y: Math.min(0, Math.max(VIEW - height, offset.y)),
  };
}

/** The framed part of the photo as a square JPEG; the photo as it was where the browser can't. */
async function renderCrop(
  image: HTMLImageElement,
  scale: number,
  offset: Offset,
  original: Blob,
): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = OUT;
  canvas.height = OUT;
  const context = canvas.getContext("2d");
  if (!context || !image.naturalWidth || typeof canvas.toBlob !== "function") {
    return new File([original], "photo", { type: original.type });
  }
  const side = VIEW / scale;
  context.drawImage(image, -offset.x / scale, -offset.y / scale, side, side, 0, 0, OUT, OUT);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : new File([original], "photo");
}

/**
 * Adjust a photo within the circle it is shown in: drag it (or use the arrow keys) and zoom.
 * The result is saved as a square photo, so it appears the same everywhere.
 */
export function PhotoCropper({
  source,
  personName,
  onUse,
  onCancel,
}: {
  /** The photo to adjust (a newly chosen file, or the saved photo). */
  source: Blob;
  personName: string;
  onUse: (file: File) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(100);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; from: Offset } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const made = URL.createObjectURL(source);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [source]);

  const cover = natural.width && natural.height ? VIEW / Math.min(natural.width, natural.height) : 1;
  const scale = cover * (zoom / 100);
  const width = natural.width * scale;
  const height = natural.height * scale;
  const move = (next: Offset) => setOffset(clampOffset(next, width, height));

  function changeZoom(next: number) {
    // Zoom about the centre of the frame.
    const nextScale = cover * (next / 100);
    const centre = { x: (VIEW / 2 - offset.x) / scale, y: (VIEW / 2 - offset.y) / scale };
    setZoom(next);
    setOffset(
      clampOffset(
        { x: VIEW / 2 - centre.x * nextScale, y: VIEW / 2 - centre.y * nextScale },
        natural.width * nextScale,
        natural.height * nextScale,
      ),
    );
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, from: offset };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start) move({ x: start.from.x + event.clientX - start.x, y: start.from.y + event.clientY - start.y });
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = {
      ArrowLeft: [NUDGE, 0],
      ArrowRight: [-NUDGE, 0],
      ArrowUp: [0, NUDGE],
      ArrowDown: [0, -NUDGE],
    }[event.key];
    if (!step) return;
    event.preventDefault();
    move({ x: offset.x + (step[0] ?? 0), y: offset.y + (step[1] ?? 0) });
  }

  const placed = {
    "--photo-w": `${String(width)}px`,
    "--photo-h": `${String(height)}px`,
    "--photo-x": `${String(offset.x)}px`,
    "--photo-y": `${String(offset.y)}px`,
  } as CSSProperties;

  return (
    <Dialog
      isOpen
      onClose={onCancel}
      title="Adjust the photo"
      subtitle={`Drag ${personName.trim() || "the photo"} into the circle, and zoom.`}
      actions={
        <>
          <Button variant="text" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            icon="check"
            isLoading={isSaving}
            onClick={() => {
              if (!image.current) return;
              setIsSaving(true);
              void renderCrop(image.current, scale, offset, source)
                .then(onUse)
                .finally(() => setIsSaving(false));
            }}
          >
            Use photo
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-4 pb-2">
        <div
          role="group"
          tabIndex={0}
          aria-label="Photo in the frame: drag, or use the arrow keys, to move it"
          className="relative size-64 cursor-grab touch-none overflow-hidden rounded-medium bg-surface-container-highest select-none focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={onKeyDown}
        >
          {url ? (
            <img
              ref={image}
              src={url}
              alt=""
              draggable={false}
              style={placed}
              className="absolute top-0 left-0 h-[var(--photo-h)] w-[var(--photo-w)] max-w-none translate-x-[var(--photo-x)] translate-y-[var(--photo-y)]"
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                setNatural({ width: naturalWidth, height: naturalHeight });
                const fit = VIEW / Math.min(naturalWidth, naturalHeight);
                setZoom(100);
                setOffset({ x: (VIEW - naturalWidth * fit) / 2, y: (VIEW - naturalHeight * fit) / 2 });
              }}
            />
          ) : null}
          {/* The circle it is shown in; outside it is dimmed. */}
          <span
            aria-hidden="true"
            className="ring-white pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(0_0_0/0.45)] ring-2"
          />
        </div>
        <div className="w-64">
          <Slider label="Zoom" value={zoom} min={100} max={ZOOM_MAX} step={5} onChange={changeZoom} />
        </div>
      </div>
    </Dialog>
  );
}
