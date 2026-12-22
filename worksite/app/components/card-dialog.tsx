"use client";

// Hộp căn cước trên máy tính: chụp bằng camera (Quét) hoặc chọn ảnh (Đọc), kiểm tra rồi ghi vào thửa của tờ đang mở.
import { useState } from "react";
import type { Parcel } from "../data/sample";
import { useCardScan } from "../lib/use-card-scan";
import type { ParcelEdit } from "../lib/work-data";
import { CardPicker } from "./card-picker";
import { notify } from "./toast";

type Props = { camera?: boolean; sheet: string | number; parcels: Parcel[]; initialNo: number | null; onSave: (no: number, edit: ParcelEdit) => Promise<boolean> };

export function CardForm({ camera, sheet, parcels, initialNo, onSave }: Props) {
  const reader = useCardScan();
  const { card, step, scan, clear, set } = reader;
  const [no, setNo] = useState(initialNo === null ? "" : String(initialNo));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!card) return;
    const p = parcels.find((x) => String(x.no) === no.trim());
    if (!p) return notify(`Tờ ${sheet} không có thửa ${no}.`);
    if (p.owner && !confirm(`Thửa ${p.no} đang ghi chủ là ${p.owner}. Thay bằng ${card.owner}?`)) return;
    setBusy(true);
    const ok = await onSave(p.no, { owner: card.owner, ownerId: card.ownerId, address: card.address });
    setBusy(false);
    if (ok) { clear(); setNo(""); }
  }

  return (
    <div className="scan scan-dlg">
      <form onSubmit={save}>
        <label>Số thửa (tờ {sheet})<input value={no} onChange={(e) => setNo(e.target.value)} inputMode="numeric" required /></label>
        <CardPicker state={reader} upload camera={camera} onPick={scan} />
        {card && (
          <>
            <p className="scan-note">{card.via === "qr" ? "Đọc từ mã QR." : "Đọc bằng OCR, hãy so lại từng chữ với thẻ."}</p>
            <label>Họ và tên<input value={card.owner} onChange={set("owner")} maxLength={500} required /></label>
            <label>Số căn cước<input value={card.ownerId} onChange={set("ownerId")} pattern="\d{12}" inputMode="numeric" required /></label>
            <label>Địa chỉ thường trú<input value={card.address} onChange={set("address")} maxLength={500} /></label>
            <div className="scan-two">
              <button type="button" className="scan-again" onClick={clear}>Đọc thẻ khác</button>
              <button type="submit" disabled={!!step || busy}>Ghi vào thửa</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
