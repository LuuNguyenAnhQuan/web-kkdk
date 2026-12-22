// Vòng mở như buildParcels; tol là khoảng cách UOR, diện tích tối thiểu tol² UOR².
const sub = (a,b) => [a[0]-b[0],a[1]-b[1]];
const cross = (a,b) => a[0]*b[1]-a[1]*b[0];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1];
const distance = (a,b) => Math.hypot(...sub(a,b));
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const edges = ring => ring.map((p,i)=>[p,ring[(i+1)%ring.length]]);
function signedArea(ring) {
  if (ring.length<3) return 0;
  const o=ring[0];
  let sum=0;
  for(let i=1;i+1<ring.length;i++) sum+=cross(sub(ring[i],o),sub(ring[i+1],o));
  return sum/2;
}
export const ringArea = ring => Math.abs(signedArea(ring));
function fail(message) { throw new Error(message); }
function normalize(points,origin,tol,closed) {
  if (!Array.isArray(points) || points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))) fail("Tọa độ không hợp lệ.");
  const result=[];
  for(const point of points) {
    const p=sub(point,origin);
    if (!result.length || distance(p,result.at(-1))>tol) result.push(p);
  }
  if(closed && result.length>1 && distance(result[0],result.at(-1))<=tol) result.pop();
  if(result.length<(closed?3:2)) fail("Không đủ đỉnh hợp lệ.");
  if(closed && signedArea(result)<0) result.reverse();
  return result;
}
function parameter(p,a,b) { const v=sub(b,a); return dot(sub(p,a),v)/dot(v,v); }
function onSegment(p,a,b,tol) {
  const t=parameter(p,a,b);
  return distance(p,mix(a,b,Math.max(0,Math.min(1,t))))<=tol;
}
// Trả giao điểm hữu hạn, hoặc đoạn trùng có chiều dài đáng kể.
function intersection(a,b,c,d,tol) {
  const u=sub(b,a),v=sub(d,c),w=sub(c,a);
  const lu=Math.hypot(...u),lv=Math.hypot(...v),det=cross(u,v);
  if(Math.abs(det)<=Number.EPSILON*lu*lv*8) {
    if(Math.abs(cross(w,u))/lu>tol) return null;
    const t0=parameter(c,a,b),t1=parameter(d,a,b);
    const lo=Math.max(0,Math.min(t0,t1)),hi=Math.min(1,Math.max(t0,t1));
    if((hi-lo)*lu>tol) return {overlap:true};
    if(hi>=lo-tol/lu) return {point:mix(a,b,Math.max(0,Math.min(1,(lo+hi)/2)))};
    return null;
  }
  const t=cross(w,v)/det,s=cross(w,u)/det;
  if(t < -tol/lu || t>1+tol/lu || s < -tol/lv || s>1+tol/lv) return null;
  return {point:mix(a,b,Math.max(0,Math.min(1,t))),proper:t>tol/lu&&t<1-tol/lu&&s>tol/lv&&s<1-tol/lv};
}
function location(p,ring,tol) {
  let inside=false;
  for(const [a,b] of edges(ring)) {
    if(onSegment(p,a,b,tol)) return 0;
    if((a[1]>p[1])!==(b[1]>p[1]) && p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
  }
  return inside?1:-1;
}
function validateSimple(segments,closed,tol,message) {
  for(let i=0;i<segments.length;i++) for(let j=i+1;j<segments.length;j++) {
    const hit=intersection(...segments[i],...segments[j],tol);
    const adjacent=j===i+1 || (closed&&i===0&&j===segments.length-1);
    if(hit && (!adjacent || hit.overlap)) fail(message);
  }
}
function tolerance(tol) {
  if(!Number.isFinite(tol)||tol<=0) fail("Dung sai phải lớn hơn 0.");
}
function nodePool(tol) {
  const points=[];
  return {points, id(p) {
    const i=points.findIndex(q=>distance(p,q)<=tol);
    if(i>=0) return i;
    points.push(p); return points.length-1;
  }};
}
function ordered(ids,pool,a,b) {
  return [...new Set(ids)].sort((i,j)=>parameter(pool.points[i],a,b)-parameter(pool.points[j],a,b));
}
function arc(boundary,from,to) {
  const result=[boundary[from]];
  for(let i=(from+1)%boundary.length;i!==to;i=(i+1)%boundary.length) result.push(boundary[i]);
  result.push(boundary[to]);return result;
}
function worldRing(ids,pool,origin) {
  return ids.map(id=>pool.points[id].map((v,i)=>v+origin[i]));
}
// Dồn đỉnh trong bán kính tol làm diện tích lệch tối đa cỡ tol x chu vi.
function conserve(actual,expected,tol,rings) {
  const around=rings.reduce((s,r)=>s+r.reduce((t,p,i)=>t+Math.hypot(p[0]-r[(i+1)%r.length][0],p[1]-r[(i+1)%r.length][1]),0),0);
  if(!(expected>0)||Math.abs(actual-expected)>Math.max(expected*1e-9,tol*around)) fail("Diện tích không bảo toàn trong dung sai.");
}
// Điểm gần nhất trên ranh trong phạm vi max; ưu tiên đỉnh.
function nearestOnRing(p,boundaryEdges,max) {
  let vertex=null, side=null;
  for(const [a,b] of boundaryEdges) {
    const dv=Math.hypot(p[0]-a[0],p[1]-a[1]);
    if(dv<=max&&(!vertex||dv<vertex.d)) vertex={pt:[...a],d:dv};
    const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)));
    const pt=[a[0]+dx*t,a[1]+dy*t], d=Math.hypot(p[0]-pt[0],p[1]-pt[1]);
    if(d<=max&&(!side||d<side.d)) side={pt,d};
  }
  return vertex&&side&&max<Infinity&&vertex.d<=side.d+max/10?vertex:side; // chỉ lấy đỉnh khi gần như bằng điểm gần nhất
}
export function splitPolygon(ring,line,tol=1e-6) {
  tolerance(tol);
  const origin=ring[0], r=normalize(ring,origin,tol,true), l=normalize(line,origin,tol,false);
  const boundaryEdges=edges(r);
  // Điểm bắt trên nét DGN có thể lệch ranh thửa vài mm - vài cm. Đầu đường cắt cách ranh
  // tối đa 50*tol (5 cm khi tol = 1 mm) thì kéo về ranh rồi nối thêm một chút ra ngoài.
  for(const atStart of [true,false]) {
    const end=atStart?0:l.length-1, p=l[end], q=l[atStart?1:l.length-2];
    if(location(p,r,tol)===-1) continue; // đã ở ngoài: giữ nguyên
    const near=nearestOnRing(p,boundaryEdges,tol*50);
    if(!near) {
      if(location(p,r,tol)===1) {
        const away=nearestOnRing(p,boundaryEdges,Infinity);
        fail(`${atStart?"Điểm đầu":"Điểm cuối"} đường cắt nằm trong thửa, cách ranh ${(away.d/(tol*1000)).toFixed(2)} m. Bấm lên ranh hoặc ra ngoài thửa.`);
      }
      continue;
    }
    // Hướng nối dài: thẳng theo đường cắt; nếu còn rơi vào trong (đỉnh lõm) thì xoay dần.
    const base=Math.atan2(near.pt[1]-q[1],near.pt[0]-q[0]);
    let out=null, turned=false;
    for(let k=0;k<=12&&!out;k++) for(const sign of k?[1,-1]:[1]) {
      const a=base+sign*k*Math.PI/12, c=[near.pt[0]+Math.cos(a)*tol*10,near.pt[1]+Math.sin(a)*tol*10];
      if(location(c,r,tol)===-1) { out=c; turned=k>0; break; }
    }
    if(!out) continue;
    if(turned) { l[end]=near.pt; atStart?l.unshift(out):l.push(out); } else l[end]=out;
  }
  const lineEdges=l.slice(1).map((p,i)=>[l[i],p]);
  validateSimple(boundaryEdges,true,tol,"Ranh thửa tự cắt.");
  validateSimple(lineEdges,false,tol,"Đường cắt tự cắt.");
  if(location(l[0],r,tol)!==-1 || location(l.at(-1),r,tol)!==-1) fail("Đường cắt phải thò ra ngoài hai đầu.");
  const pool=nodePool(tol), boundaryIds=r.map(p=>pool.id(p)), lineIds=l.map(p=>pool.id(p));
  const breaks=boundaryEdges.map((_,i)=>[boundaryIds[i],boundaryIds[(i+1)%r.length]]);
  const cuts=lineEdges.map((_,i)=>[lineIds[i],lineIds[i+1]]);
  const border=new Set(boundaryIds);
  for(let i=0;i<boundaryEdges.length;i++) for(let j=0;j<lineEdges.length;j++) {
    const hit=intersection(...boundaryEdges[i],...lineEdges[j],tol);
    if(!hit) continue;
    if(hit.overlap) fail("Đường cắt chạy trùng ranh thửa.");
    const id=pool.id(hit.point);breaks[i].push(id);cuts[j].push(id);border.add(id);
  }
  const boundary=breaks.flatMap((ids,i)=>ordered(ids,pool,...boundaryEdges[i]).slice(0,-1));
  const path=cuts.flatMap((ids,i)=>ordered(ids,pool,...lineEdges[i]).slice(0,-1));
  path.push(lineIds.at(-1));
  const runs=[];
  let run=null;
  for(let i=0;i+1<path.length;i++) {
    const a=path[i],b=path[i+1];
    if(a===b) continue;
    const where=location(mix(pool.points[a],pool.points[b],0.5),r,Math.min(tol,1e-7));
    if(where===0) fail("Đường cắt quá sát hoặc trùng ranh thửa.");
    if(where===1) {
      if(!run) run=[a];
      run.push(b);
      if(border.has(b)) { runs.push(run);run=null; }
    } else if(run) {runs.push(run);run=null;}
  }
  if(run) runs.push(run);
  if(runs.length!==1) fail(runs.length?"Đường cắt tạo nhiều hơn hai mảnh.":"Đường cắt không đi qua hết thửa.");
  const cut=runs[0], a=boundary.indexOf(cut[0]), b=boundary.indexOf(cut.at(-1));
  if(a<0||b<0||a===b) fail("Đường cắt không đi qua hết thửa.");
  const pieces=[arc(boundary,a,b).concat(cut.slice(1,-1).reverse()),arc(boundary,b,a).concat(cut.slice(1,-1))]
    .map(ids=>worldRing(ids,pool,origin));
  if(pieces.some(p=>ringArea(p)<tol*tol)) fail("Mảnh thửa quá nhỏ.");
  conserve(pieces.reduce((s,p)=>s+ringArea(p),0),ringArea(ring),tol,[ring]);
  return pieces.sort((a,b)=>ringArea(b)-ringArea(a));
}
export function mergePolygons(rings,tol=1e-6) {
  tolerance(tol);
  if(!Array.isArray(rings)||rings.length<2) fail("Cần ít nhất hai thửa.");
  const origin=rings[0][0], local=rings.map(r=>normalize(r,origin,tol,true));
  const pool=nodePool(tol), ids=local.map(r=>r.map(p=>pool.id(p)));
  const segments=local.flatMap((r,owner)=>{
    validateSimple(edges(r),true,tol,"Ranh thửa tự cắt.");
    if(ringArea(r)<tol*tol) fail("Thửa quá nhỏ.");
    return edges(r).map(([a,b],i)=>({a,b,owner,ids:[ids[owner][i],ids[owner][(i+1)%r.length]]}));
  });
  for(let i=0;i<segments.length;i++) for(let j=i+1;j<segments.length;j++){
    const a=segments[i],b=segments[j];if(a.owner===b.owner) continue;
    const hit=intersection(a.a,a.b,b.a,b.b,tol);
    if(hit?.proper) fail("Các thửa chồng lấn nhau.");
    for(const id of b.ids.slice(0,2)) if(onSegment(pool.points[id],a.a,a.b,tol)) a.ids.push(id);
    for(const id of a.ids.slice(0,2)) if(onSegment(pool.points[id],b.a,b.b,tol)) b.ids.push(id);
  }
  const boundary=new Map(), shared=local.map(()=>new Set()), cancelled=new Set();
  for(const seg of segments) {
    const nodes=ordered(seg.ids,pool,seg.a,seg.b);
    for(let k=0;k+1<nodes.length;k++){
      const a=nodes[k],b=nodes[k+1];
      if(a===b) continue;
      const mid=mix(pool.points[a],pool.points[b],0.5);
      if(local.some((r,i)=>i!==seg.owner&&location(mid,r,tol)===1)) fail("Các thửa chồng lấn nhau.");
      const key=a<b?a+":"+b:b+":"+a;
      if(cancelled.has(key)) fail("Các thửa chồng lấn nhau.");
      const prev=boundary.get(key);
      if(!prev) boundary.set(key,{a,b,owner:seg.owner});
      else {
        if(prev.a===a || prev.owner===seg.owner) fail("Các thửa chồng lấn nhau.");
        shared[prev.owner].add(seg.owner);shared[seg.owner].add(prev.owner);
        boundary.delete(key);cancelled.add(key);
      }
    }
  }
  const connected=new Set([0]);
  for(const i of connected) for(const j of shared[i]) connected.add(j);
  if(connected.size!==rings.length) fail("Các thửa không chung cạnh.");
  const next=new Map(), incoming=new Set();
  for(const {a,b} of boundary.values()) {
    if(next.has(a)||incoming.has(b)) fail("Ranh gộp không tạo thành một vòng đơn.");
    next.set(a,b);incoming.add(b);
  }
  if(!next.size) fail("Không có ranh ngoài.");
  const first=next.keys().next().value, loop=[];
  let cur=first;
  do {
    if(!next.has(cur)||loop.length>=next.size) fail("Ranh gộp không khép kín.");
    loop.push(cur);cur=next.get(cur);
  } while(cur!==first);
  if(loop.length!==next.size) fail("Kết quả gộp có lỗ.");
  const result=worldRing(loop,pool,origin);
  conserve(ringArea(result),rings.reduce((s,r)=>s+ringArea(r),0),tol,rings);
  return result;
}
