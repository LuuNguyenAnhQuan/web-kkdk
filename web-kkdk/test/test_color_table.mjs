import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { readColorTable } from "../public/dgn.js";
import { referencePalette } from "../public/palette-v8i.js";

function fixture(color0, color254, background) {
  const record = Buffer.alloc(872);
  record[4]=5; record[6]=0x80; record[7]=4;
  record.writeUInt32LE(434,8);
  record.writeUInt32LE(434,12);
  record.writeUInt32LE(1,16);
  record.set(background,38);
  record.set(color0,41);
  record.set(color254,38+255*3);
  return Buffer.concat([Buffer.alloc(16),deflateSync(record)]);
}
const data = fixture([255,255,255],[12,34,56],[1,2,3]);
const node = {fullPath:"Root Entry/Dgn^Nm/$1",data};
const palette = await readColorTable({tree:[node]});
assert.equal(palette.length,256);
assert.equal(palette[0],"#ffffff");
assert.equal(palette[254],"#0c2238");
assert.equal(palette[255],"#010203");
assert.equal(await readColorTable({tree:[]}),null);
assert.equal(await readColorTable({tree:[node,{fullPath:"Root Entry/Dgn^Nm/$2",data:fixture([0,0,255],[12,34,56],[1,2,3])}]}),null);
assert.equal(referencePalette.length,256);
assert.ok(referencePalette.every(color=>/^#[a-f0-9]{6}$/.test(color)));
console.log("PASS: bảng màu record 5 dựng tay, màu 0/254/255, xung đột và bảng dự phòng.");
