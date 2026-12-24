import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

// Mã nguồn nạp file .ts không ghi đuôi, Node cần chỉ rõ.
registerHooks({
  resolve(spec, ctx, next) {
    const ts = spec.startsWith(".") && !/\.\w+$/.test(spec) ? new URL(`${spec}.ts`, ctx.parentURL) : null;
    return next(ts && existsSync(fileURLToPath(ts)) ? `${spec}.ts` : spec, ctx);
  },
});
const { closedParcels, insideParcel } = await import("../app/lib/noi-ve/faces.ts");
const { communeZip, dgnName, houseLabel, nodeErrors, parcelsOf, plainName, readReport, sourceName } = await import("../app/lib/noi-ve/model.ts");
const { findPlace, insideRings } = await import("../app/lib/noi-ve/place.ts");
const { wgs84ToVn2000 } = await import("../app/lib/kkdk/vn2000.js");
const { sheetsToDgn } = await import("../app/lib/noi-ve/dgn.ts");
const { areaLabels } = await import("../app/lib/noi-ve/paint.ts");
const { placeLabel, refitLabels } = await import("../app/lib/noi-ve/label-fit.ts");
const { createZip } = await import("../app/lib/zip.ts");
const { parseDgn, readCfb } = await import("../app/lib/kkdk/dgn.js");
const { inflate } = await import("../app/lib/kkdk/dgnwrite.js");

const E = 549000, N = 1738000, at = (x, y) => [E + x, N + y], line = (...p) => p.map(([x, y]) => at(x, y));
const areas = (list) => list.map((p) => Math.round(p.area * 100) / 100).sort((a, b) => a - b);

test("khép thửa: vòng đơn, chung cạnh, chạm chữ T, cắt chéo", () => {
  const square = line([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
  assert.deepEqual(areas(closedParcels([square])), [100]);
  assert.deepEqual(areas(closedParcels([square, line([10, 0], [20, 0], [20, 10], [10, 10])])), [100, 100]);
  assert.deepEqual(areas(closedParcels([square, line([3, 0], [3, 10])])), [30, 70]);
  assert.deepEqual(areas(closedParcels([square, line([3, -2], [3, 12])])), [30, 70]);
});

test("nét cụt và vòng hở không thành thửa", () => {
  assert.deepEqual(closedParcels([line([0, 0], [10, 0], [10, 10], [0, 10])]), []);
  assert.deepEqual(areas(closedParcels([line([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]), line([5, 5], [5, 0])])), [100]);
});

test("thửa nằm lọt trong thửa khác thì trừ ra", () => {
  const list = closedParcels([line([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]), line([4, 4], [6, 4], [6, 6], [4, 6], [4, 4])]);
  assert.deepEqual(areas(list), [4, 96]);
  const big = list.find((p) => p.area > 50);
  assert.equal(insideParcel(at(1, 1), big), true);
  assert.equal(insideParcel(at(5, 5), big), false);
});

test("diện tích thửa bao ngoài không ghi đè lên thửa lọt trong", () => {
  const list = closedParcels([line([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]), line([4, 4], [6, 4], [6, 6], [4, 6], [4, 4])]);
  areaLabels([], list).forEach((label, i) => assert.ok(insideParcel(label.at, list[i])));
});

test("nhãn quy chủ vừa từng thửa và né nhà", () => {
  const lines = ["ONT", "Nguyễn Văn A", "Thôn 1", "0900000000", ""], measure = (t) => t.length * 0.5, wide = 12 * 0.5 * 1.376;
  const only = (...p) => closedParcels([line(...p)])[0];
  const corners = ({ at: [x, y], h }) => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([i, j]) => [x + (i * wide * h) / 2, y + (j * 5 * 1.2942 * h) / 2]);
  const boxes = { nho: [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]], lon: [[0, 0], [40, 0], [40, 30], [0, 30], [0, 0]], cheo: [[0, 0], [30, 25], [27, 29], [-3, 4], [0, 0]], chuL: [[0, 0], [30, 0], [30, 8], [8, 8], [8, 30], [0, 30], [0, 0]] };
  const size = {};
  for (const [name, p] of Object.entries(boxes)) {
    const parcel = only(...p), spots = [at(0.3, 0.3), at(2, 2), at(29, 7), at(7, 29)].map((c) => placeLabel(parcel, lines, c, [], measure));
    for (const s of spots) { assert.equal(s.h, spots[0].h); for (const c of corners(s)) assert.ok(insideParcel(c, parcel), `${name} ${c}`); }
    size[name] = spots[0].h;
  }
  assert.ok(Math.abs(size.lon / size.nho - 10) < 0.2, JSON.stringify(size));
  const lon = only(...boxes.lon), free = placeLabel(lon, lines, at(20, 17), [], measure);
  assert.deepEqual(free.at.map((v) => Math.round(v * 100) / 100), at(20, 17)); // lọt thì nằm đúng con trỏ
  const house = [[2, 2], [38, 2], [38, 10], [2, 10]].map(([x, y]) => at(x, y)), other = only(...boxes.lon);
  assert.ok(Math.min(...corners(placeLabel(other, lines, at(20, 5), [house], measure)).map((c) => c[1])) > N + 10);
  const huge = placeLabel(only([0, 0], [900, 0], [900, 900], [0, 900], [0, 0]), lines, at(450, 450), [], measure);
  assert.equal(huge.h, 5);
});

test("sửa ranh thì nhãn tự vừa thửa đổi theo, nhãn cỡ tay giữ nguyên", () => {
  const s = ["ONT", "Nguyễn Văn A", "Thôn 1", "0900000000", ""], measure = (t) => t.length * 0.5;
  const ring = { k: "ranh", p: line([0, 0], [40, 0], [40, 30], [0, 30], [0, 0]) }, cut = { k: "ranh", p: line([25, 0], [25, 30]) }, house = { k: "nha", p: line([1, 1], [39, 1], [39, 9], [1, 9], [1, 1]) };
  const whole = parcelsOf([ring]), auto = { k: "node", s, ...placeLabel(whole[0], s, at(20, 15), [], measure), fit: true }, hand = { k: "node", s, at: at(12, 15), h: 1 };
  const refit = (from, to) => refitLabels(from, parcelsOf(from), to, parcelsOf(to), measure).filter((i) => i.k === "node");
  const [small] = refit([ring, auto], [ring, auto, cut]);
  assert.ok(small.h < auto.h * 0.8 && small.fit);
  assert.equal(refit([ring, auto], [ring, auto, { k: "gt", p: line([100, 0], [120, 0]) }])[0], auto); // thửa không đổi
  assert.equal(refit([ring, hand], [ring, hand, cut])[0], hand);
  assert.ok(refit([ring, auto], [ring, auto, house])[0].h < auto.h); // thêm nhà thì né
  assert.ok(Math.abs(refit([auto], [auto, ring, cut])[0].h - small.h) < 0.01); // xoá ranh rồi khép lại
  const other = { ...small, at: at(33, 15) };
  assert.deepEqual(refit([ring, cut, small, other], [ring, small, other]), [small, other]); // gộp hai thửa có nhãn thì chờ xoá bớt
});

test("ranh nhà không tạo thửa, đường và thuỷ hệ thì có", () => {
  assert.equal(parcelsOf([{ k: "nha", p: line([0, 0], [5, 0], [5, 5], [0, 0]) }]).length, 0);
  assert.equal(parcelsOf([{ k: "gt", p: line([0, 0], [9, 0]) }, { k: "th", p: line([9, 0], [9, 9]) }, { k: "ranh", p: line([9, 9], [0, 0]) }]).length, 1);
});

test("tên file, tên ZIP, ký hiệu nhà, số điện thoại", () => {
  const job = { day: "20261224", username: "nv01", serial: "S900000001", seq: 1 };
  assert.equal(dgnName(job), "20261224_nv01.dgn");
  assert.equal(sourceName({ ...job, seq: 2 }, "csv"), "S900000001_20261224_nv01_2.csv");
  assert.deepEqual(["Xã Quế Sơn Trung", "Phường B'Lao", "Đặc khu Phú Quý"].map(plainName), ["XaQueSonTrung", "PhuongBLao", "DacKhuPhuQuy"]);
  assert.equal(communeZip("Xã Avương", ["Nguyễn Văn An"]), "XaAVUONG_NguyenVanAn");
  assert.equal(communeZip("Xã Quế Sơn Trung", ["Lê Đức A", "Võ B"]), "XaQUESONTRUNG_LeDucA_VoB");
  assert.equal(communeZip("Đặc khu Phú Quý", []), "DacKhuPHUQUY");
  assert.deepEqual([houseLabel("b", 1), houseLabel("b", 3)], ["b", "b3"]);
  assert.deepEqual(nodeErrors(["ONT", "A", "", "", ""]).filter(Boolean), []);
  assert.equal(nodeErrors(["", "", "", "09123", ""]).filter(Boolean).length, 3);
  assert.equal(nodeErrors(["ONT", "A", "", "0900000000", ""]).filter(Boolean).length, 0);
});

test("đọc số seri và ngày đo trong báo cáo HTML", () => {
  const row = (...c) => `<tr>\n${c.map((x) => `<td>${x}</td>`).join("\n")}\n</tr>`;
  const html = `<tr><th >Operator</th><td></td></tr><tr><th>PointName</th><th>Receiver S/N</th><th>Start Time</th></tr>${row(1, "S900000001", "2026-12-24 08:00:00")}${row(2, "S900000001", "2026-12-24 09:00:00")}${row(3, "S900000002", "2026-12-23 09:00:00")}`;
  assert.deepEqual(readReport(html), { serial: "S900000001", day: "20261224", meridian: 0 });
  assert.deepEqual(readReport("<p>khác</p>"), { serial: "", day: "", meridian: 0 });
  const meridian = (v, scale = "0.999900") => readReport(`<tr><th>Central Meridian (dd.mmsss)</th><td>${v}</td></tr><tr><th>Scale Factor</th><td>${scale}</td></tr>${html}`).meridian;
  assert.deepEqual([meridian("107.4500000000"), meridian("108.3000000000"), meridian("105"), meridian("105.0000", "0.9996")], [107.75, 108.5, 105, 0]);
});

test("nhận tỉnh, xã theo toạ độ và kinh tuyến trục", async () => {
  const square = [[0, 0, 10, 0, 0, 10, -10, 0, 0, -10], [4, 4, 2, 0, 0, 2, -2, 0, 0, -2]];
  assert.deepEqual([[1, 1], [5, 5], [11, 1]].map(([x, y]) => insideRings(square, x, y)), [true, false, false]);
  const load = async (name) => JSON.parse(readFileSync(new URL(`../public/ranh-xa/${name}`, import.meta.url), "utf8"));
  const find = async (meridian, ...spots) => {
    const p = await findPlace(spots.map(([lat, lon]) => { const [east, north] = wgs84ToVn2000(lat, lon, meridian); return { north, east }; }), meridian, load);
    return p && [p.tinh, p.xa, p.count, p.others.length];
  };
  assert.deepEqual(await find(105, [21.0368, 105.8347]), ["Thành phố Hà Nội", "Phường Ba Đình", 1, 0]); // Lăng Bác
  assert.deepEqual(await find(105.75, [10.7725, 106.698], [10.7725, 106.6985], [21.0368, 105.8347]), ["Thành phố Hồ Chí Minh", "Phường Bến Thành", 2, 1]); // chợ Bến Thành
  assert.equal(await find(107.75, [15, 112]), null); // ngoài biển
});

test("ZIP mở lại được", async () => {
  const zip = createZip(), text = new TextEncoder().encode("xin chào ".repeat(500));
  await zip.add("a/tệp.txt", text);
  const bytes = new Uint8Array(await zip.finish().arrayBuffer()), v = new DataView(bytes.buffer);
  const packed = v.getUint32(18, true), start = 30 + v.getUint16(26, true);
  assert.ok(packed < text.length);
  const back = await new Response(new Blob([bytes.slice(start, start + packed)]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  assert.deepEqual(new Uint8Array(back), text);
});

// Tờ trống không đưa lên git (*.dgn), máy nào không có thì bỏ qua.
const blankPath = fileURLToPath(new URL("../../export/to-trong/ban-do-trong.dgn", import.meta.url));
test("DGN đọc lại đúng level, màu, nét đứt, nhãn 5 dòng", { skip: !existsSync(blankPath) }, async () => {
  const points = [{ name: "1", code: "bt", north: N, east: E, height: 5.5 }];
  const items = [
    { k: "ranh", p: line([0, 0], [10, 0], [10, 10], [0, 0]) }, { k: "gt", p: line([0, 0], [0, 9]) }, { k: "th", p: line([0, 0], [3, 9]) }, { k: "nha", p: line([1, 1], [2, 1], [2, 2]) },
    { k: "text", s: "b3", at: at(5, 2), h: 1 }, { k: "node", s: ["ONT", "Nguyễn Văn A", "Thôn 1", "", "Đo đủ"], at: at(6, 3), h: 1 },
  ];
  const blank = new Uint8Array(readFileSync(blankPath));
  const doc = await parseDgn(await sheetsToDgn(blank, [{ points, items }, { points, items }], (t) => t.length * 0.5));
  const look = (e) => { const s = e.effectiveSymbology ?? e; return [e.level, s.color, s.style].join("/"); };
  const drawn = doc.elements.filter((e) => e.pts && e.level === 10);
  assert.deepEqual(drawn.slice(0, 4).map(look), ["10/0/0", "10/6/0", "10/2/0", "10/0/3"]);
  assert.equal(drawn.length, 8);
  assert.deepEqual(drawn[0].pts[1], [(E + 10) * 1000 - 5e8, N * 1000 - 1e9]);
  assert.equal(doc.elements.filter((e) => e.pts && e.level === 1).length, 4);
  assert.deepEqual(doc.elements.filter((e) => e.text === "b3").map(look), ["10/0/0", "10/0/0"]);
  assert.equal(doc.textNodes.length, 2);
  assert.deepEqual(doc.textNodes[0].lines.map((l) => l.text.trim()), ["ONT", "Nguyễn Văn A", "Thôn 1", "", "Đo đủ"]);
  assert.equal(doc.textNodes[0].level, 10);
  const ids = doc.elements.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("DGN mở ra là nhìn vào vùng điểm đo", { skip: !existsSync(blankPath) }, async () => {
  const points = [[0, 0], [100, 40]].map(([x, y], i) => ({ name: String(i), code: "", north: N + y, east: E + x, height: 1 }));
  const raw = await sheetsToDgn(new Uint8Array(readFileSync(blankPath)), [{ points, items: [] }], (t) => t.length * 0.5), views = [];
  for (const page of readCfb(raw).tree.filter((n) => n.fullPath.includes("/Dgn^Nm/$") && n.data?.[16] === 0x78)) {
    const body = await inflate(page.data.subarray(16)), v = new DataView(body.buffer, body.byteOffset, body.length);
    for (let q = 0; q + 12 <= body.length; q += v.getUint32(q + 8, true) * 2 + 4) if (body[q + 4] === 98) views.push([148, 156, 172, 180].map((i) => v.getFloat64(q + i, true)));
  }
  const [x, y, width, height] = views.find((a) => a[1] > 1e8);
  const [west, south] = [E * 1000 - 5e8, N * 1000 - 1e9];
  assert.ok(x < west && x + width > west + 100_000 && y < south && y + height > south + 40_000);
  assert.ok(width < 150_000);
});
