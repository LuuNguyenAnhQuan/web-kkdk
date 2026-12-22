import { interiorPoint } from "./nhan.js";

// Dựng lại từ dòng nhãn gốc mỗi lần; không sửa dòng gốc hay vùng gốc.
export function overlayChanges(base, changes, sheetNo, approvedOnly = false) {
  const rows = base.map(r => ({ ...r }));
  for (const c of [...changes].sort((a,b)=>a.id-b.id)) {
    if (c.status === "huy" || approvedOnly && c.status !== "duyet") continue;
    const { before, after } = c.data;
    const old = new Set(before.map(s=>s.no));
    const keep = new Set(after.map(s=>s.no));
    const original = rows.find(r=>r.to===sheetNo && old.has(r.thua));
    for (let i=rows.length-1;i>=0;i--) {
      if(rows[i].to===sheetNo && old.has(rows[i].thua) && !keep.has(rows[i].thua)) rows.splice(i,1);
    }
    for (const s of after) {
      let row = rows.find(r=>r.to===sheetNo && r.thua===s.no && !r.duplicate);
      if (!row) {
        row={to:sheetNo,thua:s.no,owner:"",address:"",landUse:original?.landUse||"",duplicate:false};
        rows.push(row);
      }
      const xs=s.ring.map(p=>p[0]), ys=s.ring.map(p=>p[1]);
      row.parcel={pts:s.ring,bbox:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],area:s.area,
        parcelNo:s.no,labels:[s.no],elemIds:new Set(),status:"ok"};
      row.center=interiorPoint(s.ring);
      row.area=s.area; row.areaSource="hình"; row.change=c;
    }
  }
  return rows;
}
export function parentIds(changes, before) {
  const active=[...changes].filter(c=>c.status!=="huy").sort((a,b)=>b.id-a.id);
  return [...new Set(before.map(s=>active.find(c=>[...c.data.before,...c.data.after].some(p=>p.no===s.no))?.id).filter(Boolean))];
}
