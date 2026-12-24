"use client";

import { Fragment, useMemo, useState } from "react";

export type Column<T> = {
  label: string;
  value: (row: T) => string | number; // dùng để sắp xếp
  text?: (row: T) => string; // chữ hiện ra và dùng để tìm, mặc định lấy từ value
  cell?: (row: T) => React.ReactNode; // ô có nút, nhãn màu
  align?: "right" | "center";
  width?: number;
  fixed?: boolean; // cột nút bấm: không sắp xếp
};

type Props<T> = {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  dim?: (row: T) => boolean; // dòng hiện mờ, ví dụ tài khoản đã khoá
  detail?: (row: T) => React.ReactNode; // dòng mở thêm bên dưới
  search?: string; // chữ gợi ý ô tìm, không truyền thì không có ô tìm
  tools?: React.ReactNode; // bộ lọc và nút riêng của từng bảng
  empty?: string;
};

const PAGE = 200; // nhật ký có thể dài, hiện dần

const textOf = <T,>(c: Column<T>, row: T) => (c.text ? c.text(row) : String(c.value(row)));

// Bảng kiểu Excel: số thứ tự, kẻ ô, bấm tiêu đề để sắp xếp, có ô tìm.
export function SheetTable<T>({ label, columns, rows, rowKey, dim, detail, search, tools, empty = "Chưa có dữ liệu." }: Props<T>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ by: number; down: boolean } | null>(null);
  const [limit, setLimit] = useState(PAGE);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    const found = words ? rows.filter((r) => columns.some((c) => textOf(c, r).toLowerCase().includes(words))) : rows;
    if (!sort) return found;
    const { value } = columns[sort.by];
    return [...found].sort((a, b) => {
      const x = value(a), y = value(b);
      const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "vi", { numeric: true });
      return sort.down ? -order : order;
    });
  }, [rows, columns, query, sort]);

  // Bấm lần một tăng dần, lần hai giảm dần, lần ba về thứ tự ban đầu.
  const nextSort = (by: number) => setSort(sort?.by !== by ? { by, down: false } : sort.down ? null : { by, down: true });

  return (
    <section className="sheet-box" aria-label={label}>
      {(search || tools) && (
        <div className="sheet-tools">
          {search && <input type="search" value={query} placeholder={search} aria-label={search} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />}
          {tools}
          <span className="sheet-count">{shown.length === rows.length ? `${rows.length} dòng` : `${shown.length} / ${rows.length} dòng`}</span>
        </div>
      )}
      <div className="sheet-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th className="no">STT</th>
              {columns.map((c, i) => (
                <th key={c.label} style={{ width: c.width }} className={c.align} aria-sort={sort?.by === i ? (sort.down ? "descending" : "ascending") : undefined}>
                  {c.fixed ? c.label : (
                    <button type="button" onClick={() => nextSort(i)} title="Bấm để sắp xếp">
                      {c.label}<i aria-hidden="true">{sort?.by === i ? (sort.down ? "▼" : "▲") : "↕"}</i>
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r, i) => {
              const more = detail?.(r);
              return (
                <Fragment key={rowKey(r)}>
                  <tr className={`${dim?.(r) ? "dim" : ""}${more ? " open" : ""}`}>
                    <td className="no">{i + 1}</td>
                    {columns.map((c) => <td key={c.label} className={c.align} title={c.cell ? undefined : textOf(c, r)}>{c.cell ? c.cell(r) : textOf(c, r)}</td>)}
                  </tr>
                  {more && <tr className="more"><td className="no" /><td colSpan={columns.length}>{more}</td></tr>}
                </Fragment>
              );
            })}
            {!shown.length && <tr><td className="none" colSpan={columns.length + 1}>{rows.length ? "Không có dòng nào khớp." : empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {shown.length > limit && <button type="button" className="sheet-more" onClick={() => setLimit(limit + PAGE)}>Hiện thêm {Math.min(PAGE, shown.length - limit)} dòng</button>}
    </section>
  );
}
