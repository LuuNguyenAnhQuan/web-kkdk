"use client";

import { useEffect } from "react";

const HIDDEN_MS = 30000; // đang xem tab khác thì gọi thưa hơn

// Gọi lại đều đặn, và gọi ngay khi quay lại tab.
export function usePoll(run: () => Promise<unknown>, ms: number) {
  useEffect(() => {
    let last = 0;
    const tick = () => { last = Date.now(); run().catch(() => undefined); };
    const timer = setInterval(() => { if (!document.hidden || Date.now() - last >= HIDDEN_MS) tick(); }, ms);
    const back = () => { if (!document.hidden) tick(); };
    tick();
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [run, ms]);
}
