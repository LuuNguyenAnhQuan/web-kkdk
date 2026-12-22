"use client";

import { useState } from "react";
import { CHANGE_STATUS_LABEL, canReview, type Account, type Change, type ChangeStatus } from "../data/sample";
import type { Drawing } from "../lib/drawing";

const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

type Actions<T> = {
  onView: (item: T) => void; // đưa bản đồ tới chỗ đó
  onReview: (id: number, decision: "duyet" | "huy") => void;
};
type Props = {
  account: Account;
  changes: Change[];
  drawings: Drawing[];
  overlaps: Map<number, number[]>; // nét vẽ chờ duyệt đang đè lên thửa nào
  viewed: string | null; // khoá của dòng đang xem
  change: Actions<Change> & { onHide: (id?: number) => void };
  drawing: Actions<Drawing> & { onHide: (id: number) => void };
};

// Tách, gộp và nét vẽ dùng chung một kiểu dòng.
type Item = {
  key: string; title: string; status: ChangeStatus; detail: string; warning?: string; by: string; at: string; reviewedBy?: string; reviewedAt?: string;
  view: () => void; review: (decision: "duyet" | "huy") => void; hide: () => void;
};

export const changeKey = (id: number) => `bd${id}`, drawingKey = (id: number) => `ve${id}`;

function toItems({ changes, drawings, overlaps, change, drawing }: Props): Item[] {
  const items: Item[] = changes.filter((c) => !c.hidden).map((c) => ({
    key: changeKey(c.id), title: `${c.kind === "tach" ? "Tách" : "Gộp"} ${c.before.join(", ")} → ${c.after.join(", ")}`, status: c.status,
    detail: c.areas.map((a) => `${a.toFixed(2)} m²`).join(" · "), by: c.createdBy, at: c.createdAt, reviewedBy: c.reviewedBy, reviewedAt: c.reviewedAt,
    view: () => change.onView(c), review: (d) => change.onReview(c.id, d), hide: () => change.onHide(c.id),
  }));
  for (const d of drawings) items.push({
    key: drawingKey(d.id), title: d.no !== null ? `Thửa mới ${d.no}` : `Nét vẽ${d.note ? `: ${d.note}` : ""}`, status: d.status,
    detail: d.no !== null ? [`${d.area.toFixed(2)} m²`, d.landUse, d.note].filter(Boolean).join(" · ") : `${d.pts.length} điểm`,
    warning: overlaps.get(d.id)?.length ? `Đè lên thửa ${overlaps.get(d.id)!.join(", ")}` : undefined,
    by: d.createdBy, at: d.createdAt, reviewedBy: d.reviewedBy, reviewedAt: d.reviewedAt,
    view: () => drawing.onView(d), review: (x) => drawing.onReview(d.id, x), hide: () => drawing.onHide(d.id),
  });
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

// Danh sách tách, gộp, nét vẽ và nút duyệt, huỷ. Dùng ở cột Lịch sử biến động và thẻ Biến động của Bảng duyệt.
export function ChangesList({ waitingFirst, ...props }: Props & { waitingFirst?: boolean }) {
  const { account, viewed } = props;
  const [filter, setFilter] = useState<ChangeStatus | "">(waitingFirst ? "cho" : "");
  const reviewer = canReview(account.role);
  const all = toItems(props);
  const shown = all.filter((c) => !filter || c.status === filter);

  return (
    <>
      <div className="filters">
        <select value={filter} onChange={(e) => setFilter(e.target.value as ChangeStatus | "")} aria-label="Lọc theo trạng thái">
          <option value="">Tất cả ({all.length})</option>
          {(Object.keys(CHANGE_STATUS_LABEL) as ChangeStatus[]).map((s) => (
            <option key={s} value={s}>{CHANGE_STATUS_LABEL[s]} ({all.filter((c) => c.status === s).length})</option>
          ))}
        </select>
      </div>
      {shown.length === 0 && <p className="muted changes-info">{filter ? "Không có biến động ở trạng thái này." : "Chưa có biến động."}</p>}
      <div className="changes-list">
        {shown.map((c) => (
          <div key={c.key} className={`change-item${c.key === viewed ? " sel" : ""}`} onClick={c.view}>
            <div className="change-top">
              <strong>{c.title}</strong>
              <span className={`chip ${c.status}`}>{CHANGE_STATUS_LABEL[c.status]}</span>
            </div>
            <div className="change-meta">
              {[c.detail, `${c.by} · ${formatTime(c.at)}`, c.reviewedBy ? `${c.status === "huy" ? "Huỷ" : "Duyệt"}: ${c.reviewedBy} · ${formatTime(c.reviewedAt!)}` : ""].filter(Boolean).join("\n")}
              {c.warning && <div className="draw-warn">{c.warning}</div>}
            </div>
            <div className="change-actions" onClick={(e) => e.stopPropagation()}>
              <button type="button" onClick={c.view}>Xem</button>
              {reviewer && c.status === "cho" && <button type="button" className="primary" onClick={() => (!c.warning || confirm(`${c.warning}. Vẫn duyệt?`)) && c.review("duyet")}>Duyệt</button>}
              {c.status !== "huy" && (reviewer || (c.status === "cho" && c.by === account.username)) && (
                <button type="button" onClick={() => confirm(`Huỷ "${c.title}"?`) && c.review("huy")}>Huỷ</button>
              )}
              {reviewer && c.status === "huy" && (
                <button type="button" onClick={() => confirm("Xoá dòng đã huỷ này khỏi lịch sử?") && c.hide()}>Xoá</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// Cột "Lịch sử biến động" bên trái bản đồ.
export function ChangesPanel({ onClose, ...list }: Props & { onClose: () => void }) {
  const all = list.changes.filter((c) => !c.hidden);
  const waiting = [...all, ...list.drawings].filter((c) => c.status === "cho").length;
  const cancelled = all.filter((c) => c.status === "huy").length;
  return (
    <aside className="changes">
      <div className="changes-head">
        <strong>Lịch sử biến động{waiting ? ` (${waiting} chờ duyệt)` : ""}</strong>
        {canReview(list.account.role) && (
          <button type="button" disabled={!cancelled} onClick={() => confirm(`Xoá ${cancelled} lần tách, gộp đã huỷ khỏi lịch sử?`) && list.change.onHide()} title="Xoá mọi lần tách, gộp đã huỷ khỏi bảng">
            Xoá tất cả
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Đóng bảng lịch sử biến động" title="Đóng">✕</button>
      </div>
      <ChangesList {...list} />
    </aside>
  );
}
