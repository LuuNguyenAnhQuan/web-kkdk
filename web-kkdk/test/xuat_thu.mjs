// Kiểm thử ghi DGN: chỉ in số liệu, không in tên chủ. File gốc chỉ đọc.
import fs from "node:fs";
import initSqlJs from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/sqljs/node_modules/sql.js/dist/sql-wasm.js";
const P = "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/";
const { unmaskGtp, readThuaRecords } = await import(P + "gtp.js");
const { parseDgn, readCfb } = await import(P + "dgn.js");
const { buildParcels } = await import(P + "thua.js");
const { ghepGtp } = await import(P + "ghep.js");
const { interiorPoint } = await import(P + "nhan.js");
const { exportDgnWithLabels, replaceStream } = await import(P + "dgnwrite.js");
const src = "C:/Users/Admin/Desktop/test/DC99.dgn";
const raw = new Uint8Array(fs.readFileSync(src));
const OUT = "D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/out/";
let fail = 0;
const ok = (c, n) => { console.log(c ? "PASS" : "FAIL", n); if (!c) fail++; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function compareStreams(a, b, skip) {
  const ca = readCfb(a), cb = readCfb(b);
  let diff = 0, n = 0;
  for (const [path, na] of ca.byPath) {
    if (na.objType !== 2 || skip?.includes(path)) continue;
    const nb = cb.byPath.get(path); n++;
    if (!nb || !same(na.data ?? new Uint8Array(0), nb.data ?? new Uint8Array(0))) diff++;
  }
  return { n, diff, extra: [...cb.byPath.keys()].filter((k) => !ca.byPath.has(k)).length };
}

// 1. Vá luồng bằng chính nội dung của nó (thử riêng phần FAT)
const p163 = "Root Entry/Dgn-Md/#000000/Dgn^G/$163";
const n163 = readCfb(raw).byPath.get(p163);
const rt = replaceStream(raw, p163, n163.data);
fs.writeFileSync(OUT + "DC99_thu_noi_lai_163.dgn", rt);
const c1 = compareStreams(raw, rt, null);
ok(c1.diff === 0 && c1.extra === 0, `nối lại $163: ${c1.n} luồng giống hệt, ${c1.diff} khác, ${c1.extra} thừa; file ${raw.length} -> ${rt.length} B`);
const d1 = await parseDgn(rt);
const d0 = await parseDgn(raw);
ok(d1.elements.length === d0.elements.length, `số phần tử sau nối lại: ${d1.elements.length}`);

// 2. Nhãn từ GTP
const SQL = await initSqlJs();
const db = unmaskGtp(new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.gtp")), SQL);
const gtp = readThuaRecords(db); db.close();
const res = buildParcels(d0); ghepGtp(d0, res, gtp);
const all = [];
for (const p of res.parcels) {
  if (!p.gtp || !p.gtp.owners.length) continue;
  const [x, y] = interiorPoint(p.pts);
  all.push({ x, y, text: ["Tờ 99", p.parcelNo ? `Thửa ${p.parcelNo}` : "", p.gtp.owners.join(" - ")].filter(Boolean).join("\n"), maxWidth: p.bbox[2] - p.bbox[0], maxHeight: p.bbox[3] - p.bbox[1] });
}
console.log("thửa có chủ:", all.length);
const level = d0.levels.find((l) => l.level === 60);
ok(level && level.count === 0, `level nhãn chủ: ${level?.name} (mã ${level?.level}), số phần tử hiện có ${level?.count}`);

for (const [name, n] of [["150", 150], ["", all.length]]) {
  const sub = all.slice(0, n);
  const r = await exportDgnWithLabels(raw, sub, { level: level.level, uorPerMaster: d0.uorPerMaster });
  const file = OUT + `DC99_nhan_3dong${name ? "_" + name : ""}.dgn`;
  fs.writeFileSync(file, r.bytes);
  const doc = await parseDgn(r.bytes);
  const cmp = compareStreams(raw, r.bytes, ["Root Entry/Dgn-Md/#000000/Dgn^G/$163", "Root Entry/Dgn~H"]);
  const lab = doc.elements.filter((e) => e.level === level.level);
  const lines = sub.flatMap((l) => l.text.split("\n").map((t) => ({ t: t.trim(), x: l.x, y: l.y })));
  ok(doc.elements.length === d0.elements.length + lines.length, `${sub.length} nhãn, ${lines.length} dòng: tổng phần tử ${doc.elements.length}`);
  ok(lab.length === lines.length && lab.every((e, i) => e.text === lines[i].t), `chữ đọc lại đúng nội dung (${lab.length})`);
  ok(lab.every((e, i) => Math.abs(e.origin[1] - lines[i].y) < 4000), "vị trí dòng quanh tâm thửa (trong 4 m)");
  ok(cmp.diff === 0 && cmp.extra === 0, `các luồng khác giữ nguyên: ${cmp.n} luồng, ${cmp.diff} khác`);
  const lv = doc.levels.find((l) => l.level === level.level);
  ok(lv.count === lines.length, `bảng level: ${lv.name} có ${lv.count} phần tử`);
  console.log("  file", file, r.bytes.length, "B; id đầu", r.firstId, "chiều cao nhãn đầu (m)", r.heightM.toFixed(2));
}
console.log(fail ? `${fail} lỗi` : "Tất cả đạt");
process.exit(fail ? 1 : 0);
