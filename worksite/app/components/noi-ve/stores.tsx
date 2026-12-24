"use client";

// Kho bản đo: kho của người đo, kho theo xã của đội trưởng (Admin xem được tất cả các xã), bảng gán xã của Admin.
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../../lib/api";
import { exportJobs } from "../../lib/noi-ve/export";
import { communeZip, dayText, dgnName, jobName, plainName, type Job, type Store } from "../../lib/noi-ve/model";
import { areaText } from "../../lib/noi-ve/paint";
import { SheetTable, type Column } from "../sheet-table";
import { notify } from "../toast";
import { Box, CommunePicker, Foot, sizeText } from "./parts";

type Actions = { onOpen: (job: Job) => void; onDelete: (job: Job) => void };

// Tải ZIP, có báo tiến độ. Đang tải thì các nút tải khác tạm khoá.
function useExport() {
  const [busy, setBusy] = useState("");
  const run = async (jobs: Job[], name: string, folder?: (job: Job) => string) => {
    setBusy("Đang chuẩn bị");
    try { await exportJobs(jobs, name, { folder, onProgress: (done, total) => setBusy(`Đang gói ${done + 1}/${total}`) }); }
    catch (e) { notify(errorText(e)); }
    setBusy("");
  };
  return { busy, run };
}

function JobActions({ job, name, open, busy, run, onOpen, onDelete }: Actions & { job: Job; name: string; open: string; busy: string; run: (jobs: Job[], name: string) => void }) {
  return (
    <div className="sheet-actions acts">
      <button type="button" onClick={() => onOpen(job)}>{open}</button>
      <button type="button" disabled={Boolean(busy)} onClick={() => run([job], name)}>Tải ZIP</button>
      <button type="button" className="danger" onClick={() => onDelete(job)}>Xoá</button>
    </div>
  );
}

// Khung chung của các kho: tiêu đề, các ô số liệu, rồi tới bảng.
function StorePage({ title, note, children }: { title: string; note: React.ReactNode; children?: React.ReactNode }) {
  return <main className="admin-home"><section className="nv-store"><h2>{title}</h2><p>{note}</p>{children}</section></main>;
}

function Totals({ jobs, children }: { jobs: Job[]; children: React.ReactNode }) {
  return (
    <div className="board-stats">
      <div className="board-stat tone-da"><b>{jobs.length}</b><span>Bản đo</span></div>
      <div className="board-stat tone-duyet"><b>{jobs.reduce((s, j) => s + j.parcel_count, 0)}</b><span>Thửa đã khép</span></div>
      <div className="board-stat tone-duyet"><b>{areaText(jobs.reduce((s, j) => s + j.area, 0))}</b><span>Tổng diện tích đã đo</span></div>
      {children}
    </div>
  );
}

const DAY: Column<Job> = { label: "Ngày đo", value: (j) => j.day, text: (j) => dayText(j.day), width: 110 };
const FILE: Column<Job> = { label: "Tên file đo", value: dgnName };
const COUNT: Column<Job> = { label: "Số thửa đã khép", value: (j) => j.parcel_count, align: "right", width: 150 };
const AREA: Column<Job> = { label: "Tổng diện tích", value: (j) => j.area, text: (j) => areaText(j.area), align: "right", width: 150 };

export function OwnStore({ store, onNew, onOverlay, ...actions }: Actions & { store: Store; onNew: () => void; onOverlay: (jobs: Job[]) => void }) {
  const [picked, setPicked] = useState(new Set<number>());
  const { busy, run } = useExport();
  const forever = !store.keep_days, jobs = store.jobs.filter((j) => j.mine), soon = jobs.filter((j) => j.days_left < 3).length;
  const toggle = (id: number) => setPicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const columns: Column<Job>[] = [
    { label: "Chọn", value: (j) => j.id, fixed: true, align: "center", width: 64, cell: (j) => <input type="checkbox" aria-label={`Chọn ${dgnName(j)}`} checked={picked.has(j.id)} onChange={() => toggle(j.id)} /> },
    DAY, FILE, { label: "Xã", value: (j) => j.xa }, COUNT, AREA,
    ...(forever ? [] : [{ label: "Còn lưu", value: (j) => j.days_left, width: 110, cell: (j) => <span className={`chip ${j.days_left < 3 ? "cho" : "duyet"}`}>{j.days_left} ngày</span> } satisfies Column<Job>]),
    { label: "Thao tác", value: () => "", fixed: true, width: 240, cell: (j) => <JobActions job={j} name={jobName(j)} open="Vẽ tiếp" busy={busy} run={run} {...actions} /> },
  ];
  return (
    <StorePage title={forever ? "Bản đo của tôi" : `Bản đo ${store.keep_days} ngày gần nhất`} note={forever ? "Lưu không thời hạn. Kho của xã nào gần đầy 5 GB thì web báo ở chuông." : `Quá ${store.keep_days} ngày kể từ lúc nạp, bản đo rời kho này. Kho của đội trưởng xã vẫn giữ.`}>
      <Totals jobs={jobs}>
        <div className="board-stat tone-chua">{forever ? <><b>{sizeText(jobs.reduce((s, j) => s + j.bytes, 0))}</b><span>Dung lượng</span></> : <><b>{soon}</b><span>Bản sắp hết hạn, còn dưới 3 ngày</span></>}</div>
      </Totals>
      <SheetTable label="Kho của tôi" columns={columns} rows={jobs} rowKey={(j) => j.id} empty={forever ? "Chưa có bản đo nào." : `Chưa có bản đo nào trong ${store.keep_days} ngày qua.`} tools={<>
        <button type="button" className="primary" onClick={onNew}>Tạo bản nối vẽ</button>
        <button type="button" disabled={!picked.size} onClick={() => onOverlay(jobs.filter((j) => picked.has(j.id)))}>Ốp các bản đã chọn lên bản đang mở</button>
        <span role="status">{busy}</span>
      </>} />
    </StorePage>
  );
}

type Commune = { key: string; tinh: string; xa: string; jobs: Job[]; leaders: string[]; bytes: number };
const communeKey = (x: { tinh: string; xa: string }) => `${x.tinh}|${x.xa}`;
const dayFolder = (j: Job) => `${j.serial}/${j.day}/`;
const zipOf = (j: Job) => communeZip(j.xa, j.leaders);

function communesOf(store: Store, jobs: Job[]): Commune[] {
  const places = new Map([...store.communes, ...jobs].map((x) => [communeKey(x), x]));
  return [...places].map(([key, { tinh, xa }]) => {
    const inside = jobs.filter((j) => communeKey(j) === key);
    return { key, tinh, xa, jobs: inside, leaders: inside[0]?.leaders ?? [], bytes: inside.reduce((s, j) => s + j.bytes, 0) };
  }).sort((a, b) => a.xa.localeCompare(b.xa, "vi") || a.tinh.localeCompare(b.tinh, "vi"));
}

// Admin mở ra là thấy tất cả các xã, chọn được từng xã. Đội trưởng xem từng xã mình nhận.
export function CommuneStore({ store, admin, ...actions }: Actions & { store: Store; admin: boolean }) {
  const [pick, setPick] = useState("");
  const [user, setUser] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { busy, run } = useExport();

  const all = store.jobs.filter((j) => j.commune), communes = communesOf(store, all);
  const commune = communes.find((c) => c.key === pick) ?? (admin ? null : communes[0]);
  if (!communes.length) return <StorePage title="Kho theo xã" note={admin ? "Chưa có bản đo nào." : "Chưa có xã nào. Admin gán xã cho đội trưởng ở mục Gán xã, rồi bản đo của xã đó sẽ hiện ở đây."} />;

  const jobs = commune?.jobs ?? all, used = jobs.reduce((s, j) => s + j.bytes, 0);
  const percent = commune ? (used / store.limit) * 100 : 0, nearlyFull = communes.filter((c) => c.bytes >= store.limit * 0.8).length;
  const people = [...new Map(jobs.map((j) => [j.username, j.user_name]))];
  const compact = (d: string) => d.replaceAll("-", "");
  const shown = jobs.filter((j) => (!user || j.username === user) && (!from || j.day >= compact(from)) && (!to || j.day <= compact(to)));
  const show = (key: string) => { setPick(key); setUser(""); };
  const zip = commune ? communeZip(commune.xa, commune.leaders) : "TatCaCacXa";
  const folder = commune ? dayFolder : (j: Job) => `${plainName(j.tinh)}/${zipOf(j)}/${dayFolder(j)}`;
  const columns: Column<Job>[] = [
    DAY, ...(commune ? [] : [{ label: "Xã", value: (j) => j.xa, text: (j) => `${j.xa}, ${j.tinh}`, cell: (j) => <span title={j.tinh}>{j.xa}</span> } satisfies Column<Job>]),
    { label: "Nhân viên", value: (j) => j.user_name }, { label: "Số seri máy", value: (j) => j.serial }, FILE, COUNT, AREA,
    { label: "Dung lượng", value: (j) => j.bytes, text: (j) => sizeText(j.bytes), align: "right", width: 120 },
    { label: "Thao tác", value: () => "", fixed: true, width: 240, cell: (j) => <JobActions job={j} name={`${zipOf(j)}_${jobName(j)}`} open="Xem" busy={busy} run={run} {...actions} /> },
  ];
  return (
    <StorePage title={commune ? `${commune.xa}, ${commune.tinh}` : "Tất cả các xã"} note={<>Lưu không thời hạn mọi bản đo{commune ? " trong xã" : ` của ${communes.length} xã`}. {commune && commune.jobs.length > 0 && <>Đội trưởng nhận xã: <b>{commune.leaders.join(", ") || "chưa gán"}</b>.</>}</>}>
      <Totals jobs={jobs}>
        <div className={`board-stat ${percent >= 80 || (!commune && nearlyFull) ? "tone-tuchoi" : "tone-chua"}`}>
          {commune ? <>
            <b>{sizeText(used)}</b><span>Kho đã dùng trên {sizeText(store.limit)}{percent >= 80 && ". Nên tải về máy rồi xoá bớt"}</span>
            <div className="board-bar"><i style={{ width: `${Math.min(100, percent)}%` }} /></div>
          </> : <><b>{sizeText(used)}</b><span>Dung lượng {communes.length} xã{nearlyFull > 0 && `, ${nearlyFull} xã gần đầy`}</span></>}
        </div>
      </Totals>
      {!commune && <>
        <h3>Tổng hợp theo xã</h3>
        <CommuneTable communes={communes} limit={store.limit} onShow={show} />
        <h3>Tất cả bản đo</h3>
      </>}
      <SheetTable key={commune?.key ?? ""} label="Kho xã" columns={columns} rows={shown} rowKey={(j) => j.id} search={commune ? undefined : "Tìm xã, nhân viên, file"} empty="Không có bản đo nào khớp." tools={<>
        <select aria-label="Xã" value={commune?.key ?? ""} onChange={(e) => show(e.target.value)}>
          {admin && <option value="">Tất cả các xã</option>}
          {communes.map((c) => <option key={c.key} value={c.key}>{admin ? `${c.xa}, ${c.tinh}` : c.xa}</option>)}
        </select>
        <select aria-label="Nhân viên" value={user} onChange={(e) => setUser(e.target.value)}><option value="">Mọi nhân viên</option>{people.map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select>
        <span className="sheet-days">Từ <input type="date" aria-label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} /> đến <input type="date" aria-label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} /></span>
        <button type="button" className="primary" title={`Tên file: ${zip}.zip`} disabled={Boolean(busy) || !shown.length} onClick={() => run(shown, zip, folder)}>
          {busy || (shown.length < jobs.length ? `Tải ${shown.length} bản đang lọc (ZIP)` : commune ? "Tải cả kho xã (ZIP)" : "Tải tất cả các xã (ZIP)")}
        </button>
      </>} />
    </StorePage>
  );
}

function CommuneTable({ communes, limit, onShow }: { communes: Commune[]; limit: number; onShow: (key: string) => void }) {
  const parcels = (c: Commune) => c.jobs.reduce((s, j) => s + j.parcel_count, 0), area = (c: Commune) => c.jobs.reduce((s, j) => s + j.area, 0);
  const columns: Column<Commune>[] = [
    { label: "Xã", value: (c) => c.xa }, { label: "Tỉnh", value: (c) => c.tinh },
    { label: "Đội trưởng nhận xã", value: (c) => c.leaders.join(", "), cell: (c) => c.leaders.join(", ") || <span className="chip cho">Chưa gán</span> },
    { label: "Bản đo", value: (c) => c.jobs.length, align: "right", width: 100 },
    { label: "Số thửa đã khép", value: parcels, align: "right", width: 150 },
    { label: "Tổng diện tích", value: area, text: (c) => areaText(area(c)), align: "right", width: 150 },
    { label: "Kho đã dùng", value: (c) => c.bytes, align: "right", width: 130, cell: (c) => c.bytes >= limit * 0.8 ? <span className="chip cho">{sizeText(c.bytes)}, gần đầy</span> : sizeText(c.bytes) },
    { label: "Thao tác", value: () => "", fixed: true, width: 120, cell: (c) => <div className="sheet-actions"><button type="button" onClick={() => onShow(c.key)}>Xem xã</button></div> },
  ];
  return <SheetTable label="Tổng hợp theo xã" columns={columns} rows={communes} rowKey={(c) => c.key} />;
}

type Place = { tinh: string; xa: string };
type Leader = { id: number; name: string; communes: (Place & { bytes: number })[] };

export function LeaderBoard() {
  const [leaders, setLeaders] = useState<Leader[] | null>(null);
  const [editing, setEditing] = useState<Leader | null>(null);
  const load = useCallback(() => api<{ leaders: Leader[] }>("GET", "/api/field/leaders").then((r) => setLeaders(r.leaders)).catch((e) => notify(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const columns: Column<Leader>[] = [
    { label: "Đội trưởng", value: (l) => l.name, width: 220 },
    { label: "Xã đang quản lý", value: (l) => l.communes.map((x) => `${x.xa} (${x.tinh})`).join(", "), cell: (l) => l.communes.length ? <div className="chips">{l.communes.map((x) => <span key={`${x.tinh}|${x.xa}`} title={x.tinh}>{x.xa}</span>)}</div> : <span className="chip cho">Chưa gán xã</span> },
    { label: "Kho đã dùng", value: (l) => l.communes.reduce((n, x) => n + x.bytes, 0), text: (l) => sizeText(l.communes.reduce((n, x) => n + x.bytes, 0)), align: "right", width: 130 },
    { label: "Thao tác", value: () => "", fixed: true, width: 120, cell: (l) => <div className="sheet-actions"><button type="button" onClick={() => setEditing(l)}>{l.communes.length ? "Đổi xã" : "Gán xã"}</button></div> },
  ];
  return (
    <StorePage title="Xã quản lý của từng đội trưởng" note="Một đội trưởng quản lý được nhiều xã. Bản đo của xã nào vào kho của đội trưởng xã đó.">
      <SheetTable label="Gán xã" columns={columns} rows={leaders ?? []} rowKey={(l) => l.id} search="Tìm đội trưởng, xã" empty={leaders ? "Chưa có tài khoản đội trưởng nào." : "Đang tải..."} />
      {editing && <LeaderDialog leader={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </StorePage>
  );
}

function LeaderDialog({ leader, onClose, onSaved }: { leader: Leader; onClose: () => void; onSaved: () => void }) {
  const [list, setList] = useState<Place[]>(leader.communes.map(({ tinh, xa }) => ({ tinh, xa })));
  const [tinh, setTinh] = useState(leader.communes[0]?.tinh ?? "");
  const [busy, setBusy] = useState(false);
  // Chọn xã là thêm ngay vào danh sách.
  const add = (t: string, xa: string) => { setTinh(t); if (xa && !list.some((c) => c.tinh === t && c.xa === xa)) setList([...list, { tinh: t, xa }]); };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api("PUT", `/api/field/leaders/${leader.id}`, { communes: list }); onSaved(); } catch (err) { notify(errorText(err)); setBusy(false); }
  }
  return (
    <Box title={`Gán xã cho ${leader.name}`} onClose={onClose}>
      <form noValidate onSubmit={submit}>
        <CommunePicker tinh={tinh} xa="" onChange={add} />
        <div className="chips">
          {list.map((c) => <span key={`${c.tinh}|${c.xa}`}>{c.xa} ({c.tinh})<button type="button" aria-label={`Bỏ ${c.xa}`} onClick={() => setList(list.filter((x) => x !== c))}>×</button></span>)}
          {!list.length && "Chưa chọn xã nào."}
        </div>
        <Foot ok="Lưu" busy={busy} onCancel={onClose} />
      </form>
    </Box>
  );
}
