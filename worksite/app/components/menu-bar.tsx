"use client";

import { useEffect, useState } from "react";

export type MenuItem = { label: string; onClick?: () => void; disabled?: boolean; hidden?: boolean; title?: string };
export type MenuGroup = { label: string; items: MenuItem[] };

// Thanh menu theo nhóm như web-kkdk: Hệ thống, Bản đồ, Công cụ. Bấm ngoài hoặc Esc để đóng.
export function MenuBar({ groups }: { groups: MenuGroup[] }) {
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const close = () => setOpen(null);
    const onDocClick = (e: MouseEvent) => !(e.target as Element).closest(".menu") && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      {groups.map((g) => (
        <div key={g.label} className="menu">
          <button
            type="button"
            aria-haspopup="true"
            aria-expanded={open === g.label}
            onClick={() => setOpen(open === g.label ? null : g.label)}
          >
            {g.label} ▾
          </button>
          {open === g.label && (
            <div className="drop">
              {g.items.filter((i) => !i.hidden).map((i) => (
                <button key={i.label} type="button" disabled={i.disabled} title={i.title} onClick={() => { setOpen(null); i.onClick?.(); }}>{i.label}</button>
              ))}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

