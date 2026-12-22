"use client";

// Đọc căn cước từ ảnh một hoặc hai mặt, ghép thông tin lại. Dùng chung cho trang /quet và hộp tải ảnh trên máy tính.
import { useState } from "react";
import { notify } from "../components/toast";
import { errorText } from "./api";
import { mergeSides, readIdCard, type IdCard, type Side, type SideData } from "./cccd";

export function useCardScan() {
  const [card, setCard] = useState<IdCard | null>(null);
  const [sides, setSides] = useState<Partial<Record<Side, SideData>>>({});
  const [step, setStep] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  const [photos, setPhotos] = useState<Partial<Record<Side, string>>>({}); // ảnh xem lại, chỉ nằm trong trình duyệt

  const clear = () => { setCard(null); setSides({}); setPhotos({}); };

  async function scan(file: File, side: Side) {
    setPhotos((old) => ({ ...old, [side]: URL.createObjectURL(file) }));
    try {
      const found = await readIdCard(file, side, (text, value) => { setStep(text); setPercent(value); });
      if (!found) return notify("Không đọc được thông tin trên ảnh. Dùng ảnh rõ hơn.");
      const next = { ...sides, [side]: found };
      const result = mergeSides(next.front ?? null, next.back ?? null);
      if (!result) return notify("Chưa đọc được số hoặc họ tên. Thêm ảnh mặt còn lại.");
      setSides(next);
      setCard(result);
      result.warnings.forEach(notify);
      if (!result.ownerId || !result.owner || !result.address) notify("Còn thiếu thông tin. Thêm mặt còn lại hoặc nhập tay.");
    } catch (e) { notify(`Không đọc được ảnh: ${errorText(e)}`); }
    finally { setStep(""); setPercent(null); }
  }

  const set = (field: "owner" | "ownerId" | "address") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setCard((c) => c && { ...c, [field]: e.target.value });

  return { card, sides, photos, step, setStep, percent, scan, clear, set };
}
