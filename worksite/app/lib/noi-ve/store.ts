// Gọi máy chủ cho kho nối vẽ: nạp bộ CSV + HTML, mở lại một bản đo.
import { api } from "../api";
import { readSurvey } from "../survey";
import type { Sheet } from "./dgn";
import type { Item, Job } from "./model";

export type LoadedSheet = Sheet & { job: Job; csv: Uint8Array<ArrayBuffer> };

async function checked(res: Response): Promise<Response> {
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(said?.error ?? `Máy chủ báo lỗi ${res.status}.`);
}

export async function bytesOf(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await checked(await fetch(path, { credentials: "same-origin" }))).arrayBuffer());
}

export async function loadSheet(job: Pick<Job, "id">): Promise<LoadedSheet> {
  const [saved, csv] = await Promise.all([api<{ job: Job; drawing: Item[] }>("GET", `/api/field/jobs/${job.id}`), bytesOf(`/api/field/jobs/${job.id}/csv`)]);
  return { job: saved.job, items: saved.drawing, points: (await readSurvey("csv", csv)).points, csv };
}

export async function createJob(fields: { tinh: string; xa: string; day: string; serial: string }, csv: File, html: File): Promise<Job> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("csv", csv);
  form.append("html", html);
  return (await checked(await fetch("/api/field/jobs", { method: "POST", credentials: "same-origin", body: form }))).json();
}
