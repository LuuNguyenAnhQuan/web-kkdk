// Ghi bản nối vẽ ra DGN: chép tờ trống rồi thêm điểm mia, nét ranh, ký hiệu nhà, nhãn quy chủ.
// Byte mẫu của từng loại phần tử chép từ file do MicroStation V8i và gCadas ghi (dấu cộng và chữ từ file phun điểm,
// Text Node và đường từ bản đồ địa chính). Mẫu chỉ có định dạng, không có dữ liệu.
import { readCfb } from "./dgn.js";
import { GH_MAXID, GH_NODE, buildChild, buildLineString, buildNodeHead, deflate, graphicPages, inflate, openHeader, packHeader, packPage, pageCount, replaceSmallStream, replaceStream } from "./dgnwrite.js";

const bytes = (hex) => Uint8Array.from(hex.replace(/\s/g, "").match(/../g), (h) => parseInt(h, 16));
// Dấu cộng của điểm mia: một cell gồm hai đoạn thẳng, nửa cạnh 0,624 m.
const CROSS = bytes("000000000200803068000000600000000000000000000000000000000000000000000000000000000000000000120000000000000000000001000000000000000000000000000000000000000000000000000000c009000000000000c00900000000000000000000000000000200000001000000000000000060b8c0000000000060b8c0000000000060b840000000000060b8409a9999999999b93f000000000000000000000000000000009a9999999999b93f000000000000000000000000000000000710d256010000000400000044444354");
const CROSS_LINE = bytes("000000000300c050440000004400000001000000000000000000000000000000000000000000000000000080005200000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000");
const TEXT_HEAD = bytes("0000000011008010600000005800000001000000000000000000000000000000000000000000000000000000000600000000000000000000020000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000500555555555558f440555555555558f440da95a85d893e70400000000000407f400000000000000000000000000000000000000000000000000000");
const TEXT_LINK = bytes("0710d4800002000000000000e4040000");
const LINE_HEAD = bytes("000000000400c01058000000580000000a000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000400000000000000");
const NODE_HEAD = bytes(`000000000700c030600000005400000036000000757a06000000000000600a279b287a42000000000000000000860000000000000000000001000000d73d1b030000000062881f2c000000000000000000000000322f0000000000007221000000000000000000000000000003000000fa0200000004000000000700000000000000000085e1d7640145084185e1d7640145084100000000000000007f19987fabda8841bcb9628dcc0fc6410b10d48008020000000080000000000000000000e4040000`);
const NODE_CHILD = bytes(`000000001100c050700000006400000036000000777a06000000000000600a279b287a42000000000000000000860000000000000000000001000000d73d1b030000000071941f2c000000000000000000000000322f000000000000530900000000000000000000000000000004000007001e0085e1d7640145084185e1d7640145084121d67817dc98c7407963149396a392400000000000000000b75db7b8eed988418c502963cb0fc6410000`);
const NODE_LINK = bytes("0b10d48008020000000180000000000000000000e4040000");
const NODE_H = new DataView(NODE_CHILD.buffer).getFloat64(140, true);
const TEXT = { head: TEXT_HEAD, link: TEXT_LINK, h: 500 };
const NODE = { head: NODE_HEAD, child: { head: NODE_CHILD, link: NODE_LINK, h: NODE_H } };

const PAGE_SIZE = 1000; // V8i ghi khoảng 1000 phần tử mỗi trang
const PITCH = 1.2942; // khoảng cách dòng của Text Node, theo chiều cao chữ

// Khung nhìn lưu trong Dgn^Nm, phần tử loại 98: ma trận xoay 9 số ở byte 76, gốc trái dưới ở 148, bề rộng và cao ở 172.
const VIEW = 98, VIEW_ROTATION = 76, VIEW_ORIGIN = 148, VIEW_SIZE = 172;

// Đặt khung nhìn bản đồ vào vùng [x0, y0, x1, y1] để mở file là thấy ngay. Tờ không có khung nhìn phù hợp thì giữ nguyên.
async function aimView(raw, [x0, y0, x1, y1]) {
  const width = Math.max((x1 - x0) * 1.1, 20_000), height = Math.max((y1 - y0) * 1.1, 10_000); // UOR, tối thiểu 20 x 10 m
  let out = raw;
  for (const page of readCfb(raw).tree) {
    if (page.objType !== 2 || !/\/Dgn\^Nm\/\$\d+$/.test(page.fullPath) || page.data?.[16] !== 0x78) continue;
    const body = await inflate(page.data.subarray(16)), v = new DataView(body.buffer, body.byteOffset, body.length);
    let found = false;
    for (let q = 0, len; q + 12 <= body.length; q += len) {
      len = v.getUint32(q + 8, true) * 2 + 4;
      if (len < 12 || q + len > body.length) break;
      // Khung chưa dùng có gốc bằng 0, khung của tờ in có toạ độ nhỏ: chỉ sửa khung đang nhìn vào bản đồ.
      if (body[q + 4] !== VIEW || len < 196 || !(Math.abs(v.getFloat64(q + VIEW_ORIGIN + 8, true)) > 1e8)) continue;
      for (let i = 0; i < 9; i++) v.setFloat64(q + VIEW_ROTATION + 8 * i, i % 4 ? 0 : 1, true);
      v.setFloat64(q + VIEW_ORIGIN, (x0 + x1 - width) / 2, true); v.setFloat64(q + VIEW_ORIGIN + 8, (y0 + y1 - height) / 2, true);
      v.setFloat64(q + VIEW_SIZE, width, true); v.setFloat64(q + VIEW_SIZE + 8, height, true);
      found = true;
    }
    if (found) out = replaceStream(out, page.fullPath, packPage(page, await deflate(body), 0));
  }
  return out;
}

// shapes: [{ cross:[x,y] } | { line:[[x,y]...] } | { text, x, y, h, len } (gốc trái, đáy) | { node:[{text,len}], x, y, h } (giữa khối)], tính bằng UOR,
// kèm level, color, style. Trả về bản sao mới của tờ trống.
export async function writeShapes(blank, shapes, now = Date.now()) {
  const cfb = readCfb(blank), pages = graphicPages(cfb), head = await openHeader(cfb);
  let id = Number(head.view.getBigUint64(GH_MAXID, true)), nodeNo = head.view.getUint32(GH_NODE, true);
  const stamp = (out, s) => {
    const v = new DataView(out.buffer);
    v.setUint32(16, s.level, true); v.setUint32(20, ++id, true); v.setUint32(24, 0, true); v.setFloat64(28, now, true);
    if (s.color !== undefined) { v.setInt32(48, s.style ?? 0, true); v.setUint32(52, 0, true); v.setUint32(56, s.color, true); }
    return out;
  };

  const build = (s) => {
    if (s.cross) {
      const [x, y] = s.cross, cell = stamp(CROSS.slice(), { level: 0 }), v = new DataView(cell.buffer), arm = 624;
      const low = (view, a, b) => { view.setBigInt64(60, BigInt(Math.round(a)), true); view.setBigInt64(68, BigInt(Math.round(b)), true); };
      low(v, x - 2 * arm, y - 2 * arm);
      v.setFloat64(180, x, true); v.setFloat64(188, y, true);
      const stroke = (a, b) => {
        const out = stamp(CROSS_LINE.slice(), s), w = new DataView(out.buffer);
        low(w, Math.min(a[0], b[0]), Math.min(a[1], b[1]));
        w.setBigInt64(84, BigInt(Math.round(Math.abs(a[0] - b[0]))), true); w.setBigInt64(92, BigInt(Math.round(Math.abs(a[1] - b[1]))), true);
        [...a, ...b].forEach((n, i) => w.setFloat64(108 + 8 * i, n, true));
        return out;
      };
      return [cell, stroke([x, y - arm], [x, y + arm]), stroke([x + arm, y], [x - arm, y])];
    }
    if (s.line) return [stamp(buildLineString(LINE_HEAD, { pts: s.line, level: s.level, id: 0 }), s)];
    if (s.node) {
      const first = id + 1, n = s.node.length; // đầu nhóm đứng trước, các dòng con theo sau
      id++;
      const kids = s.node.map((l, k) => stamp(buildChild(NODE.child, {
        text: l.text || " ", level: s.level, id: 0, h: s.h, len: l.len, ox: s.x - l.len / 2, oy: s.y - s.h / 2 + ((n - 1) / 2 - k) * PITCH * s.h,
      }), s));
      const last = id;
      id = first - 1;
      const top = stamp(buildNodeHead(NODE, kids, { level: s.level, id: 0, number: nodeNo++, x: s.x, y: s.y, h: s.h }), s);
      id = last;
      return [top, ...kids];
    }
    return [stamp(buildChild(TEXT, { text: s.text, level: s.level, id: 0, h: s.h, len: s.len, ox: s.x, oy: s.y }), s)];
  };
  const groups = shapes.map(build);
  const total = groups.reduce((n, g) => n + g.length, 0);

  // V8i không nạp trang nằm sau trang cuối, nên tờ trống có bao nhiêu trang thì chia vào các trang cuối của nó.
  const used = pages.filter((p) => pageCount(p) > 0);
  const free = used.length ? [used[used.length - 1]] : pages.slice(-Math.min(pages.length, Math.max(1, Math.ceil(total / PAGE_SIZE))));
  let out = blank, at = 0, left = total;
  for (const [i, page] of free.entries()) {
    const want = Math.ceil(left / (free.length - i)), parts = [];
    while (at < groups.length && parts.length < want) parts.push(...groups[at++]);
    left -= parts.length;
    const old = page.size > 16 ? await inflate(page.data.subarray(16)) : new Uint8Array(0);
    const body = new Uint8Array(parts.reduce((n, p) => n + p.length, old.length));
    body.set(old);
    let pos = old.length;
    for (const p of parts) { body.set(p, pos); pos += p.length; }
    if (parts.length) out = replaceStream(out, page.fullPath, packPage(page, await deflate(body), parts.length));
  }
  head.view.setBigUint64(GH_MAXID, BigInt(id), true);
  head.view.setUint32(GH_NODE, nodeNo, true);
  out = replaceSmallStream(out, head.path, await packHeader(head));
  if (!shapes.length) return out;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes) for (const [x, y] of s.line ?? [s.cross ?? [s.x, s.y]]) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return aimView(out, box);
}
