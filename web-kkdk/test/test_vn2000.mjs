import assert from "node:assert/strict";
import { vn2000ToWgs84, wgs84ToVn2000, mercatorPixel, pixelToWgs84 } from "../public/vn2000.js";
import { drawSatellite } from "../public/satellite.js";

// Điểm giả, kết quả tham chiếu bằng Vn2000Math.cs C# (BO_SUNG.md).
const reference = [
  [500000,1750000,107.75,15.823046517918948,107.75181505014994],
  [582000,1765000,107.75,15.957245129008273,108.51782072718383],
  [455000,2330000,105,21.06310857247602,104.56883803821938],
  [520000,1150000,106.25,10.39907838691372,106.43444223941222]
];
for (const [e,n,meridian,lat,lon] of reference) {
  const [actualLat,actualLon]=vn2000ToWgs84(e,n,meridian);
  const distance=Math.hypot((actualLat-lat)*111320,(actualLon-lon)*111320*Math.cos(lat*Math.PI/180));
  assert.ok(distance<1);
  const back=wgs84ToVn2000(actualLat,actualLon,meridian);
  assert.ok(Math.hypot(back[0]-e,back[1]-n)<1);
  const pixel=mercatorPixel(actualLat,actualLon,17);
  const restored=pixelToWgs84(...pixel,17);
  assert.ok(Math.hypot(restored[0]-actualLat,restored[1]-actualLon)<1e-8);
  console.log("PASS điểm",e,n,"sai lệch tham chiếu C#:",distance.toFixed(6),"m");
}
const urls=[];
globalThis.Image=class {
  complete=true;
  naturalWidth=256;
  set src(url) { urls.push(url); assert.equal(this.referrerPolicy,"no-referrer"); assert.equal(this.crossOrigin,"anonymous"); }
};
let draws=0;
const ctx={
  save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},clip(){},transform(...values){assert.ok(values.every(Number.isFinite))},
  drawImage(){draws++;}
};
drawSatellite(ctx,800,600,107.75,0.6,(x,y)=>[500000+x,1750000-y],(e,n)=>[e-500000,1750000-n],()=>{});
assert.ok(urls.length>0 && urls.length<=64 && draws>0);
assert.ok(urls.every(url=>/^https:\/\/mt1\.google\.com\/vt\/lyrs=s&x=\d+&y=\d+&z=\d+$/.test(url)));
console.log("PASS ảnh giả:",urls.length,"tile,",draws,"lệnh vẽ; không tải mạng");

urls.length=0; draws=0;
drawSatellite(ctx,12000,1000,107.75,0.6,(x,y)=>[500000+x,1750000-y],(e,n)=>[e-500000,1750000-n],()=>{});
assert.ok(urls.length>0 && urls.length<=64 && draws>0);
console.log("PASS cửa sổ rộng:",urls.length,"tile,",draws,"lệnh vẽ sau hạ zoom");
