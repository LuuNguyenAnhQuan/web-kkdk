"use client";

// Khung của trang nối vẽ: thanh trên cùng, chuyển giữa màn vẽ và các kho, giữ bản đang mở và các bản đang ốp.
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ROLE_HOME, ROLE_LABEL } from "../../data/sample";
import { api, errorText } from "../../lib/api";
import { dayText, dgnName, type Job, type Store } from "../../lib/noi-ve/model";
import { loadSheet, type LoadedSheet } from "../../lib/noi-ve/store";
import { useSession } from "../../lib/session";
import { areaText } from "../../lib/noi-ve/paint";
import { notify } from "../toast";
import { NewDialog } from "./dialogs";
import { DrawScreen } from "./draw-screen";
import { CommuneStore, LeaderBoard, OwnStore } from "./stores";

type Page = "ve" | "kho" | "xa" | "gan";

export function NoiVeApp() {
  const account = useSession();
  const [store, setStore] = useState<Store | null>(null);
  const [page, setPage] = useState<Page>("ve");
  const [open, setOpen] = useState<{ sheet: LoadedSheet; key: number } | null>(null);
  const [old, setOld] = useState<LoadedSheet[]>([]);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const flush = useRef<(() => Promise<boolean>) | null>(null);
  const opened = useRef(0);

  const reload = useCallback(() => api<Store>("GET", "/api/field/jobs").then(setStore).catch((e) => notify(errorText(e))), []);
  useEffect(() => { if (account) reload(); }, [account, reload]);
  if (!account || !store) return <p className="page-loading muted" role="status">Đang tải...</p>;

  async function go(next: Page) {
    setPage(next);
    if (next === "ve") return;
    await flush.current?.(); // lưu nét vẽ trước để số thửa, diện tích trong kho là số mới
    await reload();
  }
  async function openJob(job: Job, keepOverlay = false) {
    setLoading(true);
    try {
      if (!keepOverlay && flush.current && !(await flush.current()) && !window.confirm("Bản đang mở có nét vẽ chưa lưu được. Bỏ các nét đó và mở bản khác?")) return setLoading(false);
      const sheet = await loadSheet(job);
      setOpen({ sheet, key: ++opened.current });
      if (!keepOverlay) setOld([]);
      setPage("ve");
    } catch (e) { notify(errorText(e)); }
    setLoading(false);
  }
  async function overlay(jobs: Job[]) {
    const have = new Map(old.map((o) => [o.job.id, o]));
    setOld(await Promise.all(jobs.filter((j) => j.id !== open?.sheet.job.id).map((j) => have.get(j.id) ?? loadSheet(j))));
  }
  async function overlayFromStore(jobs: Job[]) {
    if (!open) return notify("Mở hoặc tạo bản hôm nay trước, rồi ốp bản cũ lên.");
    try { await overlay(jobs); setPage("ve"); } catch (e) { notify(errorText(e)); }
  }
  async function remove(job: Job) {
    if (!window.confirm(`Xoá ${dgnName(job)} (${job.user_name}) khỏi kho của cả nhân viên và đội trưởng?`)) return;
    try {
      await api("DELETE", `/api/field/jobs/${job.id}`);
      if (open?.sheet.job.id === job.id) setOpen(null);
      setOld(old.filter((o) => o.job.id !== job.id));
      await reload();
    } catch (e) { notify(errorText(e)); }
  }

  const pages: [Page, string][] = [["ve", "Nối vẽ"], ["kho", "Kho của tôi"], ...(account.role === "nhap" ? [] : [["xa", "Kho xã"] as [Page, string]]), ...(account.role === "admin" ? [["gan", "Gán xã"] as [Page, string]] : [])];
  const now = open?.sheet.job, recent = store.jobs.filter((j) => j.mine).slice(0, 4);
  return (
    <div className="kkdk nv">
      <header className="kk-bar">
        <span className="bar-logo"><Image src="/images/samcom-logo.webp" alt="Logo SAMCOM" width={150} height={90} priority /></span>
        <h1 className="brand-title">NỐI VẼ BẢN ĐỒ</h1>
        <nav className="page-nav" aria-label="Nối vẽ">{pages.map(([p, name]) => <button key={p} type="button" aria-current={page === p ? "page" : undefined} onClick={() => go(p)}>{name}</button>)}</nav>
        <Link className="noi-ve-link" href={ROLE_HOME[account.role]}>Về trang kê khai</Link>
        <span className="grow" />
        <span className="author">Công Ty TNHH MTV Trắc Địa Bản Đồ Chi Nhánh Miền Trung<br />Tác giả: Lưu Nguyễn Anh Quân - Trần Đức Linh</span>
        <span className={`role-chip role-${account.role}`}>{ROLE_LABEL[account.role]}</span>
        <span className="who" title={account.username}>{account.name}</span>
      </header>

      {open && (
        <div className="nv-screen" hidden={page !== "ve"}>
          <DrawScreen key={open.key} sheet={open.sheet} old={old} flush={flush} onOverlay={overlay} onNew={() => setCreating(true)} onReopen={() => openJob(open.sheet.job, true)}
            candidates={store.jobs.filter((j) => j.id !== now!.id && j.tinh === now!.tinh && j.xa === now!.xa)} />
        </div>
      )}
      {!open && page === "ve" && (
        <main className="nv-start">
          {loading ? <p role="status">Đang mở bản đo...</p> : <>
            <div className="nv-hero">
              <h2>Bắt đầu nối vẽ</h2>
              <p>Nạp file CSV và HTML đi đo về, web phun điểm rồi mở bản đồ để nối ranh.</p>
              <button type="button" className="primary" onClick={() => setCreating(true)}>Tạo bản nối vẽ</button>
            </div>
            {recent.length > 0 && <section>
              <h3>Vẽ tiếp bản gần đây</h3>
              {recent.map((j) => <button key={j.id} type="button" onClick={() => openJob(j)}><b>{dayText(j.day)}</b><span>{dgnName(j)}<small>{j.xa}</small></span><span className="n">{j.parcel_count} thửa<small>{areaText(j.area)}</small></span></button>)}
              <button type="button" className="all" onClick={() => go("kho")}>Xem cả kho</button>
            </section>}
          </>}
        </main>
      )}
      {page === "kho" && <OwnStore store={store} onNew={() => setCreating(true)} onOverlay={overlayFromStore} onOpen={openJob} onDelete={remove} />}
      {page === "xa" && <CommuneStore store={store} admin={account.role === "admin"} onOpen={openJob} onDelete={remove} />}
      {page === "gan" && <LeaderBoard />}
      {creating && <NewDialog username={account.username} jobs={store.jobs} onClose={() => setCreating(false)} onCreated={(job) => { setCreating(false); reload(); openJob(job); }} />}
    </div>
  );
}
