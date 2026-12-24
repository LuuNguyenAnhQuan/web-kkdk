"use client";

// Nét vẽ của bản đo đang mở: hoàn tác, làm lại, tự lưu một giây sau lần sửa cuối.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errorText } from "../api";
import { parcelsOf, type Item, type Job } from "./model";
import type { LoadedSheet } from "./store";

const SAVE_MS = 1000, RETRY_MS = 10_000;
export type SaveState = "da-luu" | "dang-luu" | "loi" | "xung-dot"; // xung-dot: cửa sổ khác đã lưu bản mới hơn

export function useDrawing(sheet: LoadedSheet) {
  const [history, setHistory] = useState<{ list: Item[][]; at: number }>({ list: [sheet.items], at: 0 });
  const [state, setState] = useState<SaveState>("da-luu");
  const [error, setError] = useState("");
  const items = history.list[history.at];
  const parcels = useMemo(() => parcelsOf(items), [items]);
  const area = useMemo(() => parcels.reduce((s, p) => s + p.area, 0), [parcels]);

  const now = useRef({ items, area, count: parcels.length });
  now.current = { items, area, count: parcels.length };
  const saved = useRef({ items: sheet.items, version: sheet.job.version });
  const running = useRef<Promise<boolean> | null>(null);
  const unsure = useRef<Item[] | null>(null); // bản đã gửi mà mất mạng trước khi có trả lời, có thể máy chủ đã nhận

  // Lưu tới khi máy chủ có đúng bản đang thấy. Mỗi lúc chỉ có một lần lưu chạy. Trả về true nếu đã lưu xong.
  const save = useCallback((): Promise<boolean> => running.current ??= (async () => {
    try {
      while (saved.current.items !== now.current.items) {
        setState("dang-luu");
        const { items: drawing, area, count } = now.current;
        const path = `/api/field/jobs/${sheet.job.id}`;
        try {
          const { version } = await api<{ version: number }>("PUT", path, { version: saved.current.version, drawing, area, parcel_count: count });
          saved.current = { items: drawing, version };
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          if (e.status !== 409) { unsure.current = drawing; throw e; }
          // Khác phiên bản nhưng máy chủ đang giữ đúng bản mình gửi lần trước thì không phải người khác sửa: lưu tiếp.
          const now = await api<{ job: Job; drawing: Item[] }>("GET", path), mine = unsure.current;
          if (!mine || JSON.stringify(now.drawing) !== JSON.stringify(mine)) throw e;
          saved.current = { items: mine, version: now.job.version };
        }
        unsure.current = null;
      }
      setState("da-luu");
      return true;
    } catch (e) {
      setError(errorText(e));
      setState(e instanceof ApiError && e.status === 409 ? "xung-dot" : "loi");
      return false;
    } finally {
      running.current = null;
    }
  })(), [sheet.job.id]);

  useEffect(() => {
    if (state === "xung-dot") return;
    if (saved.current.items === items) { if (state === "loi") setState("da-luu"); return; }
    const timer = window.setTimeout(save, state === "loi" ? RETRY_MS : SAVE_MS);
    return () => window.clearTimeout(timer);
  }, [items, save, state]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (saved.current.items !== now.current.items) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); if (saved.current.items !== now.current.items) save(); };
  }, [save]);

  return {
    items, parcels, area, state, error, save,
    change: (next: Item[]) => setHistory((h) => ({ list: [...h.list.slice(0, h.at + 1), next], at: h.at + 1 })),
    undo: () => setHistory((h) => ({ ...h, at: Math.max(0, h.at - 1) })),
    redo: () => setHistory((h) => ({ ...h, at: Math.min(h.list.length - 1, h.at + 1) })),
    canUndo: history.at > 0,
    canRedo: history.at < history.list.length - 1,
  };
}
