// Trò chuyện: kiểu dữ liệu và các phép tính dùng chung cho khung chat và chuông thông báo.
import type { Role } from "../data/sample";

// relation: "" chưa kết bạn, ban đã là bạn, gui mình đã gửi lời mời, nhan người kia gửi cho mình.
export type Person = { id: number; username: string; name: string; role: Role; active: number; relation: "" | "ban" | "gui" | "nhan" };
export type Room = {
  id: number; kind: "rieng" | "nhom"; name: string; owner_id: number | null;
  members: string; // mã người trong phòng, cách nhau bằng dấu phẩy, theo thứ tự vào
  unread: number; last_at: number;
  last_id: number | null; last_by: number | null; last_body: string | null; last_kind: "tin" | "he" | null; last_recalled: number | null;
};
export type Message = { id: number; user_id: number; kind: "tin" | "he"; body: string; created_at: number; recalled: number };
export type ChatState = { me: number; people: Person[]; rooms: Room[] };
export const NO_CHAT: ChatState = { me: 0, people: [], rooms: [] };

export const memberIds = (room: Room) => room.members.split(",").map(Number);
export const partnerId = (room: Room, me: number) => memberIds(room).find((id) => id !== me);

// Bỏ dấu và viết thường để gõ "nguyen van a" vẫn tìm ra "Nguyễn Văn A".
export const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().trim().replace(/\s+/g, " ");

// Tìm theo họ và tên: tên phải chứa mọi từ đã gõ.
export function findByName<T extends { name: string }>(list: T[], query: string): T[] {
  const words = plain(query).split(" ").filter(Boolean);
  return list.filter((x) => { const name = plain(x.name); return words.every((w) => name.includes(w)); });
}

// Tên hiện của một người. Hai người trùng họ tên thì ghi kèm tên đăng nhập để phân biệt.
export function personName(people: Person[], id: number | null | undefined): string {
  const p = people.find((x) => x.id === id);
  if (!p) return "Người dùng";
  return people.some((x) => x.id !== p.id && plain(x.name) === plain(p.name)) ? `${p.name} (${p.username})` : p.name;
}

export const roomTitle = (chat: ChatState, room: Room) => (room.kind === "nhom" ? room.name : personName(chat.people, partnerId(room, chat.me)));

// Dòng xem trước tin cuối trong danh sách.
export function lastLine(chat: ChatState, room: Room): string {
  if (!room.last_id) return "Chưa có tin nhắn";
  if (room.last_kind === "he") return room.last_body ?? "";
  const who = room.last_by === chat.me ? "Bạn: " : room.kind === "nhom" ? `${personName(chat.people, room.last_by)}: ` : "";
  return who + (room.last_recalled ? "đã thu hồi một tin" : room.last_body);
}

// Ghép trang tin vừa tải vào các tin đang có. Tin trong khoảng của trang lấy theo trang, vì có thể vừa bị thu hồi.
export function mergeMessages(old: Message[], page: Message[]): Message[] {
  if (!page.length) return old;
  const first = page[0].id, last = page[page.length - 1].id;
  return [...old.filter((m) => m.id < first), ...page, ...old.filter((m) => m.id > last)];
}

export const unreadTotal = (chat: ChatState) => chat.rooms.reduce((sum, r) => sum + r.unread, 0);

// Phòng có thêm tin chưa đọc so với lần tải trước, để báo lên màn hình.
export const freshRooms = (before: ChatState, now: ChatState) => now.rooms.filter((r) => r.unread > (before.rooms.find((x) => x.id === r.id)?.unread ?? 0));

// Hôm nay chỉ ghi giờ, ngày khác ghi thêm ngày.
export function shortTime(ms: number, now = new Date()): string {
  const at = new Date(ms);
  const time = at.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === now.toDateString() ? time : `${time} ${at.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}`;
}
