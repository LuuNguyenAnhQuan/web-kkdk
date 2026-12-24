// Đọc file điểm mia đi đo về: CSV, TXT của máy đo và gCadas, hoặc Excel (.xlsx). Không dính tới giao diện.
export type SurveyPoint = { name: string; code: string; north: number; east: number; height: number | null };
export type SurveyFile = { name: string; points: SurveyPoint[]; skipped: number };

// Khoảng toạ độ VN-2000 trong nước ta. Hai khoảng không giao nhau nên cột X, Y đặt trước sau đều nhận đúng.
const isNorth = (v: number) => v > 900_000 && v < 2_700_000;
const isEast = (v: number) => v > 200_000 && v < 900_000;
const num = (s: string | undefined) => (s && /^[-+]?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(",", ".")) : NaN);

// Mỗi dòng: tên điểm, X, Y, độ cao, mã. Excel không có cột tên thì lấy số thứ tự.
export function pointsFromRows(rows: string[][]): { points: SurveyPoint[]; skipped: number } {
  const points: SurveyPoint[] = [];
  let skipped = 0;
  for (const raw of rows) {
    const cells = raw.map((c) => (c ?? "").trim()), n = cells.map(num);
    const at = n.findIndex((v, i) => (isNorth(v) && isEast(n[i + 1])) || (isEast(v) && isNorth(n[i + 1])));
    if (at < 0) {
      // Toạ độ hỏng: dòng số như 0,0,0, hoặc dòng đủ cột nằm sau điểm đầu tiên (trước đó là tiêu đề).
      const numbers = n.filter((v) => !Number.isNaN(v)).length, filled = cells.filter(Boolean).length;
      if (numbers >= 3 || (points.length && filled >= 3)) skipped++;
      continue;
    }
    const [north, east] = isNorth(n[at]) ? [n[at], n[at + 1]] : [n[at + 1], n[at]];
    const height = Math.abs(n[at + 2]) < 9000 ? n[at + 2] : null;
    const rest = cells.slice(height === null ? at + 2 : at + 3).filter(Boolean);
    const text = rest.filter((c) => !/^[\d.,:+-]+$/.test(c)); // bỏ kinh vĩ độ, độ cao thứ hai
    points.push({
      name: cells.slice(0, at).filter(Boolean).join(" ") || String(points.length + 1),
      code: text.length ? text.join(" ") : rest.length === 1 ? rest[0] : "",
      north, east, height,
    });
  }
  return { points, skipped };
}

// Đọc nhiều file một lần. File hỏng thì ghi lý do, file khác vẫn đọc.
export async function readSurveys(list: File[]) {
  const files: SurveyFile[] = [], failed: string[] = [];
  for (const file of list) {
    try { files.push(await readSurvey(file.name, new Uint8Array(await file.arrayBuffer()))); }
    catch (e) { failed.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return { files, failed };
}

// ---- Nhóm điểm để lọc: theo phần chữ của số hiệu (nha13 thuộc nhóm nha) và theo mã ----
export type SurveyGroup = { key: string; label: string; count: number };
const nameKey = (p: SurveyPoint) => `ten:${p.name.replace(/[^\p{L}]/gu, "").toLowerCase()}`;
const codeKey = (p: SurveyPoint) => `ma:${p.code.toLowerCase()}`;

export function surveyGroups(points: SurveyPoint[]): SurveyGroup[] {
  const list = (key: (p: SurveyPoint) => string, title: string, empty: string) => {
    const count = new Map<string, number>();
    for (const p of points) count.set(key(p), (count.get(key(p)) ?? 0) + 1);
    if (count.size < 2) return []; // cả file cùng một nhóm thì không có gì để lọc
    return [...count].sort((a, b) => b[1] - a[1]).map(([k, n]) => { const value = k.slice(k.indexOf(":") + 1); return { key: k, label: value ? `${title} ${value}` : empty, count: n }; });
  };
  return [...list(nameKey, "Tên", "Tên chỉ có số"), ...list(codeKey, "Mã", "Không ghi mã")];
}
export const inGroups = (p: SurveyPoint, off: Set<string>) => !off.has(nameKey(p)) && !off.has(codeKey(p));

// Điểm cần xem lại sau khi nạp: trùng số hiệu, độ cao bằng 0, nằm cách xa cả khu.
export function surveyIssues(points: SurveyPoint[]): string[] {
  const few = (names: string[]) => names.slice(0, 8).join(", ") + (names.length > 8 ? "..." : "");
  const count = new Map<string, number>();
  for (const p of points) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  const twice = [...count].filter(([, n]) => n > 1).map(([name]) => name);
  const flat = points.filter((p) => p.height === 0).map((p) => p.name);
  const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  const north = middle(points.map((p) => p.north)), east = middle(points.map((p) => p.east));
  const away = (p: SurveyPoint) => Math.hypot(p.north - north, p.east - east), usual = middle(points.map(away));
  const far = points.filter((p) => away(p) > Math.max(1000, usual * 10)).map((p) => p.name);
  return [
    twice.length ? `${twice.length} số hiệu bị trùng: ${few(twice)}.` : "",
    flat.length ? `${flat.length} điểm có độ cao bằng 0: ${few(flat)}.` : "",
    far.length ? `${far.length} điểm nằm xa khu đo: ${few(far)}.` : "",
  ].filter(Boolean);
}

export function rowsFromText(text: string): string[][] {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const mark = [";", "\t", ","].find((m) => line.includes(m));
    return (mark ? line.split(mark) : line.trim().split(/\s+/)).map((c) => c.trim().replace(/^"(.*)"$/, "$1"));
  });
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1258").decode(bytes); }
}

// ---- Excel .xlsx: file zip chứa XML ----
async function unzip(bytes: Uint8Array, want: RegExp): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = new Map<string, string>();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("File Excel hỏng, không mở được.");
  let p = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    const [nameLen, extraLen, noteLen] = [28, 30, 32].map((k) => view.getUint16(p + k, true));
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (want.test(name)) {
      const local = view.getUint32(p + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(start, start + view.getUint32(p + 20, true));
      const packed = view.getUint16(p + 10, true) !== 0;
      out.set(name, await (packed ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))) : new Response(data)).text());
    }
    p += 46 + nameLen + extraLen + noteLen;
  }
  return out;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (xml: string) => xml.replace(/<[^>]*>/g, "").replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex || dec ? String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)) : ENTITY[name] ?? all);
const columnOf = (ref: string) => [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1; // A là 0

export async function rowsFromXlsx(bytes: Uint8Array): Promise<string[][]> {
  const parts = await unzip(bytes, /^xl\/(worksheets\/[^/]+|sharedStrings)\.xml$/);
  const clean = (xml: string) => xml.replace(/<(\/?)\w+:/g, "<$1"); // có phần mềm ghi <x:row> thay cho <row>
  const shared = [...clean(parts.get("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]));
  const rows: string[][] = [];
  for (const [name, xml] of parts) {
    if (!name.startsWith("xl/worksheets/")) continue;
    for (const [, body] of clean(xml).matchAll(/<row\b(?:[^>]*[^/>])?>([\s\S]*?)<\/row>/g)) {
      const row: string[] = [];
      for (const [, attrs, inner = ""] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1], type = /\bt="(\w+)"/.exec(attrs)?.[1];
        const value = type === "inlineStr" ? plain(inner) : plain(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
        row[ref ? columnOf(ref) : row.length] = type === "s" ? shared[Number(value)] ?? "" : value;
      }
      rows.push(Array.from(row, (c) => c ?? ""));
    }
  }
  return rows;
}

export async function readSurvey(name: string, bytes: Uint8Array): Promise<SurveyFile> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("File .xls đời cũ. Mở bằng Excel, lưu lại thành .xlsx rồi nạp.");
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const { points, skipped } = pointsFromRows(isZip ? await rowsFromXlsx(bytes) : rowsFromText(decode(bytes)));
  if (!points.length) throw new Error("Không thấy dòng nào có toạ độ X, Y theo VN-2000.");
  return { name, points, skipped };
}
