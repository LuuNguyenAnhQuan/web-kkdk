// Lọc theo từng cột của bảng thuộc tính: điều kiện chữ + danh sách giá trị tích chọn.
const norm = (v) => String(v).normalize("NFC").toLowerCase();
export const OPS = {
  has: ["Chứa", (v, t) => v.includes(t)],
  eq: ["Chính xác", (v, t) => v === t],
  starts: ["Bắt đầu bằng", (v, t) => v.startsWith(t)],
  not: ["Không chứa", (v, t) => !v.includes(t)],
};
export const pass = (value, f) => (!f.set || f.set.has(value)) && (!f.text || OPS[f.op][1](norm(value), norm(f.text)));

// filters: Map(cột -> { op, text, set }). values(i): giá trị hiện có của cột. changed(): vẽ lại bảng.
export function createFilters({ table, pop, button, clear, values, changed }) {
  const filters = new Map();
  const headers = [...table.tHead.rows[0].cells];
  let open = -1;

  headers.forEach((th, i) => {
    const funnel = document.createElement("button");
    funnel.type = "button";
    funnel.className = "fn";
    funnel.textContent = "⏷";
    funnel.title = `Lọc cột ${th.textContent}`;
    funnel.setAttribute("aria-label", funnel.title);
    funnel.addEventListener("click", (e) => { e.stopPropagation(); if (open === i) close(); else show(i, funnel); });
    th.dataset.name = th.textContent;
    th.append(funnel);
  });

  const mark = () => {
    headers.forEach((th, i) => th.querySelector(".fn").classList.toggle("on", filters.has(i)));
    clear.classList.toggle("hidden", !filters.size);
  };
  function close() {
    open = -1;
    pop.classList.add("hidden");
  }
  function reset() {
    filters.clear();
    close();
    mark();
  }

  function show(i, anchor) {
    open = i;
    const all = [...new Set(values(i))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
    const f = filters.get(i) || { op: "has", text: "", set: null };
    pop.replaceChildren();
    const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
    const title = el("b", { textContent: headers[i].dataset.name });
    const op = el("select");
    for (const [code, [name]] of Object.entries(OPS)) op.append(new Option(name, code, false, code === f.op));
    const term = el("input", { type: "text", placeholder: "Nhập chữ cần lọc", value: f.text });
    const every = el("input", { type: "checkbox" });
    const everyRow = el("label", { className: "all" });
    everyRow.append(every, " Chọn tất cả");
    const list = el("div", { className: "vals" });
    const boxes = all.map((value) => {
      const box = el("input", { type: "checkbox", checked: !f.set || f.set.has(value) });
      const row = el("label");
      row.append(box, ` ${value || "(trống)"}`);
      list.append(row);
      return { box, row, value };
    });
    pop.append(title, op, term, everyRow, list);

    // Danh sách chỉ hiện giá trị khớp điều kiện; "Chọn tất cả" tác động lên các giá trị đang hiện.
    const visible = () => boxes.filter((b) => !b.row.classList.contains("hidden"));
    const sync = () => {
      for (const b of boxes) b.row.classList.toggle("hidden", !pass(b.value, { op: op.value, text: term.value.trim() }));
      const shown = visible(), n = shown.filter((b) => b.box.checked).length;
      every.checked = !!shown.length && n === shown.length;
      every.indeterminate = n > 0 && n < shown.length;
    };
    const apply = () => {
      sync();
      const chosen = boxes.filter((b) => b.box.checked).map((b) => b.value);
      const next = { op: op.value, text: term.value.trim(), set: chosen.length === all.length ? null : new Set(chosen) };
      if (next.set || next.text) filters.set(i, next); else filters.delete(i);
      mark();
      changed();
    };
    every.addEventListener("change", () => { for (const b of visible()) b.box.checked = every.checked; apply(); });
    for (const b of boxes) b.box.addEventListener("change", apply);
    op.addEventListener("change", apply);
    term.addEventListener("input", apply);
    sync();

    pop.classList.remove("hidden");
    const r = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(4, Math.min(r.left - 20, window.innerWidth - pop.offsetWidth - 4))}px`;
    pop.style.top = `${Math.max(4, r.top - pop.offsetHeight - 4)}px`;
    term.focus();
  }

  button.addEventListener("click", () => {
    const on = !table.classList.contains("filtering");
    table.classList.toggle("filtering", on);
    button.setAttribute("aria-pressed", String(on));
    if (!on) { reset(); changed(); }
  });
  clear.addEventListener("click", () => { reset(); changed(); });
  pop.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  mark();

  return { match: (cells) => [...filters].every(([i, f]) => pass(cells[i], f)), reset };
}
