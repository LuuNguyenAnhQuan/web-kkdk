// Ghép thửa GTP với vùng thửa dựng từ DGN.
// Khoá chính: ThuaDatTopo.elementId = Element ID của đường ranh trong DGN. Vùng nào được dựng từ
//   nhiều đường ranh của thửa GTP nhất thì ghép với thửa đó.
// Khoá phụ: số tờ + số thửa (chữ trên bản đồ, hoặc ThuaDat). Dùng khi khoá chính không ghép được.
// Hàm không sửa dữ liệu gốc của GTP.

export function ghepGtp(doc, result, gtp) {
  const parcels = result.parcels;
  const textById = new Map();
  for (const e of doc.elements) if (e.text !== undefined) textById.set(e.id, e.text.trim());

  // Element ID -> các vùng có cạnh từ đường ranh đó
  const elemToFaces = new Map();
  parcels.forEach((p, i) => {
    for (const e of p.elemIds) {
      let list = elemToFaces.get(e);
      if (!list) elemToFaces.set(e, (list = []));
      list.push(i);
    }
  });

  // 1. Tính điểm từng cặp (thửa GTP, vùng DGN)
  const candidates = [];
  gtp.thua.forEach((t, ti) => {
    const ringSet = new Set(t.ringElems);
    if (!ringSet.size) return;
    const counts = new Map();
    for (const e of ringSet) for (const f of elemToFaces.get(e) || []) counts.set(f, (counts.get(f) || 0) + 1);
    for (const [f, c] of counts) {
      const frac = c / ringSet.size;
      const areaErr = t.dienTich > 0 ? Math.abs(parcels[f].area - t.dienTich) / t.dienTich : 1;
      candidates.push({ ti, f, frac, areaErr });
    }
  });
  candidates.sort((a, b) => (b.frac - a.frac) || (a.areaErr - b.areaErr));

  // 2. Lấy cặp tốt nhất, mỗi thửa và mỗi vùng một lần
  const thuaDone = new Array(gtp.thua.length).fill(false);
  const faceDone = new Array(parcels.length).fill(false);
  const pairs = [];
  for (const c of candidates) {
    if (thuaDone[c.ti] || faceDone[c.f]) continue;
    if (c.frac < 0.5) continue; // phải có ít nhất một nửa đường ranh khớp
    thuaDone[c.ti] = true;
    faceDone[c.f] = true;
    pairs.push({ ...c, method: "elementId" });
  }

  // 3. Khoá phụ: số thửa trên nhãn DGN, chỉ với vùng và thửa chưa ghép, và số thửa duy nhất
  const byNo = new Map();
  parcels.forEach((p, i) => {
    if (faceDone[i] || !p.parcelNo) return;
    if (!byNo.has(p.parcelNo)) byNo.set(p.parcelNo, []);
    byNo.get(p.parcelNo).push(i);
  });
  gtp.thua.forEach((t, ti) => {
    if (thuaDone[ti]) return;
    const list = byNo.get(t.soThuTuThua) || [];
    if (list.length !== 1) return;
    const f = list[0];
    if (faceDone[f]) return;
    thuaDone[ti] = true;
    faceDone[f] = true;
    pairs.push({ ti, f, frac: 0, areaErr: NaN, method: "so_thua" });
  });

  // 4. Gắn kết quả lên vùng
  for (const pr of pairs) {
    const t = gtp.thua[pr.ti];
    const p = parcels[pr.f];
    const labelNo = textById.get(t.labelIds.soThua) || null;
    p.gtp = {
      thuaDatId: t.thuaDatId,
      soHieuToBanDo: t.soHieuToBanDo,
      soThuTuThua: t.soThuTuThua,
      dienTich: t.dienTich,
      diaChi: t.diaChi,
      owners: t.owners,
      loaiDatText: textById.get(t.labelIds.loaiDat) || "",
      // true: nhãn DGN trùng số thửa GTP; false: lệch thật; null: nhãn không còn trong DGN
      labelNoOk: labelNo === null ? null : labelNo === t.soThuTuThua,
    };
    p.matchMethod = pr.method;
    p.matchFrac = pr.frac;
    // Số thửa hiển thị lấy từ GTP (nguồn chính thức); nhãn DGN chỉ để đối chiếu
    p.parcelNoGtp = t.soThuTuThua;
  }

  // 5. Thống kê để kiểm tra
  const matchedRelErr = pairs
    .filter((p) => p.method === "elementId" && gtp.thua[p.ti].dienTich > 0)
    .map((p) => Math.abs(parcels[p.f].area - gtp.thua[p.ti].dienTich) / gtp.thua[p.ti].dienTich)
    .sort((a, b) => a - b);
  const pct = (q) => (matchedRelErr.length ? matchedRelErr[Math.min(matchedRelErr.length - 1, Math.floor(q * matchedRelErr.length))] : null);
  const stats = {
    thuaGtp: gtp.thua.length,
    ghepElementId: pairs.filter((p) => p.method === "elementId").length,
    ghepSoThua: pairs.filter((p) => p.method === "so_thua").length,
    chuaGhep: thuaDone.filter((x) => !x).length,
    vungKhongCoGtp: faceDone.filter((x) => !x).length,
    soThuaLechNhan: pairs.filter((p) => parcels[p.f].gtp.labelNoOk === false).length,
    nhanKhongCoTrongDgn: pairs.filter((p) => parcels[p.f].gtp.labelNoOk === null).length,
    saiSoDienTichMedian: pct(0.5),
    saiSoDienTichP90: pct(0.9),
  };
  return { stats };
}

// Sai số diện tích: thống kê ở trên tính theo mét vuông GTP so với hình học vùng.
// Số tờ dùng để tạo khoá sheet: "<mã xã>-<số tờ>", ví dụ "20662-99".
export function sheetKeyOf(gtp, thua) {
  const xa = gtp.meta?.MaXa || "xa";
  return `${xa}-${thua.soHieuToBanDo || "0"}`;
}
