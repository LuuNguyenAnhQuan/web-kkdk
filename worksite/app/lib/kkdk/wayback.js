// Danh sách mốc ảnh Wayback, sắp từ cũ đến mới.
export const WAYBACK_CONFIG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
export const WAYBACK_ATTRIBUTION = "Esri, Maxar, Earthstar Geographics";
export function parseWayback(data) {
  const releases=[];
  for(const [id,item] of Object.entries(data || {})) {
    const date=typeof item?.itemTitle==="string" && item.itemTitle.match(/^World Imagery \(Wayback (\d{4}-\d{2}-\d{2})\)$/)?.[1];
    if(!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) continue;
    const template=item.itemURL;
    if(typeof template!=="string" || !["{level}","{row}","{col}"].every(p=>template.includes(p))) continue;
    try {
      const url=new URL(template);
      if(url.protocol!=="https:"||url.host!=="wayback.maptiles.arcgis.com"||url.username||url.password) continue;
    } catch { continue; }
    releases.push({id,date,template});
  }
  releases.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  if(!releases.length) throw new Error("Không có mốc ảnh Esri hợp lệ.");
  return releases;
}
let pending;
export function loadWayback(fetcher=globalThis.fetch) {
  return pending ||= Promise.resolve().then(()=>fetcher(WAYBACK_CONFIG)).then(response=>{
    if(!response.ok) throw new Error("Không tải được danh sách mốc ảnh Esri.");
    return response.json();
  }).then(parseWayback).catch(error=>{ pending=undefined; throw error; }); // lỗi mạng thì lần sau thử lại
}
export function tileUrl(release,x,y,zoom) {
  return release.template.replaceAll("{level}",zoom).replaceAll("{row}",y).replaceAll("{col}",x);
}
