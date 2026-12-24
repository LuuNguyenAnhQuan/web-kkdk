"use client";

import { useEffect, useRef, useState } from "react";
import { errorText } from "../lib/api";
import { askGtp, canReadFolder, findGtp, pickDgn } from "../lib/near-file";
import { PROVINCES, provinceOf } from "../lib/provinces";
import { readGtpInfo } from "../lib/sheet-geo";
import type { UploadInput } from "../lib/work-data";
import { Modal } from "./dialogs";
import { notify } from "./toast";

type Props = { open: boolean; onClose: () => void; onSubmit: (input: UploadInput) => Promise<void> };

// Nạp tờ BĐĐC: đọc DGN và GTP ngay trong trình duyệt, rồi lưu cả hai file và thuộc tính từ nhãn lên máy chủ.
export function UploadDialog({ open, onClose, onSubmit }: Props) {
  return <Modal open={open} onClose={onClose} title="Nạp tờ BĐĐC"><UploadForm onClose={onClose} onSubmit={onSubmit} /></Modal>;
}

const isFile = (f: File, ext: string) => f.name.toLowerCase().endsWith(ext);

// Chọn DGN thì tự tìm GTP cùng tên cạnh nó. Có GTP thì tự điền mã xã, tên xã, có mã xã thì tự điền tỉnh.
function UploadForm({ onClose, onSubmit }: Omit<Props, "open">) {
  const [handle, setHandle] = useState<FileSystemFileHandle | null>(null); // DGN chọn qua hộp của trình duyệt, dùng để tìm file cạnh nó
  const [dgn, setDgn] = useState<File | null>(null);
  const [gtp, setGtp] = useState<File | null>(null);
  const [near, setNear] = useState<"" | "ask" | "none">(""); // ask: cần bấm cho phép. none: thư mục không có GTP cùng tên
  const [place, setPlace] = useState({ maXa: "", tenXa: "", tinh: "" });
  const [note, setNote] = useState("");
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };
  const [busy, setBusy] = useState(false);
  const [folderOk, setFolderOk] = useState(false);
  useEffect(() => setFolderOk(canReadFolder()), []);
  const turn = useRef(0); // lần chọn mới nhất, bỏ kết quả đọc của file chọn trước đó
  const manual = useRef<HTMLInputElement>(null);

  function setMaXa(maXa: string) {
    const tinh = provinceOf(maXa);
    setPlace((old) => ({ ...old, maXa, tinh: tinh || old.tinh }));
  }

  async function useGtp(file: File) {
    const mine = turn.current;
    setGtp(file); setNear(""); setNote("Đang đọc GTP...");
    try {
      const { maXa, tenXa } = await readGtpInfo(new Uint8Array(await file.arrayBuffer()));
      if (mine !== turn.current) return;
      const tinh = provinceOf(maXa);
      setPlace({ maXa, tenXa, tinh });
      setNote(!maXa ? "GTP không ghi mã xã, nhập tay bên dưới." : tinh ? "" : `Không tra được tỉnh của mã xã ${maXa}, nhập tay bên dưới.`);
    } catch (e) { if (mine === turn.current) { setNote(""); setError(`Không đọc được ${file.name}: ${errorText(e)}`); } }
  }

  function start(file: File) {
    turn.current++;
    setDgn(file); setGtp(null); setNear(""); setNote(""); setError("");
    setPlace({ maXa: "", tenXa: "", tinh: "" });
  }

  async function chooseDgn() {
    try {
      const picked = await pickDgn();
      if (!picked) return;
      start(await picked.getFile());
      setHandle(picked);
      const mine = turn.current;
      let r: { found: File | null } | null = null;
      const known = await findGtp(picked);
      if (!known.ask) r = known;
      else {
        // Thư mục chưa được phép đọc: xin phép luôn. Trình duyệt chặn hoặc người dùng huỷ thì còn nút bên dưới.
        setNote("Bấm Select Folder rồi cho phép, web sẽ tự đọc GTP.");
        try { r = await askGtp(picked); } catch (e) { if (!(e instanceof DOMException) && mine === turn.current) setError(errorText(e)); }
      }
      if (mine !== turn.current) return;
      setNote("");
      if (!r) setNear("ask"); else if (r.found) await useGtp(r.found); else setNear("none");
    } catch (e) { setError(errorText(e)); }
  }

  async function allowFolder() {
    if (!handle) return;
    setError("");
    try {
      const mine = turn.current, r = await askGtp(handle);
      if (!r || mine !== turn.current) return;
      if (r.found) await useGtp(r.found); else setNear("none");
    } catch (e) { setError(errorText(e)); }
  }

  // Trình duyệt không cho đọc thư mục: chọn cả hai file trong một lần.
  function takeFiles(list: File[]) {
    const map = list.find((f) => isFile(f, ".dgn")), info = list.find((f) => isFile(f, ".gtp"));
    if (!map && !(info && dgn)) return setError(info ? "Mới có file GTP. Chọn cả file DGN: giữ Ctrl rồi bấm hai file." : "Chỉ nhận file DGN và GTP.");
    if (map) { start(map); setHandle(null); }
    if (info) useGtp(info);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!dgn) return setError("Chọn file DGN trước.");
    if (!place.maXa.trim()) return setError("Nhập mã xã, hoặc chọn file GTP để web tự điền.");
    if (!place.tinh.trim()) return setError("Nhập tỉnh, thành phố.");
    setError(""); setBusy(true);
    try {
      await onSubmit({ tinh: place.tinh.trim(), maXa: place.maXa.trim(), tenXa: place.tenXa.trim(), dgn, gtp });
      onClose();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  return (
    <form className="upload-form" onSubmit={submit}>
      {folderOk
        ? <button type="button" className={`upload-pick${dgn ? " ok" : ""}`} onClick={chooseDgn} disabled={busy}><b>{dgn ? dgn.name : "Chọn file DGN (V8)"}</b><span>{dgn ? "Bấm để chọn file khác" : "Web tự đọc GTP cùng tên và điền thông tin. Lần đầu mỗi thư mục: bấm Select Folder rồi cho phép"}</span></button>
        : <label className={`upload-pick${dgn ? " ok" : ""}`}><b>{dgn ? dgn.name : "Chọn file DGN và GTP"}</b><span>Giữ Ctrl để chọn cả hai file cùng lúc</span><input type="file" accept=".dgn,.gtp" multiple disabled={busy} onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; takeFiles(list); }} /></label>}

      {dgn && (
        <div className={`upload-gtp${gtp ? " ok" : near === "ask" ? " ask" : ""}`} aria-live="polite">
          {gtp ? <span>Đã đọc GTP: <b>{gtp.name}</b></span>
            : near === "ask" ? (
              <>
                <span>Trình duyệt cần anh/chị cho phép thì web mới đọc được <b>{dgn.name.replace(/\.dgn$/i, "")}.gtp</b> cạnh file này. Bấm nút, chọn thư mục đang mở, rồi bấm cho phép. Mỗi thư mục chỉ cần chọn một lần.</span>
                <button type="button" className="primary" onClick={allowFolder}>Cho phép đọc file GTP</button>
              </>
            ) : <span>{near === "none" ? "Trong thư mục không có file GTP cùng tên." : "Chưa có file GTP."} Diện tích sẽ lấy theo hình vẽ.</span>}
          <button type="button" className="upload-link" onClick={() => manual.current?.click()} disabled={busy}>{gtp ? "Chọn GTP khác" : "Tự chọn file GTP"}</button>
          <input ref={manual} type="file" accept=".gtp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) useGtp(f); }} />
        </div>
      )}

      <div className="upload-pair">
        <label>Mã xã<input value={place.maXa} onChange={(e) => setMaXa(e.target.value)} pattern="[0-9A-Za-z]{1,20}" placeholder="Tự điền từ GTP" /></label>
        <label>Tên xã, phường<input value={place.tenXa} onChange={(e) => setPlace({ ...place, tenXa: e.target.value })} maxLength={100} placeholder="Tự điền từ GTP" /></label>
      </div>
      <label>Tỉnh, thành phố<input value={place.tinh} onChange={(e) => setPlace({ ...place, tinh: e.target.value })} maxLength={100} list="province-list" placeholder="Tự điền theo mã xã" /></label>
      <datalist id="province-list">{PROVINCES.map((p) => <option key={p} value={p} />)}</datalist>
      {note && <p className="muted small">{note}</p>}
      <p className="muted small">Số tờ tự nhận từ file. Không có GTP thì nhập mã xã, web tự điền tỉnh. Nhập sai mã xã sẽ lưu thành một tờ khác.</p>
      <p className="err" role="alert">{error}</p>
      <div className="row end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="submit" className="primary" disabled={busy}>{busy ? "Đang đọc và lưu..." : "Nạp"}</button>
      </div>
    </form>
  );
}
