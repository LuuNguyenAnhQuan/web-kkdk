"use client";

// Đọc sổ đỏ (một hoặc nhiều trang) bằng camera hoặc từ ảnh, kiểm tra thông tin rồi ghi vào thửa. Dùng cho máy tính và trang /quet.
import { useState } from "react";
import { errorText } from "../lib/api";
import { readGcn, type Gcn } from "../lib/gcn";
import type { ParcelEdit } from "../lib/work-data";
import { CameraBox } from "./camera-box";
import { notify } from "./toast";
import "../quet/quet.css";

type Props = {
  camera?: boolean; // chụp bằng camera của máy đang dùng
  phone?: boolean; // ô chọn ảnh mở máy ảnh của điện thoại
  sheet: string | number;
  findOwner: (no: string) => Promise<{ no: number; owner: string } | null>; // null: tờ không có thửa này
  initialNo: number | null;
  onSave: (no: number, edit: ParcelEdit) => Promise<boolean>;
  onSheetRead?: (to: string) => void; // số tờ đọc được trên giấy
};
type Form = { no: string; owner: string; ownerId: string; address: string; landUse: string };

export function GcnForm({ camera, phone, sheet, findOwner, initialNo, onSave, onSheetRead }: Props) {
  const [form, setForm] = useState<Form>({ no: initialNo === null ? "" : String(initialNo), owner: "", ownerId: "", address: "", landUse: "" });
  const [pages, setPages] = useState<Gcn[]>([]);
  const [text, setText] = useState("");
  const [step, setStep] = useState("");
  const [percent, setPercent] = useState(0);
  const [busy, setBusy] = useState(false);
  const info = pages.length ? readGcn.merge(pages) : null;

  async function scan(files: File[]) {
    let next = pages, raw = text;
    try {
      for (const [i, file] of files.entries()) {
        const page = await readGcn.page(file, (label, value) => { setStep(`Trang ${i + 1}/${files.length}: ${label}`); setPercent(value); });
        next = [...next, page.gcn];
        raw = `${raw}${raw ? "\n\n" : ""}${page.text.trim()}`;
      }
      setPages(next);
      setText(raw);
      const g = readGcn.merge(next);
      if (!g) return notify("Chưa nhận ra thông tin nào. Chụp thẳng, rõ hơn hoặc nhập tay theo chữ đọc được.");
      if (g.soTo != null) onSheetRead?.(String(g.soTo));
      setForm((old) => ({
        no: old.no || String(g.soThua ?? ""),
        owner: g.chu?.hoTen || old.owner,
        ownerId: g.chu?.soGiayTo || old.ownerId,
        // Bỏ tiêu đề mục "II. Thửa đất" dính vào cuối địa chỉ (OCR hay đọc "II." thành "IL").
        address: g.chu?.diaChi?.replace(/,\s*[IVXL1]{1,4}[.,]?\s*Th[uử]a đất.*$/i, "") || old.address,
        landUse: (g.mdsd ?? []).map((u) => u.mdsd).filter(Boolean).join("+") || old.landUse,
      }));
    } catch (e) { notify(`Không đọc được ảnh: ${errorText(e)}`); }
    finally { setStep(""); }
  }

  // Bỏ các trang đã đọc để trang của hai giấy không trộn vào nhau.
  function reset() {
    setPages([]); setText("");
    setForm({ no: "", owner: "", ownerId: "", address: "", landUse: "" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    let p;
    try { p = await findOwner(form.no.trim()); } catch (err) { return notify(errorText(err)); }
    if (!p) return notify(`Tờ ${sheet} không có thửa ${form.no}.`);
    // Chỉ ghi ô có giá trị, ô trống giữ nguyên dữ liệu cũ của thửa.
    const edit: ParcelEdit = Object.fromEntries(Object.entries({ owner: form.owner, ownerId: form.ownerId, address: form.address, landUse: form.landUse }).filter(([, v]) => v.trim()));
    if (!Object.keys(edit).length) return notify("Chưa có thông tin nào để ghi.");
    if (p.owner && edit.owner && !confirm(`Thửa ${p.no} đang ghi chủ là ${p.owner}. Thay bằng ${edit.owner}?`)) return;
    setBusy(true);
    const ok = await onSave(p.no, edit);
    setBusy(false);
    if (ok) reset();
  }

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const facts: [string, unknown][] = info ? [["Tờ trên giấy", info.soTo], ["Thửa trên giấy", info.soThua], ["Diện tích (m²)", info.dienTich], ["Địa chỉ thửa", info.diaChiThua], ["Số phát hành", info.soPhatHanh], ["Số vào sổ", info.soVaoSo]] : [];

  return (
    <div className="scan scan-dlg">
      <form onSubmit={save}>
        {camera && <CameraBox disabled={!!step} shots={[{ label: "Chụp trang giấy", onShot: (f) => scan([f]) }]} />}
        <label className="scan-shot">
          <span className="scan-icon" aria-hidden="true">📄</span>
          <span>Chọn ảnh sổ đỏ{pages.length ? ` (đã đọc ${pages.length} trang)` : ""}</span>
          <small>{phone ? "Chụp lần lượt từng trang" : "Chọn hoặc kéo một hay nhiều trang"}</small>
          <input type="file" accept="image/*" multiple={!phone} capture={phone ? "environment" : undefined} disabled={!!step} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) scan(f); }} />
        </label>
        {step && <div className="scan-progress" role="status"><p>{step} {percent}%</p><progress max={100} value={percent} /></div>}
        <p className="scan-note">Đọc tốt chữ in. Chữ viết tay thường sai, hãy so lại với giấy và sửa trước khi ghi.</p>
        {info?.soTo != null && String(info.soTo) !== String(sheet) && <p className="scan-note" role="alert">Giấy ghi tờ {String(info.soTo)}, đang mở tờ {sheet}.</p>}
        {facts.some(([, v]) => v) && <dl className="gcn-facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>}
        {text && <details><summary>Chữ đọc được</summary><pre className="gcn-text">{text}</pre></details>}
        {pages.length > 0 && <button type="button" className="scan-again" disabled={!!step} onClick={reset}>Đọc giấy khác</button>}
        {info?.soThua != null && form.no.trim() !== "" && String(info.soThua) !== form.no.trim() && <p className="scan-note" role="alert">Giấy ghi thửa {String(info.soThua)}, bạn đang ghi vào thửa {form.no}.</p>}
        <label>Ghi vào thửa số (tờ {sheet})<input value={form.no} onChange={set("no")} inputMode="numeric" required /></label>
        <label>Chủ sử dụng<input value={form.owner} onChange={set("owner")} maxLength={500} /></label>
        <label>Số định danh<input value={form.ownerId} onChange={set("ownerId")} maxLength={20} /></label>
        <label>Địa chỉ chủ sử dụng<input value={form.address} onChange={set("address")} maxLength={500} /></label>
        <label>Loại đất<input value={form.landUse} onChange={set("landUse")} list="land-use-list" /></label>
        <button type="submit" disabled={!!step || busy}>Ghi vào thửa</button>
      </form>
    </div>
  );
}
