"use client";

// Các lý do trả lại hay gặp. Bấm để thêm vào ô lý do, vẫn gõ tay được.
const REASONS = ["Thiếu số định danh", "Sai tên chủ", "Sai loại đất", "Sai địa chỉ"];
const MAX = 200;

export function ReasonPicker({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const add = (reason: string) => {
    if (value.includes(reason)) return;
    onChange((value.trim() ? `${value.trim()}, ${reason}` : reason).slice(0, MAX));
  };
  return (
    <div className="reasons" role="group" aria-label="Lý do có sẵn">
      {REASONS.map((r) => <button key={r} type="button" onClick={() => add(r)}>{r}</button>)}
    </div>
  );
}
