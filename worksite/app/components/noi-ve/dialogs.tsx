"use client";

// Các hộp thoại của màn nối vẽ: tạo bản mới, ốp bản cũ, ký hiệu nhà, nhãn quy chủ, xuất bản đồ.
import { useState } from "react";
import { errorText } from "../../lib/api";
import { dayText, dgnName, HOUSES, houseLabel, mergedName, NODE_LINES, nodeErrors, readReport, sourceName, type Job } from "../../lib/noi-ve/model";
import { areaText } from "../../lib/noi-ve/paint";
import { findPlace, type Place } from "../../lib/noi-ve/place";
import { createJob } from "../../lib/noi-ve/store";
import { readSurvey, surveyIssues } from "../../lib/survey";
import { notify } from "../toast";
import { Box, CommunePicker, Foot, Row } from "./parts";

const degreeText = (v: number) => `${Math.floor(v)}°${String(Math.round((v % 1) * 60)).padStart(2, "0")}'`;
const today = () => new Date().toLocaleDateString("sv-SE").replaceAll("-", "");

type Picked = { csv: File; html: File; serial: string; day: string; count: number; issues: string[]; meridian: number; place: Place | null };

async function readPicked(files: File[]): Promise<Picked> {
  const csv = files.find((f) => /\.csv$/i.test(f.name)), html = files.find((f) => /\.html?$/i.test(f.name));
  if (!csv || !html) throw new Error(`Còn thiếu file ${csv ? "HTML" : html ? "CSV" : "CSV và HTML"}. Giữ Ctrl để chọn cả hai file.`);
  const { points, skipped } = await readSurvey(csv.name, new Uint8Array(await csv.arrayBuffer()));
  const report = readReport(await html.text());
  if (!report.serial) throw new Error("Không thấy cột Receiver S/N trong file HTML, nên không biết số seri máy.");
  const { meridian } = report, place = meridian ? await findPlace(points, meridian) : null;
  const unknown = "nên web không tự nhận ra xã. Chọn tỉnh, xã bằng tay.";
  const issues = [
    !meridian ? `File HTML không ghi kinh tuyến trục múi 3 độ, ${unknown}` : !place ? `Điểm đo không nằm trong xã nào theo kinh tuyến trục ${degreeText(meridian)}, ${unknown}` : "",
    place?.others.length ? `Có điểm đo nằm sang ${place.others.join(", ")}. Web chọn xã có nhiều điểm nhất, xem lại xã trước khi lưu.` : "",
    skipped ? `${skipped} dòng trong file CSV có toạ độ hỏng, không phun được.` : "", report.day ? "" : "File HTML không ghi ngày đo, web lấy ngày hôm nay.", ...surveyIssues(points),
  ].filter(Boolean);
  return { csv, html, serial: report.serial, day: report.day || today(), count: points.length, issues, meridian, place };
}

export function NewDialog({ username, jobs, onClose, onCreated }: { username: string; jobs: Job[]; onClose: () => void; onCreated: (job: Job) => void }) {
  const [[tinh, xa], setPlace] = useState(["", ""]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const seq = picked ? 1 + Math.max(0, ...jobs.filter((j) => j.username === username && j.day === picked.day).map((j) => j.seq)) : 1;
  const names = picked && { ...picked, username, seq };

  async function pick(list: FileList | null) {
    setPicked(null); setError(""); setPlace(["", ""]);
    if (!list?.length) return;
    try {
      const next = await readPicked([...list]);
      setPicked(next);
      if (next.place) setPlace([next.place.tinh, next.place.xa]);
    } catch (e) { setError(errorText(e)); }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return setError("Chọn file CSV và HTML trước.");
    setBusy(true);
    try {
      const job = await createJob({ tinh, xa, day: picked.day, serial: picked.serial }, picked.csv, picked.html);
      onCreated(job);
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }
  return (
    <Box title="Tạo bản nối vẽ" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="upload-form">
          <label className={`upload-pick${picked ? " ok" : ""}`}>
            <b>{picked ? `${picked.csv.name} và ${picked.html.name}` : "Chọn file CSV và HTML đi đo về"}</b>
            <span>{picked ? "Bấm để chọn lại" : "Giữ Ctrl để chọn cả hai file cùng lúc"}</span>
            <input id="nv-files" type="file" multiple accept=".csv,.html,.htm" onChange={(e) => pick(e.target.files)} />
          </label>
        </div>
        {picked?.place && <div>Theo kinh tuyến trục {degreeText(picked.meridian)}, {picked.place.count}/{picked.count} điểm đo nằm trong <b>{picked.place.xa}, {picked.place.tinh}</b>.</div>}
        <CommunePicker tinh={tinh} xa={xa} onChange={(t, x) => setPlace([t, x])} />
        {error && <div className="err" role="alert">{error}</div>}
        {names && <>
          <div>{names.count} điểm đo, ngày {dayText(names.day)}, máy {names.serial}. Tên file web sẽ lưu:</div>
          <div className="names">{[dgnName(names), sourceName(names, "csv"), sourceName(names, "html")].join("\n")}</div>
        </>}
        {picked?.issues.map((s) => <div key={s} className="warn">{s}</div>)}
        <Foot ok="Phun điểm" busy={busy} onCancel={onClose} />
      </form>
    </Box>
  );
}

export function OverlayDialog({ jobs, chosen, onClose, onOk }: { jobs: Job[]; chosen: number[]; onClose: () => void; onOk: (jobs: Job[]) => Promise<void> }) {
  const [ids, setIds] = useState(new Set(chosen));
  const [busy, setBusy] = useState(false);
  const toggle = (id: number) => setIds((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  return (
    <Box title="Ốp bản đã đo những ngày trước" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onOk(jobs.filter((j) => ids.has(j.id))); onClose(); } catch (err) { notify(errorText(err)); setBusy(false); } }}>
        <div className="opts">
          {jobs.map((j) => (
            <label key={j.id} className="opt">
              <input type="checkbox" checked={ids.has(j.id)} onChange={() => toggle(j.id)} />
              <span><b>{dayText(j.day)}</b><span>{dgnName(j)}, {j.user_name}, {areaText(j.area)}</span></span>
            </label>
          ))}
          {!jobs.length && <div>Trong kho chưa có bản đo nào khác của xã này.</div>}
        </div>
        <div>Bản ốp hiện màu xám, bắt điểm được nhưng không sửa được và không tính vào diện tích hôm nay.</div>
        <Foot ok="Ốp lên bản đồ" busy={busy} onCancel={onClose} />
      </form>
    </Box>
  );
}

export function HouseDialog({ onClose, onOk }: { onClose: () => void; onOk: (label: string) => void }) {
  const [code, setCode] = useState(HOUSES[0][0]);
  const [floors, setFloors] = useState(1);
  return (
    <Box title="Ký hiệu nhà" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onOk(houseLabel(code, floors)); }}>
        <div>Ranh nhà đã khép kín. Chọn kết cấu chịu lực chính:</div>
        <div className="kinds">
          {HOUSES.map(([c, name]) => <label key={c}><input type="radio" name="nv-house" checked={code === c} onChange={() => setCode(c)} /><b>{c}</b>{name}</label>)}
        </div>
        <Row label="Số tầng"><input id="nv-floors" type="number" min={1} max={99} required value={floors || ""} onChange={(e) => setFloors(Math.floor(Number(e.target.value)))} /></Row>
        <div className="nv-row"><span>Nhãn trên bản đồ</span><b className="nv-sign">{houseLabel(code, floors)}</b></div>
        <Foot ok="Đặt ký hiệu" onCancel={onClose} />
      </form>
    </Box>
  );
}

const LAND = ["ONT", "ODT", "CLN", "HNK", "LUC", "LUK", "RSX", "NTS"];

export function NodeDialog({ initial, onClose, onOk }: { initial?: string[]; onClose: () => void; onOk: (lines: string[]) => void }) {
  const [lines, setLines] = useState(initial ?? NODE_LINES.map(() => ""));
  const [tried, setTried] = useState(false);
  const clean = lines.map((l) => l.trim()), errors = nodeErrors(clean);
  return (
    <Box title="Nhãn quy chủ" onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (!errors.some(Boolean)) onOk(clean); }}>
        {NODE_LINES.map((name, i) => (
          <Row key={name} label={i < 2 ? `${name} *` : name} error={tried ? errors[i] : ""}>
            <input id={`nv-node-${i}`} value={lines[i]} maxLength={i ? 200 : 60} list={i ? undefined : "nv-land"} inputMode={i === 3 ? "numeric" : undefined}
              placeholder={i === 0 ? "Ví dụ ONT" : i === 3 ? "Đủ 10 số" : undefined} autoComplete="off"
              onChange={(e) => setLines(lines.map((l, k) => (k === i ? e.target.value : l)))} />
          </Row>
        ))}
        <datalist id="nv-land">{LAND.map((l) => <option key={l} value={l} />)}</datalist>
        <Foot ok={initial ? "Lưu nhãn" : "Đặt text node"} onCancel={onClose} />
      </form>
    </Box>
  );
}

export function ExportDialog({ job, old, onClose, onOk }: { job: Job; old: Job[]; onClose: () => void; onOk: (merged: boolean) => Promise<void> }) {
  const [merged, setMerged] = useState(false);
  const [busy, setBusy] = useState(false);
  const names = [sourceName(job, "csv"), sourceName(job, "html"), dgnName(job), ...(merged ? [mergedName(job)] : [])];
  return (
    <Box title="Xuất bản đồ" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onOk(merged); onClose(); } catch (err) { notify(errorText(err)); setBusy(false); } }}>
        <label className="opt"><input type="radio" name="nv-out" checked={!merged} onChange={() => setMerged(false)} /><span><b>Bản hôm nay</b><span>CSV, HTML và DGN của bản đang mở.</span></span></label>
        <label className="opt">
          <input type="radio" name="nv-out" checked={merged} disabled={!old.length} onChange={() => setMerged(true)} />
          <span><b>Bản hôm nay kèm các ngày đã ốp</b><span>{old.length ? `Thêm một DGN gộp bản này với ${old.length} bản đã ốp: ${old.map((j) => dayText(j.day)).join(", ")}.` : "Chưa ốp bản cũ nào."}</span></span>
        </label>
        <div>Trong file ZIP</div>
        <div className="names">{names.join("\n")}</div>
        <Foot ok="Tải ZIP" busy={busy} onCancel={onClose} />
      </form>
    </Box>
  );
}
