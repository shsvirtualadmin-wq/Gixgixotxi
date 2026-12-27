import { useRef, useState } from "react";
import {
  X,
  Download,
  Shuffle,
  Undo2,
  Redo2,
  Check,
  Lock,
  ChevronRight,
} from "lucide-react";
import {
  Bodi,
  choices,
  pick,
  start,
  type Look,
  type Category,
} from "./BodiArt";
import "./bodiEditor.css";

const categories = Object.keys(choices) as Category[];
type Upload = (file: File) => Promise<boolean | undefined>;
function restore(key: string, level: number): Look {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    if (
      v &&
      categories.every(
        (k) =>
          Number.isInteger(v[k]) &&
          v[k] >= (k === "Outfits" ? -1 : 0) &&
          v[k] < choices[k].length,
      )
    )
      return level < 2 && v.Hats === 5 ? { ...v, Hats: 0 } : v;
  } catch {
    // A malformed or unavailable local cosmetic cache must not prevent rendering.
    return start;
  }
  return start;
}
export function BodiStudio({
  photo,
  cover,
  busy,
  level,
  uid,
  uploadError,
}: {
  photo: (file: File, look: Look) => Promise<boolean | undefined>;
  cover: Upload;
  busy: boolean;
  level: number;
  uid: string;
  uploadError: string;
}) {
  const key = "boardly:bodi:v2:" + uid;
  const [base, setBase] = useState(() => restore(key, level));
  const [steps, setSteps] = useState<Look[]>([base]);
  const [at, setAt] = useState(0);
  const [tab, setTab] = useState<Category>("Outfits");
  const [wide, setWide] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const look = steps[at];
  const locked = busy || pending;
  function change(next: Look) {
    if (locked || JSON.stringify(next) === JSON.stringify(look)) return;
    const track = [...steps.slice(Math.max(0, at - 38), at + 1), next];
    setSteps(track);
    setAt(track.length - 1);
    setError("");
  }
  function close() {
    dialog.current?.close();
    setOpen(false);
    setDiscard(false);
    setError("");
  }
  function exit() {
    if (locked) return;
    if (JSON.stringify(look) !== JSON.stringify(base)) setDiscard(true);
    else close();
  }
  function shuffle() {
    let next = { ...look };
    for (const k of categories.slice(1))
      next = pick(
        next,
        k,
        Math.floor(
          Math.random() *
            (choices[k].length - (k === "Hats" && level < 2 ? 1 : 0)),
        ),
      );
    change(next);
  }
  async function save(download = false) {
    const svg = art.current?.querySelector("svg");
    if (!svg || locked) return;
    setPending(true);
    setError("");
    try {
      const output = svg.cloneNode(true) as SVGSVGElement;
      // Keep backgrounds in the studio, downloads and cover. The profile floats over its cover.
      if (!wide && !download) {
        output.querySelectorAll("[data-backdrop]").forEach(node => node.remove());
      }
      const image = new Image();
      image.src =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(new XMLSerializer().serializeToString(output));
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = wide ? 1200 : 768;
      canvas.height = wide ? 400 : 768;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw Error();
      const file = new File([blob], wide ? "bodi-cover.png" : "bodi.png", {
        type: "image/png",
      });
      if (download) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        return;
      }
      if (!(await (wide ? cover(file) : photo(file, look)))) {
        setError("Upload failed");
        return;
      }
      try {
        localStorage.setItem(wide ? key + ":cover" : key, JSON.stringify(look));
      } catch (cacheError) {
        // The remote upload succeeded; only the optional local preset could not be cached.
        console.warn("Could not cache Bodi preset", cacheError);
      }
      if (!wide) setBase(look);
      setNotice(wide ? "Cover saved" : "Avatar saved");
      close();
    } catch {
      setError("Could not export Bodi. Try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="be-launch"
        disabled={locked}
        onClick={() => {
          setNotice("");
          setSteps([base]);
          setAt(0);
          setWide(false);
          setTab("Outfits");
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <Bodi look={base} />
        <span>
          Customize Bodi<small>{notice || "Create your avatar or cover"}</small>
        </span>
        <ChevronRight />
      </button>
      <dialog
        className="be"
        ref={dialog}
        aria-label="Customize Bodi"
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
        onCancel={(e) => {
          e.preventDefault();
          exit();
        }}
      >
        {open && (
          <div className="be-frame">
            <div className="be-head">
              <button type="button" aria-label="Close editor" onClick={exit}>
                <span className="boardly-close-word" aria-hidden="true">Close</span>
              </button>
              <div>
                {["Avatar", "Cover"].map((title, i) => (
                  <button
                    type="button"
                    key={title}
                    disabled={locked}
                    aria-pressed={wide === !!i}
                    onClick={() => setWide(!!i)}
                  >
                    {title}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={locked}
                className="be-save"
                onClick={() => void save()}
              >
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
            <div className="be-stage">
              <div className="be-tools">
                <button
                  type="button"
                  disabled={locked}
                  aria-label="Download PNG"
                  onClick={() => void save(true)}
                >
                  <Download />
                </button>
                <button
                  type="button"
                  disabled={locked}
                  aria-label="Randomize"
                  onClick={shuffle}
                >
                  <Shuffle />
                </button>
                <button
                  type="button"
                  disabled={locked}
                  aria-label="Reset to graduate"
                  onClick={() => change(start)}
                >
                  Reset
                </button>
              </div>
              <div className="be-preview" ref={art}>
                <Bodi look={look} wide={wide} />
              </div>
              <div className="be-tools">
                <button
                  type="button"
                  disabled={locked || !at}
                  aria-label="Undo"
                  onClick={() => setAt(at - 1)}
                >
                  <Undo2 />
                </button>
                <button
                  type="button"
                  disabled={locked || at === steps.length - 1}
                  aria-label="Redo"
                  onClick={() => setAt(at + 1)}
                >
                  <Redo2 />
                </button>
              </div>
            </div>
            {error && (
              <div role="alert">
                {error === "Upload failed" && uploadError ? uploadError : error}
              </div>
            )}
            <div
              className="be-tabs"
              role="group"
              aria-label="Customize by category"
            >
              {categories.map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={tab === k}
                  onClick={(e) => {
                    setTab(k);
                    e.currentTarget.scrollIntoView({
                      inline: "center",
                      block: "nearest",
                      behavior: matchMedia("(prefers-reduced-motion: reduce)")
                        .matches
                        ? "instant"
                        : "smooth",
                    });
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
            <div key={tab} className="be-grid">
              {choices[tab].map((title, i) => {
                const disabled = tab === "Hats" && i === 5 && level < 2;
                const color = title.startsWith("#");
                return (
                  <button
                    key={title}
                    type="button"
                    disabled={locked || disabled}
                    aria-pressed={look[tab] === i}
                    aria-label={disabled ? "Crown unlocks at level 2" : title}
                    onClick={() => change(pick(look, tab, i))}
                  >
                    {color ? (
                      <span
                        className="be-color"
                        style={{ backgroundColor: title }}
                      />
                    ) : (
                      <>
                        <Bodi look={pick(look, tab, i)} />
                        <span>{disabled ? "Level 2" : title}</span>
                      </>
                    )}
                    {disabled ? <Lock /> : look[tab] === i ? <Check /> : null}
                  </button>
                );
              })}
            </div>
            {discard && (
              <div
                className="be-discard"
                onKeyDown={(e) => e.stopPropagation()}
              >
                <div>
                  <strong>Discard your changes?</strong>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setDiscard(false)}
                  >
                    Keep editing
                  </button>
                  <button type="button" onClick={close}>
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
