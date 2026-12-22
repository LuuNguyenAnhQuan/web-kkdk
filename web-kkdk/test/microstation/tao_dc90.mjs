import fs from "node:fs";
const P="file:///D:/Macro/Claude/2026-12-19 - Web KKDK/03_san_pham/web-kkdk/public/";
const {parseDgn}=await import(P+"dgn.js"); const {exportDgnWithLabels}=await import(P+"dgnwrite.js");
for (const [f,n] of [["DC90",150],["DC106",150],["DC99",1000]]) {
  const raw=new Uint8Array(fs.readFileSync(`C:/Users/Admin/Desktop/test/${f}.dgn`)); const doc=await parseDgn(raw);
  const at=doc.elements.filter(e=>e.origin).slice(0,n);
  const labels=at.map((e,i)=>({x:e.origin[0],y:e.origin[1],text:`Thử nghiệm Đỗ Ừ ${i+1}`}));
  try { const r=await exportDgnWithLabels(raw,labels,{level:60,uorPerMaster:doc.uorPerMaster}); fs.writeFileSync(`out/TH_${f}_${labels.length}.dgn`,r.bytes); console.log(f,"ok",r.count,r.page,r.firstId); }
  catch(e){ console.log(f,"LOI",e.message); }
}
