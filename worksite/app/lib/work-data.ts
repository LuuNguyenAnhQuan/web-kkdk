"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Change, LogEntry, Parcel, Point, RegType, SheetInfo, Status } from "../data/sample";
import { api, errorText, sheetKey } from "./api";
import { toMeters, toUor, type Drawing, type DrawKind, type NewDrawing } from "./drawing";
import { areaM2, blankGeo, loadSheetGeo, type Ring, type SheetGeo } from "./sheet-geo";
import type { SurveyFile, SurveyPoint } from "./survey";

// Các trường người nhập sửa được trên bảng thuộc tính.
export type ParcelEdit = Partial<Pick<Parcel, "owner" | "ownerId" | "phone" | "landUse" | "address" | "regType">>;

// Dạng dữ liệu máy chủ trả về.
type ParcelRow = {
  parcel_no: string; owner_name: string; owner_id: string; owner_address: string; land_use: string; phone: string;
  reg_type: RegType; area: number | null; source: "nhan" | "sua"; version: number; removed: number;
  status: Status; review_note: string; declared_user: string | null; declared_name: string | null;
};
type Shape = { no: string; ring: Ring; area: number };
export type ChangeRow = {
  id: number; kind: "tach" | "gop"; status: Change["status"]; created_at: number; reviewed_at: number | null;
  created_user: string; reviewed_user: string | null; data: { before: Shape[]; after: Shape[] };
};
type MapRow = { sheet: string; ma_xa: string; ten_xa: string; tinh: string; label_level: number; dgn_name: string; gtp_name: string; uploaded_at: number; uploaded_by: string };
export type DrawingRow = {
  id: number; kind: DrawKind; status: Change["status"]; parcel_no: string; land_use: string; note: string; area: number | null; points: Point[];
  created_user: string; created_at: number; reviewed_user: string | null; reviewed_at: number | null;
};
type SurveyRow = { id: number; name: string; point_count: number; created_user: string };
export type StoredSurvey = { id: number; name: string; count: number; createdBy: string }; // file điểm mia trên máy chủ
export type LogRow = { no: string; user: string; at: number; code: LogEntry["action"]; note: string; fields?: string[] };
type ImportResult = { added: number; updated: number; keptManual: unknown[]; duplicates: unknown[]; missing: unknown[]; errors: unknown[] };

const LAST_SHEET = "kkdk_sheet";
const iso = (ms: number) => new Date(ms).toISOString();

const toChange = (r: ChangeRow): Change => ({
  id: r.id, kind: r.kind, status: r.status,
  before: r.data.before.map((s) => Number(s.no)), after: r.data.after.map((s) => Number(s.no)), areas: r.data.after.map((s) => s.area),
  createdBy: r.created_user, createdAt: iso(r.created_at),
  reviewedBy: r.reviewed_user ?? undefined, reviewedAt: r.reviewed_at ? iso(r.reviewed_at) : undefined,
});

const toDrawing = (r: DrawingRow, geo: SheetGeo): Drawing => ({
  id: r.id, kind: r.kind, status: r.status, no: r.kind === "thua" ? Number(r.parcel_no) : null, landUse: r.land_use, note: r.note, area: r.area ?? 0,
  pts: r.points.map((p) => toUor(geo, p)), createdBy: r.created_user, createdAt: iso(r.created_at),
  reviewedBy: r.reviewed_user ?? undefined, reviewedAt: r.reviewed_at ? iso(r.reviewed_at) : undefined,
});

// Thuộc tính lấy từ máy chủ. Ranh lấy từ bản đồ DGN, thửa mới đã duyệt, rồi theo các biến động chưa huỷ (theo thứ tự).
function toParcels(rows: ParcelRow[], changes: ChangeRow[], drawings: Drawing[], geo: SheetGeo | null): Parcel[] {
  const rings = new Map(geo?.rings);
  for (const d of drawings) if (d.no !== null && d.status === "duyet") rings.set(String(d.no), d.pts);
  for (const c of [...changes].sort((a, b) => a.id - b.id)) {
    if (c.status !== "huy") for (const s of c.data.after) rings.set(s.no, s.ring);
  }
  return rows.flatMap((r): Parcel[] => {
    const ring = rings.get(r.parcel_no);
    if (!ring) return [];
    return [{
      no: Number(r.parcel_no), version: r.version, owner: r.owner_name, ownerId: r.owner_id, phone: r.phone, landUse: r.land_use, address: r.owner_address,
      regType: r.reg_type, area: r.area ?? 0, status: r.status, declaredBy: r.declared_user ?? "", declaredName: r.declared_name ?? "", source: r.source,
      note: r.review_note, removed: r.removed !== 0, deleted: r.removed === 2, ring,
    }];
  }).sort((a, b) => a.no - b.no);
}

const toSheet = (m: MapRow): SheetInfo => ({
  tinh: m.tinh, maXa: m.ma_xa, tenXa: m.ten_xa, to: m.sheet.slice(m.sheet.lastIndexOf("-") + 1),
  dgn: m.dgn_name || "Nền trống", blank: m.ma_xa === "KD", gtp: m.gtp_name || undefined, uploadedBy: m.uploaded_by, uploadedAt: iso(m.uploaded_at),
});

async function download(sheet: string, kind: "dgn" | "gtp") {
  const res = await fetch(`/api/maps/${encodeURIComponent(sheet)}/${kind}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `Lỗi ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function readSheet(k: string, info: MapRow) {
  const [dgn, gtp] = await Promise.all([download(k, "dgn"), info.gtp_name ? download(k, "gtp") : Promise.resolve(null)]);
  return loadSheetGeo(dgn, gtp, { maXa: info.ma_xa, tenXa: info.ten_xa, labelLevel: info.label_level });
}

export type UploadInput = { tinh: string; maXa: string; tenXa: string; dgn: File; gtp: File | null };

// Dữ liệu thửa, nhật ký kê khai và biến động của tờ đang mở, đọc và ghi qua máy chủ.
// username là null khi chưa đăng nhập: chưa tải gì.
export function useWorkData(username: string | null) {
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [surveys, setSurveys] = useState<StoredSurvey[]>([]);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [geo, setGeo] = useState<SheetGeo | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const geoRef = useRef<SheetGeo | null>(null);
  const opening = useRef(0); // lần mở tờ mới nhất, bỏ kết quả của lần bấm trước

  const refreshMaps = useCallback(async () => {
    const { maps } = await api<{ maps: MapRow[] }>("GET", "/api/maps");
    setSheets(maps.map(toSheet));
    return maps;
  }, []);

  // Tải thuộc tính, biến động, nhật ký của một tờ.
  const load = useCallback(async (k: string, g: SheetGeo | null) => {
    const [p, c, l, d, s] = await Promise.all([
      api<{ parcels: ParcelRow[] }>("GET", `/api/parcels?sheet=${encodeURIComponent(k)}`),
      api<{ changes: ChangeRow[] }>("GET", `/api/changes?all=1&sheet=${encodeURIComponent(k)}`),
      api<{ log: LogRow[] }>("GET", `/api/sheets/${encodeURIComponent(k)}/log`),
      api<{ drawings: DrawingRow[] }>("GET", `/api/drawings?sheet=${encodeURIComponent(k)}`),
      api<{ surveys: SurveyRow[] }>("GET", `/api/surveys?sheet=${encodeURIComponent(k)}`),
      refreshMaps(),
    ]);
    if (keyRef.current !== k) return; // đã chuyển sang tờ khác trong lúc chờ
    const drawn = g ? d.drawings.map((r) => toDrawing(r, g)) : [];
    setParcels(toParcels(p.parcels, c.changes, drawn, g));
    setDrawings(drawn);
    setSurveys(s.surveys.map((x) => ({ id: x.id, name: x.name, count: x.point_count, createdBy: x.created_user })));
    setChanges(c.changes.map(toChange));
    setLog(l.log.map((x): LogEntry => ({ at: iso(x.at), by: x.user, no: Number(x.no), action: x.code, note: x.note || undefined, fields: x.fields })));
  }, [refreshMaps]);

  const reload = useCallback(async () => {
    if (keyRef.current) await load(keyRef.current, geoRef.current); else await refreshMaps();
  }, [load, refreshMaps]);

  function clearRows() { setParcels([]); setLog([]); setChanges([]); setDrawings([]); setSurveys([]); }

  function adopt(k: string, g: SheetGeo) {
    if (keyRef.current !== k) clearRows(); // không để thửa của tờ cũ nằm dưới bản đồ tờ mới
    keyRef.current = k; geoRef.current = g;
    setKey(k); setGeo(g);
    localStorage.setItem(LAST_SHEET, k);
  }

  // Mở tờ đã lưu trên máy chủ: tải DGN và GTP về rồi đọc trong trình duyệt.
  async function openSheet(k: string) {
    const turn = ++opening.current;
    const { maps } = await api<{ maps: MapRow[] }>("GET", "/api/maps");
    const info = maps.find((m) => m.sheet === k);
    if (!info) throw new Error("Tờ này chưa có trên máy chủ.");
    const g = info.ma_xa === "KD" ? await blankGeo(k, info.ten_xa, info.dgn_name ? await download(k, "dgn") : null) : await readSheet(k, info);
    if (turn !== opening.current) return; // vừa bấm mở tờ khác
    adopt(k, g);
    await load(k, g);
  }

  useEffect(() => {
    if (!username) return;
    (async () => {
      const maps = await refreshMaps();
      const last = localStorage.getItem(LAST_SHEET);
      const pick = maps.find((m) => m.sheet === last)?.sheet ?? (maps.length === 1 ? maps[0].sheet : null);
      if (pick) await openSheet(pick).catch((e) => setError(`Không mở được tờ ${pick}: ${errorText(e)}`));
    })().catch((e) => setError(errorText(e))).finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  // Nạp tờ mới: đọc thử file trong trình duyệt, lưu DGN và GTP lên máy chủ, rồi ghi thuộc tính từ nhãn vào CSDL.
  async function uploadSheet(f: UploadInput) {
    const g = await loadSheetGeo(new Uint8Array(await f.dgn.arrayBuffer()), f.gtp ? new Uint8Array(await f.gtp.arrayBuffer()) : null, { maXa: f.maXa, tenXa: f.tenXa });
    if (!g.maXa) throw new Error("Nhập mã xã: file GTP không có mã xã.");
    const k = sheetKey(g.maXa, g.sheetNo);
    const form = new FormData();
    form.append("ma_xa", g.maXa);
    form.append("ten_xa", g.tenXa || f.tenXa);
    form.append("tinh", f.tinh);
    form.append("label_level", String(g.labelLevel));
    form.append("dgn", f.dgn, f.dgn.name);
    if (f.gtp) form.append("gtp", f.gtp, f.gtp.name);
    const res = await fetch(`/api/maps/${encodeURIComponent(k)}`, { method: "PUT", body: form, credentials: "same-origin" });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || `Lỗi ${res.status}`);
    const imp = await api<ImportResult>("PUT", `/api/sheets/${encodeURIComponent(k)}/import`, { rows: g.rows });
    opening.current++;
    adopt(k, g);
    await load(k, g);
    return { sheet: k, sheetNo: g.sheetNo, parcels: g.rows.length, added: imp.added, updated: imp.updated, kept: imp.keptManual.length, warnings: g.warnings };
  }

  // Ghi lên máy chủ rồi tải lại để màn hình luôn đúng với dữ liệu thật.
  async function send<T>(call: (k: string) => Promise<T>): Promise<T> {
    const k = keyRef.current;
    if (!k) throw new Error("Chưa mở tờ bản đồ nào.");
    try { return await call(k); } finally { await reload().catch(() => undefined); }
  }

  // Người nhập lưu kê khai: thửa chuyển sang "Chờ duyệt". Trả về số thửa lưu được và lỗi từng thửa.
  // seen: version lúc bắt đầu sửa, để máy chủ từ chối nếu người khác đã sửa trong lúc đó.
  async function saveEdits(edits: Map<number, ParcelEdit>, seen?: number) {
    const failed: { no: number; message: string }[] = [];
    let saved = 0;
    await send(async (k) => {
      for (const [no, edit] of edits) {
        const version = seen ?? parcels.find((x) => x.no === no)!.version;
        try {
          // Chỉ gửi trường đã sửa: trường khác có thể đang có bản chờ duyệt của người trước.
          await api("PUT", `/api/parcels/${encodeURIComponent(k)}/${no}`, {
            owner_name: edit.owner, owner_id: edit.ownerId, owner_address: edit.address, land_use: edit.landUse, phone: edit.phone, reg_type: edit.regType, version,
          });
          saved++;
        } catch (e) { failed.push({ no, message: errorText(e) }); }
      }
    });
    return { saved, failed };
  }

  // Người kiểm duyệt duyệt hoặc trả lại một thửa.
  // Gửi kèm version đang thấy để không duyệt nhầm nội dung vừa bị người khác sửa.
  const review = (no: number, decision: "duyet" | "tuchoi", note = "") =>
    send((k) => api("POST", `/api/parcels/${encodeURIComponent(k)}/${no}/review`, { decision, note, version: parcels.find((p) => p.no === no)?.version }));

  // Duyệt các thửa đang chờ duyệt. changed: vừa bị sửa, chưa xem.
  const approveAll = () => send((k) => api<{ approved: number; changed: number }>("POST", `/api/sheets/${encodeURIComponent(k)}/approve-all`, {
    items: parcels.filter((p) => p.status === "da" && !p.removed).map((p) => ({ parcel_no: String(p.no), version: p.version })),
  }));

  // Xoá mềm: dữ liệu và lịch sử vẫn giữ trên máy chủ.
  const removeParcel = (no: number) => send((k) => api("DELETE", `/api/parcels/${encodeURIComponent(k)}/${no}`));

  const restoreParcel = (no: number) => send((k) => api("POST", `/api/parcels/${encodeURIComponent(k)}/${no}/restore`));

  // Ẩn một tờ khỏi danh sách (dữ liệu kê khai vẫn giữ). Đang mở tờ đó thì đóng lại.
  async function deleteMap(k: string) {
    await api("DELETE", `/api/maps/${encodeURIComponent(k)}`);
    if (keyRef.current === k) {
      keyRef.current = null; geoRef.current = null;
      setKey(null); setGeo(null); clearRows();
      localStorage.removeItem(LAST_SHEET);
    }
    await refreshMaps();
  }

  const maxNo = () => Math.max(0, ...parcels.map((p) => p.no), ...changes.flatMap((c) => c.after), ...(geo?.baseNos ?? []).map(Number));

  // Tách (rings: mảnh giữ số cũ, mảnh mới) hoặc gộp (rings: một vòng sau gộp). Ranh do công cụ vẽ trên bản đồ tính.
  function addChange(kind: "tach" | "gop", nos: number[], rings: Ring[]) {
    if (!geo) return Promise.reject(new Error("Chưa mở tờ bản đồ nào."));
    const picked = nos.map((no) => parcels.find((p) => p.no === no)!);
    const active = changes.filter((c) => c.status !== "huy");
    const parents = new Set(nos.flatMap((no) => { const last = active.findLast((c) => c.before.includes(no) || c.after.includes(no)); return last ? [last.id] : []; }));
    return send((k) => api("POST", `/api/changes/${encodeURIComponent(k)}`, {
      kind,
      before: picked.map((p) => ({ no: String(p.no), ring: p.ring, area: p.area, landUse: p.landUse })),
      rings: rings.map((ring) => ({ ring, area: areaM2(ring, geo.upm) })),
      parents: [...parents],
      maxNo: maxNo(),
      landUse: picked[0].landUse,
      onMap: geo.baseNos,
    }));
  }

  const reviewChange = (id: number, decision: "duyet" | "huy") =>
    send(() => api("POST", `/api/changes/${id}/${decision === "duyet" ? "approve" : "cancel"}`));

  // Ẩn các biến động đã huỷ khỏi lịch sử (một cái, hoặc tất cả khi không truyền id).
  const hideChanges = (id?: number) =>
    send((k) => api("DELETE", id === undefined ? `/api/changes?sheet=${encodeURIComponent(k)}` : `/api/changes/${id}`));

  // Nét nối từ điểm mia: thửa mới hoặc đường. Máy chủ tự tính diện tích và cấp số thửa.
  function addDrawing(d: NewDrawing, pts: Point[]) {
    if (!geo) return Promise.reject(new Error("Chưa mở tờ bản đồ nào."));
    if (d.no && geo.baseNos.some((no) => Number(no) === Number(d.no))) return Promise.reject(new Error(`Số thửa ${d.no} đã có trên bản đồ. Nhập số khác hoặc để trống.`));
    return send((k) => api<{ id: number; parcel_no: string; area: number | null }>("POST", `/api/drawings/${encodeURIComponent(k)}`, {
      kind: d.kind, points: pts.map((p) => toMeters(geo, p)), parcel_no: d.no, land_use: d.landUse, note: d.note, max_no: maxNo(),
    }));
  }
  const reviewDrawing = (id: number, decision: "duyet" | "huy") =>
    send(() => api("POST", `/api/drawings/id/${id}/${decision === "duyet" ? "approve" : "cancel"}`));
  const hideDrawing = (id: number) => send(() => api("DELETE", `/api/drawings/id/${id}`));

  // Máy chủ tạo bản sao của tờ trống mẫu, rồi mở luôn.
  async function createArea(name: string) {
    const { sheet } = await api<{ sheet: string }>("POST", "/api/areas", { name });
    await openSheet(sheet);
  }

  // File điểm mia lưu theo tờ. Danh sách không kèm điểm, bật file nào mới tải điểm của file đó.
  const addSurvey = (f: SurveyFile) => send((k) => api<{ id: number }>("POST", `/api/surveys/${encodeURIComponent(k)}`, { name: f.name, points: f.points }));
  const readSurveyPoints = useCallback(async (id: number) => (await api<{ points: SurveyPoint[] }>("GET", `/api/surveys/id/${id}`)).points, []);
  const removeSurvey = (id: number) => send(() => api("DELETE", `/api/surveys/id/${id}`));

  return {
    drawings, surveys, addDrawing, reviewDrawing, hideDrawing, createArea, addSurvey, readSurveyPoints, removeSurvey,
    parcels, log, changes, sheets, key, geo, sheetNo: geo?.sheetNo ?? "", ready, error,
    reload, openSheet, uploadSheet, saveEdits, review, approveAll, removeParcel, restoreParcel, deleteMap, addChange, reviewChange, hideChanges,
  };
}

export type WorkData = ReturnType<typeof useWorkData>;
