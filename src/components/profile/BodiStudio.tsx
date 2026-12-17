import { useEffect, useRef, useState } from "react";

const moods = {
  Happy: "celebrate",
  Proud: "proud",
  Surprised: "alert",
  Sad: "missed",
};
const colors = { Violet: "#6231df", Midnight: "#211940", Lilac: "#ac92ff" };
type Upload = (file: File) => Promise<void>;

export function BodiStudio({
  photo,
  cover,
  busy,
  level,
}: {
  photo: Upload;
  cover: Upload;
  busy: boolean;
  level: number;
}) {
  const [mood, setMood] = useState<keyof typeof moods>("Happy");
  const [tone, setTone] = useState<keyof typeof colors>("Violet");
  const [outfit, setOutfit] = useState("Classic");
  const [item, setItem] = useState("None");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const avatar = useRef<HTMLCanvasElement>(null);
  const banner = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError("");
    const img = new Image();
    img.src = "/bodi-" + moods[mood] + ".webp";
    img
      .decode()
      .then(() => {
        if (cancelled) return;
        const ctx = avatar.current!.getContext("2d")!;
        const wide = banner.current!.getContext("2d")!;
        for (const c of [ctx, wide]) {
          const w = c.canvas.width;
          const fill = c.createLinearGradient(0, 0, w, 512);
          fill.addColorStop(0, colors[tone]);
          fill.addColorStop(1, "#16112f");
          c.fillStyle = fill;
          c.fillRect(0, 0, w, 512);
          c.strokeStyle = "#ffffff33";
          c.lineWidth = 3;
          for (let i = 1; i <= 8; i++) {
            c.beginPath();
            c.arc(w * 0.78, 256, 90 * i, 0, Math.PI * 2);
            c.stroke();
          }
        }
        const draw = (c: CanvasRenderingContext2D) => {
          c.save();
          if (outfit !== "Classic") {
            c.fillStyle =
              outfit === "Medic"
                ? "#faf7ff"
                : outfit === "Astronaut"
                  ? "#b9b3ec"
                  : "#ffb800";
            c.beginPath();
            c.roundRect(82, 344, 348, 246, 100);
            c.fill();
            c.fillStyle = "#392578";
            c.fillRect(243, 385, 26, 128);
            if (outfit === "Medic") {
              c.fillStyle = "#6231df";
              c.fillRect(312, 435, 52, 16);
              c.fillRect(330, 417, 16, 52);
            } else if (outfit === "Astronaut") {
              c.strokeStyle = "white";
              c.lineWidth = 14;
              c.beginPath();
              c.arc(256, 213, 203, 0, Math.PI * 2);
              c.stroke();
            } else {
              c.fillStyle = "#fff";
              c.fillRect(95, 446, 322, 14);
            }
          }
          c.drawImage(img, 66, 16, 380, 380);
          c.font = "76px sans-serif";
          c.textAlign = "center";
          if (item === "Crown") c.fillText("👑", 257, 100);
          if (item === "Star") c.fillText("⭐", 164, 454);
          if (item === "Glasses") {
            c.lineWidth = 9;
            c.strokeStyle = "#241449";
            for (const x of [194, 318]) {
              c.beginPath();
              c.arc(x, 223, 54, 0, Math.PI * 2);
              c.stroke();
            }
            c.fillStyle = "#241449";
            c.fillRect(248, 219, 16, 9);
          }
          c.restore();
        };
        draw(ctx);
        wide.save();
        wide.translate(942, 0);
        draw(wide);
        wide.restore();
        setReady(true);
      })
      .catch(() => {
        if (!cancelled)
          setError("Could not load Bodi. Choose another expression.");
      });
    return () => {
      cancelled = true;
    };
  }, [mood, tone, outfit, item]);
  async function apply(isCover: boolean) {
    if (!ready || busy || sending) return;
    setSending(true);
    try {
      const canvas = (isCover ? banner : avatar).current!;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw Error();
      await (isCover ? cover : photo)(
        new File([blob], "bodi.png", { type: "image/png" }),
      );
    } catch {
      setError("Could not save Bodi. Try again.");
    } finally {
      setSending(false);
    }
  }
  return (
    <details open className="bp-studio">
      <summary className="cursor-pointer font-bold">Customize Bodi</summary>
      <canvas
        ref={banner}
        width={1536}
        height={512}
        aria-label="Cover preview"
        className="w-full rounded-2xl mt-4"
      />
      <canvas
        ref={avatar}
        width={512}
        height={512}
        aria-label="Avatar preview"
        className="relative -mt-10 ms-3 w-24 rounded-full border-4 border-[var(--card)]"
      />
      <fieldset
        disabled={busy || sending}
        className="grid grid-cols-2 gap-3 mt-3 text-xs"
      >
        <label>
          Expression
          <select
            value={mood}
            onChange={(e) => setMood(e.target.value as keyof typeof moods)}
          >
            {Object.keys(moods).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Background
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value as keyof typeof colors)}
          >
            {Object.keys(colors).map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Outfit
          <select value={outfit} onChange={(e) => setOutfit(e.target.value)}>
            {["Classic", "Medic", "Engineer", "Astronaut"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Accessory
          <select value={item} onChange={(e) => setItem(e.target.value)}>
            <option>None</option>
            <option>Glasses</option>
            <option>Star</option>
            <option disabled={level < 2} value="Crown">
              Crown · Lv 2
            </option>
          </select>
        </label>
        <button
          disabled={!ready}
          type="button"
          onClick={() => void apply(false)}
        >
          Save avatar
        </button>
        <button
          disabled={!ready}
          type="button"
          onClick={() => void apply(true)}
        >
          Save cover
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
