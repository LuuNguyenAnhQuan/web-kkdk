"use client";

// Ảnh đại diện trên thanh tiêu đề: bấm để chọn ảnh. Ảnh được cắt vuông, thu về 256px rồi gửi lên máy chủ.
import { useState } from "react";
import { api, errorText } from "../lib/api";
import { notify } from "./toast";

async function toJpeg(file: File) {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

export function Avatar({ name }: { name: string }) {
  const [version, setVersion] = useState(0);
  const [missing, setMissing] = useState(false);

  async function upload(file: File) {
    try {
      await api("PUT", "/api/avatar", { image: await toJpeg(file) });
      setMissing(false);
      setVersion((v) => v + 1);
    } catch (e) { notify(`Không đổi được ảnh đại diện: ${errorText(e)}`); }
  }

  return (
    <label className="avatar" title="Đổi ảnh đại diện">
      {missing
        ? <span aria-hidden="true">{name.trim().split(" ").pop()?.[0] ?? "?"}</span>
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={`/api/avatar?v=${version}`} alt="Ảnh đại diện" onError={() => setMissing(true)} />}
      <input type="file" accept="image/*" aria-label="Đổi ảnh đại diện" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
    </label>
  );
}
