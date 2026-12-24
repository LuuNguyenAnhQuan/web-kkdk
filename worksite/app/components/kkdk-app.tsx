"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ROLE_HOME, ROLE_LABEL, canEdit, canReview, type Account, type Change, type LogEntry, type Point, type SheetInfo } from "../data/sample";
import { api, errorText, sheetKey } from "../lib/api";
import { buildExportDgn } from "../lib/export-dgn";
import { downloadCsv, downloadFile } from "../lib/report";
import { mergePolygons, splitPolygon } from "../lib/kkdk/hinhthua.js";
import { areaM2, inRing } from "../lib/sheet-geo";
import { addPoint, finish, NEW_SKETCH, redo, undo, type SketchHistory } from "../lib/sketch";
import { NO_OVERLAYS, OverlayBox, OverlayLevels, addOverlays, switchAllLevels, type Overlays } from "./overlay-panel";
import { logout as apiLogout, useAccounts } from "../lib/session";
import { connect, overlapped, toUor, type Drawing, type DrawKind, type NewDrawing } from "../lib/drawing";
import { inGroups, readSurveys, surveyGroups, surveyIssues, type SurveyFile, type SurveyPoint } from "../lib/survey";
import { DEFAULT_SHOW, SURVEY_LEVEL, surveyOverlay, type SurveyShow } from "../lib/survey-dgn";
import { textRight } from "../lib/text-size";
import type { ParcelEdit, StoredSurvey, WorkData } from "../lib/work-data";
import { AdminBoard } from "./admin-board";
import { AttrGrid } from "./attr-grid";
import { Avatar } from "./avatar";
import { CardForm } from "./card-dialog";
import { CoordForm } from "./coord-dialog";
import { GcnForm } from "./gcn-dialog";
import { WorkReport } from "./work-report";
import { changeKey, ChangesList, ChangesPanel, declareKey, drawingKey } from "./changes-panel";
import { ConvertDialog } from "./convert-dialog";
import { DrawPanel } from "./draw-panel";
import { ExportDialog, logCsv, LogDialog, MapsDialog, Modal, SwitchDialog, UnitDialog } from "./dialogs";
import { UploadDialog } from "./upload-dialog";
import { allLevels, DEFAULT_OPTIONS, LayersPanel, savedOptions, saveOption, type Level, type MapOptions } from "./layers-panel";
import { MapView } from "./map-view";
import { MeasurePanel, type MeasureKind } from "./measure-panel";
import { MenuBar, type MenuGroup } from "./menu-bar";
import { DeletedDialog, HistoryDialog, PasswordDialog } from "./record-dialogs";
import "../workspace.css";
import { ReviewBoard } from "./review-board";
import { Notices } from "./notices";
import { SurveyBox } from "./survey-panel";
import { notify } from "./toast";
import { MergePanel, ParcelTip, QuickBar, SatellitePanel, SnapPicker, SplitPanel, validMeridian, type SatelliteState } from "./tool-panels";

type Tool = "tach" | "gop" | "ve" | "do" | "sat" | null;
const TOOL_LABEL = { tach: "Tách thửa", gop: "Gộp thửa", ve: "Vẽ từ điểm mia", do: "Đo", sat: "Ảnh vệ tinh" };
type Dialog = "unit" | "maps" | "upload" | "log" | "export" | "switch" | "logout" | "cardScan" | "card" | "gcnScan" | "gcn" | "coords" | "password" | "deleted" | "convert" | "report" | null;

// Ứng dụng làm việc giống web-kkdk: thanh menu, bản đồ, bảng lớp, bảng thuộc tính, lịch sử biến động.
// Quyền theo vai trò: người nhập sửa và lưu, người kiểm duyệt duyệt và xuất, quản trị làm được tất cả.
export function KkdkApp({ account, data }: { account: Account; data: WorkData }) {
  const router = useRouter();
  const { accounts, reload: reloadAccounts } = useAccounts();
  const { parcels, log, changes, geo } = data;
  const SHEET = data.sheetNo;
  const live = useMemo(() => parcels.filter((p) => !p.removed), [parcels]);
  const levels = useMemo<Level[]>(() => (geo?.levels ?? []).map((l) => ({ id: l.level, name: l.name, count: l.count })), [geo]);

  const [selectedNo, setSelectedNo] = useState<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const [mergeNos, setMergeNos] = useState<number[]>([]);
  const [tool, setTool] = useState<Tool>(null);
  const [changesOpen, setChangesOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(account.role === "kiem"); // người kiểm duyệt mở sẵn bảng duyệt
  // Quản trị vào trang quản trị trước, bấm "Kê khai" mới ra bản đồ và bảng thuộc tính.
  const [page, setPage] = useState<"admin" | "kekhai">(account.role === "admin" ? "admin" : "kekhai");
  const adminHome = account.role === "admin" && page === "admin";
  const [viewed, setViewed] = useState<string | null>(null); // dòng đang xem trong lịch sử biến động
  const [boardFolded, setBoardFolded] = useState(false);
  const [layersFolded, setLayersFolded] = useState(false);
  const [attrFolded, setAttrFolded] = useState(false);
  const [hiddenLevels, setHiddenLevels] = useState<Set<number>>(new Set());
  const [activeLevel, setActiveLevel] = useState<number | null>(null);
  const [options, setOptions] = useState<MapOptions>(DEFAULT_OPTIONS);
  useEffect(() => setOptions(savedOptions()), []);
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Map<number, ParcelEdit>>(new Map());
  const [dialog, setDialog] = useState<Dialog>(null);
  const overlayInput = useRef<HTMLInputElement>(null); // mục Ốp bản đồ phụ mở thẳng hộp chọn file
  const [historyNo, setHistoryNo] = useState<number | null>(null);
  const [status, setStatus] = useState({ text: "Chưa mở tờ bản đồ nào. Vào Bản đồ, Nạp tờ BĐĐC hoặc Chọn đơn vị hành chính.", bad: false });
  // Công cụ tách, gộp: thửa đang tách, đường cắt, các mảnh xem trước và lời nhắc.
  const [splitNo, setSplitNo] = useState<number | null>(null);
  const [sketch, setSketch] = useState<SketchHistory>(NEW_SKETCH); // đường cắt hoặc nét đo, có hoàn tác
  const cut = sketch.now.points;
  const [measure, setMeasure] = useState<MeasureKind>("length");
  const [preview, setPreview] = useState<Point[][] | null>(null);
  const [toolMsg, setToolMsg] = useState("");
  const [snap, setSnap] = useState("auto");
  const [sat, setSat] = useState<SatelliteState>({ on: false, meridian: "", opacity: 90 });
  const [focus, setFocus] = useState<{ no: number; n: number } | null>(null);

  const [overlays, setOverlays] = useState<Overlays>(NO_OVERLAYS);
  const [look, setLook] = useState<Point[] | null>(null);

  // Điểm mia: danh sách file nằm trên máy chủ, bật file nào mới tải điểm của file đó.
  // File mình nạp thì tự bật, file người khác nạp thì bật khi cần. toggled ghi các lần bật, tắt bằng tay.
  const { surveys, readSurveyPoints } = data;
  const [toggled, setToggled] = useState<Map<number, boolean>>(new Map());
  const [points, setPoints] = useState<Map<number, SurveyPoint[]>>(new Map());
  const shownSurveys = useMemo(() => new Set(surveys.filter((f) => toggled.get(f.id) ?? (geo?.blank || f.createdBy === account.username)).map((f) => f.id)), [surveys, toggled, account.username, geo]);
  useEffect(() => {
    let stop = false;
    for (const id of shownSurveys) if (!points.has(id)) {
      readSurveyPoints(id).then((list) => { if (!stop) setPoints((old) => new Map(old).set(id, list)); }).catch((e) => say(errorText(e), true));
    }
    return () => { stop = true; };
  }, [shownSurveys, points, readSurveyPoints]);
  const surveyUor = (list: SurveyPoint[]) => list.map((p) => toUor(geo!, [p.east, p.north]));
  // Điểm phun ra là phần tử DGN ở level 1 như V8i: tắt level 1 thì điểm cũng ẩn và không bắt được.
  const [surveyShow, setSurveyShow] = useState<SurveyShow>(DEFAULT_SHOW);
  const [groupsOff, setGroupsOff] = useState<Set<string>>(new Set());
  const loaded = useMemo(() => [...shownSurveys].flatMap((id) => points.get(id) ?? []), [shownSurveys, points]);
  const groups = useMemo(() => surveyGroups(loaded), [loaded]);
  // Nhóm không còn trong danh sách lọc thì không được ẩn điểm nữa.
  const visible = useMemo(() => { const off = new Set(groups.filter((g) => groupsOff.has(g.key)).map((g) => g.key)); return loaded.filter((p) => inGroups(p, off)); }, [loaded, groups, groupsOff]);
  const sprayed = useMemo(() => (geo && visible.length ? surveyOverlay(visible, surveyShow, geo.drawing.doc.palette, textRight) : null), [geo, visible, surveyShow]);
  const mapLayers = useMemo(() => (sprayed ? [...overlays.files, { ...sprayed, hidden: hiddenLevels }] : overlays.files), [overlays.files, sprayed, hiddenLevels]);
  const marks = useMemo(() => (geo && !hiddenLevels.has(SURVEY_LEVEL) ? visible.map((p) => ({ pt: toUor(geo, [p.east, p.north]), name: p.name })) : []), [geo, visible, hiddenLevels]);
  const shownLevels = useMemo(() => (geo ? allLevels(levels).map((l) => (l.id === SURVEY_LEVEL && sprayed ? { ...l, count: l.count + sprayed.doc.elements.length } : l)) : []), [geo, levels, sprayed]);
  function findPoint(name: string) {
    const found = visible.filter((p) => p.name.toLowerCase() === name.toLowerCase());
    if (found.length) setLook(surveyUor(found));
    return found.length > 0;
  }
  // Chọn file điểm là phun luôn: vào bản sao mới của tờ trống mẫu (fresh), hoặc lên tờ đang mở.
  const surveyInput = useRef<HTMLInputElement>(null);
  const surveyFresh = useRef(true);
  const pickSurvey = (fresh: boolean) => { surveyFresh.current = fresh; surveyInput.current?.click(); };
  async function spray(list: File[], fresh: boolean) {
    if (working.current) return;
    if (fresh && edits.size && !confirm(`Còn ${edits.size} thửa sửa chưa lưu. Bỏ các sửa đó để phun điểm lên tờ mới?`)) return;
    if (fresh && drawing && !confirm("Nét đang nối chưa lưu. Bỏ nét này để phun điểm lên tờ mới?")) return;
    if (fresh && !leaveTip()) return;
    working.current = true;
    say("Đang phun điểm...");
    try {
      const { files, failed } = await readSurveys(list);
      if (files.length && fresh) await data.createArea(files[0].name.replace(/\.\w+$/, "").slice(0, 100));
      const saved = files.length ? await addSurvey(files, fresh, failed) : [];
      const count = (pick: (f: SurveyFile) => number) => saved.reduce((n, f) => n + pick(f), 0), skipped = count((f) => f.skipped);
      const issues = saved.flatMap((f) => surveyIssues(f.points).map((text) => (saved.length > 1 ? `${f.name}: ${text}` : text)));
      say([
        saved.length ? `Đã phun ${count((f) => f.points.length)} điểm từ ${saved.map((f) => f.name).join(", ")}.` : "Chưa phun được điểm nào.",
        skipped ? `Bỏ qua ${skipped} dòng không có toạ độ đúng.` : "",
        ...issues,
        failed.length ? `Lỗi: ${failed.join("; ")}` : "",
      ].filter(Boolean).join(" "), failed.length + issues.length > 0);
    } catch (e) { say(errorText(e), true); } finally { working.current = false; }
  }
  async function addSurvey(files: SurveyFile[], fresh: boolean, failed: string[]) {
    const saved: SurveyFile[] = [];
    for (const f of files) {
      try {
        const { id } = await data.addSurvey(f);
        setPoints((old) => new Map(old).set(id, f.points));
        setToggled((old) => new Map(old).set(id, true));
        saved.push(f);
      } catch (e) { failed.push(`${f.name}: ${errorText(e)}`); }
    }
    if (saved.length && !fresh) setLook(saved.flatMap((f) => surveyUor(f.points))); // tờ mới tự vừa khung
    setLayersFolded(false);
    return saved;
  }
  async function lookSurvey(id: number) {
    setToggled((old) => new Map(old).set(id, true));
    try { setLook(surveyUor(points.get(id) ?? await readSurveyPoints(id))); } catch (e) { say(errorText(e), true); }
  }
  const removeSurvey = (f: StoredSurvey) => confirm(`Gỡ file điểm ${f.name} khỏi tờ này? Mọi người sẽ không thấy file này nữa.`) && act(() => data.removeSurvey(f.id), `Đã gỡ ${f.name}.`);

  // Nét nối từ điểm mia. Thửa mới đã duyệt mà bị xoá, gộp hoặc tách lại thì ranh cũ không vẽ nữa.
  const [drawKind, setDrawKind] = useState<DrawKind>("thua");
  const drawings = useMemo(() => {
    const rings = new Set(live.map((p) => p.ring));
    return data.drawings.filter((d) => d.status === "cho" || (d.status === "duyet" && (d.kind === "net" || rings.has(d.pts))));
  }, [data.drawings, live]);
  const overlaps = useMemo(() => new Map(geo ? data.drawings.filter((d) => d.kind === "thua" && d.status === "cho").map((d) => [d.id, overlapped(d.pts, live, geo.upm * 0.05)]) : []), [data.drawings, live, geo]);
  const overlap = useMemo(() => (geo && tool === "ve" && drawKind === "thua" ? overlapped(cut, live, geo.upm * 0.05) : []), [geo, tool, drawKind, cut, live]);
  const [tipDirty, setTipDirty] = useState(false); // thẻ thửa có sửa chưa lưu
  const [closeAfterScan, setCloseAfterScan] = useState(false); // quét từ thẻ thửa: ghi xong thì đóng hộp quét
  const working = useRef(false); // đang ghi lên máy chủ, chặn bấm hai lần
  const [table, setTable] = useState<Point[] | null>(null); // ranh theo bảng toạ độ vừa đọc

  // Danh mục loại đất và số màu trong bảng hiện trạng lấy từ máy chủ.
  const [landUses, setLandUses] = useState<string[]>([]);
  const [landIndex, setLandIndex] = useState<Record<string, number>>({});
  useEffect(() => {
    api<{ land_use: Record<string, string> }>("GET", "/api/meta").then((m) => setLandUses(Object.keys(m.land_use))).catch(() => undefined);
    api<Record<string, number>>("GET", "/api/land-colors").then(setLandIndex).catch(() => undefined);
  }, []);

  // Kinh tuyến trục nhớ theo mã xã.
  useEffect(() => {
    setFocus(null);
    setSat((old) => ({ ...old, on: false, meridian: geo?.maXa ? localStorage.getItem(`kkdk_meridian_${geo.maXa}`) ?? "" : "" }));
  }, [geo]);
  function changeSat(next: SatelliteState) {
    setSat(next);
    if (geo?.maXa && validMeridian(next.meridian)) localStorage.setItem(`kkdk_meridian_${geo.maXa}`, next.meridian);
  }

  // Đồng bộ với người khác: 15 giây tải lại một lần. Đang sửa dở hoặc đang tách, gộp thì chờ.
  const unsavedCount = edits.size + (tipDirty ? 1 : 0); // sửa trên bảng và trên thẻ thửa
  const unsaved = unsavedCount > 0;
  const drawing = tool === "ve" && cut.length > 1; // có nét nối dở chưa lưu
  const busy = unsaved || drawing || tool === "tach" || tool === "gop" || ["cardScan", "card", "gcnScan", "gcn", "coords"].includes(dialog ?? "");
  const { reload } = data;
  useEffect(() => {
    if (busy) return;
    const timer = setInterval(() => { if (!document.hidden) reload().catch(() => undefined); }, 15000);
    return () => clearInterval(timer);
  }, [busy, reload]);

  // Đóng tab hoặc tải lại trang khi còn sửa chưa lưu: trình duyệt hỏi lại.
  useEffect(() => {
    if (!unsaved && !drawing) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved, drawing]);

  const selected = live.find((p) => p.no === selectedNo) ?? null;
  const say = (text: string, bad = false) => { setStatus({ text, bad }); if (bad) notify(text); };
  // Lỗi khi tách, gộp: hiện cả trong bảng công cụ và ở góc màn hình.
  const toolError = (text: string) => { setToolMsg(text); notify(text); };

  useEffect(() => { if (data.error) say(data.error, true); }, [data.error]);

  // Mở, nạp hoặc ẩn xong một tờ: báo số thửa và cảnh báo khi đọc file, dọn những gì thuộc tờ cũ.
  useEffect(() => {
    if (geo?.blank) say(`Tờ phun điểm ${geo.tenXa}.`);
    else if (geo) say(`Tờ ${geo.sheetNo}${geo.tenXa ? ` (${geo.tenXa})` : ""}: ${geo.rows.length} thửa theo nhãn. ${geo.warnings.join(" ")}`.trim(), geo.warnings.length > 0);
    setHiddenLevels(new Set());
    setGroupsOff(new Set());
    setTable(null);
    setSelectedNo(null);
    setTip(null);
    // Sửa dở và công cụ đang mở thuộc tờ cũ, không mang sang tờ mới.
    setEdits(new Map());
    setTool(null);
    setMergeNos([]);
    setSplitNo(null); setSketch(NEW_SKETCH); setPreview(null); setToolMsg("");
  }, [geo]);

  // Chạy một thao tác trên máy chủ rồi báo kết quả hoặc lỗi lên thanh trạng thái.
  async function act(job: () => Promise<unknown>, ok: string) {
    if (working.current) return;
    working.current = true;
    try { await job(); say(ok); } catch (e) { say(errorText(e), true); }
    finally { working.current = false; }
  }

  // Rời thẻ thửa đang sửa dở: hỏi trước khi bỏ. Trả về false thì ở lại.
  const leaveTip = () => !tipDirty || confirm(`Thửa ${selectedNo} đang sửa chưa lưu. Bỏ các sửa đó?`);
  function closeTip() {
    if (!leaveTip()) return;
    setTip(null);
    setSelectedNo(null);
  }

  // ---- Chọn thửa ----
  function pickOnMap(no: number | null, at: { x: number; y: number }) {
    if (tool === "do" || tool === "ve") return; // bấm là đặt điểm
    if (tool === "gop") {
      if (no !== null) pickMerge(mergeNos.includes(no) ? mergeNos.filter((n) => n !== no) : [...mergeNos, no]);
      return;
    }
    if (tool === "tach") {
      if (splitNo === null && no !== null) { setSplitNo(no); zoomTo(no); setToolMsg(`Thửa ${no}. Bấm các điểm trên bản đồ để vẽ đường cắt, hai đầu thò ra ngoài ranh.`); }
      else if (splitNo === null) notify("Hãy bấm vào bên trong một thửa để chọn thửa cần tách.");
      return;
    }
    if (!leaveTip()) return;
    setSelectedNo(no);
    setTip(no === null ? null : at);
  }

  // Điểm bấm trên bản đồ (toạ độ UOR): thêm vào đường cắt, hoặc chọn mảnh giữ số cũ khi đã xem trước.
  function mapPoint(pt: Point) {
    if (tool === "do") return setSketch((old) => addPoint(old, pt, measure));
    if (tool === "ve") {
      if (sketch.now.done) return notify("Nét đã khép. Lưu, hoặc hoàn tác để vẽ tiếp.");
      return setSketch((old) => addPoint(old, pt, drawSketchKind));
    }
    if (tool !== "tach" || splitNo === null) return;
    if (preview) {
      if (preview.length === 2 && inRing(pt, preview[1])) {
        const swapped = [preview[1], preview[0]];
        setPreview(swapped);
        setToolMsg(describeSplit(splitNo, swapped));
      }
      return;
    }
    const next = addPoint(sketch, pt, "cut");
    setSketch(next);
    showCut(splitNo, next.now.points);
  }

  function showCut(no: number, line: Point[]) {
    setPreview(null);
    // Đường cắt đã qua hết thửa thì hiện luôn hai mảnh, chưa qua thì vẽ tiếp.
    const p = live.find((x) => x.no === no);
    if (p && geo && line.length >= 2) {
      try {
        const rings = splitPolygon(p.ring, line, geo.upm / 1000) as Point[][];
        setPreview(rings);
        return setToolMsg(describeSplit(p.no, rings));
      } catch { /* chưa cắt qua hết thửa */ }
    }
    setToolMsg(`Thửa ${no}: đường cắt có ${line.length} điểm. Vẽ tiếp tới khi cắt qua hết thửa.`);
  }

  const describeSplit = (no: number, rings: Point[][]) =>
    `Giữ số ${no}: ${areaM2(rings[0], geo!.upm).toFixed(2)} m². Thửa mới: ${areaM2(rings[1], geo!.upm).toFixed(2)} m². Bấm vào mảnh muốn giữ số cũ.`;

  // Hoàn tác, làm lại dùng chung cho đường cắt và nét đo.
  function stepSketch(step: typeof undo) {
    const next = step(sketch);
    if (next === sketch) return;
    setSketch(next);
    if (tool === "tach" && splitNo !== null) showCut(splitNo, next.now.points);
  }

  function previewSplit() {
    const p = live.find((x) => x.no === splitNo);
    if (!p || !geo) return;
    try {
      const rings = splitPolygon(p.ring, cut, geo.upm / 1000) as Point[][];
      setPreview(rings);
      setToolMsg(describeSplit(p.no, rings));
    } catch (e) { setPreview(null); toolError(errorText(e)); }
  }

  // Chọn thửa để gộp. Đủ hai thửa trở lên thì hiện luôn ranh sau gộp.
  function pickMerge(nos: number[]) {
    setMergeNos(nos);
    setPreview(null);
    setToolMsg("");
    const rings = nos.flatMap((no) => { const p = live.find((x) => x.no === no); return p ? [p.ring] : []; });
    if (!geo || rings.length < 2) return;
    const list = `Đang chọn: ${nos.join(", ")}.`;
    try {
      const ring = mergePolygons(rings, geo.upm / 1000) as Point[];
      setPreview([ring]);
      setToolMsg(`${list} Diện tích sau gộp: ${areaM2(ring, geo.upm).toFixed(2)} m².`);
    } catch (e) { setToolMsg(`${list} ${errorText(e)}`); }
  }

  async function saveChange() {
    if (!preview || working.current) return;
    working.current = true;
    try {
      if (tool === "tach" && splitNo !== null) await data.addChange("tach", [splitNo], preview);
      else await data.addChange("gop", mergeNos, preview);
      afterChangeSaved(`Đã lưu, đang chờ duyệt. ${reviewer ? "Vào Công cụ, Lịch sử biến động để duyệt." : "Theo dõi ở Công cụ, Lịch sử biến động."}`);
    } catch (e) { setToolMsg(errorText(e)); say(errorText(e), true); }
    finally { working.current = false; }
  }

  // ---- Vẽ từ điểm mia ----
  const drawSketchKind = drawKind === "thua" ? "area" : "length";
  function connectNames(names: string) {
    try {
      const { points: found, repeated } = connect(names, marks, cut.at(-1));
      setSketch((old) => found.reduce((h, pt) => (h.now.done ? h : addPoint(h, pt, drawSketchKind)), old));
      if (repeated.length) notify(`Điểm ${repeated.join(", ")} có ở nhiều chỗ, web đã chọn điểm gần nhất. Kiểm tra lại trên bản đồ.`);
      return true;
    } catch (e) { notify(errorText(e)); return false; }
  }
  async function saveDrawing(form: NewDrawing) {
    if (working.current) return false;
    working.current = true;
    try {
      const r = await data.addDrawing(form, cut);
      setSketch(NEW_SKETCH);
      say(`Đã lưu ${r.parcel_no ? `thửa mới ${r.parcel_no}, ${r.area!.toFixed(2)} m²` : "nét vẽ"}, đang chờ duyệt. Xem ở Công cụ, Lịch sử biến động.`);
      return true;
    } catch (e) { say(errorText(e), true); return false; }
    finally { working.current = false; }
  }
  function viewDrawing(d: Drawing) {
    setViewed(drawingKey(d.id));
    setLook([...d.pts]);
  }

  function selectFromGrid(no: number) {
    if (no !== selectedNo && !leaveTip()) return;
    if (no === selectedNo && tipDirty) return zoomTo(no); // giữ thẻ đang sửa dở
    setSelectedNo(no);
    setTip(null);
    zoomTo(no);
  }

  // Phóng bản đồ tới một thửa.
  function zoomTo(no: number) {
    setFocus((old) => ({ no, n: (old?.n ?? 0) + 1 }));
  }

  // ---- Sửa và lưu kê khai ----
  function edit(no: number, change: ParcelEdit) {
    setEdits((old) => {
      const next = new Map(old);
      const original = parcels.find((p) => p.no === no)!;
      const merged: ParcelEdit = { ...next.get(no), ...change };
      for (const key of Object.keys(merged) as (keyof ParcelEdit)[]) if (merged[key] === original[key]) delete merged[key];
      if (Object.keys(merged).length) next.set(no, merged); else next.delete(no);
      return next;
    });
  }

  function toggleEdit() {
    if (editing && edits.size && !confirm(`Còn ${edits.size} thửa sửa chưa lưu. Bỏ các sửa đó?`)) return;
    if (editing) setEdits(new Map());
    setEditing(!editing);
  }

  // Thửa do người khác kê khai trước: báo cho người đang lưu biết.
  function confirmOthers(nos: number[]) {
    const others = nos.map((no) => parcels.find((p) => p.no === no)!).filter((p) => p.declaredBy && p.declaredBy !== account.username);
    return !others.length || confirm(`${others.map((p) => `Thửa đất số ${p.no} đã được ${p.declaredName} sửa.`).join("\n")}\n\nBạn vẫn muốn lưu?`);
  }

  async function save() {
    if (!edits.size) return say("Chưa có thay đổi nào để lưu.", true);
    if (working.current || !confirmOthers([...edits.keys()])) return;
    working.current = true;
    const { saved, failed } = await data.saveEdits(edits).finally(() => { working.current = false; });
    // Thửa lưu lỗi giữ lại để sửa tiếp, thửa đã lưu thì bỏ khỏi danh sách sửa.
    setEdits(new Map([...edits].filter(([no]) => failed.some((f) => f.no === no))));
    if (failed.length) say(`Đã lưu ${saved} thửa. ${failed.map((f) => `Thửa ${f.no}: ${f.message}`).join(" ")}`, true);
    else say(`Đã lưu ${saved} thửa, chuyển sang chờ duyệt.`);
  }

  // Ghi một thửa: từ thẻ thửa hoặc từ giấy tờ vừa đọc.
  async function saveCard(no: number, change: ParcelEdit, version?: number) {
    const { failed } = await data.saveEdits(new Map([[no, change]]), version);
    if (failed.length) say(`Thửa ${no}: ${failed[0].message}`, true);
    else say(`Đã ghi thông tin vào thửa ${no}, chuyển sang chờ duyệt.`);
    return !failed.length;
  }
  async function saveScan(no: number, change: ParcelEdit) {
    const ok = await saveCard(no, change);
    if (ok && closeAfterScan) setDialog(null);
    return ok;
  }

  function openScan(kind: "cardScan" | "card" | "gcnScan" | "gcn", fromTip = false) {
    if (!geo) return say("Chưa mở tờ bản đồ nào.", true);
    if (unsaved) return say("Lưu hoặc huỷ các sửa thuộc tính trước khi đọc giấy tờ.", true);
    setCloseAfterScan(fromTip);
    setDialog(kind);
  }

  async function removeSelected() {
    if (!selected) return;
    const no = selected.no;
    const lost = edits.has(no) || tipDirty ? " Các sửa chưa lưu của thửa này sẽ mất." : "";
    if (!confirm(`Xoá thửa ${no}, tờ ${SHEET} khỏi bảng dữ liệu? Khôi phục được ở Công cụ, Thửa đã xoá.${lost}`)) return;
    await act(async () => {
      await data.removeParcel(no);
      setEdits((old) => { const next = new Map(old); next.delete(no); return next; });
      setSelectedNo(null);
      setTip(null);
    }, `Đã xoá thửa ${no}.`);
  }

  // ---- Công cụ ----
  function openTool(next: Tool) {
    if (unsaved && (next === "tach" || next === "gop")) return say("Lưu hoặc huỷ các sửa thuộc tính trước khi biến động.", true);
    if (next && !leaveTip()) return;
    if (next && !geo) return say("Chưa mở tờ bản đồ nào.", true);
    if (drawing && !confirm("Nét đang nối chưa lưu. Bỏ nét này?")) return;
    setTool(next);
    say(next ? `Đang dùng: ${TOOL_LABEL[next]}.` : "Sẵn sàng."); // thay câu báo của việc trước
    setTip(null);
    setMergeNos([]);
    // Đang chọn sẵn một thửa thì tách luôn thửa đó, không bắt chọn lại.
    const preset = next === "tach" ? selected?.no ?? null : null;
    setSplitNo(preset); setSketch(NEW_SKETCH); setPreview(null);
    if (preset !== null) zoomTo(preset);
    setToolMsg(next !== "tach" ? "" : preset === null ? "Chọn thửa cần tách trên bản đồ." : `Thửa ${preset}. Bấm các điểm để vẽ đường cắt qua hai đầu ranh.`);
  }

  function afterChangeSaved(text: string) {
    setTool(null);
    setMergeNos([]);
    setSplitNo(null); setSketch(NEW_SKETCH); setPreview(null); setToolMsg("");
    setChangesOpen(true);
    say(text);
  }

  // Nút nhanh Vệ tinh: đã có kinh tuyến trục thì bật tắt ngay, chưa có thì mở bảng để nhập.
  function toggleSatellite() {
    if (!geo) return say("Chưa mở tờ bản đồ nào.", true);
    if (validMeridian(sat.meridian)) setSat({ ...sat, on: !sat.on }); else openTool("sat");
  }

  function viewDeclare(l: LogEntry) {
    setViewed(declareKey(l));
    selectFromGrid(l.no);
  }

  function viewChange(c: Change) {
    setViewed(changeKey(c.id));
    const first = [...c.before, ...c.after].find((no) => live.some((p) => p.no === no));
    if (first !== undefined) selectFromGrid(first);
  }

  // ---- Phím tắt ----
  function onKey(e: KeyboardEvent) {
    // Đang mở hộp thoại, menu hoặc ở trang Admin thì để nơi đó tự xử lý.
    if (adminHome || e.isComposing || document.querySelector("dialog[open], .drop, .ctx")) return;
    const target = e.target instanceof Element ? e.target : document.body;
    if (target.closest(".chat, .bell-pop")) return; // đang gõ tin nhắn thì không phải phím tắt của bản đồ
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault(); // không mở hộp lưu trang của trình duyệt
      if (e.repeat) return;
      if (tipDirty) document.querySelector<HTMLFormElement>(".tip-form")?.requestSubmit();
      else if (edits.size) save();
      else if (tool === "ve") document.querySelector<HTMLFormElement>(".draw-form")?.requestSubmit();
      else if (preview) saveChange();
      else notify("Chưa có thay đổi nào để lưu.");
      return;
    }
    if (e.key === "Escape") return tool ? openTool(null) : tip ? closeTip() : undefined;
    if (target.closest("input:not([type=checkbox]), select, textarea")) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (key === "m" && !ctrl && !e.altKey && !e.repeat && geo) return openTool(tool === "do" ? null : "do");
    if (key === "v" && !ctrl && !e.altKey && !e.repeat && geo) return openTool(tool === "ve" ? null : "ve");
    if (tool === "tach" || tool === "do" || tool === "ve") {
      const back = e.key === "Backspace" || (ctrl && key === "z" && !e.shiftKey);
      const again = ctrl && (key === "y" || (key === "z" && e.shiftKey));
      if (back || again) { e.preventDefault(); return stepSketch(back ? undo : redo); }
    }
    if (tool === "do" && e.key === "Enter" && !target.closest("button")) return setSketch((old) => finish(old, measure));
    if (tool === "ve" && e.key === "Enter" && !target.closest("button")) return setSketch((old) => finish(old, drawSketchKind));
    if (tool !== "tach" && tool !== "gop") return;
    if (e.key === "Enter" && !e.repeat && !target.closest("button")) {
      if (preview) saveChange(); else notify(tool === "tach" ? "Đường cắt chưa cắt qua hết thửa." : "Chọn ít nhất 2 thửa chung cạnh để gộp.");
    }
  }
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, []);

  // ---- Bảng lớp ----
  const toggleLevel = (id: number, on: boolean) =>
    setHiddenLevels((old) => { const next = new Set(old); if (on) next.delete(id); else next.add(id); return next; });
  const setAllLevels = (on: boolean) =>
    setHiddenLevels(on ? new Set() : new Set(shownLevels.map((l) => l.id).filter((id) => id !== activeLevel)));
  const setOption = (key: keyof MapOptions, on: boolean) => { saveOption(key, on); setOptions((old) => ({ ...old, [key]: on })); };
  const pickLevel = (id: number) => { setActiveLevel(id); toggleLevel(id, true); };

  // ---- Phiên ----
  async function logout() {
    await apiLogout();
    router.push("/");
  }

  async function openSheet(s: SheetInfo) {
    if (edits.size && !confirm(`Còn ${edits.size} thửa sửa chưa lưu. Bỏ các sửa đó để mở tờ khác?`)) return;
    if (drawing && !confirm("Nét đang nối chưa lưu. Bỏ nét này để mở tờ khác?")) return;
    if (!leaveTip()) return;
    setEdits(new Map());
    setTool(null);
    say(`Đang tải tờ ${s.to} từ máy chủ...`);
    try { await data.openSheet(sheetKey(s.maXa, s.to)); } catch (e) { say(`Không mở được tờ ${s.to}: ${errorText(e)}`, true); }
  }

  async function deleteSheet(s: SheetInfo) {
    const key = sheetKey(s.maXa, s.to);
    const lost = key === data.key && (unsaved || drawing) ? " Tờ này đang mở, các sửa và nét vẽ chưa lưu sẽ mất." : "";
    if (!confirm(`Ẩn tờ ${s.to} khỏi danh sách? Dữ liệu kê khai vẫn giữ, nạp lại tờ sẽ hiện lại.${lost}`)) return;
    await act(() => data.deleteMap(key), `Đã ẩn tờ ${s.to}.`);
  }

  async function exportDgn(level: number, withLog: boolean, onlyApproved: boolean) {
    if (!geo || !data.key) return say("Chưa mở tờ bản đồ nào.", true);
    if (geo.blank) return say("Tờ phun điểm chưa xuất được DGN.", true);
    if (unsaved && !confirm(`Còn ${unsavedCount} thửa sửa chưa lưu; file xuất dùng dữ liệu đã lưu. Vẫn xuất?`)) return;
    try {
      const r = await buildExportDgn(geo, data.key, level, onlyApproved);
      if (r.failed.length && !confirm(`${r.failed.length} thửa không bảo đảm nhãn nằm trọn trong ranh: ${r.failed.slice(0, 10).join(", ")}. Vẫn xuất?`)) return say("Đã dừng xuất DGN.", true);
      const name = data.sheets.find((s) => sheetKey(s.maXa, s.to) === data.key)?.dgn.replace(/\.dgn$/i, "") ?? `to${SHEET}`;
      downloadFile(`${name}_nhan_chu.dgn`, new Uint8Array(r.bytes), "application/octet-stream");
      if (withLog) downloadCsv(`log_toan_bo_to${SHEET}.csv`, logCsv(log, accounts));
      say(`Đã xuất ${name}_nhan_chu.dgn: ${r.count} nhãn ở level ${level}. ${r.warnings.join(" ")}`.trim(), r.warnings.length > 0);
    } catch (e) { say(errorText(e), true); }
  }

  const openedSheet = data.sheets.find((s) => sheetKey(s.maXa, s.to) === data.key);
  const reviewer = canReview(account.role);
  const menus: MenuGroup[] = [
    { label: "Hệ thống", items: [
      { label: "Chọn đơn vị hành chính", onClick: () => setDialog("unit") },
      { label: "Xuất lịch sử kê khai", onClick: () => setDialog("log") },
      { label: "Bảng duyệt và tổng hợp", hidden: !reviewer, onClick: () => { setPage("kekhai"); setBoardOpen(true); setBoardFolded(false); } },
      { label: "Báo cáo công việc", hidden: !reviewer, title: "Tách, gộp, kê khai, vẽ mới theo từng người. Xuất Excel", onClick: () => setDialog("report") },
      { label: "Quản lý tài khoản", hidden: account.role !== "admin", onClick: () => setPage("admin") },
      { label: "Đổi mật khẩu", onClick: () => setDialog("password") },
      { label: "Đăng nhập tài khoản khác", onClick: () => setDialog("switch") },
      { label: "Đăng xuất", onClick: () => setDialog("logout") },
    ] },
    { label: "Bản đồ", items: [
      { label: "Nạp tờ BĐĐC", onClick: () => unsaved ? say("Lưu hoặc huỷ các sửa thuộc tính trước khi nạp tờ.", true) : setDialog("upload") },
      { label: "Quản lý bản đồ", onClick: () => setDialog("maps") },
      { label: "Phun điểm nối vẽ", title: "Chọn file đi đo về (CSV, TXT, Excel), web tự phun lên một tờ trống mới", onClick: () => pickSurvey(true) },
      { label: "Nạp điểm mia lên tờ này", disabled: !geo, title: geo ? "Phun file đi đo về lên tờ đang mở" : "Mở một tờ bản đồ trước", onClick: () => pickSurvey(false) },
      { label: "Ốp bản đồ phụ", disabled: !geo, title: geo ? undefined : "Mở một tờ bản đồ trước", onClick: () => overlayInput.current?.click() },
      { label: "Chèn ảnh UAV", disabled: true, title: "Chưa có trong bản mẫu" },
      { label: "Xuất bản đồ kê khai", hidden: !reviewer, onClick: () => setDialog("export") },
    ] },
    { label: "Công cụ", items: [
      { label: "Tách thửa", onClick: () => openTool("tach") },
      { label: "Gộp thửa", onClick: () => openTool("gop") },
      { label: "Vẽ từ điểm mia", onClick: () => openTool("ve") },
      { label: "Đo khoảng cách, diện tích, góc", onClick: () => openTool("do") },
      { label: "Lịch sử biến động", onClick: () => setChangesOpen(true) },
      { label: "Ảnh vệ tinh", onClick: () => openTool("sat") },
      { label: "Chuyển đổi file", onClick: () => setDialog("convert") },
      { label: "Thửa đã xoá", hidden: !reviewer, onClick: () => setDialog("deleted") },
    ] },
    { label: "Quét OCR", items: [
      { label: "Quét CCCD", title: "Chụp căn cước bằng camera", onClick: () => openScan("cardScan") },
      { label: "Quét GCN", title: "Chụp sổ đỏ bằng camera", onClick: () => openScan("gcnScan") },
      { label: "Đọc CCCD", title: "Đọc căn cước từ ảnh có sẵn", onClick: () => openScan("card") },
      { label: "Đọc GCN", title: "Đọc sổ đỏ từ ảnh có sẵn", onClick: () => openScan("gcn") },
      { label: "Đọc bảng toạ độ", title: "Đọc bảng toạ độ góc ranh từ ảnh", onClick: () => setDialog("coords") },
    ] },
  ];

  const changesProps = {
    account, accounts, changes, drawings: data.drawings, overlaps, viewed,
    change: {
      onView: viewChange,
      onReview: (id: number, decision: "duyet" | "huy") => act(() => data.reviewChange(id, decision), decision === "duyet" ? "Đã duyệt biến động." : "Đã huỷ biến động."),
      onHide: (id?: number) => act(() => data.hideChanges(id), "Đã xoá khỏi lịch sử biến động."),
    },
    drawing: {
      onView: viewDrawing,
      onReview: (id: number, decision: "duyet" | "huy") => act(() => data.reviewDrawing(id, decision), decision === "duyet" ? "Đã duyệt, mọi người đều thấy." : "Đã huỷ."),
      onHide: (id: number) => act(() => data.hideDrawing(id), "Đã xoá khỏi lịch sử biến động."),
    },
  };

  const drawn = useMemo(() => (tool === "tach" ? { ...sketch.now, kind: "cut" as const } : tool === "do" ? { ...sketch.now, kind: measure } : tool === "ve" ? { ...sketch.now, kind: drawSketchKind } as const : null), [tool, sketch, measure, drawSketchKind]);

  return (
    <div className="kkdk">
      <header className="kk-bar">
        <span className="bar-logo"><Image src="/images/samcom-logo.webp" alt="Logo SAMCOM" width={150} height={90} priority /></span>
        <h1 className="brand-title">KÊ KHAI ĐĂNG KÝ ĐẤT ĐAI</h1>
        {account.role === "admin" && (
          <nav className="page-nav" aria-label="Điều hướng">
            <button type="button" aria-current={page === "admin" ? "page" : undefined} onClick={() => setPage("admin")}>Admin</button>
            <button type="button" aria-current={page === "kekhai" ? "page" : undefined} onClick={() => setPage("kekhai")}>Kê khai</button>
          </nav>
        )}
        <MenuBar groups={adminHome ? menus.slice(0, 1) : menus} />
        <Link className="noi-ve-link" href="/noi-ve">Nối vẽ</Link>
        <span className="grow" />
        <Notices sheetKey={data.key} onOpenParcel={(no) => { setPage("kekhai"); selectFromGrid(no); }} />
        <span className="author">Công Ty TNHH MTV Trắc Địa Bản Đồ Chi Nhánh Miền Trung<br />Tác giả: Lưu Nguyễn Anh Quân - Trần Đức Linh</span>
        <Avatar name={account.name} />
        <span className={`role-chip role-${account.role}`}>{ROLE_LABEL[account.role]}</span>
        <span className="who" title={account.username}>{account.name}</span>
      </header>

      <div className={`status${status.bad ? " bad" : ""}`} role="status">{status.text}</div>

      {adminHome && (
        <main className="admin-home">
          <AdminBoard me={account} accounts={accounts} reloadAccounts={reloadAccounts} data={data} onMessage={say} />
        </main>
      )}

      <div className="workspace-row" hidden={adminHome}>
        {boardOpen && reviewer && (
          <ReviewBoard reviewer={account} accounts={accounts} data={data} selectedNo={selectedNo} onSelect={selectFromGrid} onMessage={say} onClose={() => setBoardOpen(false)} folded={boardFolded} onFold={() => setBoardFolded(!boardFolded)} onReport={() => setDialog("report")} changesList={<ChangesList {...changesProps} waitingFirst />} />
        )}
        {changesOpen && <ChangesPanel {...changesProps} declare={{ log, onView: viewDeclare, onDetail: setHistoryNo }} onReport={reviewer ? () => setDialog("report") : undefined} onClose={() => setChangesOpen(false)} />}

        <section className="center">
          <MapView
            geo={geo}
            parcels={live}
            changes={changes}
            picking={tool === "tach" || tool === "gop"}
            selected={tool === "gop" ? mergeNos : tool === "tach" ? (splitNo === null ? [] : [splitNo]) : selectedNo === null ? [] : [selectedNo]}
            hiddenLevels={hiddenLevels}
            options={options}
            landIndex={landIndex}
            table={table}
            sketch={drawn}
            preview={tool ? preview : null}
            onPick={pickOnMap}
            onPoint={mapPoint}
            onFinish={() => { if (tool === "do" || tool === "ve") setSketch((old) => finish(old, tool === "do" ? measure : drawSketchKind)); }}
            snapMode={tool === "do" || (tool === "ve" && !sketch.now.done) || (tool === "tach" && splitNo !== null && !preview) ? snap : null}
            satellite={sat.on && validMeridian(sat.meridian) ? { meridian: Number(sat.meridian), opacity: sat.opacity / 100 } : null}
            focus={focus}
            overlays={mapLayers}
            marks={marks}
            drawings={drawings}
            viewedDrawing={viewed?.startsWith("ve") ? Number(viewed.slice(2)) : null}
            look={look}
          >
            {table && <button type="button" className="map-reset map-table" onClick={() => setTable(null)}>Xoá ranh toạ độ</button>}
            {geo && (
              <QuickBar
                tool={tool}
                satellite={sat.on && validMeridian(sat.meridian)}
                landUse={options.fillLandUse}
                onSplit={() => openTool(tool === "tach" ? null : "tach")}
                onMerge={() => openTool(tool === "gop" ? null : "gop")}
                onMeasure={() => openTool(tool === "do" ? null : "do")}
                onDraw={() => openTool(tool === "ve" ? null : "ve")}
                onSatellite={toggleSatellite}
                onLandUse={() => setOption("fillLandUse", !options.fillLandUse)}
              />
            )}
            {tip && selected && !tool && (
              <ParcelTip
                key={selected.no}
                sheet={SHEET}
                parcel={selected}
                at={tip}
                account={account}
                editable={canEdit(account.role) && selected.status !== "duyet" && !edits.has(selected.no)}
                onSave={async (change, version) => confirmOthers([selected.no]) && saveCard(selected.no, change, version)}
                onDirty={setTipDirty}
                onScan={(kind) => openScan(kind, true)}
                onClose={closeTip}
                onHistory={() => setHistoryNo(selected.no)}
                onReview={(decision, note) => act(() => data.review(selected.no, decision, note), `Đã ${decision === "duyet" ? "duyệt" : selected.status === "duyet" ? "mở lại" : "trả lại"} thửa ${selected.no}.`)}
              />
            )}
            {tool === "tach" && (
              <SplitPanel
                snap={snap}
                onSnap={setSnap}
                info={toolMsg}
                points={cut.length}
                canPreview={splitNo !== null && cut.length >= 2}
                canSave={preview !== null}
                canRedo={sketch.future.length > 0}
                onUndo={() => stepSketch(undo)}
                onRedo={() => stepSketch(redo)}
                onPreview={previewSplit}
                onSave={saveChange}
                onClose={() => openTool(null)}
              />
            )}
            {tool === "gop" && (
              <MergePanel
                info={toolMsg || (mergeNos.length === 0 ? "Bấm các thửa chung cạnh trên bản đồ để chọn." : `Đang chọn: ${mergeNos.join(", ")}.`)}
                canSave={preview !== null}
                onSave={saveChange}
                onClose={() => openTool(null)}
              />
            )}
            {tool === "ve" && geo && (
              <DrawPanel
                kind={drawKind}
                onKind={(kind) => { setDrawKind(kind); setSketch((old) => (old.now.done ? undo(old) : old)); }}
                sketch={sketch}
                upm={geo.upm}
                snapPicker={<SnapPicker value={snap} onChange={setSnap} />}
                hasMarks={marks.length > 0}
                overlap={overlap}
                onConnect={connectNames}
                onUndo={() => stepSketch(undo)}
                onRedo={() => stepSketch(redo)}
                onClear={() => setSketch(NEW_SKETCH)}
                onClose={() => openTool(null)}
                onSave={saveDrawing}
              />
            )}
            {tool === "do" && geo && (
              <MeasurePanel
                kind={measure}
                onKind={(kind) => { setMeasure(kind); setSketch(NEW_SKETCH); }}
                sketch={sketch}
                upm={geo.upm}
                snapPicker={<SnapPicker value={snap} onChange={setSnap} />}
                onUndo={() => stepSketch(undo)}
                onRedo={() => stepSketch(redo)}
                onClear={() => setSketch(NEW_SKETCH)}
                onClose={() => openTool(null)}
              />
            )}
            {tool === "sat" && <SatellitePanel value={sat} onChange={changeSat} onClose={() => openTool(null)} />}
          </MapView>

          <AttrGrid
            sheet={SHEET}
            parcels={live}
            selectedNo={selectedNo}
            onSelect={selectFromGrid}
            canEditRole={canEdit(account.role)}
            canDelete={reviewer}
            editing={editing}
            onToggleEdit={toggleEdit}
            edits={edits}
            onEdit={edit}
            onSave={save}
            onDelete={removeSelected}
            folded={attrFolded}
            onFold={() => setAttrFolded(!attrFolded)}
          />
        </section>

        <LayersPanel
          sheet={openedSheet ? { name: openedSheet.blank ? openedSheet.tenXa : `Tờ ${openedSheet.to}, ${openedSheet.tenXa || openedSheet.maXa}`, file: openedSheet.dgn } : null}
          levels={shownLevels}
          folded={layersFolded}
          onFold={() => setLayersFolded(!layersFolded)}
          hidden={hiddenLevels}
          activeLevel={activeLevel}
          onToggle={toggleLevel}
          onAll={setAllLevels}
          onAllOverlay={(on) => setOverlays((old) => switchAllLevels(old, on))}
          overlayBox={<><SurveyBox files={surveys} shown={shownSurveys} canRemove={(f) => reviewer || f.createdBy === account.username} onToggle={(id, on) => setToggled((old) => new Map(old).set(id, on))} onLook={lookSurvey} onRemove={removeSurvey}
            show={surveyShow} onShow={setSurveyShow} hasPoints={loaded.length > 0} groups={groups} off={groupsOff} onFind={findPoint}
            onGroup={(keys, on) => setGroupsOff((old) => { const next = new Set(old); for (const k of keys) if (on) next.delete(k); else next.add(k); return next; })} /><OverlayBox value={overlays} onChange={setOverlays} /></>}
          overlayLevels={overlays.files.length ? <OverlayLevels value={overlays} onChange={setOverlays} /> : null}
          onActive={pickLevel}
          options={options}
          onOption={setOption}
        />
      </div>

      <Modal open={dialog === "card" || dialog === "cardScan"} onClose={() => setDialog(null)} title={dialog === "cardScan" ? "Quét căn cước (CCCD)" : "Đọc căn cước (CCCD) từ ảnh"}>
        <CardForm camera={dialog === "cardScan"} sheet={SHEET} parcels={live} initialNo={selectedNo} onSave={saveScan} />
      </Modal>

      <Modal open={dialog === "gcn" || dialog === "gcnScan"} onClose={() => setDialog(null)} title={dialog === "gcnScan" ? "Quét giấy chứng nhận (GCN)" : "Đọc giấy chứng nhận (GCN) từ ảnh"}>
        <GcnForm camera={dialog === "gcnScan"} sheet={SHEET} findOwner={async (no) => live.find((p) => String(p.no) === no) ?? null} initialNo={selectedNo} onSave={saveScan} />
      </Modal>

      <Modal open={dialog === "coords"} onClose={() => setDialog(null)} title="Đọc bảng toạ độ">
        <CoordForm geo={geo} parcels={live} onDraw={(ring, text) => { setTable(ring); setDialog(null); say(text); }} />
      </Modal>

      <input ref={overlayInput} type="file" accept=".dgn" multiple hidden aria-label="Chọn file DGN để ốp" onChange={async (e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        if (files.length && await addOverlays(files, overlays.hidden, setOverlays, say)) setLayersFolded(false);
      }} />

      <input ref={surveyInput} type="file" accept=".csv,.txt,.asc,.xlsx,.xls" multiple hidden aria-label="Chọn file điểm đo" onChange={(e) => {
        const list = [...(e.target.files ?? [])];
        e.target.value = "";
        if (list.length) spray(list, surveyFresh.current);
      }} />

      <Modal open={dialog === "convert"} onClose={() => setDialog(null)} title="Chuyển đổi file">
        {dialog === "convert" && <ConvertDialog geo={geo} parcels={live} reviewer={reviewer} unsaved={unsavedCount} meridian={sat.meridian} onMeridian={(meridian) => changeSat({ ...sat, meridian })} onDone={say} />}
      </Modal>

      <datalist id="land-use-list">{["ONT+CLN", ...landUses].map((u) => <option key={u} value={u} />)}</datalist>

      <UnitDialog open={dialog === "unit"} onClose={() => setDialog(null)} sheets={data.sheets} onOpenSheet={openSheet} />
      <MapsDialog open={dialog === "maps"} onClose={() => setDialog(null)} account={account} accounts={accounts} sheets={data.sheets} onOpenSheet={openSheet} onDelete={deleteSheet} />
      <UploadDialog open={dialog === "upload"} onClose={() => setDialog(null)} onSubmit={async (input) => {
        const r = await data.uploadSheet(input);
        say(`Đã nạp tờ ${r.sheetNo}: ${r.parcels} thửa theo nhãn. CSDL thêm ${r.added}, cập nhật ${r.updated}, giữ nguyên ${r.kept} thửa khác nhãn trong file. ${r.warnings.join(" ")}`.trim(), r.warnings.length > 0);
      }} />
      <LogDialog open={dialog === "log"} onClose={() => setDialog(null)} sheet={SHEET} log={log} accounts={accounts} onDone={say} />
      <Modal open={dialog === "report"} onClose={() => setDialog(null)} title="Báo cáo công việc" full>
        <WorkReport me={account} accounts={accounts} sheets={data.sheets} current={data.key} onMessage={say} />
      </Modal>
      <ExportDialog open={dialog === "export"} onClose={() => setDialog(null)} levels={levels} onExport={exportDgn} />
      <HistoryDialog no={historyNo} sheet={data.key} onClose={() => setHistoryNo(null)} />
      <DeletedDialog open={dialog === "deleted"} parcels={parcels.filter((p) => p.deleted)} onRestore={(no) => act(() => data.restoreParcel(no), `Đã khôi phục thửa ${no}.`)} onClose={() => setDialog(null)} />
      <PasswordDialog open={dialog === "password"} onClose={() => setDialog(null)} onDone={say} />
      <SwitchDialog open={dialog === "switch"} onClose={() => setDialog(null)} onSwitch={(a) => window.location.assign(ROLE_HOME[a.role])} />
      <Modal open={dialog === "logout"} onClose={() => setDialog(null)} title="Đăng xuất">
        <p>Đăng xuất tài khoản {account.name}?{unsaved ? ` Còn ${unsavedCount} thửa sửa chưa lưu.` : ""}</p>
        <div className="row end">
          <button type="button" onClick={() => setDialog(null)}>Huỷ</button>
          <button type="button" className="primary" onClick={logout}>Đăng xuất</button>
        </div>
      </Modal>
    </div>
  );
}


