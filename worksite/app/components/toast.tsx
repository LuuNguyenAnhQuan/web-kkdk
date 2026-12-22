"use client";

import { useEffect, useRef, useState } from "react";

const EVENT = "kkdk-toast";
const LIFE_MS = 5000;

// Gọi ở bất cứ đâu để hiện thông báo ở góc trên bên phải (thao tác sai hoặc thiếu).
export function notify(text: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));
}

export function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const close = (id: number) => setItems((old) => old.filter((t) => t.id !== id));
    const add = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      const id = ++nextId.current;
      // Cùng một lỗi bấm nhiều lần chỉ giữ một thông báo; tối đa 4 cái.
      setItems((old) => [...old.filter((t) => t.text !== text), { id, text }].slice(-4));
      window.setTimeout(() => close(id), LIFE_MS);
    };
    // Form còn trường trống hoặc sai định dạng: báo trường đầu tiên.
    let reported = false;
    const invalid = (e: Event) => {
      if (reported) return;
      reported = true;
      window.setTimeout(() => { reported = false; });
      const field = e.target as HTMLInputElement;
      const name = field.getAttribute("aria-label") ?? field.labels?.[0]?.textContent?.trim() ?? field.name;
      notify(`${field.validity.valueMissing ? "Chưa nhập" : "Sai định dạng"}: ${name}`);
    };
    window.addEventListener(EVENT, add);
    document.addEventListener("invalid", invalid, true);
    return () => { window.removeEventListener(EVENT, add); document.removeEventListener("invalid", invalid, true); };
  }, []);

  // popover đưa khung lên lớp trên cùng, để không bị hộp thoại che.
  useEffect(() => {
    const el = box.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (items.length) el.showPopover();
  }, [items]);

  return (
    <div ref={box} className="toasts" {...{ popover: "manual" }} role="alert">
      {items.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => setItems((old) => old.filter((x) => x.id !== t.id))}>×</button>
        </div>
      ))}
    </div>
  );
}
