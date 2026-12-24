"use client";

// Khung trò chuyện ở góc phải dưới: danh sách bên trái, cuộc trò chuyện bên phải. Mở khung vẫn làm việc trên bản đồ được.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ROLE_LABEL } from "../data/sample";
import { api, errorText } from "../lib/api";
import { findByName, lastLine, memberIds, mergeMessages, partnerId, personName, roomTitle, shortTime, type ChatState, type Message, type Person, type Room } from "../lib/chat";
import { usePoll } from "../lib/poll";
import { notify } from "./toast";

const MESSAGE_CHARS = 2000;
type Run = (work: () => Promise<unknown>) => Promise<boolean>; // chạy, báo lỗi nếu có, rồi tải lại danh sách

const Face = ({ name, id, group }: { name: string; id: number; group?: boolean }) => (
  <i className={`face face-${id % 6}${group ? " group" : ""}`} aria-hidden="true">{name.trim().split(" ").pop()?.[0]?.toUpperCase() ?? "?"}</i>
);

// Nút cho việc khó quay lại: bấm lần đầu để hỏi, bấm lần hai mới làm.
function SureButton({ label, ask, onClick }: { label: string; ask: string; onClick: () => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(timer);
  }, [sure]);
  return <button type="button" className={sure ? "danger" : undefined} onClick={() => { if (sure) onClick(); setSure(!sure); }}>{sure ? ask : label}</button>;
}

export function ChatPanel({ chat, reload, roomId, onRoom, onClose }: { chat: ChatState; reload: () => Promise<void>; roomId: number | null; onRoom: (id: number | null) => void; onClose: () => void }) {
  const [tab, setTab] = useState<"rooms" | "friends">("rooms");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const room = chat.rooms.find((r) => r.id === roomId) ?? null;
  const asks = chat.people.filter((p) => p.relation === "nhan" && p.active);
  const friends = chat.people.filter((p) => p.relation === "ban" && p.active);

  const run: Run = async (work) => {
    let ok = true;
    try { await work(); } catch (e) { ok = false; notify(errorText(e)); }
    await reload().catch(() => undefined);
    return ok;
  };
  const open = (id: number) => { onRoom(id); setCreating(false); setQuery(""); };
  const directRoom = (id: number) => chat.rooms.find((r) => r.kind === "rieng" && partnerId(r, chat.me) === id);

  // Một dòng người, nút tuỳ quan hệ với mình.
  const personRow = (p: Person) => {
    const direct = directRoom(p.id);
    return (
      <li key={p.id} className="chat-person">
        <Face name={p.name} id={p.id} />
        <span><strong>{personName(chat.people, p.id)}</strong><small>{ROLE_LABEL[p.role]}</small></span>
        <div className="chat-actions">
          {p.relation === "" && <button type="button" className="primary" onClick={() => run(() => api("POST", "/api/chat/friends", { user: p.id }))}>Kết bạn</button>}
          {p.relation === "gui" && <button type="button" title="Đang chờ người này đồng ý" onClick={() => run(() => api("DELETE", `/api/chat/friends/${p.id}`))}>Huỷ lời mời</button>}
          {p.relation === "nhan" && <>
            <button type="button" className="primary" onClick={() => run(() => api("POST", `/api/chat/friends/${p.id}/accept`))}>Đồng ý</button>
            <button type="button" onClick={() => run(() => api("DELETE", `/api/chat/friends/${p.id}`))}>Từ chối</button>
          </>}
          {p.relation === "ban" && direct && <button type="button" className="primary" onClick={() => open(direct.id)}>Nhắn tin</button>}
          {p.relation === "ban" && !query && <SureButton label="Huỷ bạn" ask="Bấm lại để huỷ" onClick={() => run(() => api("DELETE", `/api/chat/friends/${p.id}`))} />}
        </div>
      </li>
    );
  };
  const roomRow = (r: Room) => (
    <li key={r.id}>
      <button type="button" className={`chat-room${r.id === roomId ? " on" : ""}${r.unread ? " new" : ""}`} onClick={() => open(r.id)}>
        <Face name={roomTitle(chat, r)} id={r.kind === "nhom" ? r.id : partnerId(r, chat.me) ?? 0} group={r.kind === "nhom"} />
        <span><strong>{roomTitle(chat, r)}</strong><small>{lastLine(chat, r)}</small></span>
        <em>{shortTime(r.last_at)}{r.unread > 0 && <b className="badge">{r.unread > 99 ? "99+" : r.unread}</b>}</em>
      </button>
    </li>
  );

  const foundRooms = query.trim() ? findByName(chat.rooms.filter((r) => r.kind === "nhom"), query) : [];
  const foundPeople = query.trim() ? findByName(chat.people.filter((p) => p.id !== chat.me && p.active), query) : [];
  const groups: [string, Person[]][] = [["Lời mời kết bạn", asks], ["Đã gửi lời mời", chat.people.filter((p) => p.relation === "gui" && p.active)], ["Bạn bè", friends]];

  return (
    <section className={`chat${room || creating ? " in-room" : ""}`} role="dialog" aria-label="Trò chuyện">
      <div className="chat-side">
        <header>
          <h2>Trò chuyện</h2>
          <button type="button" onClick={() => setCreating(true)}>+ Tạo nhóm</button>
        </header>
        <input type="search" className="chat-search" placeholder="Tìm họ và tên để kết bạn, nhắn tin" aria-label="Tìm người hoặc nhóm" value={query} onChange={(e) => setQuery(e.target.value)} />
        {query.trim() ? (
          <ul className="chat-list">
            {foundRooms.map(roomRow)}
            {foundPeople.map(personRow)}
            {!foundRooms.length && !foundPeople.length && <li className="chat-none">Không có ai tên như vậy.</li>}
          </ul>
        ) : (
          <>
            <div className="chat-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "rooms"} onClick={() => setTab("rooms")}>Tin nhắn</button>
              <button type="button" role="tab" aria-selected={tab === "friends"} onClick={() => setTab("friends")}>Bạn bè{asks.length > 0 && <b className="badge">{asks.length}</b>}</button>
            </div>
            <ul className="chat-list">
              {tab === "rooms" && chat.rooms.map(roomRow)}
              {tab === "rooms" && !chat.rooms.length && <li className="chat-none">Chưa có cuộc trò chuyện nào. Gõ họ tên đồng nghiệp ở ô trên để kết bạn.</li>}
              {tab === "friends" && groups.filter(([, list]) => list.length).map(([title, list]) => [<li key={title} className="chat-group">{title} ({list.length})</li>, ...list.map(personRow)])}
              {tab === "friends" && groups.every(([, list]) => !list.length) && <li className="chat-none">Chưa có bạn bè. Gõ họ tên ở ô trên để tìm.</li>}
            </ul>
          </>
        )}
      </div>
      <button type="button" className="chat-x" aria-label="Đóng khung trò chuyện" title="Đóng" onClick={onClose}>×</button>
      {creating
        ? <GroupForm chat={chat} friends={friends} onClose={() => setCreating(false)} onCreate={(name, members) => run(async () => { const { id } = await api<{ id: number }>("POST", "/api/chat/rooms", { name, members }); setTab("rooms"); open(id); })} />
        : room
          ? <Conversation key={room.id} chat={chat} room={room} friends={friends} run={run} reload={reload} onBack={() => onRoom(null)} />
          : <div className="chat-main chat-empty"><p>Chọn một cuộc trò chuyện, hoặc tìm họ và tên đồng nghiệp để kết bạn.</p></div>}
    </section>
  );
}

// Danh sách bạn bè để đánh dấu chọn.
function PickFriends({ chat, friends, picked, onPick }: { chat: ChatState; friends: Person[]; picked: number[]; onPick: (ids: number[]) => void }) {
  if (!friends.length) return <p className="chat-none">Không có bạn nào để thêm. Kết bạn trước rồi mới thêm vào nhóm được.</p>;
  return (
    <div className="chat-pick">
      {friends.map((p) => (
        <label key={p.id}>
          <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => onPick(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} />
          <Face name={p.name} id={p.id} />{personName(chat.people, p.id)}
        </label>
      ))}
    </div>
  );
}

function GroupForm({ chat, friends, onClose, onCreate }: { chat: ChatState; friends: Person[]; onClose: () => void; onCreate: (name: string, members: number[]) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <form className="chat-main chat-form" onSubmit={async (e) => {
      e.preventDefault();
      if (!picked.length) return notify("Chọn ít nhất một người vào nhóm.");
      setBusy(true);
      if (!await onCreate(name, picked)) setBusy(false);
    }}>
      <h3>Tạo nhóm chat</h3>
      <label>Tên nhóm<input value={name} maxLength={100} required autoFocus onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Tổ đo xã Quế Sơn Trung" /></label>
      <p className="chat-group">Chọn thành viên ({picked.length})</p>
      <PickFriends chat={chat} friends={friends} picked={picked} onPick={setPicked} />
      <div className="chat-actions end">
        <button type="button" onClick={onClose}>Huỷ</button>
        <button type="submit" className="primary" disabled={busy || !friends.length}>Tạo nhóm</button>
      </div>
    </form>
  );
}

function Conversation({ chat, room, friends, run, reload, onBack }: { chat: ChatState; room: Room; friends: Person[]; run: Run; reload: () => Promise<void>; onBack: () => void }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // đang ở cuối thì tin mới tự cuộn theo
  const read = useRef(0);
  const path = `/api/chat/rooms/${room.id}`;
  const started = useRef(false);

  const load = useCallback(async () => {
    const page = await api<{ messages: Message[]; more: boolean }>("GET", `${path}/messages`);
    if (!started.current) { started.current = true; setMore(page.more); }
    setMessages((old) => mergeMessages(old, page.messages));
    const last = page.messages[page.messages.length - 1]?.id ?? 0;
    if (last > read.current && !document.hidden) {
      await api("POST", `${path}/read`, { upTo: last });
      read.current = last;
      await reload();
    }
  }, [path, reload]);
  usePoll(load, 3000);

  async function loadOlder() {
    const el = list.current!, height = el.scrollHeight;
    stick.current = false;
    try {
      const page = await api<{ messages: Message[]; more: boolean }>("GET", `${path}/messages?before=${messages[0].id}`);
      setMore(page.more);
      setMessages((old) => mergeMessages(old, page.messages));
      requestAnimationFrame(() => { el.scrollTop += el.scrollHeight - height; }); // giữ nguyên dòng đang xem
    } catch (e) { notify(errorText(e)); }
  }

  const last = messages[messages.length - 1]?.id;
  useLayoutEffect(() => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [last, showMembers]);

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    // Gửi hỏng thì giữ nguyên chữ đã gõ.
    try { await api("POST", `${path}/messages`, { text }); setText(""); stick.current = true; await load(); }
    catch (e) { notify(errorText(e)); }
    setSending(false);
  }

  const other = room.kind === "rieng" ? chat.people.find((p) => p.id === partnerId(room, chat.me)) : undefined;
  const blocked = room.kind === "nhom" ? "" : !other?.active ? "Tài khoản này đã khoá." : other.relation !== "ban" ? "Hai người không còn là bạn. Kết bạn lại để nhắn tiếp." : "";
  const count = memberIds(room).length;

  return (
    <div className="chat-main">
      <header>
        <button type="button" className="chat-back" onClick={onBack} aria-label="Về danh sách">‹</button>
        <span><strong>{roomTitle(chat, room)}</strong><small>{room.kind === "nhom" ? `${count} thành viên` : other ? ROLE_LABEL[other.role] : ""}</small></span>
        {room.kind === "nhom" && <button type="button" aria-pressed={showMembers} onClick={() => setShowMembers(!showMembers)}>{showMembers ? "Về tin nhắn" : "Thành viên"}</button>}
      </header>
      {showMembers ? <Members chat={chat} room={room} friends={friends} run={run} onLeft={onBack} /> : (
        <>
          <div ref={list} className="chat-messages" role="log" aria-label="Tin nhắn" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
            {more && <button type="button" className="chat-older" onClick={loadOlder}>Xem tin cũ hơn</button>}
            {messages.map((m, i) => {
              const mine = m.user_id === chat.me;
              const day = new Date(m.created_at).toLocaleDateString("vi-VN");
              const prev = messages[i - 1];
              const newDay = !prev || new Date(prev.created_at).toLocaleDateString("vi-VN") !== day;
              const first = newDay || prev.user_id !== m.user_id || prev.kind !== "tin";
              return (
                <div key={m.id} className="chat-line">
                  {newDay && <p className="chat-day">{day}</p>}
                  {m.kind === "he" ? <p className="chat-day">{m.body}</p> : (
                    <div className={`bubble${mine ? " mine" : ""}${m.recalled ? " recalled" : ""}`}>
                      {!mine && first && room.kind === "nhom" && <strong>{personName(chat.people, m.user_id)}</strong>}
                      <span>{m.recalled ? "Tin nhắn đã thu hồi" : m.body}</span>
                      <small>{new Date(m.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</small>
                      {mine && !m.recalled && <SureButton label="Thu hồi" ask="Bấm lại để thu hồi" onClick={() => run(async () => { await api("DELETE", `/api/chat/messages/${m.id}`); setMessages((old) => old.map((x) => (x.id === m.id ? { ...x, recalled: 1, body: "" } : x))); })} />}
                    </div>
                  )}
                </div>
              );
            })}
            {!messages.length && <p className="chat-day">Chưa có tin nhắn. Gửi lời chào đầu tiên.</p>}
          </div>
          {blocked ? <p className="chat-blocked">{blocked}</p> : (
            <form className="chat-send" onSubmit={(e) => { e.preventDefault(); send(); }}>
              <textarea value={text} rows={2} maxLength={MESSAGE_CHARS} autoFocus aria-label="Nội dung tin nhắn" placeholder="Nhập tin nhắn. Enter để gửi, Shift+Enter để xuống dòng" onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
              <button type="submit" className="primary" disabled={!text.trim() || sending}>Gửi</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

// Thành viên của nhóm. Trưởng nhóm đổi tên, thêm và đưa người ra; ai cũng tự rời được.
function Members({ chat, room, friends, run, onLeft }: { chat: ChatState; room: Room; friends: Person[]; run: Run; onLeft: () => void }) {
  const [name, setName] = useState(room.name);
  const [picked, setPicked] = useState<number[]>([]);
  const ids = memberIds(room), owner = room.owner_id === chat.me;
  const path = `/api/chat/rooms/${room.id}`;
  const outside = friends.filter((p) => !ids.includes(p.id));
  return (
    <div className="chat-form">
      {owner && (
        <form className="chat-rename" onSubmit={(e) => { e.preventDefault(); run(() => api("PATCH", path, { name })); }}>
          <label>Tên nhóm<input value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} /></label>
          <button type="submit" disabled={!name.trim() || name.trim() === room.name}>Đổi tên</button>
        </form>
      )}
      <p className="chat-group">Thành viên ({ids.length})</p>
      <ul className="chat-list">
        {ids.map((id) => (
          <li key={id} className="chat-person">
            <Face name={personName(chat.people, id)} id={id} />
            <span><strong>{personName(chat.people, id)}{id === chat.me && " (bạn)"}</strong>{id === room.owner_id && <small>Trưởng nhóm</small>}</span>
            {owner && id !== chat.me && <div className="chat-actions"><SureButton label="Đưa ra" ask="Bấm lại để đưa ra" onClick={() => run(() => api("DELETE", `${path}/members/${id}`))} /></div>}
          </li>
        ))}
      </ul>
      {owner && (
        <>
          <p className="chat-group">Thêm bạn vào nhóm</p>
          <PickFriends chat={chat} friends={outside} picked={picked} onPick={setPicked} />
          {outside.length > 0 && <div className="chat-actions end"><button type="button" className="primary" disabled={!picked.length} onClick={async () => { if (await run(() => api("POST", `${path}/members`, { members: picked }))) setPicked([]); }}>Thêm {picked.length || ""} người</button></div>}
        </>
      )}
      <div className="chat-actions end"><SureButton label="Rời nhóm" ask="Bấm lại để rời nhóm" onClick={async () => { if (await run(() => api("DELETE", `${path}/members/${chat.me}`))) onLeft(); }} /></div>
    </div>
  );
}
