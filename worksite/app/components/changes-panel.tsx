"use client";

import { useMemo, useState } from "react";
import { canReview, type Account, type Change, type LogEntry } from "../data/sample";
import type { Drawing } from "../lib/drawing";
import { WORK_KINDS as KIND_LABEL, WORK_STATUS as STATUS_TEXT, declareItems, type DeclareItem, type WorkKind as Kind, type WorkStatus as ItemStatus } from "../lib/work-report";

const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

type Actions<T> = {
  onView: (item: T) => void; // đưa bản đồ tới chỗ đó
  onReview: (id: number, decision: "duyet" | "huy") => void;
};
type Props = {
  account: Account;
  accounts: Account[];
  changes: Change[];
  drawings: Drawing[];
  overlaps: Map<number, number[]>; // nét vẽ chờ duyệt đang đè lên thửa nào
  viewed: string | null; // khoá của dòng đang xem
  change: Actions<Change> & { onHide: (id?: number) => void };
  drawing: Actions<Drawing> & { onHide: (id: number) => void };
};
// Chỉ cột lịch sử có loại Kê khai thửa. Bảng duyệt đã có thẻ Hàng chờ cho việc này.
type Declare = { log: LogEntry[]; onView: (entry: LogEntry) => void; onDetail: (no: number) => void };

const PAGE = 200; // số dòng hiện mỗi lần

// Mọi loại hành động dùng chung một kiểu dòng.
type Item = {
  key: string; title: string; status: ItemStatus; detail: string; warning?: string; by: string; at: string; reviewedBy?: string; reviewedAt?: string;
  view: () => void; more?: () => void; review?: (decision: "duyet" | "huy") => void; hide?: () => void;
};

export const changeKey = (id: number) => `bd${id}`, drawingKey = (id: number) => `ve${id}`, declareKey = (l: LogEntry) => `kk${l.no}-${l.at}`;

function toItems({ changes, drawings, overlaps, change, drawing }: Props, declared: DeclareItem[], declare?: Declare): Record<Kind, Item[]> {
  const items: Record<Kind, Item[]> = { tach: [], gop: [], khai: [], ve: [] };
  for (const c of changes) if (!c.hidden) items[c.kind].push({
    key: changeKey(c.id), title: `${c.kind === "tach" ? "Tách" : "Gộp"} ${c.before.join(", ")} → ${c.after.join(", ")}`, status: c.status,
    detail: c.areas.map((a) => `${a.toFixed(2)} m²`).join(" · "), by: c.createdBy, at: c.createdAt, reviewedBy: c.reviewedBy, reviewedAt: c.reviewedAt,
    view: () => change.onView(c), review: (d) => change.onReview(c.id, d), hide: () => change.onHide(c.id),
  });
  for (const d of drawings) items.ve.push({
    key: drawingKey(d.id), title: d.no !== null ? `Thửa mới ${d.no}` : `Nét vẽ${d.note ? `: ${d.note}` : ""}`, status: d.status,
    detail: d.no !== null ? [`${d.area.toFixed(2)} m²`, d.landUse, d.note].filter(Boolean).join(" · ") : `${d.pts.length} điểm`,
    warning: overlaps.get(d.id)?.length ? `Đè lên thửa ${overlaps.get(d.id)!.join(", ")}` : undefined,
    by: d.createdBy, at: d.createdAt, reviewedBy: d.reviewedBy, reviewedAt: d.reviewedAt,
    view: () => drawing.onView(d), review: (x) => drawing.onReview(d.id, x), hide: () => drawing.onHide(d.id),
  });
  if (declare) for (const { entry, status, decision } of declared) items.khai.push({
    key: declareKey(entry), title: `Kê khai thửa ${entry.no}`, status,
    detail: [entry.fields?.length ? `Đã nhập: ${entry.fields.join(", ")}` : "", status === "tuchoi" && decision?.note ? `Lý do: ${decision.note}` : ""].filter(Boolean).join("\n"),
    by: entry.by, at: entry.at, reviewedBy: decision?.by, reviewedAt: decision?.at,
    view: () => declare.onView(entry), more: () => declare.onDetail(entry.no),
  });
  for (const list of Object.values(items)) list.sort((a, b) => b.at.localeCompare(a.at));
  return items;
}

const waitingIn = (list: Item[]) => list.filter((c) => c.status === "cho").length;

// Lịch sử chia theo loại hành động, kèm nút duyệt, huỷ. Dùng ở cột Lịch sử biến động và thẻ Biến động của Bảng duyệt.
export function ChangesList({ waitingFirst, declare, ...props }: Props & { waitingFirst?: boolean; declare?: Declare }) {
  const { account, accounts, viewed } = props;
  const log = declare?.log;
  const declared = useMemo(() => (log ? declareItems(log) : []), [log]);
  const items = toItems(props, declared, declare);
  const kinds = (Object.keys(KIND_LABEL) as Kind[]).filter((k) => k !== "khai" || declare);
  const [kind, setKind] = useState<Kind>(() => (waitingFirst && kinds.find((k) => waitingIn(items[k]))) || "tach");
  const [filter, setFilter] = useState<ItemStatus | "">(waitingFirst ? "cho" : "");
  const [person, setPerson] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const reviewer = canReview(account.role);
  const nameOf = (username: string) => accounts.find((a) => a.username === username)?.name ?? username;

  const people = [...new Set(kinds.flatMap((k) => items[k].map((c) => c.by)))].sort();
  const mine = items[kind].filter((c) => !person || c.by === person);
  const statuses: ItemStatus[] = kind === "khai" ? ["cho", "duyet", "tuchoi"] : ["cho", "duyet", "huy"];
  const status = filter && statuses.includes(filter) ? filter : "";
  const shown = mine.filter((c) => !status || c.status === status);

  return (
    <>
      <div className="kind-tabs" role="tablist" aria-label="Loại hành động">
        {kinds.map((k) => {
          const waiting = waitingIn(items[k]);
          return (
            <button key={k} type="button" role="tab" aria-selected={k === kind} onClick={() => { setKind(k); setLimit(PAGE); }}>
              <span>{KIND_LABEL[k]} ({items[k].length})</span>
              {waiting > 0 && <b title={`${waiting} chờ duyệt`}>{waiting}</b>}
            </button>
          );
        })}
      </div>
      <div className="filters">
        <select value={status} onChange={(e) => setFilter(e.target.value as ItemStatus | "")} aria-label="Lọc theo trạng thái">
          <option value="">Tất cả ({mine.length})</option>
          {statuses.map((s) => <option key={s} value={s}>{STATUS_TEXT[s]} ({mine.filter((c) => c.status === s).length})</option>)}
        </select>
        <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Lọc theo người làm">
          <option value="">Mọi người</option>
          {people.map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}
        </select>
      </div>
      {shown.length === 0 && <p className="muted changes-info">{status || person ? `Không có lần ${KIND_LABEL[kind].toLowerCase()} nào khớp bộ lọc.` : `Chưa có lần ${KIND_LABEL[kind].toLowerCase()} nào.`}</p>}
      <div className="changes-list">
        {shown.slice(0, limit).map((c) => (
          <div key={c.key} className={`change-item${c.key === viewed ? " sel" : ""}`} onClick={c.view}>
            <div className="change-top">
              <strong>{c.title}</strong>
              <span className={`chip ${c.status}`}>{STATUS_TEXT[c.status]}</span>
            </div>
            <div className="change-meta">
              {[c.detail, `${nameOf(c.by)} · ${formatTime(c.at)}`, c.reviewedBy ? `${c.status === "huy" ? "Huỷ" : c.status === "tuchoi" ? "Trả lại" : "Duyệt"}: ${nameOf(c.reviewedBy)} · ${formatTime(c.reviewedAt!)}` : ""].filter(Boolean).join("\n")}
              {c.warning && <div className="draw-warn">{c.warning}</div>}
            </div>
            <div className="change-actions" onClick={(e) => e.stopPropagation()}>
              <button type="button" onClick={c.view}>Xem</button>
              {c.more && <button type="button" onClick={c.more}>Chi tiết</button>}
              {c.review && reviewer && c.status === "cho" && <button type="button" className="primary" onClick={() => (!c.warning || confirm(`${c.warning}. Vẫn duyệt?`)) && c.review!("duyet")}>Duyệt</button>}
              {c.review && c.status !== "huy" && (reviewer || (c.status === "cho" && c.by === account.username)) && (
                <button type="button" onClick={() => confirm(`Huỷ "${c.title}"?`) && c.review!("huy")}>Huỷ</button>
              )}
              {c.hide && reviewer && c.status === "huy" && (
                <button type="button" onClick={() => confirm("Xoá dòng đã huỷ này khỏi lịch sử?") && c.hide!()}>Xoá</button>
              )}
            </div>
          </div>
        ))}
        {shown.length > limit && <button type="button" className="changes-more" onClick={() => setLimit(limit + PAGE)}>Xem thêm ({shown.length - limit})</button>}
      </div>
    </>
  );
}

// Cột "Lịch sử biến động" bên trái bản đồ.
// onReport: mở báo cáo dạng bảng, chỉ Đội trưởng và Admin có.
export function ChangesPanel({ onClose, onReport, ...list }: Props & { declare: Declare; onClose: () => void; onReport?: () => void }) {
  const cancelled = list.changes.filter((c) => !c.hidden && c.status === "huy").length;
  return (
    <aside className="changes">
      <div className="changes-head">
        <strong>Lịch sử biến động</strong>
        {onReport && <button type="button" onClick={onReport} title="Xem dạng bảng và xuất Excel">Xem bảng</button>}
        {canReview(list.account.role) && cancelled > 0 && (
          <button type="button" onClick={() => confirm(`Xoá ${cancelled} lần tách, gộp đã huỷ khỏi lịch sử?`) && list.change.onHide()} title="Xoá mọi lần tách, gộp đã huỷ khỏi bảng">
            Xoá dòng đã huỷ
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Đóng bảng lịch sử biến động" title="Đóng">✕</button>
      </div>
      <ChangesList {...list} />
    </aside>
  );
}
