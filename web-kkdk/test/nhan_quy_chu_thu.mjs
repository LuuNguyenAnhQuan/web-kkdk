// Đọc nhãn quy chủ trên 3 file mẫu, chỉ in số liệu (không in tên chủ). Chạy từ 02_kiem_thu.
import fs from "node:fs";
const P="file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/";
const {parseDgn}=await import(P+"dgn.js"); const {buildParcels}=await import(P+"thua.js"); const {ghepGtp}=await import(P+"ghep.js"); const {readGtp}=await import(P+"gtp.js");
const q=await import(P+"nhanquychu.js");
const init=(await import("file:///D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/sqljs/node_modules/sql.js/dist/sql-wasm.js")).default;
for(const f of ["DC99","DC90","DC106"]){const doc=await parseDgn(new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`)));
 const lv=q.labelLevels(doc); const res=buildParcels(doc); let gtp=null; try{gtp=await readGtp(new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.gtp`)),init); ghepGtp(doc,res,gtp);}catch{}
 const r=q.readOwnerLabels(doc,lv[0].level,res.parcels); q.attachGeometry(doc,r.rows,res.parcels);
 const n=x=>r.rows.filter(x).length;
 console.log(f,"level",JSON.stringify(lv.slice(0,2)),"dong",r.rows.length,"to",r.sheetNo,JSON.stringify(r.otherSheets.slice(0,4)),"loi",r.errors.length,JSON.stringify([...new Set(r.errors.map(e=>e.error))]),"trung",n(x=>x.duplicate),"co vung",n(x=>x.parcel),"dt GTP",n(x=>x.areaSource==="GTP"),"co chu",n(x=>x.owner),"ellipse",doc.elements.filter(e=>e.type===15&&e.pts).length,"node dong",JSON.stringify(doc.textNodes.filter(t=>t.level===lv[0].level).reduce((a,t)=>(a[t.lines.length]=(a[t.lines.length]||0)+1,a),{})), "xa", gtp?.meta?.MaXa??"-", "maxDong", Math.max(...r.rows.map(x=>x.owner.length)));}
