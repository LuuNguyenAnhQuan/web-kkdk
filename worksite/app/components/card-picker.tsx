// Hai ô chọn ảnh căn cước, thanh tiến độ. camera: chụp bằng camera của máy đang dùng. Điện thoại mở máy ảnh, máy tính chọn tệp hoặc kéo thả.
import type { Side } from "../lib/cccd";
import type { useCardScan } from "../lib/use-card-scan";
import { CameraBox } from "./camera-box";
import "../quet/quet.css";

export function CardPicker({ state, upload, camera, onPick }: { state: ReturnType<typeof useCardScan>; upload?: boolean; camera?: boolean; onPick: (file: File, side: Side) => void }) {
  const { sides, photos, step, percent } = state;
  return (
    <>
      {camera && <CameraBox disabled={!!step} shots={[{ label: "Chụp mặt trước", onShot: (f) => onPick(f, "front") }, { label: "Chụp mặt sau", onShot: (f) => onPick(f, "back") }]} />}
      <div className="scan-two">
        {(["front", "back"] as const).map((side) => (
          <label key={side} className={`scan-shot${sides[side] ? " ok" : ""}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {photos[side] ? <img src={photos[side]} alt="" /> : <span className="scan-icon" aria-hidden="true">{upload ? "🖼" : "📷"}</span>}
            <span>{side === "front" ? "Mặt trước" : "Mặt sau"}{sides[side] ? " ✓" : ""}</span>
            {upload && !photos[side] && <small>Bấm chọn hoặc kéo ảnh vào</small>}
            <input type="file" accept="image/*" capture={upload ? undefined : "environment"} disabled={!!step} onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f, side); e.target.value = ""; }} />
          </label>
        ))}
      </div>
      {step && (
        <div className="scan-progress" role="status">
          <p>{step}{percent === null ? "..." : ` ${percent}%`}</p>
          <progress max={100} value={percent ?? undefined} />
        </div>
      )}
    </>
  );
}
