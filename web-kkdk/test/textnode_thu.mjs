// Xuất nhãn quy chủ dạng Text Node bằng dữ liệu người GIẢ, đọc lại và so. File gốc chỉ đọc.
import fs from "node:fs";
const P = "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/";
const { parseDgn, readCfb } = await import(P + "dgn.js");
const { buildParcels } = await import(P + "thua.js");
const { labelLevels, readOwnerLabels, attachGeometry } = await import(P + "nhanquychu.js");
const { interiorPoint } = await import(P + "nhan.js");
const { exportDgnWithNodes, _noiBo } = await import(P + "dgnwrite.js");
const OUT = "D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/out/";
let fail = 0;
const ok = (c, n) => { console.log(c ? "PASS" : "FAIL", n); if (!c) fail++; };

for (const [name, limit] of [["DC90", 50], ["DC90", 0], ["DC99", 0], ["DC106", 200]]) {
  const raw = new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${name}.dgn`));
  const doc = await parseDgn(raw);
  const faces = buildParcels(doc).parcels;
  const { rows } = readOwnerLabels(doc, labelLevels(doc)[0].level, faces);
  attachGeometry(doc, rows, faces);
  const level = doc.levels.filter((l) => l.level >= 1 && l.level <= 63 && !l.count).pop().level;
  const nodes = rows.filter((r) => r.parcel).slice(0, limit || undefined).map((r, i) => {
    const [x, y] = interiorPoint(r.parcel.pts);
    const b = r.parcel.bbox;
    return { x, y, maxWidth: b[2] - b[0], maxHeight: b[3] - b[1],
      lines: [r.to, r.thua, `Chủ thử ${i + 1}`, "Địa chỉ thử", i % 2 ? "0900000000" : "", "Người kê khai thử"] };
  });
  const result = await exportDgnWithNodes(raw, nodes, { level, uorPerMaster: doc.uorPerMaster });
  const label = `${name}_textnode_${nodes.length}`;
  fs.writeFileSync(`${OUT}${label}.dgn`, result.bytes);
  const after = await parseDgn(result.bytes);
  const made = after.textNodes.filter((n) => n.level === level);
  ok(made.length === nodes.length, `${label}: ${made.length} Text Node ở level ${level}`);
  ok(made.every((n, i) => n.lines.length === 6 && n.lines.every((t, k) => t.text === (String(nodes[i].lines[k]) || "-"))), `${label}: đủ 6 dòng đúng nội dung`);
  ok(after.textNodes.length === doc.textNodes.length + nodes.length && after.elements.length === doc.elements.length + nodes.length * 6, `${label}: phần tử cũ còn đủ`);
  ok(made.every((n, i) => n.lines.every((t) => Math.abs(t.origin[0] + t.len / 2 - nodes[i].x) < 5)), `${label}: canh giữa đúng tâm`);
  ok(new Set(after.textNodes.flatMap((n) => [n.id, ...n.lines.map((t) => t.id)])).size >= nodes.length * 7 &&
    (await _noiBo.scanPages(readCfb(result.bytes).tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath)))).maxId === result.firstId + nodes.length * 7 - 1, `${label}: ID liên tiếp, không trùng`);
  // Đầu node phải là phần tử đứng riêng (không mang cờ thành phần 0x4000), dòng con thì có.
  const template = await _noiBo.scanPages(readCfb(raw).tree.filter((n) => /Dgn\^G\/\$\d+$/.test(n.fullPath)));
  const flag = (bytes) => bytes[6] | (bytes[7] << 8);
  ok(!(flag(template.node.head) & 0x4000) && !!(flag(template.node.child.head) & 0x4000), `${label}: mẫu node đứng riêng (cờ đầu ${flag(template.node.head).toString(16)}, con ${flag(template.node.child.head).toString(16)})`);
  console.log("  tràn ranh", result.overflow, "/", nodes.length, "-", result.bytes.length, "B, trang", result.page);
}
console.log(fail ? `${fail} lỗi` : "Tất cả đạt");
process.exit(fail ? 1 : 0);
