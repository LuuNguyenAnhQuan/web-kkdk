"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { REG_LABEL, STATUS_LABEL, type Parcel, type RegType } from "../data/sample";
import type { ParcelEdit } from "../lib/work-data";
import { notify } from "./toast";

type EditField = "owner" | "ownerId" | "phone" | "landUse" | "address";

const MAX_LENGTH: Record<EditField, number> = { owner: 500, ownerId: 20, phone: 20, landUse: 60, address: 500 };

// Tiêu đề cột, đúng thứ tự bảng thuộc tính của web-kkdk, thêm cột Duyệt.
const HEADERS = ["Tờ", "Thửa", "Chủ sử dụng", "Số định danh", "Số điện thoại", "Loại đất", "Diện tích (m²)", "Địa chỉ", "Cấp mới", "Cấp đổi", "Người kê khai", "Nguồn", "Duyệt"];

type Props = {
  sheet: string;
  parcels: Parcel[];
  selectedNo: number | null;
  onSelect: (no: number) => void;
  canEditRole: boolean;
  canDelete: boolean;
  editing: boolean;
  onToggleEdit: () => void;
  edits: Map<number, ParcelEdit>;
  onEdit: (no: number, change: ParcelEdit) => void;
  onSave: () => void;
  onDelete: () => void;
  folded: boolean;
  onFold: () => void;
};

// Giá trị chữ của từng cột, đúng thứ tự tiêu đề (dùng cho bộ lọc).
function cellsOf(p: Parcel, sheet: string, edit: ParcelEdit | undefined): string[] {
  const v = { ...p, ...edit };
  return [sheet, String(p.no), v.owner, v.ownerId, v.phone, v.landUse, p.area.toFixed(1), v.address,
    v.regType === "moi" ? "✓" : "", v.regType === "doi" ? "✓" : "", p.declaredBy, p.source === "sua" ? "Đã sửa" : "Nhãn", STATUS_LABEL[p.status]];
}

type RowProps = {
  sheet: string;
  parcel: Parcel;
  edit: ParcelEdit | undefined;
  selected: boolean;
  editing: boolean;
  canEditRole: boolean;
  onSelect: (no: number) => void;
  onEdit: (no: number, change: ParcelEdit) => void;
};

// Một dòng của bảng. memo: gõ vào một ô chỉ vẽ lại dòng đó, không vẽ lại cả tờ.
const GridRow = memo(function GridRow({ sheet, parcel: p, edit, selected, editing, canEditRole, onSelect, onEdit }: RowProps) {
  const v = { ...p, ...edit };
  const editable = canEditRole && p.status !== "duyet";
  const cellInput = (field: EditField, short = false) => (
    <td>
      {editable ? (
        <input
          type="text"
          className={`${short ? "short" : ""}${edit && field in edit ? " changed" : ""}`}
          value={v[field]}
          maxLength={MAX_LENGTH[field]}
          readOnly={!editing}
          list={field === "landUse" ? "land-use-list" : undefined}
          aria-label={`${field} thửa ${p.no}`}
          onChange={(e) => onEdit(p.no, { [field]: e.target.value })}
        />
      ) : v[field]}
    </td>
  );
  const tick = (type: Exclude<RegType, "">) => (
    <td className={`tick${edit && "regType" in edit ? " changed" : ""}`}>
      <input
        type="checkbox"
        checked={v.regType === type}
        disabled={!editing || !editable}
        aria-label={`${REG_LABEL[type]} thửa ${p.no}`}
        onChange={(e) => onEdit(p.no, { regType: e.target.checked ? type : "" })}
      />
    </td>
  );
  return (
    <tr data-no={p.no} className={selected ? "sel" : ""} onClick={() => onSelect(p.no)}>
      <td>{sheet}</td>
      <td>{p.no}</td>
      {cellInput("owner")}
      {cellInput("ownerId", true)}
      {cellInput("phone", true)}
      {cellInput("landUse", true)}
      <td>{p.area.toFixed(1)}</td>
      {cellInput("address")}
      {tick("moi")}
      {tick("doi")}
      <td>{p.declaredBy}</td>
      <td>{p.source === "sua" ? "Đã sửa" : "Nhãn"}</td>
      <td><span className={`chip s-${p.status}`}>{STATUS_LABEL[p.status]}</span></td>
    </tr>
  );
});

export function AttrGrid(props: Props) {
  const { sheet, parcels, selectedNo, canEditRole, editing, edits } = props;
  const [query, setQuery] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [columnFilters, setColumnFilters] = useState<string[]>(() => HEADERS.map(() => ""));

  const wrap = useRef<HTMLDivElement>(null);

  // Hàm giữ nguyên giữa các lần vẽ để GridRow không phải vẽ lại, bên trong luôn gọi bản mới nhất.
  const latest = useRef(props);
  latest.current = props;
  const onSelect = useCallback((no: number) => latest.current.onSelect(no), []);
  const onEdit = useCallback((no: number, change: ParcelEdit) => latest.current.onEdit(no, change), []);

  // found: thửa khớp ô tìm và bộ lọc. rows: thêm các thửa đang sửa dở, luôn hiện.
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return parcels.filter((p) => {
      const cells = cellsOf(p, sheet, undefined);
      // Số thửa, chủ, số định danh, số điện thoại, loại đất, địa chỉ
      if (q && ![1, 2, 3, 4, 5, 7].some((i) => cells[i].toLowerCase().includes(q))) return false;
      return !filtering || columnFilters.every((f, i) => !f || cells[i].toLowerCase().includes(f.toLowerCase()));
    });
  }, [parcels, sheet, query, filtering, columnFilters]);
  const rows = useMemo(() => {
    const match = new Set(found);
    return parcels.filter((p) => match.has(p) || edits.has(p.no));
  }, [parcels, found, edits]);

  // Chọn thửa ở nơi khác (bản đồ, bảng duyệt) thì cuộn tới dòng của thửa đó.
  useEffect(() => {
    const box = wrap.current, row = box?.querySelector<HTMLElement>(`tr[data-no="${selectedNo}"]`);
    if (!box || !row) return;
    const head = box.querySelector("thead")!.offsetHeight;
    const above = row.offsetTop - head < box.scrollTop, below = row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight;
    if (above || below) box.scrollTop = row.offsetTop - head - (box.clientHeight - head) / 2 + row.offsetHeight / 2;
  }, [selectedNo, props.folded]);

  // Enter trong ô tìm: tới thửa đúng số vừa gõ, không có thì thửa đầu tiên tìm thấy.
  function goToFirst() {
    const p = found.find((x) => String(x.no) === query.trim()) ?? found[0];
    if (p) props.onSelect(p.no); else notify("Không có thửa phù hợp.");
  }

  // Enter trong ô dữ liệu: xuống cùng cột ở dòng sửa được kế tiếp. Shift+Enter: lên trên.
  function moveRow(e: React.KeyboardEvent<HTMLElement>) {
    const input = e.target as HTMLInputElement;
    if (e.key !== "Enter" || e.nativeEvent.isComposing || input.type !== "text") return;
    e.preventDefault();
    const cell = input.closest("td")!, step = e.shiftKey ? "previousElementSibling" : "nextElementSibling";
    let row = cell.parentElement![step] as HTMLTableRowElement | null;
    while (row && !row.cells[cell.cellIndex]?.querySelector("input")) row = row[step] as HTMLTableRowElement | null;
    if (!row) return;
    const next = row.cells[cell.cellIndex].querySelector("input")!;
    next.focus({ preventScroll: true });
    next.select();
    props.onSelect(Number(row.dataset.no));
  }

  const hasColumnFilter = columnFilters.some(Boolean);

  return (
    <section className={`attr${props.folded ? " folded" : ""}`}>
      <div className="attrbar">
        <button type="button" className="fold" onClick={props.onFold} aria-expanded={!props.folded} aria-label={props.folded ? "Kéo ra bảng thuộc tính" : "Thu gọn bảng thuộc tính"}>
          {props.folded ? "▲" : "▼"}
        </button>
        <strong>Dữ liệu thuộc tính</strong>
        <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) goToFirst(); }} placeholder="Tìm số thửa, chủ, số định danh, điện thoại" title="Enter để tới thửa" size={36} aria-label="Lọc thửa" />
        <button type="button" aria-pressed={filtering} onClick={() => setFiltering(!filtering)} title="Lọc theo từng cột">⏷ Lọc</button>
        {hasColumnFilter && <button type="button" onClick={() => setColumnFilters(HEADERS.map(() => ""))}>Bỏ lọc</button>}
        {props.canDelete && <button type="button" aria-disabled={selectedNo === null} onClick={() => selectedNo === null ? notify("Chọn một thửa trong bảng trước khi xoá.") : props.onDelete()} title="Xoá thửa đang chọn">Xoá thửa</button>}
        <span className="muted">{rows.length} thửa</span>
        <span className="grow" />
        <button type="button" aria-pressed={editing} disabled={!canEditRole} onClick={props.onToggleEdit}>{editing ? "Khoá dữ liệu" : "Mở khoá"}</button>
        <button type="button" aria-disabled={!edits.size} onClick={() => edits.size ? props.onSave() : notify(editing ? "Chưa sửa thửa nào để lưu." : "Bấm Mở khoá và sửa dữ liệu trước khi lưu.")}>{edits.size ? `Lưu (${edits.size})` : "Lưu"}</button>
      </div>

      <div className="attrbody">
        <div className="gridwrap" ref={wrap}>
          <table className={`grid${editing ? " unlocked" : ""}`}>
            <thead>
              <tr>{HEADERS.map((h) => <th key={h}>{h}</th>)}</tr>
              {filtering && (
                <tr className="filter-row">
                  {HEADERS.map((h, i) => (
                    <th key={h}>
                      <input
                        value={columnFilters[i]}
                        onChange={(e) => setColumnFilters((old) => old.map((f, j) => (j === i ? e.target.value : f)))}
                        aria-label={`Lọc cột ${h}`}
                      />
                    </th>
                  ))}
                </tr>
              )}
            </thead>
            <tbody onKeyDown={moveRow}>
              {rows.map((p) => (
                <GridRow key={p.no} sheet={sheet} parcel={p} edit={edits.get(p.no)} selected={p.no === selectedNo} editing={editing} canEditRole={canEditRole} onSelect={onSelect} onEdit={onEdit} />
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="muted empty">Không có thửa phù hợp.</p>}
        </div>
      </div>
    </section>
  );
}
