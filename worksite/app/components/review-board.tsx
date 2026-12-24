"use client";

import { useRef, useState } from "react";
import { STATUS_LABEL, type Account, type Parcel } from "../data/sample";
import { errorText } from "../lib/api";
import { fileDay } from "../lib/file-day";
import { buildReportCsv, downloadCsv, summarizeByUser } from "../lib/report";
import type { WorkData } from "../lib/work-data";
import { FoldButton } from "./fold-button";
import { ReasonPicker } from "./reason-picker";
import { notify } from "./toast";

const ACTION_LABEL = { khai: "kê khai", duyet: "duyệt", tuchoi: "trả lại" } as const;
const formatTime = (iso: string) => new Date(iso).toLocaleString("vi-VN");

type Props = {
  reviewer: Account;
  accounts: Account[];
  data: WorkData;
  selectedNo: number | null;
  onSelect: (no: number) => void;
  onMessage: (text: string, bad?: boolean) => void;
  onClose: () => void;
  folded: boolean;
  onFold: () => void;
  onReport: () => void; // mở báo cáo công việc dạng bảng
  changesList: React.ReactNode; // danh sách tách, gộp, nét vẽ
};

type Tab = "queue" | "changes" | "summary";

// Bảng của người kiểm duyệt: hàng chờ duyệt, tổng hợp việc người nhập, xuất báo cáo.
export function ReviewBoard({ reviewer, accounts, data, selectedNo, onSelect, onMessage, onClose, folded, onFold, onReport, changesList }: Props) {
  const { parcels, log, changes, drawings } = data;
  const [tab, setTab] = useState<Tab>("queue");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const working = useRef(false);

  const live = parcels.filter((p) => !p.removed);
  const count = (s: Parcel["status"]) => live.filter((p) => p.status === s).length;
  const queue = live.filter((p) => p.status === "da");
  const declared = live.length - count("chua");
  const percent = live.length ? Math.round((declared / live.length) * 100) : 0;
  const waitingChanges = changes.filter((c) => c.status === "cho" && !c.hidden).length + drawings.filter((d) => d.status === "cho").length;
  const nameOf = (u: string) => accounts.find((a) => a.username === u)?.name ?? u;
  const rows = summarizeByUser(accounts, live, log);
  const recent = [...log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);

  // clicks: số lần bấm liên tiếp. Danh sách dồn lên sau khi duyệt nên lần bấm thứ hai sẽ trúng thửa khác.
  async function decide(p: Parcel, decision: "duyet" | "tuchoi", clicks: number) {
    if (working.current || clicks > 1) return;
    working.current = true;
    const at = queue.indexOf(p), next = queue[at + 1] ?? queue[at - 1];
    try {
      await data.review(p.no, decision, notes[p.no]?.trim() ?? "");
      onMessage(`Đã ${decision === "duyet" ? "duyệt" : "trả lại"} thửa ${p.no}.${next ? ` Tiếp theo: thửa ${next.no}.` : " Hết thửa chờ duyệt."}`);
      if (next) onSelect(next.no); // sang luôn thửa chờ kế tiếp
    } catch (e) { onMessage(errorText(e), true); }
    finally { working.current = false; }
  }

  async function approveAll() {
    if (!confirm(`Duyệt tất cả ${queue.length} thửa đang chờ duyệt?`)) return;
    try {
      const r = await data.approveAll();
      const changed = r.changed ? ` ${r.changed} thửa vừa thay đổi, hãy xem lại.` : "";
      onMessage(`Đã duyệt ${r.approved} thửa.${changed}`, r.changed > 0);
    }
    catch (e) { onMessage(errorText(e), true); }
  }

  function exportReport() {
    downloadCsv(`bao_cao_to${data.sheetNo}_${fileDay()}.csv`, buildReportCsv(accounts, live, log, reviewer, data.sheetNo));
    onMessage("Đã xuất báo cáo tóm tắt (CSV).");
  }

  const stats: { label: string; value: number; tone: string }[] = [
    { label: "Chờ duyệt", value: queue.length, tone: "da" },
    { label: "Đã duyệt", value: count("duyet"), tone: "duyet" },
    { label: "Trả lại", value: count("tuchoi"), tone: "tuchoi" },
    { label: "Chưa kê khai", value: count("chua"), tone: "chua" },
  ];

  return (
    <aside className={`board${folded ? " folded" : ""}`}>
      <div className="changes-head">
        <strong>Bảng duyệt</strong>
        <FoldButton name="bảng duyệt" toward="left" folded={folded} onClick={onFold} />
        <button type="button" onClick={onClose} aria-label="Đóng bảng duyệt" title="Đóng">✕</button>
      </div>

      {folded && (
        <button type="button" className="board-strip" onClick={onFold} title="Kéo ra bảng duyệt">
          <span>Bảng duyệt</span>
          {queue.length + waitingChanges > 0 && <b title="Số thửa và biến động chờ duyệt">{queue.length + waitingChanges}</b>}
        </button>
      )}

      <div className="board-progress" title={`${declared}/${live.length} thửa đã kê khai`}>
        <div className="board-progress-top"><span>Tiến độ kê khai</span><b>{percent}%</b></div>
        <div className="board-bar"><i style={{ width: `${percent}%` }} /></div>
      </div>

      <div className="board-stats">
        {stats.map((s) => (
          <div key={s.label} className={`board-stat tone-${s.tone}`}><b>{s.value}</b><span>{s.label}</span></div>
        ))}
      </div>

      <div className="board-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "queue"} onClick={() => setTab("queue")}>Hàng chờ ({queue.length})</button>
        <button type="button" role="tab" aria-selected={tab === "changes"} onClick={() => setTab("changes")}>Biến động ({waitingChanges})</button>
        <button type="button" role="tab" aria-selected={tab === "summary"} onClick={() => setTab("summary")}>Tổng hợp</button>
      </div>

      {tab === "queue" && (
        <div className="board-body">
          <div className="board-actions">
            <button type="button" className="primary" disabled={!queue.length} onClick={approveAll}>Duyệt tất cả ({queue.length})</button>
          </div>
          {queue.length === 0 && <p className="muted board-empty">Không còn thửa nào chờ duyệt.</p>}
          {queue.map((p) => (
            <div key={p.no} className={`queue-item${p.no === selectedNo ? " sel" : ""}`} onClick={() => onSelect(p.no)}>
              <div className="change-top">
                <strong>Thửa {p.no}</strong>
                <span className="muted small">{p.declaredName}</span>
              </div>
              <div className="queue-info">{p.owner || "Chưa có tên chủ"} · {p.landUse || "?"} · {p.area.toFixed(1)} m²</div>
              <div className="queue-actions" onClick={(e) => e.stopPropagation()}>
                <input
                  value={notes[p.no] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [p.no]: e.target.value })}
                  maxLength={200}
                  placeholder="Lý do (bắt buộc khi trả lại)"
                  aria-label={`Lý do trả lại thửa ${p.no}`}
                />
                {p.no === selectedNo && <ReasonPicker value={notes[p.no] ?? ""} onChange={(text) => setNotes({ ...notes, [p.no]: text })} />}
                <button type="button" className="primary" onClick={(e) => decide(p, "duyet", e.detail)}>Duyệt</button>
                <button type="button" aria-disabled={!notes[p.no]?.trim()} onClick={(e) => notes[p.no]?.trim() ? decide(p, "tuchoi", e.detail) : notify(`Nhập lý do trước khi trả lại thửa ${p.no}.`)}>Trả lại</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "changes" && <div className="board-body">{changesList}</div>}

      {tab === "summary" && (
        <div className="board-body">
          <div className="board-actions">
            <button type="button" className="primary" onClick={onReport}>Báo cáo công việc</button>
            <button type="button" onClick={exportReport}>Xuất tóm tắt (CSV)</button>
          </div>
          {rows.map((r) => (
            <div key={r.username} className="user-card">
              <div className="change-top"><strong>{r.name}</strong><span className="muted small">{r.username}</span></div>
              <div className="user-nums">
                <span><b>{r.total}</b> kê khai</span>
                <span className="n-da"><b>{r.waiting}</b> chờ</span>
                <span className="n-duyet"><b>{r.approved}</b> duyệt</span>
                <span className="n-tuchoi"><b>{r.returned}</b> trả lại</span>
              </div>
              <div className="muted small">Lần cuối: {r.lastAt ? formatTime(r.lastAt) : "chưa có"}</div>
            </div>
          ))}
          <h3>Hoạt động gần đây</h3>
          <ul className="activity">
            {recent.map((l, i) => (
              <li key={`${l.at}-${l.no}-${i}`}>
                <b>{nameOf(l.by)}</b> {ACTION_LABEL[l.action]} thửa {l.no}
                {l.note ? <span className="muted">, {l.note}</span> : null}
                <time className="muted">{formatTime(l.at)}</time>
              </li>
            ))}
          </ul>
          <p className="muted small">{STATUS_LABEL.duyet}: muốn sửa thì bấm thửa trên bản đồ rồi chọn Mở lại.</p>
        </div>
      )}
    </aside>
  );
}
