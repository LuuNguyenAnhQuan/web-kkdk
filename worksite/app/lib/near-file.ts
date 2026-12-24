// Tìm file GTP nằm cùng thư mục, cùng tên với file DGN vừa chọn.
// Trình duyệt chỉ cho web đọc file kế bên khi người dùng đã cho phép đọc thư mục. Thư mục đã cho phép được nhớ lại
// (IndexedDB), lần sau chọn DGN trong thư mục đó, kể cả thư mục con, thì tìm được ngay.
// Chỉ Chrome, Edge trên máy tính có tính năng này, và web phải mở bằng https hoặc 127.0.0.1.

type Permission = { queryPermission(o: { mode: "read" }): Promise<PermissionState>; requestPermission(o: { mode: "read" }): Promise<PermissionState> };
type Folder = FileSystemDirectoryHandle & Permission & { values(): AsyncIterable<FileSystemHandle> };
type Pickers = {
  showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (o: object) => Promise<Folder>;
};
// found: null là đã đọc được thư mục nhưng không có GTP cùng tên. ask: phải xin phép đọc thư mục.
export type NearResult = { ask: true } | { ask: false; found: File | null };

const pickers = () => window as unknown as Pickers;
export const canReadFolder = () => typeof window !== "undefined" && !!pickers().showOpenFilePicker && !!pickers().showDirectoryPicker;
const cancelled = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

// ---- Danh sách thư mục đã cho phép ----
const KEEP = 20;
function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("kkdk-thu-muc", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("folders");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = run(open.result.transaction("folders", mode).objectStore("folders"));
      request.onsuccess = () => { resolve(request.result); open.result.close(); };
      request.onerror = () => { reject(request.error); open.result.close(); };
    };
  });
}
const savedFolders = () => store<Folder[] | undefined>("readonly", (s) => s.get("list")).then((list) => list ?? []).catch(() => []);
async function remember(folder: Folder) {
  const others: Folder[] = [];
  for (const f of await savedFolders()) if (!(await f.isSameEntry(folder))) others.push(f);
  await store("readwrite", (s) => s.put([folder, ...others].slice(0, KEEP), "list")).catch(() => undefined); // không nhớ được thì lần sau hỏi lại
}

// ---- Tìm GTP ----
// Trả về undefined nếu file DGN không nằm trong thư mục này.
async function gtpInside(folder: Folder, dgn: FileSystemFileHandle): Promise<File | null | undefined> {
  const path = await folder.resolve(dgn);
  if (!path) return undefined;
  let here = folder;
  for (const name of path.slice(0, -1)) here = (await here.getDirectoryHandle(name)) as Folder;
  const wanted = dgn.name.replace(/\.dgn$/i, "").toLowerCase() + ".gtp";
  for await (const entry of here.values()) if (entry.kind === "file" && entry.name.toLowerCase() === wanted) return (entry as FileSystemFileHandle).getFile();
  return null;
}

// Trả về null khi người dùng bấm Huỷ.
export async function pickDgn(): Promise<FileSystemFileHandle | null> {
  try {
    const [file] = await pickers().showOpenFilePicker!({ id: "bddc", types: [{ description: "Bản đồ DGN", accept: { "application/octet-stream": [".dgn"] } }] });
    return file;
  } catch (e) { if (cancelled(e)) return null; throw e; }
}

// Tìm trong các thư mục đã cho phép, không hỏi gì.
export async function findGtp(dgn: FileSystemFileHandle): Promise<NearResult> {
  for (const folder of await savedFolders()) {
    try {
      if ((await folder.queryPermission({ mode: "read" })) !== "granted") continue;
      const found = await gtpInside(folder, dgn);
      if (found !== undefined) return { ask: false, found };
    } catch { /* thư mục đã bị xoá hoặc đổi tên: thử thư mục khác */ }
  }
  return { ask: true };
}

// Gọi ngay sau khi chọn DGN, hoặc khi người dùng bấm nút xác nhận. Thư mục đã nhớ thì chỉ hỏi lại quyền, chưa nhớ thì mở hộp chọn thư mục.
// Trả về null khi người dùng không đồng ý.
export async function askGtp(dgn: FileSystemFileHandle): Promise<{ found: File | null } | null> {
  for (const folder of await savedFolders()) {
    try {
      if (!(await folder.resolve(dgn))) continue;
      if ((await folder.requestPermission({ mode: "read" })) !== "granted") return null;
      return { found: (await gtpInside(folder, dgn)) ?? null };
    } catch { /* thư mục cũ không dùng được nữa: chọn lại bên dưới */ }
  }
  try {
    const folder = await pickers().showDirectoryPicker!({ id: "bddc", mode: "read", startIn: dgn });
    const found = await gtpInside(folder, dgn);
    if (found === undefined) throw new Error(`Thư mục "${folder.name}" không chứa file ${dgn.name}. Chọn đúng thư mục có file này.`);
    await remember(folder);
    return { found };
  } catch (e) { if (cancelled(e)) return null; throw e; }
}
