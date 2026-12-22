import assert from "node:assert/strict";
import { splitPolygon, mergePolygons, ringArea } from "../public/hinhthua.js";
const origin = [1234567890, 1987654321];
const world = pts => pts.map(([x,y]) => [x+origin[0],y+origin[1]]);
const rect = (x,y,w,h) => world([[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);
let count=0;
function check(name, fn) { fn(); count++; console.log("PASS",name); }
function sameArea(a,b) { assert.ok(Math.abs(a-b)<=Math.abs(b)*1e-9, `${a} != ${b}`); }
function roundTrip(ring,line,tol=1e-6) {
  const before=JSON.stringify([ring,line]);
  const parts=splitPolygon(ring,line,tol);
  assert.equal(parts.length,2);
  assert.ok(ringArea(parts[0])>=ringArea(parts[1]));
  sameArea(parts.reduce((s,p)=>s+ringArea(p),0),ringArea(ring));
  sameArea(ringArea(mergePolygons(parts,tol)),ringArea(ring));
  assert.equal(JSON.stringify([ring,line]),before);
  return parts;
}
const square=rect(0,0,10000,10000);
check("diện tích, vòng mở và đóng",()=>{assert.equal(ringArea(square),1e8);assert.equal(ringArea([...square,square[0]]),1e8);});
check("cắt nhiều đoạn, đỉnh chung tuyệt đối",()=>{
  const parts=roundTrip(square,world([[-100,3000],[5000,4000],[10100,7000]]));
  assert.ok(parts[0].filter(p=>parts[1].some(q=>p[0]===q[0]&&p[1]===q[1])).length>=3);
});
check("qua đúng đỉnh",()=>roundTrip(square,world([[-100,-100],[10100,10100]])));
const concave=world([[0,0],[10000,0],[10000,10000],[7000,10000],[7000,3000],[3000,3000],[3000,10000],[0,10000]]);
check("thửa lõm",()=>roundTrip(concave,world([[-100,2000],[10100,2000]])));
for(const [name,line] of [
 ["không qua hết",[[-10,5000],[5000,5000]]],
 ["nhiều hơn hai mảnh",[[-100,5000],[10100,5000]]],
 ["tự cắt",[[-100,2000],[9000,8000],[1000,8000],[10100,2000]]],
 ["trùng ranh",[[-100,0],[10100,0]]],
]) check(name,()=>assert.throws(()=>splitPolygon(name==="nhiều hơn hai mảnh"?concave:square,world(line)),Error));
check("mảnh quá nhỏ",()=>assert.throws(()=>splitPolygon(square,world([[-20,33],[33,-20]]),10),/quá nhỏ/));
check("mảnh ngay trên ngưỡng",()=>roundTrip(square,world([[-20,36],[36,-20]]),10));
check("gộp nhiều thửa, đỉnh lệch",()=>{
  const rings=[rect(0,0,10000,10000),rect(10000,0,5000,4000),rect(10000,4000,5000,6000)];
  const before=JSON.stringify(rings);sameArea(ringArea(mergePolygons(rings)),1.5e8);assert.equal(JSON.stringify(rings),before);
});
for(const [name,rings] of [
 ["rời nhau",[square,rect(20000,0,1000,1000)]],
 ["chạm điểm",[square,rect(10000,10000,1000,1000)]],
 ["chồng lấn",[square,rect(5000,5000,10000,10000)]],
 ["chứa trọn",[square,rect(1000,1000,1000,1000)]],
 ["trùng thửa",[square,square]],
 ["lỗ",[rect(0,0,10000,2000),rect(0,8000,10000,2000),rect(0,2000,2000,6000),rect(8000,2000,2000,6000)]],
]) check(name,()=>assert.throws(()=>mergePolygons(rings),Error));
let seed=12345678;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
for(let i=0;i<600;i++){
  const w=10000+Math.floor(random()*100000),h=10000+Math.floor(random()*100000);
  const y= Math.floor(h*(0.2+random()*0.6)),z=Math.floor(h*(0.2+random()*0.6));
  roundTrip(rect(0,0,w,h),world([[-100,y],[Math.floor(w/2),z],[w+100,y]]));count++;
}
console.log(`PASS ${count}/${count} (600 phép thử ngẫu nhiên)`);
