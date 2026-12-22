"use client";

// Cột "Lớp bản đồ" bên phải, giống web-kkdk: bản đồ ốp ở trên, danh sách level, các lớp phụ trợ.
// Chuột phải trong cột để bật hoặc tắt tất cả level.
import { useEffect, useState } from "react";

export type Level = { id: number; name: string; count: number };

export type MapOptions = {
  fillStatus: boolean; // tô màu theo trạng thái duyệt
  fillLandUse: boolean; // tô màu theo loại đất
  showDeclarer: boolean; // ghi tên người kê khai lên thửa
  darkBg: boolean; // nền đen như V8i
};

const OPTION_LABEL: Record<keyof MapOptions, string> = {
  fillLandUse: "Tô màu thửa theo loại đất",
  showDeclarer: "Hiện tên người kê khai",
  darkBg: "Nền đen như V8i (khi không tô màu)",
  fillStatus: "Tô màu theo trạng thái duyệt",
};

// Lựa chọn phụ trợ nhớ trên máy, dùng cùng khoá với web-kkdk. Nền đen bật sẵn.
const OPTION_KEY: Record<keyof MapOptions, string> = { fillLandUse: "kkdk_fill", showDeclarer: "kkdk_declarer", darkBg: "kkdk_blackbg", fillStatus: "kkdk_status" };
export const DEFAULT_OPTIONS: MapOptions = { fillLandUse: false, showDeclarer: false, darkBg: true, fillStatus: false };
export function savedOptions(): MapOptions {
  const out = { ...DEFAULT_OPTIONS };
  for (const key of Object.keys(OPTION_KEY) as (keyof MapOptions)[]) {
    const value = localStorage.getItem(OPTION_KEY[key]);
    if (value) out[key] = value === "1";
  }
  return out;
}
export const saveOption = (key: keyof MapOptions, on: boolean) => localStorage.setItem(OPTION_KEY[key], on ? "1" : "0");

// Đủ Default và level 1 đến 63 như V8i, cộng level khác có dữ liệu.
export function allLevels(levels: Level[]): Level[] {
  const known = new Map(levels.map((l) => [l.id, l]));
  const ids = new Set([...Array(64).keys(), ...levels.filter((l) => l.count).map((l) => l.id)]);
  return [...ids].sort((a, b) => a - b).map((id) => known.get(id) ?? { id, name: id === 0 ? "Default" : `Level ${id}`, count: 0 });
}

type MenuState = { x: number; y: number; items: [string, () => void][] } | null;

type Props = {
  levels: Level[]; // rỗng khi chưa mở tờ
  folded: boolean;
  onFold: () => void;
  hidden: Set<number>;
  activeLevel: number | null;
  onToggle: (id: number, on: boolean) => void;
  onAll: (on: boolean) => void;
  onActive: (id: number) => void;
  onAllOverlay: (on: boolean) => void;
  options: MapOptions;
  onOption: (key: keyof MapOptions, on: boolean) => void;
  overlayBox: React.ReactNode;
};

export function LayersPanel({ levels, folded, onFold, hidden, activeLevel, onToggle, onAll, onActive, onAllOverlay, options, onOption, overlayBox }: Props) {
  const [menu, setMenu] = useState<MenuState>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("click", close); window.removeEventListener("blur", close); window.removeEventListener("keydown", onKey); };
  }, [menu]);

  function openMenu(e: React.MouseEvent) {
    e.preventDefault();
    if (!levels.length) return;
    const onOverlay = (e.target as Element).closest(".ov-box");
    const [suffix, run] = onOverlay ? [" bản đồ ốp", onAllOverlay] : ["", onAll];
    setMenu({
      x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 80),
      items: [[`Bật tất cả level${suffix}`, () => run(true)], [`Tắt tất cả level${suffix}`, () => run(false)]],
    });
  }

  return (
    <aside className={`layers${folded ? " folded" : ""}`} onContextMenu={openMenu}>
      <button type="button" className="fold" onClick={onFold} aria-expanded={!folded} aria-label={folded ? "Kéo ra bảng phân lớp" : "Thu gọn bảng phân lớp"}>
        {folded ? "◀" : "▶"}
      </button>
      <h3>Lớp bản đồ</h3>
      {overlayBox}

      <div className="grp" title="Chuột phải để bật hoặc tắt tất cả level">Level</div>
      {levels.length === 0 && <div className="lv"><span>Chưa mở tờ nào</span></div>}
      {levels.map((lv) => (
        <div
          key={lv.id}
          className={`lv${lv.count ? " has" : ""}${lv.id === activeLevel ? " active" : ""}`}
          title={`Level ${lv.id}${lv.count ? "" : " (trống)"}, nháy đúp để đặt active, chuột phải để bật tắt tất cả`}
          onDoubleClick={() => onActive(lv.id)}
        >
          <input type="checkbox" checked={!hidden.has(lv.id)} onChange={(e) => onToggle(lv.id, e.target.checked)} aria-label={lv.name} />
          <span>{lv.name}</span>
          {lv.count > 0 && <span className="cnt">{lv.count}</span>}
        </div>
      ))}

      <div className="grp">Phụ trợ</div>
      {(Object.keys(OPTION_LABEL) as (keyof MapOptions)[]).map((key) => (
        <div key={key} className="lv has">
          <input type="checkbox" checked={options[key]} onChange={(e) => onOption(key, e.target.checked)} aria-label={OPTION_LABEL[key]} />
          <span>{OPTION_LABEL[key]}</span>
        </div>
      ))}

      {menu && (
        <div className="ctx" role="menu" style={{ left: menu.x, top: menu.y }}>
          {menu.items.map(([label, run]) => <button key={label} type="button" role="menuitem" onClick={run}>{label}</button>)}
        </div>
      )}
    </aside>
  );
}
