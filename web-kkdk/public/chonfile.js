// Chọn DGN và GTP. Chrome/Edge (127.0.0.1 hoặc HTTPS) cho web nhớ quyền đọc một thư mục bản đồ,
// nhờ đó chỉ cần chọn DGN, GTP cùng tên nằm cạnh được tự lấy.

const baseName = (name) => name.replace(/\.[^.]*$/, "").normalize("NFC").toLocaleLowerCase("vi");
const isExt = (name, ext) => name.toLowerCase().endsWith(ext);

export const findGtp = (dgnName, names) =>
  names.find((n) => isExt(n, ".gtp") && baseName(n) === baseName(dgnName)) || null;

export const canRememberFolder = () => !!(window.showDirectoryPicker && window.showOpenFilePicker);

// Lưu handle thư mục trong IndexedDB (localStorage không chứa được).
function idb(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("kkdk", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("handles");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const request = run(db.transaction("handles", mode).objectStore("handles"));
      request.onsuccess = () => { resolve(request.result); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  });
}
export const savedFolder = () => idb("readonly", (s) => s.get("maps")).catch(() => null);
export async function chooseFolder() {
  const handle = await window.showDirectoryPicker({ id: "kkdk-maps", mode: "read" });
  await idb("readwrite", (s) => s.put(handle, "maps")).catch(() => {});
  return handle;
}

export async function canRead(folder, ask = false) {
  const options = { mode: "read" };
  if (await folder.queryPermission(options) === "granted") return true;
  return ask && await folder.requestPermission(options) === "granted";
}

// Trả về { dgn, gtp } (File). gtp = null nếu không tìm thấy.
export async function pickMapFiles(folder) {
  const handles = await window.showOpenFilePicker({
    multiple: true,
    ...(folder ? { startIn: folder } : {}),
    types: [{ description: "Bản đồ (DGN, GTP)", accept: { "application/octet-stream": [".dgn", ".gtp"] } }],
  });
  const dgnHandle = handles.find((h) => isExt(h.name, ".dgn"));
  const gtpHandle = handles.find((h) => isExt(h.name, ".gtp"));
  return {
    dgn: dgnHandle ? await dgnHandle.getFile() : null,
    gtp: gtpHandle ? await gtpHandle.getFile() : null,
    dgnHandle,
  };
}

// GTP cùng tên nằm cạnh file DGN trong thư mục đã cho phép (kể cả thư mục con).
export async function siblingGtp(folder, dgnHandle) {
  if (!folder || !dgnHandle || !await canRead(folder)) return null;
  const path = await folder.resolve(dgnHandle);
  if (!path) return null;
  let dir = folder;
  for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  const names = [];
  for await (const entry of dir.values()) if (entry.kind === "file") names.push(entry.name);
  const name = findGtp(dgnHandle.name, names);
  return name ? (await dir.getFileHandle(name)).getFile() : null;
}
