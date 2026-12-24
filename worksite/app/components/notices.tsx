"use client";

// Hai nút trên thanh đầu trang: chuông thông báo và trò chuyện.
// Chuông gom mọi thông báo: thư của hệ thống, lời mời kết bạn, tin nhắn chưa đọc. Có thông báo mới thì chuông rung.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, errorText } from "../lib/api";
import { freshRooms, lastLine, NO_CHAT, personName, roomTitle, shortTime, unreadTotal, type ChatState } from "../lib/chat";
import { usePoll } from "../lib/poll";
import { ChatPanel } from "./chat-panel";
import { notify } from "./toast";

type Mail = { id: number; sheet: string; parcel_no: string; message: string; created_at: number; read_at: number | null };
type Mailbox = { unread: number; items: Mail[] };

const OPEN_MS = 3000; // khung chat đang mở
const IDLE_MS = 10000;
const RING_MS = 2300; // hai nhịp rung, khớp k-ring trong workspace.css

const Badge = ({ count }: { count: number }) => (count > 0 ? <b className="badge">{count > 99 ? "99+" : count}</b> : null);

export function Notices({ sheetKey, onOpenParcel }: { sheetKey: string | null; onOpenParcel: (no: number) => void }) {
  const [mailbox, setMailbox] = useState<Mailbox>({ unread: 0, items: [] });
  const [chat, setChat] = useState<ChatState>(NO_CHAT);
  const [bellOpen, setBellOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [ringing, setRinging] = useState(false);

  // ---- Tải dữ liệu ----
  const latest = useRef({ chat: NO_CHAT, roomId, chatOpen });
  latest.current.roomId = roomId;
  latest.current.chatOpen = chatOpen;
  const loadChat = useCallback(async () => {
    const next = await api<ChatState>("GET", "/api/chat");
    const now = latest.current;
    // Lần tải đầu chỉ hiện số trên chuông, không báo lại các tin cũ.
    if (now.chat.me) for (const r of freshRooms(now.chat, next)) {
      if (!(now.chatOpen && now.roomId === r.id && !document.hidden)) notify(`${roomTitle(next, r)}: ${lastLine(next, r).slice(0, 80)}`);
    }
    now.chat = next;
    setChat(next);
  }, []);
  usePoll(loadChat, chatOpen ? OPEN_MS : IDLE_MS);

  const seenMail = useRef(0); // thư mới nhất đã báo
  const loadMail = useCallback(async () => {
    const next = await api<Mailbox>("GET", "/api/inbox");
    const newest = next.items[0];
    if (newest && !newest.read_at && newest.id > seenMail.current) notify(next.unread > 1 && !seenMail.current ? `Bạn có ${next.unread} thông báo chưa đọc.` : newest.message);
    if (newest) seenMail.current = Math.max(seenMail.current, newest.id);
    setMailbox(next);
  }, []);
  usePoll(loadMail, IDLE_MS);

  // ---- Chuông ----
  const asks = chat.people.filter((p) => p.relation === "nhan" && p.active);
  const waiting = chat.rooms.filter((r) => r.unread > 0);
  const total = mailbox.unread + asks.length + waiting.length;
  const messages = unreadTotal(chat);

  // Rung khi có thêm thông báo hoặc thêm tin; số giảm đi thì không rung.
  const before = useRef(0);
  const signal = mailbox.unread + asks.length + messages;
  useEffect(() => {
    if (signal > before.current) setRinging(true);
    before.current = signal;
  }, [signal]);
  useEffect(() => {
    if (!ringing) return;
    const timer = setTimeout(() => setRinging(false), RING_MS);
    return () => clearTimeout(timer);
  }, [ringing]);

  // Số thông báo trên tên tab, để thấy được khi đang ở tab khác.
  useEffect(() => {
    const title = document.title.replace(/^\(\d+\) /, "");
    document.title = total ? `(${total}) ${title}` : title;
    return () => { document.title = title; };
  }, [total]);

  const buttons = useRef<HTMLSpanElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const closeBell = useCallback(() => {
    setBellOpen(false);
    const newest = mailbox.items[0];
    if (mailbox.unread && newest) api("POST", "/api/inbox/read", { upTo: newest.id }).then(loadMail).catch(() => undefined);
  }, [mailbox, loadMail]);
  useEffect(() => {
    if (!bellOpen) return;
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!popover.current?.contains(at) && !buttons.current?.querySelector(".bell")?.contains(at)) closeBell();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeBell(); };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", outside); window.removeEventListener("keydown", key); };
  }, [bellOpen, closeBell]);

  const openRoom = (id: number) => { setRoomId(id); setChatOpen(true); if (bellOpen) closeBell(); };
  async function answer(id: number, yes: boolean) {
    try { await api(yes ? "POST" : "DELETE", `/api/chat/friends/${id}${yes ? "/accept" : ""}`); }
    catch (e) { notify(errorText(e)); }
    await loadChat().catch(() => undefined);
  }

  const root = () => buttons.current!.closest(".kkdk")!;
  // Bảng thông báo nằm ngay dưới chuông, không tràn khỏi màn hình hẹp.
  const under = () => { const at = buttons.current!.getBoundingClientRect(); return { top: at.bottom + 8, right: Math.max(12, Math.min(window.innerWidth - at.right, window.innerWidth - 392)) }; };
  return (
    <span className="notices" ref={buttons}>
      <button type="button" className={`head-icon bell${ringing ? " ringing" : ""}`} title="Thông báo" aria-label={`Thông báo, ${total} mục mới`} aria-expanded={bellOpen} onClick={() => (bellOpen ? closeBell() : setBellOpen(true))}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v4.2L4.3 16.4A1 1 0 0 0 5.2 18h13.6a1 1 0 0 0 .9-1.6L18 13.2V9a6 6 0 0 0-6-6Z" /><path d="M9.8 20.2a2.4 2.4 0 0 0 4.4 0" /></svg>
        <Badge count={total} />
      </button>
      <button type="button" className="head-icon" title="Trò chuyện" aria-label={`Trò chuyện, ${messages} tin chưa đọc`} aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /><path d="M7.5 9h9M7.5 12.5h6" /></svg>
        <Badge count={messages} />
      </button>

      {bellOpen && createPortal(
        <div ref={popover} className="bell-pop" role="dialog" aria-label="Thông báo" style={under()}>
          <h2>Thông báo</h2>
          {total === 0 && mailbox.items.length === 0 && <p className="bell-none">Chưa có thông báo nào.</p>}
          <ul>
            {asks.map((p) => (
              <li key={`p${p.id}`} className="new">
                <span><strong>{personName(chat.people, p.id)}</strong> muốn kết bạn với bạn.</span>
                <div className="bell-actions">
                  <button type="button" className="primary" onClick={() => answer(p.id, true)}>Đồng ý</button>
                  <button type="button" onClick={() => answer(p.id, false)}>Từ chối</button>
                </div>
              </li>
            ))}
            {waiting.map((r) => (
              <li key={`r${r.id}`} className="new">
                <span><strong>{roomTitle(chat, r)}</strong>: {r.unread} tin nhắn mới.</span>
                <small>{shortTime(r.last_at)}</small>
                <div className="bell-actions"><button type="button" onClick={() => openRoom(r.id)}>Xem tin</button></div>
              </li>
            ))}
            {mailbox.items.map((m) => (
              <li key={m.id} className={m.read_at ? undefined : "new"}>
                <span>{m.message}</span>
                <small>{shortTime(m.created_at)}</small>
                {m.parcel_no && m.sheet === sheetKey && <div className="bell-actions"><button type="button" onClick={() => { closeBell(); onOpenParcel(Number(m.parcel_no)); }}>Xem thửa</button></div>}
              </li>
            ))}
          </ul>
        </div>, root())}

      {chatOpen && createPortal(<ChatPanel chat={chat} reload={loadChat} roomId={roomId} onRoom={setRoomId} onClose={() => setChatOpen(false)} />, root())}
    </span>
  );
}
