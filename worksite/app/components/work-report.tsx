"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ROLE_LABEL, type Account, type SheetInfo } from "../data/sample";
import { api, errorText, sheetKey } from "../lib/api";
import { toWorkbook } from "../lib/convert";
import { fileDay } from "../lib/file-day";
import { downloadFile } from "../lib/report";
import type { ChangeRow, DrawingRow, LogRow } from "../lib/work-data";
import { WORK_KINDS, filterWork, peopleColumns, peopleRows, workBook, workColumns, workRows, type WorkColumn, type WorkKind, type WorkRow } from "../lib/work-report";
import { SheetTable, type Column } from "./sheet-table";

const EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const formatTime = (ms: number) => new Date(ms).toLocaleString("vi-VN");
const formatDay = (day: string) => day.split("-").reverse().join("/");

async function loadSheet(sheet: string, tenXa: string): Promise<WorkRow[]> {
  const k = encodeURIComponent(sheet);
  const [c, l, d] = await Promise.all([
    api<{ changes: ChangeRow[] }>("GET", `/api/changes?all=1&sheet=${k}`),
    api<{ log: LogRow[] }>("GET", `/api/sheets/${k}/log`),
    api<{ drawings: DrawingRow[] }>("GET", `/api/drawings?sheet=${k}`),
  ]);
  return workRows({ sheet, tenXa, changes: c.changes, log: l.log, drawings: d.drawings });
}

// Cột của báo cáo đổi sang cột của bảng trên web.
const toColumn = <T,>(c: WorkColumn<T>): Column<T> => ({
  label: c.label, value: c.value,
  text: c.time ? (r) => { const v = c.value(r); return typeof v === "number" ? formatTime(v) : ""; } : undefined,
  cell: c.strong ? (r) => <strong>{c.value(r)}</strong> : c.status ? (r) => <span className={`chip ${(r as unknown as WorkRow).status}`}>{c.value(r)}</span> : undefined,
});

type Props = { me: Account; accounts: Account[]; sheets: SheetInfo[]; current: string | null; onMessage: (text: string, bad?: boolean) => void };

// Báo cáo công việc của Đội trưởng và Admin: tổng hợp theo người và từng loại việc, lọc rồi xuất Excel.
export function WorkReport({ me, accounts, sheets, current, onMessage }: Props) {
  const [tab, setTab] = useState<WorkKind | "people">("people");
  const [scope, setScope] = useState(current ?? ""); // "" là mọi tờ
  const [filter, setFilter] = useState({ user: "", from: "", until: "" });
  const [rows, setRows] = useState<WorkRow[] | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0); // tăng lên để tải lại
  const places = sheets.map((s) => ({ key: sheetKey(s.maXa, s.to), name: `Tờ ${s.to}, ${s.tenXa || s.maXa}`, tenXa: s.tenXa }));
  const wanted = JSON.stringify(places.filter((p) => !scope || p.key === scope).map((p) => [p.key, p.tenXa]));

  useEffect(() => {
    let live = true;
    setRows(null); setError("");
    (async () => {
      const all: WorkRow[] = [];
      for (const [key, tenXa] of JSON.parse(wanted) as [string, string][]) all.push(...await loadSheet(key, tenXa));
      if (live) setRows(all);
    })().catch((e) => { if (live) { setRows([]); setError(`Không tải được báo cáo: ${errorText(e)}`); } });
    return () => { live = false; };
  }, [wanted, round]);

  const nameOf = useCallback((u: string) => accounts.find((a) => a.username === u)?.name ?? u, [accounts]);
  const shown = useMemo(() => filterWork(rows ?? [], filter), [rows, filter]);
  const kindRows = useMemo(() => shown.filter((r) => r.kind === tab), [shown, tab]);
  const people = useMemo(() => peopleRows(shown), [shown]);
  const peopleCols = useMemo(() => peopleColumns(nameOf).map(toColumn), [nameOf]);
  const kindCols = useMemo(() => (tab === "people" ? [] : workColumns(tab, nameOf).map(toColumn)), [tab, nameOf]);
  const users = [...new Set((rows ?? []).map((r) => r.by))].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "vi"));

  function exportExcel() {
    const place = places.find((p) => p.key === scope);
    const range = filter.from || filter.until ? `${filter.from ? `từ ${formatDay(filter.from)}` : ""} ${filter.until ? `đến ${formatDay(filter.until)}` : ""}`.trim() : "toàn bộ";
    const notes = [
      `Phạm vi: ${place?.name ?? "Tất cả các tờ"}. Thời gian: ${range}. Người làm: ${filter.user ? nameOf(filter.user) : "tất cả"}.`,
      `Người lập: ${me.name} (${ROLE_LABEL[me.role]}). Ngày lập: ${formatTime(Date.now())}.`,
    ];
    downloadFile(`bao_cao_cong_viec_${place ? `to${place.key.slice(place.key.lastIndexOf("-") + 1)}` : "tat_ca"}_${fileDay()}.xlsx`, toWorkbook(workBook(shown, nameOf, notes)), EXCEL);
    onMessage(`Đã xuất báo cáo công việc (Excel), ${shown.length} việc.`);
  }

  const tools = (
    <>
      <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Chọn tờ bản đồ">
        <option value="">Tất cả các tờ ({places.length})</option>
        {places.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
      </select>
      <select value={filter.user} onChange={(e) => setFilter({ ...filter, user: e.target.value })} aria-label="Lọc theo người làm">
        <option value="">Mọi người</option>
        {users.map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}
      </select>
      <span className="sheet-days">
        Từ <input type="date" value={filter.from} max={filter.until || undefined} onChange={(e) => setFilter({ ...filter, from: e.target.value })} aria-label="Từ ngày" />
        đến <input type="date" value={filter.until} min={filter.from || undefined} onChange={(e) => setFilter({ ...filter, until: e.target.value })} aria-label="Đến ngày" />
      </span>
      <button type="button" onClick={() => setRound(round + 1)} disabled={!rows}>Tải lại</button>
      <button type="button" className="primary" onClick={exportExcel} disabled={!shown.length}>Xuất Excel</button>
    </>
  );
  const empty = !rows ? "Đang tải..." : error || "Không có việc nào trong phạm vi này.";

  return (
    <>
      <div className="sheet-switch" role="tablist" aria-label="Loại việc">
        <button type="button" role="tab" aria-selected={tab === "people"} onClick={() => setTab("people")}>Tổng hợp</button>
        {(Object.keys(WORK_KINDS) as WorkKind[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{WORK_KINDS[k]} ({shown.filter((r) => r.kind === k).length})</button>
        ))}
      </div>
      {tab === "people"
        ? <SheetTable key="people" label="Tổng hợp theo người" columns={peopleCols} rows={people} rowKey={(r) => r.user} tools={tools} empty={empty} />
        : <SheetTable key={tab} label={WORK_KINDS[tab]} columns={kindCols} rows={kindRows} rowKey={(r) => r.key} search="Tìm trong bảng" tools={tools} empty={empty} />}
    </>
  );
}
