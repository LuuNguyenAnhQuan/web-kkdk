import fs from "node:fs";
import initSqlJs from "file:///D:/Macro/Claude/2026-12-19 - Web KKDK/02_kiem_thu/sqljs/node_modules/sql.js/dist/sql-wasm.js";
const P="file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/";
const {unmaskGtp,readThuaRecords}=await import(P+"gtp.js"); const {parseDgn,toMeters}=await import(P+"dgn.js");
const {buildParcels}=await import(P+"thua.js"); const {ghepGtp}=await import(P+"ghep.js"); const {interiorPoint}=await import(P+"nhan.js");
const load=async f=>{const raw=new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`)); return parseDgn(raw);};
const d99=await load("DC99"); const SQL=await initSqlJs(); const db=unmaskGtp(new Uint8Array(fs.readFileSync("C:/Users/Admin/Desktop/test/DC99.gtp")),SQL);
const gtp=readThuaRecords(db); db.close(); const res=buildParcels(d99); ghepGtp(d99,res,gtp);
const all=[]; for(const p of res.parcels){ if(!p.gtp||!p.gtp.owners.length)continue; const [x,y]=interiorPoint(p.pts); ["Tờ 99",p.parcelNo?`Thửa ${p.parcelNo}`:"",p.gtp.owners.join(" - ")].filter(Boolean).forEach(t=>all.push({x,y,text:t.trim()})); }
for(const [f,doc,labels] of [["DC99_nhan_3dong_150",d99,all.slice(0,417)],["DC99_nhan_3dong",d99,all]]){
  let D=doc, L=labels;
  if(typeof doc==="string"){D=await load(doc); L=D.elements.filter(e=>e.origin).slice(0,150).map((e,i)=>({x:e.origin[0],y:e.origin[1],text:`Thử nghiệm Đỗ Ừ ${i+1}`}));}
  const first=D.stats.maxId;
  const rows=fs.readFileSync(`host/texts_${f}.dgn.txt`,"utf8").replace(/^\uFEFF/,"").split("\r\n").filter(Boolean).map(r=>r.split("\t")).filter(r=>+r[0]>first).sort((a,b)=>a[0]-b[0]);
  let text=0,pos=0;
  rows.forEach((r,i)=>{const lb=L[i]; if(!lb)return; if(r[5]===lb.text)text++; const [mx,my]=toMeters(D,lb.x,lb.y); if(mx>=+r[1]-0.5&&mx<=+r[3]+0.5&&my>=+r[2]-4&&my<=+r[4]+4)pos++;});
  console.log(f,"nhan",L.length,"MS doc",rows.length,"dung chu",text,"dung vi tri",pos);
}
