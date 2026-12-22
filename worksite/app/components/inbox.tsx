"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { Modal } from "./dialogs";
import { notify } from "./toast";

type Mail = { id: number; sheet: string; parcel_no: string; message: string; created_at: number; read_at: number | null };

// Hòm thư: báo khi có người sửa lên phần mình đã kê khai (đội trưởng nhận mọi thư loại này).
export function Inbox({ sheetKey, onOpen }: { sheetKey: string | null; onOpen: (no: number) => void }) {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<Mail[]>([]);
  const [open, setOpen] = useState(false);
  const seen = useRef(0); // số thư chưa đọc đã báo

  const load = useCallback(async () => {
    const r = await api<{ unread: number; items: Mail[] }>("GET", "/api/inbox");
    setItems(r.items);
    if (r.unread > seen.current) notify(`Bạn có ${r.unread} thư chưa đọc trong hòm thư.`);
    seen.current = r.unread;
    setUnread(r.unread);
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
    const timer = setInterval(() => { if (!document.hidden) load().catch(() => undefined); }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  function close() {
    setOpen(false);
    if (unread && items[0]) api("POST", "/api/inbox/read", { upTo: items[0].id }).then(load).catch(() => undefined);
  }

  return (
    <>
      <button type="button" className="inbox-btn" onClick={() => setOpen(true)} aria-label={`Hòm thư, ${unread} thư chưa đọc`}>
        Hòm thư{unread > 0 && <b>{unread}</b>}
      </button>
      <Modal open={open} onClose={close} title="Hòm thư">
        {items.length === 0 && <p>Chưa có thư nào.</p>}
        <ul className="inbox-list">
          {items.map((m) => (
            <li key={m.id} className={m.read_at ? undefined : "new"}>
              <span>{m.message}</span>
              <small>{new Date(m.created_at).toLocaleString("vi-VN")}</small>
              {m.sheet === sheetKey && <button type="button" onClick={() => { close(); onOpen(Number(m.parcel_no)); }}>Xem thửa</button>}
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
