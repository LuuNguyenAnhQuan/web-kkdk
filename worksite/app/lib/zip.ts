// Ghi file ZIP có nén, thêm từng file một. Không cần thư viện ngoài.
import { crc32, record } from "./convert";

export function createZip(now = new Date()) {
  const parts: BlobPart[] = [], central: Uint8Array<ArrayBuffer>[] = [];
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let offset = 0;
  return {
    size: () => offset,
    async add(name: string, data: Uint8Array<ArrayBuffer>) {
      const packed = await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"))).blob();
      const path = new TextEncoder().encode(name);
      // Các trường giống nhau ở đầu file và ở mục lục, chỉ khác vị trí. 0x800: tên file ghi UTF-8. 8: nén deflate.
      const same = (at: number): [number, number, 2 | 4][] => [[at, 20, 2], [at + 2, 0x800, 2], [at + 4, 8, 2], [at + 6, time, 2], [at + 8, date, 2], [at + 10, crc32(data), 4], [at + 14, packed.size, 4], [at + 18, data.length, 4], [at + 22, path.length, 2]];
      parts.push(record(30, [[0, 0x04034b50, 4], ...same(4)]), path, packed);
      central.push(record(46, [[0, 0x02014b50, 4], [4, 20, 2], ...same(6), [42, offset, 4]]), path);
      offset += 30 + path.length + packed.size;
    },
    finish(): Blob {
      const size = central.reduce((n, p) => n + p.length, 0), count = central.length / 2;
      return new Blob([...parts, ...central, record(22, [[0, 0x06054b50, 4], [8, count, 2], [10, count, 2], [12, size, 4], [16, offset, 4]])], { type: "application/zip" });
    },
  };
}
