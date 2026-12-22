"use client";

// Chụp giấy tờ bằng camera của máy đang dùng. Ảnh chỉ nằm trong trình duyệt, chuyển thẳng sang bộ đọc.
import { useEffect, useRef, useState } from "react";
import { notify } from "./toast";

type Props = { shots: { label: string; onShot: (file: File) => void }[]; disabled: boolean };

export function CameraBox({ shots, disabled }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"wait" | "on" | "off">("wait");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let closed = false;
    (async () => {
      try {
        // Camera sau nếu có, độ phân giải cao để đọc được chữ nhỏ.
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 2560 }, height: { ideal: 1440 } } });
        if (closed) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
      } catch { if (!closed) setState("off"); }
    })();
    return () => { closed = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);

  async function take(onShot: (file: File) => void) {
    const v = video.current!;
    if (!v.videoWidth) return notify("Camera chưa sẵn sàng, chờ một chút rồi chụp lại.");
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
    if (blob) onShot(new File([blob], "chup.jpg", { type: "image/jpeg" }));
  }

  if (state === "off") return <p className="scan-note" role="alert">Không mở được camera. Cho phép trình duyệt dùng camera, dùng mục Đọc để chọn ảnh có sẵn, hoặc mở trang /quet trên điện thoại.</p>;
  return (
    <div className="scan-camera">
      <video ref={video} onLoadedData={() => setState("on")} autoPlay playsInline muted aria-label="Hình từ camera" />
      {state === "wait" && <p className="scan-note" role="status">Đang mở camera...</p>}
      <div className={shots.length > 1 ? "scan-two" : undefined}>
        {shots.map((s) => <button key={s.label} type="button" disabled={disabled || state !== "on"} onClick={() => take(s.onShot)}>{s.label}</button>)}
      </div>
    </div>
  );
}
