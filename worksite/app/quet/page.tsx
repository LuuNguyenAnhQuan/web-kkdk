"use client";

// Trang quét giấy tờ dùng trên điện thoại: chọn tờ, chụp căn cước hoặc sổ đỏ, kiểm tra rồi ghi vào thửa.
import { useEffect, useRef, useState } from "react";
import { CardPicker } from "../components/card-picker";
import { GcnForm } from "../components/gcn-dialog";
import { notify } from "../components/toast";
import { type Role } from "../data/sample";
import { api, ApiError, errorText, sheetKey } from "../lib/api";
import { warmUp, type Side } from "../lib/cccd";
import { login, logout } from "../lib/session";
import { useCardScan } from "../lib/use-card-scan";
import type { ParcelEdit } from "../lib/work-data";
import "./quet.css";

type Me = { username: string; role: Role };
type SheetRow = { sheet: string; ten_xa: string };
type ParcelRow = { parcel_no: string; owner_name: string; version: number; removed: number };

const LAST_XA = "kkdk_quet_xa"; // xã chọn lần trước trên máy này

export default function ScanPage() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [sheets, setSheets] = useState<SheetRow[]>([]);
  const [xa, setXa] = useState("");
  const [to, setTo] = useState("");
  const [thua, setThua] = useState("");
  const [done, setDone] = useState("");
  const [kind, setKind] = useState<"cccd" | "gcn">("cccd");
  const found = useRef<{ key: string; row: ParcelRow } | null>(null); // thửa vừa tra, giữ phiên bản đã thấy để phát hiện sửa trùng
  const reader = useCardScan();
  const { card, step, setStep, clear, set } = reader;

  const loadMe = () => api<Me>("GET", "/api/me").then(setMe).catch((e) => { setMe(null); if (!(e instanceof ApiError && e.status === 401)) notify(errorText(e)); });
  useEffect(() => { loadMe(); }, []);
  useEffect(() => {
    if (!me) return;
    api<{ maps: SheetRow[] }>("GET", "/api/maps").then(({ maps }) => setSheets(maps)).catch((e) => notify(errorText(e)));
  }, [me]);

  // Nạp sẵn bộ đọc chữ ngay khi vào trang để lần chụp đầu không phải chờ.
  useEffect(() => { if (me) warmUp().catch(() => undefined); }, [me]);

  const communes = [...new Map(sheets.map((s) => [s.sheet.slice(0, s.sheet.lastIndexOf("-")), s.ten_xa]))];
  const commune = communes.some(([ma]) => ma === xa) ? xa : communes[0]?.[0] ?? "";
  useEffect(() => setXa(localStorage.getItem(LAST_XA) ?? ""), []);
  function pickXa(ma: string) { setXa(ma); localStorage.setItem(LAST_XA, ma); }

  async function signIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try { await login(String(f.get("user")).trim().toLowerCase(), String(f.get("password"))); await loadMe(); }
    catch (err) { notify(errorText(err)); }
  }

  const scan = (file: File, side: Side) => { setDone(""); reader.scan(file, side); };

  async function signOut() {
    await logout();
    clear(); setDone(""); setThua(""); setSheets([]); setMe(null);
  }

  // Tìm thửa trên máy chủ. Báo lỗi khi chưa có tờ, trả null khi tờ không có thửa.
  async function findParcel(no: string) {
    const key = sheetKey(commune, to.trim());
    if (!sheets.some((s) => s.sheet === key)) throw new Error(to.trim() ? `Chưa có tờ ${to} trên máy chủ.` : "Nhập số tờ trước.");
    const { parcels } = await api<{ parcels: ParcelRow[] }>("GET", `/api/parcels?sheet=${encodeURIComponent(key)}`);
    const row = parcels.find((x) => x.parcel_no === no.trim() && !x.removed);
    found.current = row ? { key, row } : null;
    return found.current;
  }

  async function saveGcn(no: number, edit: ParcelEdit) {
    const { key, row } = found.current!;
    try {
      await api("PUT", `/api/parcels/${encodeURIComponent(key)}/${row.parcel_no}`, {
        owner_name: edit.owner, owner_id: edit.ownerId, owner_address: edit.address, land_use: edit.landUse, version: row.version,
      });
      setDone(`Đã ghi thông tin sổ đỏ vào thửa ${no}, tờ ${to}. Thửa đang chờ duyệt.`);
      return true;
    } catch (err) { notify(errorText(err)); return false; }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!card) return;
    setStep("Đang lưu...");
    try {
      const hit = await findParcel(thua);
      if (!hit) return notify(`Tờ ${to} không có thửa ${thua}.`);
      const { key, row: p } = hit;
      if (p.owner_name && !confirm(`Thửa ${thua} đang ghi chủ là ${p.owner_name}. Thay bằng ${card.owner}?`)) return;
      // Chỉ gửi trường đọc từ thẻ: trường khác có thể đang có bản chờ duyệt của người trước.
      await api("PUT", `/api/parcels/${encodeURIComponent(key)}/${p.parcel_no}`, {
        owner_name: card.owner, owner_id: card.ownerId, owner_address: card.address, version: p.version,
      });
      setDone(`Đã ghi ${card.owner} vào thửa ${thua}, tờ ${to}. Thửa đang chờ duyệt.`);
      clear(); setThua("");
    } catch (err) { notify(errorText(err)); }
    finally { setStep(""); }
  }

  if (me === undefined) return <main className="scan"><p>Đang tải...</p></main>;
  if (!me) return (
    <main className="scan">
      <h1>Quét giấy tờ</h1>
      <form onSubmit={signIn}>
        <label>Tên đăng nhập<input name="user" autoComplete="username" autoCapitalize="none" required /></label>
        <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
        <button type="submit">Đăng nhập</button>
      </form>
    </main>
  );

  const communeField = communes.length > 1 && (
    <label>Xã<select value={commune} onChange={(e) => pickXa(e.target.value)}>{communes.map(([ma, ten]) => <option key={ma} value={ma}>{ten || ma}</option>)}</select></label>
  );
  const tabs = (
    <div className="scan-two scan-tabs" role="group" aria-label="Loại giấy tờ">
      <button type="button" aria-pressed={kind === "cccd"} onClick={() => { setKind("cccd"); setDone(""); }}>Căn cước</button>
      <button type="button" aria-pressed={kind === "gcn"} onClick={() => { setKind("gcn"); setDone(""); }}>Sổ đỏ (GCN)</button>
    </div>
  );

  if (kind === "gcn") return (
    <main className="scan">
      <h1>Quét giấy tờ</h1>
      {tabs}
      {communeField}
      <label>Số tờ<input value={to} onChange={(e) => setTo(e.target.value)} inputMode="numeric" /></label>
      <GcnForm phone sheet={to || "?"} initialNo={null} onSave={saveGcn} onSheetRead={(no) => setTo((old) => old || no)}
        findOwner={async (no) => { setDone(""); const hit = await findParcel(no); return hit && { no: Number(hit.row.parcel_no), owner: hit.row.owner_name }; }} />
      {done && <p className="scan-done" role="status">{done}</p>}
      <button type="button" className="scan-again" onClick={signOut}>Đăng xuất ({me.username})</button>
    </main>
  );

  return (
    <main className="scan">
      <h1>Quét giấy tờ</h1>
      {tabs}
      <form onSubmit={save}>
        {communeField}
        <div className="scan-two">
          <label>Số tờ<input value={to} onChange={(e) => setTo(e.target.value)} inputMode="numeric" required /></label>
          <label>Số thửa<input value={thua} onChange={(e) => setThua(e.target.value)} inputMode="numeric" required /></label>
        </div>
        <CardPicker state={reader} onPick={scan} />
        <p className="scan-note">Đặt thẻ trên nền tối, đủ sáng, không loá. Nếu không đọc được, chụp gần riêng mã QR (cho mã chiếm khoảng nửa khung hình).</p>
        {card && (
          <>
            <button type="button" className="scan-again" onClick={clear}>Quét thẻ khác</button>
            <p className="scan-note">{card.via === "qr" ? "Đọc từ mã QR." : "Đọc bằng OCR, hãy so lại từng chữ với thẻ."}</p>
            <label>Họ và tên<input value={card.owner} onChange={set("owner")} maxLength={500} required /></label>
            <label>Số căn cước<input value={card.ownerId} onChange={set("ownerId")} pattern="\d{12}" inputMode="numeric" required /></label>
            <label>Địa chỉ thường trú<input value={card.address} onChange={set("address")} maxLength={500} /></label>
            <button type="submit" disabled={!!step}>Ghi vào thửa</button>
          </>
        )}
        {done && <p className="scan-done" role="status">{done}</p>}
        <button type="button" className="scan-again" onClick={signOut}>Đăng xuất ({me.username})</button>
      </form>
    </main>
  );
}
