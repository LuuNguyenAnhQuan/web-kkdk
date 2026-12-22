"use client";

import { useState } from "react";
import { CHANGE_STATUS_LABEL, type Account, type Change, type ChangeStatus } from "../data/sample";
import { canReview } from "../data/sample";

const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

type Props = {
  account: Account;
  changes: Change[];
  viewedId: number | null;
  onView: (change: Change) => void; // đưa bản đồ tới các thửa của biến động
  onReview: (id: number, decision: "duyet" | "huy") => void;
  onHide: (id?: number) => void;
};

// Danh sách tách, gộp thửa và nút duyệt, huỷ. Dùng ở cột Lịch sử biến động và thẻ Biến động của Bảng duyệt.
export function ChangesList({ account, changes, viewedId, onView, onReview, onHide, waitingFirst }: Props & { waitingFirst?: boolean }) {
  const [filter, setFilter] = useState<ChangeStatus | "">(waitingFirst ? "cho" : "");
  const reviewer = canReview(account.role);
  const all = changes.filter((c) => !c.hidden);
  const shown = all.filter((c) => !filter || c.status === filter).reverse();
  const label = (c: Change) => `${c.kind === "tach" ? "Tách" : "Gộp"} ${c.before.join(", ")} → ${c.after.join(", ")}`;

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
          <div key={c.id} className={`change-item${c.id === viewedId ? " sel" : ""}`} onClick={() => onView(c)}>
            <div className="change-top">
              <strong>{label(c)}</strong>
              <span className={`chip ${c.status}`}>{CHANGE_STATUS_LABEL[c.status]}</span>
            </div>
            <div className="change-meta">
              {[c.areas.map((a) => `${a.toFixed(2)} m²`).join(" · "), `${c.createdBy} · ${formatTime(c.createdAt)}`,
                c.reviewedBy ? `${c.status === "huy" ? "Huỷ" : "Duyệt"}: ${c.reviewedBy} · ${formatTime(c.reviewedAt!)}` : ""].filter(Boolean).join("\n")}
            </div>
            <div className="change-actions" onClick={(e) => e.stopPropagation()}>
              <button type="button" onClick={() => onView(c)}>Xem</button>
              {reviewer && c.status === "cho" && <button type="button" className="primary" onClick={() => onReview(c.id, "duyet")}>Duyệt</button>}
              {c.status !== "huy" && (reviewer || (c.status === "cho" && c.createdBy === account.username)) && (
                <button type="button" onClick={() => confirm(`Huỷ biến động "${label(c)}"?`) && onReview(c.id, "huy")}>Huỷ</button>
              )}
              {reviewer && c.status === "huy" && (
                <button type="button" onClick={() => confirm("Xoá biến động đã huỷ này khỏi lịch sử?") && onHide(c.id)}>Xoá</button>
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
  const waiting = all.filter((c) => c.status === "cho").length;
  const cancelled = all.filter((c) => c.status === "huy").length;
  return (
    <aside className="changes">
      <div className="changes-head">
        <strong>Lịch sử biến động{waiting ? ` (${waiting} chờ duyệt)` : ""}</strong>
        {canReview(list.account.role) && (
          <button type="button" disabled={!cancelled} onClick={() => confirm(`Xoá ${cancelled} biến động đã huỷ khỏi lịch sử?`) && list.onHide()} title="Xoá mọi biến động đã huỷ khỏi bảng">
            Xoá tất cả
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Đóng bảng lịch sử biến động" title="Đóng">✕</button>
      </div>
      <ChangesList {...list} />
    </aside>
  );
}
