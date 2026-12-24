// Xuất bản nối vẽ: DGN dựng từ điểm mia và nét vẽ, gói cùng CSV, HTML thành ZIP.
import { downloadFile } from "../report";
import { createZip } from "../zip";
import { sheetsToDgn } from "./dgn";
import { dgnName, mergedName, sourceName, type Job } from "./model";
import { bytesOf, loadSheet } from "./store";

const ZIP_PART = 3 * 1024 ** 3; // ZIP thường tối đa 4 GB, nên kho lớn thì chia thành nhiều file

type Options = {
  folder?: (job: Job) => string; // thư mục trong ZIP của từng bản, có dấu / ở cuối
  merged?: Job[]; // các bản ngày trước, gộp cùng bản này thành một DGN
  onProgress?: (done: number, total: number) => void;
};

// Tải về bộ ba CSV, HTML, DGN của từng bản đo.
export async function exportJobs(jobs: Job[], name: string, { folder, merged, onProgress }: Options = {}) {
  const blank = await bytesOf("/api/field/blank");
  let zip = createZip(), part = 0;
  const save = (last: boolean) => {
    part++;
    downloadFile(`${name}${last && part === 1 ? "" : `_phan${part}`}.zip`, zip.finish(), "application/zip");
    zip = createZip();
  };
  for (const [i, job] of jobs.entries()) {
    onProgress?.(i, jobs.length);
    if (zip.size() > ZIP_PART) save(false);
    const [sheet, html] = await Promise.all([loadSheet(job), bytesOf(`/api/field/jobs/${job.id}/html`)]);
    const at = folder?.(job) ?? "";
    await zip.add(at + sourceName(job, "csv"), sheet.csv);
    await zip.add(at + sourceName(job, "html"), html);
    await zip.add(at + dgnName(job), await sheetsToDgn(blank, [sheet]));
    if (merged?.length) await zip.add(at + mergedName(job), await sheetsToDgn(blank, [...await Promise.all(merged.map(loadSheet)), sheet]));
  }
  save(true);
}
