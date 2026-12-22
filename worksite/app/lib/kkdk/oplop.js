// Bản đồ phụ ốp lên để đối chiếu. Một bảng phân lớp dùng chung cho mọi file ốp;
// file đang khoá giữ nguyên level đang hiển thị. Hàm thuần: chạy được trong Node.

export function createOverlay(name, doc, sharedHidden) {
  const byLevel = new Map();
  for (const e of doc.elements) {
    if (!byLevel.has(e.level)) byLevel.set(e.level, []);
    byLevel.get(e.level).push(e);
  }
  return { name, doc, byLevel, visible: true, locked: false, hidden: new Set(sharedHidden) };
}

// Bật/tắt một nhóm level trên bảng chung: chỉ áp vào các file không khoá.
export function setLevels(overlays, sharedHidden, levels, on) {
  for (const level of levels) {
    for (const set of [sharedHidden, ...overlays.filter((o) => !o.locked).map((o) => o.hidden)]) {
      if (on) set.delete(level); else set.add(level);
    }
  }
}

// Mở khoá thì file theo lại bảng chung.
export function setLocked(overlay, locked, sharedHidden) {
  overlay.locked = locked;
  if (!locked) overlay.hidden = new Set(sharedHidden);
}

// Level có ở bất kỳ file ốp nào.
export function overlayLevels(overlays) {
  const names = new Map();
  for (const { doc, byLevel } of overlays) {
    const known = new Map(doc.levels.map((l) => [l.level, l.name]));
    for (const level of byLevel.keys()) if (!names.has(level)) names.set(level, known.get(level) || `Level ${level}`);
  }
  return [...names].sort((a, b) => a[0] - b[0]);
}

// Đổi UOR của file ốp sang UOR của tờ chính qua toạ độ mét (mỗi file có đơn vị, gốc riêng).
export function converter(from, to) {
  const k = to.uorPerMaster / from.uorPerMaster;
  return (x, y) => [(x - from.goxUor) * k + to.goxUor, (y - from.goyUor) * k + to.goyUor];
}
