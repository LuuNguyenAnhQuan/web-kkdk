/*!
 * ocr-scan.js — Bộ đọc chữ (OCR) tách riêng từ "Tra cứu Địa danh GIS V5.2"
 * Chạy hoàn toàn trên trình duyệt, không phụ thuộc phần còn lại của app.
 *
 * Gồm 3 phần:
 *   1. OcrScan.createEngine()   — đọc chữ từ ảnh bằng Tesseract.js (thay cho ML Kit chỉ có trên Android).
 *   2. OcrScan.parseCoordinates — bóc tọa độ (VN2000 X/Y, WGS84 thập phân, độ-phút-giây) từ văn bản.
 *   3. OcrScan.parseDocument    — bóc căn cước (CCCD) và giấy chứng nhận quyền sử dụng đất từ văn bản/QR.
 * Phần 2 và 3 là mã gốc của app (PhotoCoordinateParser, DocParser), không đổi logic.
 *
 * Dùng nhanh:
 *   <script src="https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"></script>
 *   <script src="ocr-scan.js"></script>
 *   const ocr = await OcrScan.createEngine({lang: 'vie'});
 *   const r = await ocr.read(fileInputElement.files[0]);   // File | Blob | <img> | <canvas> | URL
 *   OcrScan.parseCoordinates(r.text);                       // [{kind:'vn'|'wgs', a, b, raw, suspect}] (vn: a=X,b=Y mét; wgs: a=lat,b=lng)
 *   OcrScan.parseDocument('cccd', r);                       // thông tin căn cước
 *   await ocr.terminate();
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.OcrScan = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
'use strict';

/* ============ Phần 2: PhotoCoordinateParser (mã gốc photo-coordinate-parser.js) ============ */

const PhotoCoordinateParser = (() => {
    const metric = String.raw`[+-]?(?:\d{1,4}(?:[ .,\u00a0]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
    const decimal = String.raw`[+-]?\d{1,3}[.,]\d+`;
    const degree = String.raw`(\d{1,3})(?:\s*[°º]\s*|\s+)(\d{1,2})(?:\s*['′’]\s*|\s+)(\d{1,2}(?:[.,]\d+)?)\s*["″”]?\s*([NSEW])?`;
    const gap = String.raw`(?:\s*[;|/]\s*|\s*,\s*|\s+)`;
    const format = {
        labelledMetric: new RegExp(String.raw`(?:^|\b)([XY])\s*[:=]?\s*(${metric})\s*m?\s*[,;|]?\s*([XY])\s*[:=]?\s*(${metric})`, 'i'),
        labelledGeo: new RegExp(String.raw`(?:vĩ\s*độ|latitude|lat)\s*[:=]?\s*(${decimal})\s*[,;|]?\s*(?:kinh\s*độ|longitude|lng|lon)\s*[:=]?\s*(${decimal})`, 'i'),
        dms: new RegExp(String.raw`^(?:\s*\d{1,2}[.)]\s+)?${degree}${gap}?${degree}\s*$`, 'i'),
        geo: new RegExp(String.raw`^(?:\s*\d{1,2}[.)]\s+)?(${decimal})${gap}(${decimal})\s*$`),
        vn: new RegExp(String.raw`^(?:\s*\d{1,3}[.)]?\s+)?(${metric})${gap}(${metric})\s*$`),
        single: new RegExp(String.raw`^(?:([XY])\s*[:=]?\s*)?(${metric})\s*m?\s*$`, 'i')
    };

    function number(value, grouped = false) {
        const clean = String(value ?? '').trim().replace(/[ \u00a0]/g, '');
        if (!/^[+-]?\d+(?:[.,]\d+)*$/.test(clean)) return NaN;
        if (!grouped) return Number(clean.replace(',', '.'));
        const dots = clean.lastIndexOf('.');
        const commas = clean.lastIndexOf(',');
        if (/^[+-]?\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(clean)) {
            return Number(clean.replace(/[.,]/g, ''));
        }
        const separator = Math.max(dots, commas);
        return separator < 0 ? Number(clean)
            : Number(clean.slice(0, separator).replace(/[.,]/g, '') + '.' + clean.slice(separator + 1));
    }

    // Dòng ngày/giờ trên ảnh camera GPS (ví dụ "Thứ Ba, 01 Tháng 12,2026", "01/12/2026 18:24") không phải tọa độ.
    function dateLike(line) {
        return /(?<!\p{L})(?:th[ứu]\s*(?:hai|ba|t[ưu]|n[ăa]m|s[áa]u|b[ảa]y)|ch[ủu]\s*nh[ậa]t|th[áa]ng|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?!\p{L})/iu.test(line)
            || /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(line) || /\b\d{1,2}:\d{2}\b/.test(line);
    }

    function inVietnam(lat, lng) {
        return lat >= 8 && lat <= 24 && lng >= 102 && lng <= 118;
    }

    function plausibleMetric(x, y) {
        return x >= 850000 && x <= 2700000 && y >= 100000 && y < 1000000;
    }

    function row(kind, a, b, raw, suspect = false) {
        const valid = kind === 'vn' ? plausibleMetric(a, b) : inVietnam(a, b);
        return {kind, a, b, raw, suspect: suspect || !valid};
    }

    function angle(d, m, s, hemisphere, axis) {
        const sec = number(s);
        if (Number(m) >= 60 || sec >= 60 || (hemisphere && !axis.includes(hemisphere.toUpperCase()))) return NaN;
        return (Number(d) + Number(m) / 60 + sec / 3600) * (/^[SW]$/i.test(hemisphere) ? -1 : 1);
    }

    // VN-2000 múi 3°: X (Bắc) ~ 0,85–2,7 triệu m; Y (Đông, đã cộng 500 km) ~ 0,1–0,85 triệu m.
    const isX = v => v >= 850000 && v <= 2700000;
    const isY = v => v >= 100000 && v < 850000;
    // ML Kit hay đọc O thành 0, l/I thành 1 trong cột số.
    const digitFix = line => line.replace(/(?<![\p{L}])[\dOoIl][\dOoIl.,]{4,}(?![\p{L}])/gu, t => (/\d{3}/.test(t) ? t.replace(/[Oo]/g, '0').replace(/[Il]/g, '1') : t));

    // Gom kết quả bảng VN-2000: hoán X/Y bị đảo, ghép cột X với cột Y khi OCR đọc theo cột,
    // bỏ số hiệu điểm / chiều dài cạnh, bỏ điểm cuối trùng điểm đầu (điểm khép).
    const val = r => (Number.isFinite(r.a) ? r.a : r.b);
    function tidy(rows, mode) {
        if (mode === 'wgs') return rows;
        const metricRows = rows.filter(r => r.kind === 'vn');
        const pairs = metricRows.filter(r => Number.isFinite(r.a) && Number.isFinite(r.b));
        const singles = metricRows.filter(r => !(Number.isFinite(r.a) && Number.isFinite(r.b)));
        if (mode !== 'vn' && !pairs.some(r => !r.suspect) && singles.filter(r => isX(val(r))).length < 2) return rows;
        for (const r of pairs) if (isY(r.a) && isX(r.b)) { [r.a, r.b] = [r.b, r.a]; r.suspect = !plausibleMetric(r.a, r.b); }
        const xs = singles.map(val).filter(isX), ys = singles.map(val).filter(isY);
        const out = rows.filter(r => r.kind !== 'vn' || (Number.isFinite(r.a) && Number.isFinite(r.b)));
        let warning = '';
        if (xs.length && ys.length) {
            const n = Math.min(xs.length, ys.length);
            for (let i = 0; i < n; i++) out.push(row('vn', xs[i], ys[i], `${xs[i]} ${ys[i]}`, xs.length !== ys.length));
            if (xs.length !== ys.length) warning = `Cột X có ${xs.length} số, cột Y có ${ys.length} số: có thể ghép lệch. Soát từng điểm với ảnh.`;
        } else if (xs.length || ys.length) {
            for (const v of xs) out.push(row('vn', v, NaN, String(v), true));
            for (const v of ys) out.push(row('vn', NaN, v, String(v), true));
        }
        const vn = out.filter(r => r.kind === 'vn');
        const first = vn[0], last = vn[vn.length - 1];
        let closed = false;
        if (vn.length > 2 && Math.abs(first.a - last.a) < 0.02 && Math.abs(first.b - last.b) < 0.02) { out.splice(out.lastIndexOf(last), 1); closed = true; }
        out.warning = warning;
        out.closed = closed;
        return out;
    }

    function parse(text, mode = 'auto') {
        return tidy(parseLines(text, mode), mode);
    }

    function parseLines(text, mode = 'auto') {
        const lines = String(text).replace(/\u2033/g, '"').replace(/\u2032/g, "'").normalize('NFKC').replace(/\r/g, '').split('\n')
            .map(line => digitFix(line.replace(/^[\s•]+|[\s•]+$/g, ''))).filter(Boolean);
        const rows = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const next = lines[i + 1];
            const pair = next && /^[XY]\s*[:=]/i.test(line) && /^[XY]\s*[:=]/i.test(next);
            const metricText = pair ? line + ' ' + next : line;
            let match;
            if (mode !== 'wgs' && (match = metricText.match(format.labelledMetric)) &&
                match[1].toUpperCase() !== match[3].toUpperCase()) {
                const ordered = match[1].toUpperCase() === 'X' ? [match[2], match[4]] : [match[4], match[2]];
                rows.push(row('vn', ...ordered.map(value => number(value, true)), metricText));
                if (pair) i++;
            } else if (mode !== 'vn' && (match = line.match(format.dms))) {
                rows.push(row('wgs', angle(...match.slice(1, 5), 'NS'), angle(...match.slice(5, 9), 'EW'), line));
            } else if (mode !== 'vn' && (match = line.match(format.labelledGeo) || line.match(format.geo))) {
                rows.push(row('wgs', number(match[1]), number(match[2]), line));
            } else if (mode !== 'wgs' && (match = line.match(format.vn))) {
                rows.push(row('vn', number(match[1], true), number(match[2], true), line));
            } else if ((match = line.match(format.single)) && (match[1] || /\d{2}/.test(match[2]))) {
                const kind = mode === 'vn' || (mode === 'auto' && (match[1] || number(match[2], true) >= 1000)) ? 'vn' : 'wgs';
                const second = /^Y$/i.test(match[1]) || (kind === 'wgs' && number(match[2]) >= 100);
                const value = number(match[2], kind === 'vn');
                rows.push(row(kind, second ? NaN : value, second ? value : NaN, line, true));
            } else if (!dateLike(line) && /[0-9]{2}/.test(line) && /[.,°]|(?:lat|lng|lon|[xy])\s*[:=]/i.test(line)) {
                rows.push(row(mode === 'vn' || /^[XY]\s*[:=]/i.test(line) ? 'vn' : 'wgs', NaN, NaN, line, true));
            }
        }
        return rows;
    }

    // ---------- Link vị trí (Google Maps) ----------
    const LINK = /https?:\/\/[^\s<>"']+/i;
    const SHORT_HOSTS = /^(?:maps\.app\.goo\.gl|goo\.gl|g\.co)$/i;
    function linkIn(text) { const m = String(text || '').match(LINK); return m ? m[0].replace(/[),.;]+$/, '') : ''; }
    function googleHost(host) {
        const h = String(host || '').toLowerCase();
        return SHORT_HOSTS.test(h) || ['google.com', 'google.com.vn'].some(d => h === d || h.endsWith('.' + d));
    }
    // Tọa độ trong link / trang Google Maps. Ưu tiên ghim chính xác (!3d!4d), rồi q=, /search/, /place/; @ chỉ là tâm khung nhìn (gần đúng).
    function fromLink(text) {
        let t = String(text || '');
        for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(t.replace(/\+/g, ' ')); if (d === t) break; t = d; } catch { break; } }
        const num = String.raw`(-?\d{1,3}\.\d{3,})`;
        const tests = [
            ['ghim', new RegExp(String.raw`!3d${num}!4d${num}`)],
            ['ghim', new RegExp(String.raw`[?&](?:q|query|destination|daddr|markers)=(?:loc:)?\s*${num}\s*,\s*${num}`)],
            ['ghim', new RegExp(String.raw`/(?:search|place|dir/[^/]*)/\s*${num}\s*,\s*${num}`)],
            ['tâm bản đồ', new RegExp(String.raw`[?&](?:center|ll)=${num}\s*,\s*${num}`)],
            ['tâm bản đồ', new RegExp(String.raw`@${num},${num}`)]
        ];
        const hit = list => {
            for (const [source, re] of list) {
                const m = t.match(re);
                if (m && inVietnam(Number(m[1]), Number(m[2]))) return {lat: Number(m[1]), lng: Number(m[2]), approx: source !== 'ghim', source};
            }
            return null;
        };
        const exact = hit(tests.filter(([k]) => k === 'ghim'));
        if (exact) return exact;
        // /place/10°51'07.7"N+106°35'45.0"E hoặc tọa độ dán thẳng.
        for (const line of t.split(/[\n/]|(?=https?:)/)) {
            // Đoạn "@lat,lng" chỉ là tâm khung nhìn: để nhóm "tâm bản đồ" (gần đúng) xử lý.
            if (line.includes('@')) continue;
            const r = parseLines(line.replace(/\s+/g, ' ').trim(), 'wgs').find(x => !x.suspect);
            if (r) return {lat: r.a, lng: r.b, approx: false, source: 'ghim'};
        }
        return hit(tests.filter(([k]) => k !== 'ghim'));
    }

    return Object.freeze({parse, number, inVietnam, plausibleMetric, isX, isY, linkIn, googleHost, fromLink, SHORT_HOSTS});
})();

/* ============ Phần 3: DocParser (mã gốc doc-parser.js) ============ */

// Bóc thông tin căn cước (mã QR hoặc chữ) và giấy chứng nhận quyền sử dụng đất (chữ ML Kit).
// Chạy hoàn toàn trên máy. Chữ ML Kit hay mất dấu tiếng Việt nên nhãn được so khớp sau khi bỏ dấu.
const DocParser = (() => {
    // Bỏ dấu từng ký tự để chuỗi gập có cùng độ dài với chuỗi gốc (cắt giá trị theo vị trí).
    function fold(text) {
        let out = '';
        for (const ch of text) {
            const base = ch === 'đ' || ch === 'Đ' ? 'd' : ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
            out += (base.length === ch.length ? base : ch).toLowerCase();
        }
        return out;
    }

    function prepare(text) {
        const original = String(text || '').normalize('NFC').replace(/\r/g, '').replace(/[ \t ]+/g, ' ');
        return {original, folded: fold(original)};
    }

    function clean(value) {
        return String(value || '').replace(/\s+/g, ' ').replace(/^[\s:;,.\-–]+|[\s;,\-–]+$/g, '').trim();
    }

    // Lấy giá trị sau nhãn (regex viết không dấu), dừng ở xuống dòng hoặc nhãn kế tiếp.
    function after(doc, label, stop = /\n|;|$/) {
        const re = new RegExp(label, 'i');
        const m = re.exec(doc.folded);
        if (!m) return '';
        const start = m.index + m[0].length;
        const rest = doc.folded.slice(start);
        const s = stop.exec(rest);
        const end = start + (s ? s.index : rest.length);
        return clean(doc.original.slice(start, end));
    }

    function number(value) {
        const s = String(value || '').replace(/\s/g, '').replace(/m2|m²|m$/i, '');
        if (!s) return null;
        // 1.234,5 hoặc 1234,5 hoặc 1,234.5
        let n;
        if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'));
        else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) n = Number(s.replace(/,/g, ''));
        else n = Number(s.replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    }

    function ddmmyyyy(raw) {
        const s = String(raw || '').replace(/\D/g, '');
        if (s.length !== 8) return '';
        const d = +s.slice(0, 2), m = +s.slice(2, 4), y = +s.slice(4);
        if (d < 1 || d > 31 || m < 1 || m > 12 || y < 1900 || y > 2100) return '';
        return `${s.slice(0, 2)}/${s.slice(2, 4)}/${s.slice(4)}`;
    }

    function titleCase(name) {
        return clean(name).toLocaleLowerCase('vi').replace(/(^|\s)(\p{L})/gu, (m, sp, ch) => sp + ch.toLocaleUpperCase('vi'));
    }

    // ---------- Căn cước ----------

    // QR trên CCCD gắn chip: số CCCD|số CMND cũ|Họ tên|ngày sinh ddmmyyyy|giới tính|địa chỉ|ngày cấp ddmmyyyy[|...]
    function cccdFromQr(value) {
        const parts = String(value || '').split('|');
        if (parts.length < 7 || !/^\d{12}$/.test(parts[0].trim())) return null;
        const birth = ddmmyyyy(parts[3]);
        const sex = fold(parts[4]).trim();
        return {
            source: 'qr', soGiayTo: parts[0].trim(), cmndCu: /^\d{9}$/.test(parts[1].trim()) ? parts[1].trim() : '',
            hoTen: clean(parts[2]).toLocaleUpperCase('vi'), ngaySinh: birth, namSinh: birth ? Number(birth.slice(-4)) : null,
            gioiTinh: sex === 'nam' ? 1 : sex === 'nu' ? 0 : null, diaChi: clean(parts[5]), ngayCap: ddmmyyyy(parts[6]),
            loaiGiayTo: 'CCCD'
        };
    }

    // Dự phòng khi không đọc được QR: bóc chữ mặt trước/sau thẻ.
    function cccdFromText(text) {
        const doc = prepare(text);
        const id = /(?:^|\D)(\d{12})(?!\d)/.exec(doc.original);
        const name = after(doc, /(?:ho\s*(?:va|,)?\s*ten|full\s*name)[^:\n]*:?\s*\n?/, /\n/);
        const birthRaw = after(doc, /(?:ngay\s*(?:,|thang\s*nam)?\s*sinh|date\s*of\s*birth)[^:\n]*:\s*/, /\n/);
        const birth = ddmmyyyy(birthRaw);
        const sexRaw = fold(after(doc, /(?:gioi\s*tinh|sex)[^:\n]*:\s*/, /\s|\n/));
        const address = after(doc, /(?:noi\s*thuong\s*tru|noi\s*cu\s*tru|place\s*of\s*residence)[^:\n]*:\s*/, /\n(?:co\s*gia\s*tri|date\s*of\s*expiry|ngay|\d)/);
        const issued = ddmmyyyy(after(doc, /(?:ngay\s*,?\s*thang\s*,?\s*nam\s*(?:cap)?|date\s*of\s*issue)[^:\n\d]*:?\s*/, /\n/));
        if (!id && !name) return null;
        return {
            source: 'chu', soGiayTo: id ? id[1] : '', cmndCu: '', hoTen: clean(name).toLocaleUpperCase('vi'), ngaySinh: birth,
            namSinh: birth ? Number(birth.slice(-4)) : null, gioiTinh: /^nam/.test(sexRaw) ? 1 : /^nu/.test(sexRaw) ? 0 : null,
            diaChi: address, ngayCap: issued, loaiGiayTo: 'CCCD'
        };
    }

    function cccd(text, qrValues = []) {
        for (const value of qrValues || []) {
            const found = cccdFromQr(value);
            if (found) return found;
        }
        return cccdFromText(text);
    }

    const pad2 = n => String(n).padStart(2, '0');
    function dmy(d, m, y) {
        d = +d; m = +m; y = +y;
        if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100)) return '';
        return `${pad2(d)}/${pad2(m)}/${y}`;
    }

    // Dòng MRZ mặt sau CCCD/căn cước gắn chip (ICAO 9303, 3 dòng × 30 ký tự):
    // IDVNM + 9 số cuối + số kiểm + 12 số CCCD … / YYMMDD sinh + kiểm + M|F + YYMMDD hết hạn + kiểm + VNM / HO<<TEN<DEM
    function mrz(text) {
        const lines = String(text || '').toUpperCase().split('\n').map(l => l.replace(/\s+/g, '').replace(/[«‹]/g, '<'));
        let id = '', birth = '', sex = null, name = '';
        for (let i = 0; i < lines.length; i++) {
            const l1 = /^[1I]DVNM([0-9O]{9})[0-9O]([0-9O]{12})/.exec(lines[i]);
            if (l1) id = l1[2].replace(/O/g, '0');
            const l2 = /([0-9O]{6})[0-9O]([MF<])[0-9O]{6}[0-9O]VNM/.exec(lines[i]);
            if (l2) {
                const s = l2[1].replace(/O/g, '0');
                const yy = +s.slice(0, 2), now = new Date().getFullYear() % 100;
                birth = dmy(s.slice(4, 6), s.slice(2, 4), (yy > now ? 1900 : 2000) + yy);
                sex = l2[2] === 'M' ? 1 : l2[2] === 'F' ? 0 : null;
                const l3 = lines[i + 1] && /^([A-Z]+(?:<[A-Z]+)*)<<([A-Z]+(?:<[A-Z]+)*)<*$/.exec(lines[i + 1]);
                if (l3) name = (l3[1] + ' ' + l3[2]).replace(/</g, ' ');
            }
        }
        return id || birth ? {soGiayTo: id, ngaySinh: birth, gioiTinh: sex, hoTenKhongDau: name} : null;
    }

    // Nơi cấp theo dòng chức danh / cơ quan in ở mặt sau.
    function issuer(doc) {
        const f = doc.folded;
        if (/quan\s*ly\s*hanh\s*chinh\s*ve\s*trat\s*tu\s*xa\s*hoi|administrative\s*management\s*of\s*social\s*order/.test(f))
            return 'Cục Cảnh sát quản lý hành chính về trật tự xã hội';
        if (/dkql\s*cu\s*tru|dang\s*ky\s*,?\s*quan\s*ly\s*cu\s*tru|dlqg\s*ve\s*dan\s*cu/.test(f))
            return 'Cục Cảnh sát ĐKQL cư trú và DLQG về dân cư';
        if (/bo\s*cong\s*an|ministry\s*of\s*public\s*security/.test(f)) return 'Bộ Công an';
        // CMND: "GIÁM ĐỐC CA TỈNH QUẢNG NGÃI" → Công an tỉnh Quảng Ngãi.
        const m = /giam\s*doc\s*(?:ca|cong\s*an)\s+((?:tinh|thanh\s*pho|tp\.?)\s+[a-z\s.]+?)\s*(?:\n|$)/.exec(f);
        if (m) {
            const start = m.index + m[0].indexOf(m[1]);
            return 'Công an ' + titleCase(doc.original.slice(start, start + m[1].length)).replace(/^Tp\.?\s/, 'thành phố ').replace(/^(Tỉnh|Thành Phố)/, s => s.toLowerCase());
        }
        return '';
    }

    // Mặt sau: ngày cấp, nơi cấp, MRZ; thẻ căn cước 2024 còn có nơi cư trú và mã QR ở mặt sau.
    function cccdBack(text, qrValues = []) {
        for (const value of qrValues || []) {
            const found = cccdFromQr(value);
            if (found) {
                const doc = prepare(text);
                return {...found, noiCap: issuer(doc) || 'Bộ Công an', source: 'qr'};
            }
        }
        const doc = prepare(text);
        let issued = '';
        const re = /(ngay\s*,?\s*thang\s*,?\s*nam[^\n\d]{0,40}?|date\s*of\s*issue[^\n\d]{0,10}?)(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})/g;
        for (let m; (m = re.exec(doc.folded));) {
            if (/het\s*han|expiry/.test(m[1])) continue;
            issued = dmy(m[2], m[3], m[4]);
            if (issued) break;
        }
        if (!issued) {
            const c = /ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})\s*nam\s*(\d{4})/.exec(doc.folded);
            if (c) issued = dmy(c[1], c[2], c[3]);
        }
        const address = after(doc, /(?:noi\s*thuong\s*tru|noi\s*cu\s*tru|place\s*of\s*residence)[^:\n]*:\s*/,
            /\n(?:co\s*gia\s*tri|date|ngay|noi\s*dang\s*ky|place\s*of\s*birth|idvnm|\d)/);
        const place = issuer(doc);
        const machine = mrz(text);
        if (!issued && !place && !machine && !address) return null;
        return {
            source: machine ? 'mrz' : 'chu', ngayCap: issued, noiCap: place, diaChi: address,
            soGiayTo: machine?.soGiayTo || '', ngaySinh: machine?.ngaySinh || '', gioiTinh: machine?.gioiTinh ?? null,
            hoTenKhongDau: machine?.hoTenKhongDau || ''
        };
    }

    // Gộp mặt trước + mặt sau thành một người. QR (ở mặt nào) đáng tin nhất; chữ OCR chỉ điền chỗ còn trống.
    function cccdMerge(front, back) {
        if (!front && !back) return null;
        const out = {soGiayTo: '', cmndCu: '', hoTen: '', ngaySinh: '', namSinh: null, gioiTinh: null, diaChi: '', ngayCap: '', noiCap: '', loaiGiayTo: 'CCCD'};
        const put = (from, force) => {
            for (const k of Object.keys(out)) {
                const v = from?.[k];
                if (v === null || v === undefined || v === '') continue;
                if (force || out[k] === null || out[k] === '') out[k] = v;
            }
        };
        const qrFirst = back?.source === 'qr' && front?.source !== 'qr';
        if (qrFirst) { put(back, true); put(front, false); } else { put(front, true); put(back, false); }
        if (back?.noiCap) out.noiCap = back.noiCap;
        if (!out.hoTen && back?.hoTenKhongDau) out.hoTen = back.hoTenKhongDau;
        if (!out.namSinh && out.ngaySinh) out.namSinh = Number(out.ngaySinh.slice(-4));
        if (!out.soGiayTo && !out.hoTen) return null;
        const warn = [];
        if (front?.soGiayTo && back?.soGiayTo && front.soGiayTo !== back.soGiayTo)
            warn.push(`Số trên hai mặt khác nhau (${front.soGiayTo} / ${back.soGiayTo}) — có thể chụp 2 thẻ khác nhau`);
        if (front?.ngaySinh && back?.ngaySinh && front.ngaySinh !== back.ngaySinh)
            warn.push(`Ngày sinh hai mặt khác nhau (${front.ngaySinh} / ${back.ngaySinh})`);
        return {...out, source: front?.source === 'qr' || back?.source === 'qr' ? 'qr' : 'chu',
            matTruoc: front?.source || '', matSau: back?.source || '', canhBao: warn};
    }

    // ---------- Giấy chứng nhận ----------

    const LAND = [
        ['ONT', /dat\s*o\s*(?:tai\s*)?nong\s*thon|\bont\b/], ['ODT', /dat\s*o\s*(?:tai\s*)?do\s*thi|\bodt\b/],
        ['LUC', /chuyen\s*trong\s*lua|\bluc\b/], ['LUK', /lua\s*nuoc\s*con\s*lai|\bluk\b/], ['LUN', /lua\s*nuong|\blun\b/],
        ['BHK', /bang\s*trong\s*cay\s*hang\s*nam|\bbhk\b/], ['NHK', /nuong\s*ray\s*trong\s*cay\s*hang\s*nam|\bnhk\b/],
        ['CLN', /trong\s*cay\s*lau\s*nam|\bcln\b/], ['RSX', /rung\s*san\s*xuat|\brsx\b/], ['RPH', /rung\s*phong\s*ho|\brph\b/],
        ['NTS', /nuoi\s*trong\s*thuy\s*san|\bnts\b/], ['NKH', /nong\s*nghiep\s*khac|\bnkh\b/], ['SKC', /co\s*so\s*san\s*xuat\s*phi\s*nong\s*nghiep|\bskc\b/],
        ['TMD', /thuong\s*mai,?\s*dich\s*vu|\btmd\b/],
        // Cách gọi cũ trên bìa đỏ 1989–2004 (không có mã): đoán gần đúng, người dùng xác nhận ở form.
        ['ONT', /\bdat\s*o\b|\btho\s*cu\b|\bthổ\s*cư\b/], ['LUC', /\blua\b/], ['BHK', /\bmau\b|hoa\s*mau/], ['CLN', /\bvuon\b/]
    ];

    function landCode(text) {
        const f = fold(text);
        for (const [code, re] of LAND) if (re.test(f)) return code;
        return '';
    }

    // "Đất ở tại nông thôn: 100 m²; Đất trồng cây lâu năm: 50,5 m²" → [{mdsd, dienTich}]
    function landUses(value) {
        const items = [];
        // "Đất ở: 100,0 m2   Đất vườn: 97,5 m2" cùng một dòng: tách sau mỗi "m2".
        for (const piece of String(value || '').split(/[;\n+]|,(?=\s*\D)|(?<=\d\s?m\s?2|\d\s?m²)\s+(?=\S)/i)) {
            const code = landCode(piece);
            if (!code) continue;
            const area = /(\d[\d.,]*)\s*m/i.exec(piece);
            if (!items.some(item => item.mdsd === code)) items.push({mdsd: code, ten: clean(piece.replace(/(\d[\d.,]*)\s*m.*$/i, '')), dienTich: area ? number(area[1]) : null});
        }
        if (!items.length && clean(value)) items.push({mdsd: '', ten: clean(value), dienTich: null});
        return items.slice(0, 4);
    }

    // ---------- Bìa đỏ 1989–2004: phần lớn viết tay, một giấy nhiều thửa ----------
    // Đọc tạm theo chữ OCR: lấy hộ, tổng diện tích, địa chỉ, số vào sổ; dòng bảng nào tách được thì lấy, còn lại ghi vào ghi chú.
    // "Được quyền sử dụng 5103 m²" (bìa đỏ cũ) khác "Thửa đất được quyền sử dụng" (mẫu 2004–2009, bìa in).
    // Số vào sổ "…QSDĐ/…" có cả ở mẫu 2004–2009 nên không dùng làm dấu hiệu.
    function isOld(f) { return /theo\s*bang\s*liet\s*ke|duoc\s*quyen\s*su\s*dung\s*:?\s*\d|phan\s*ghi\s*them/.test(f); }

    // Nhận dạng mẫu giấy theo dấu hiệu chữ in (xem phan-tich-mau-GCN.md mục 6). Mẫu in rõ dấu hiệu được xét trước bìa đỏ viết tay.
    function kindOf(f) {
        if (/quyen\s*so\s*huu\s*nha\s*o\s*va\s*quyen\s*su\s*dung\s*dat\s*o/.test(f)) return 'bia-hong-1994-2009';
        if (/thua\s*dat\s*duoc\s*quyen\s*su\s*dung|ten\s*nguoi\s*su\s*dung\s*dat/.test(f)) return '2004-2009';
        if (isOld(f)) return '1989-2004';
        if (/thong\s*tin\s*thua\s*dat/.test(f)) return '2024';
        if (/nha\s*o\s*va\s*tai\s*san\s*khac\s*gan\s*lien/.test(f)) return '2009-2024';
        return '';
    }

    // Dựng lại dòng theo vị trí chữ (ML Kit hay tách chữ in và chữ viết tay, hoặc từng cột bảng, thành khối riêng).
    // boxes: [[[chữ, trái, trên, phải, dưới], …] mỗi dòng ML Kit]. Ảnh chụp nghiêng: ước độ dốc từ các dòng nhiều chữ rồi xoay bù.
    function rowsFromBoxes(boxes) {
        const words = [], slopes = [];
        for (const line of Array.isArray(boxes) ? boxes : []) {
            const ws = (Array.isArray(line) ? line : []).filter(w => Array.isArray(w) && w.length >= 5 && String(w[0]).trim());
            if (ws.length >= 2) {
                const a = ws[0], b = ws[ws.length - 1];
                const dx = (b[1] + b[3]) / 2 - (a[1] + a[3]) / 2;
                if (dx > 40) slopes.push(((b[2] + b[4]) / 2 - (a[2] + a[4]) / 2) / dx);
            }
            for (const w of ws) words.push({t: String(w[0]), x: (w[1] + w[3]) / 2, y: (w[2] + w[4]) / 2, h: Math.max(1, w[4] - w[2]), l: w[1]});
        }
        if (!words.length) return [];
        slopes.sort((a, b) => a - b);
        const slope = slopes.length ? slopes[slopes.length >> 1] : 0;
        const hs = words.map(w => w.h).sort((a, b) => a - b), mh = hs[hs.length >> 1];
        for (const w of words) w.y2 = w.y - slope * w.x;
        words.sort((a, b) => a.y2 - b.y2);
        const rows = [];
        for (const w of words) {
            const row = rows[rows.length - 1];
            if (row && Math.abs(w.y2 - row.y) <= 0.55 * mh) { row.w.push(w); row.y = row.w.reduce((s, v) => s + v.y2, 0) / row.w.length; }
            else rows.push({y: w.y2, w: [w]});
        }
        return rows.map(r => r.w.sort((a, b) => a.l - b.l).map(w => w.t).join(' '));
    }

    const oldTermDate = /^(?:0?[1-9]|1[0-2])\s*\/\s*(?:19|20)\d{2}$/;

    // Một dòng bảng bìa đỏ: tờ | thửa (665b, 476/2) | diện tích | mục đích | thời hạn.
    function tableRow(line) {
        const f = fold(line);
        const m = /^\s*(\d{1,3})(?:\s*\|\s*|\s*[,.]?\s+)(\d{1,5}(?:\s*\/\s*\d{1,4})?(?:\s?[a-z])?)(?:\s*\|\s*|\s*,?\s+)(\d[\d.,]*)(?!\s*\/)\s*(?:m\s*2|m²)?(?=\s|\||$)\s*\|?\s*(.*)$/.exec(f);
        if (!m || oldTermDate.test(m[2])) return null;
        const rest = clean(line.slice(line.length - m[4].length).replace(/\|/g, ' '));
        const han = /lâu\s*dài|lau\s*dai|\d{1,2}\s*\/\s*\d{4}|\d{4}/i.exec(rest);
        const mucDich = clean(han ? rest.slice(0, han.index) : rest);
        return {soTo: Number(m[1]), soThua: /^\d+$/.test(m[2].replace(/\s/g, '')) ? Number(m[2]) : m[2].replace(/\s/g, ''),
            dienTich: number(m[3]), mucDich, thoiHan: !han ? '' : /^lau\s*dai$/.test(fold(clean(han[0]))) ? 'Lâu dài' : clean(han[0]).replace(/\s*\/\s*/, '/')};
    }

    function tableFromBoxes(boxes) {
        const words = [], slopes = [];
        for (const line of Array.isArray(boxes) ? boxes : []) {
            if (!Array.isArray(line)) continue;
            const items = line.filter(w => Array.isArray(w) && w.length >= 5 && typeof w[0] === 'string' && w[0].trim()
                && w.slice(1, 5).every(Number.isFinite) && w[3] > w[1] && w[4] > w[2])
                .map(([t, l, top, r, bottom]) => ({t, l, r, h: bottom - top, y: (top + bottom) / 2, x: (l + r) / 2}))
                .sort((a, b) => a.x - b.x);
            if (!items.length) continue;
            const first = items[0], last = items[items.length - 1];
            if (last.x - first.x > 40) slopes.push((last.y - first.y) / (last.x - first.x));
            words.push(...items);
        }
        if (!words.length) return [];
        slopes.sort((a, b) => a - b);
        const slope = slopes[slopes.length >> 1] || 0;
        const heights = words.map(w => w.h).sort((a, b) => a - b);
        const h = heights[heights.length >> 1];
        for (const w of words) w.y -= slope * w.x;
        words.sort((a, b) => a.y - b.y);
        const rows = [];
        for (const w of words) {
            const row = rows[rows.length - 1];
            if (row && Math.abs(w.y - row.y) <= 0.55 * h) row.words.push(w);
            else rows.push({y: w.y, words: [w]});
        }

        // Dùng các nhãn tiêu đề làm mốc. Cột ghi thêm (nếu có) nằm sau thời hạn.
        const labels = [/^(?:so (?:hieu )?)?to(?: ban do)?$/, /^(?:so (?:thu tu )?)?thua(?: dat)?$/, /^dien tich(?: m ?[2²])?$/,
            /^muc dich(?: su dung)?$/, /^thoi han(?: su dung)?$/, /^(?:phan )?ghi (?:them|chu)$/];
        function headerColumns(headerWords) {
            const groups = [];
            for (const w of headerWords.slice().sort((a, b) => a.l - b.l)) {
                const group = groups[groups.length - 1];
                if (group && w.l - group.r <= 0.7 * h) {
                    group.r = Math.max(group.r, w.r);
                    group.words.push(w);
                } else groups.push({l: w.l, r: w.r, words: [w]});
            }
            for (const group of groups) {
                const label = group.words.sort((a, b) => Math.abs(a.y - b.y) <= 0.55 * h ? a.x - b.x : a.y - b.y)
                    .map(w => w.t).join(' ');
                group.label = clean(fold(label).replace(/[().:]/g, ' '));
            }
            const columns = labels.map(re => groups.find(group => re.test(group.label)));
            const found = columns.filter(Boolean);
            return columns.slice(0, 5).every(Boolean) && found.every((c, i) => !i || c.l > found[i - 1].r) ? found : [];
        }
        let end = -1, columns = [];
        for (let i = 0; i < rows.length && !columns.length; i++) {
            columns = headerColumns(rows[i].words);
            if (columns.length) { end = i; break; }
            const next = rows[i + 1];
            if (next && next.y - rows[i].y <= 2.5 * h) {
                columns = headerColumns(rows[i].words.concat(next.words));
                if (columns.length) { end = i + 1; break; }
            }
        }
        if (end < 0) return [];

        const splits = columns.slice(1).map((c, i) => (columns[i].r + c.l) / 2);
        const result = [];
        let previousParcel = null, previousY = 0;
        for (const row of rows.slice(end + 1)) {
            const cells = Array.from({length: columns.length}, () => []);
            const sorted = row.words.slice().sort((a, b) => a.x - b.x);
            for (const w of sorted) {
                const col = splits.findIndex(x => w.x < x);
                cells[col < 0 ? splits.length : col].push(w.t);
            }
            const values = cells.map(cell => cell.join(' ').trim());
            const [sheet, parcel, area, use, term] = values;
            if (previousParcel && use && values.every((value, i) => i === 3 || !value) && row.y - previousY <= 3 * h) {
                const usage = fold(use).replace(/\s+/g, ' ');
                if (!/\bngay\b.{0,32}\bthang\b|\b(?:u(?:y|i) ban|ubnd|tong dien tich)\b/.test(usage)) {
                    previousParcel.mucDich = [previousParcel.mucDich, use].filter(Boolean).join(' ');
                    previousY = row.y;
                    continue;
                }
            }
            previousParcel = null;
            const thua = parcel.toLowerCase().replace(/\s*\/\s*/g, '/').replace(/(\d)\s+([a-z])$/, '$1$2');
            const dt = /^(\d[\d.,]*)\s*(?:m\s*[2²]|m)?$/i.exec(area.replace(/\s*([,.])\s*/g, '$1'));
            if (!/^\d{1,3}$/.test(sheet) || !/^\d{1,5}(?:\/\d{1,4})?[a-z]?$/.test(thua) || oldTermDate.test(thua) || !dt) continue;
            const dienTich = number(dt[1]);
            if (dienTich == null) continue;
            previousParcel = {soTo: Number(sheet), soThua: /^\d+$/.test(thua) ? Number(thua) : thua, dienTich, mucDich: use, thoiHan: term};
            previousY = row.y;
            result.push(previousParcel);
        }
        // Chuẩn hoá sau khi ghép các dòng của cùng một ô mục đích.
        for (const parcel of result) {
            const use = parcel.mucDich, term = parcel.thoiHan;
            const usage = use.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
            // Chấp nhận mất dấu và các nhầm OCR đã biết, đồng thời giữ các từ có dấu khác nghĩa.
            parcel.mucDich = /^(?:[đd][ấâa]t |tr[ồôo]ng )?(?:l[úu]a|1ua|l[úu]c)$/.test(usage) ? 'lúa'
                : /^(?:[đd][ấâa]t )?m[àa]u$/.test(usage) ? 'đất màu'
                : /^[đd][ấâa]t [ởơo]\s*(?:\+|v[àa])\s*(?:[đd][ấâa]t )?v[ưu][ờơo]n$/.test(usage) ? 'đất ở + đất vườn'
                : /^[đd][ấâa]t [ởơo]$/.test(usage) ? 'đất ở'
                : /^(?:[đd][ấâa]t )?v[ưu][ờơo]n$/.test(usage) ? 'đất vườn' : use;
            parcel.thoiHan = /^l[âa]u\s*d[àa][i1l]$/i.test(term.normalize('NFC')) ? 'Lâu dài'
                : oldTermDate.test(term) ? term.replace(/\s/g, '').replace(/^0/, '') : term;
        }
        return result;
    }

    // Ngày ký cấp giấy: dòng "…, ngày 15 tháng 01 năm 1999" (lấy lần xuất hiện cuối trên trang).
    function issueDate(f) {
        const re = /ngay[\s.]*(\d{1,2})[\s.]*thang[\s.]*(\d{1,2})[\s.]*nam[\s.]*((?:19|20)\d\d)/g;
        let m, last = null;
        while ((m = re.exec(f))) last = m;
        if (!last) return '';
        const d = +last[1], mo = +last[2];
        return d >= 1 && d <= 31 && mo >= 1 && mo <= 12 ? `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}/${last[3]}` : '';
    }

    function gcnOld(text, boxes) {
        // Dòng dựng theo vị trí giữ được "Hộ : <tên viết tay>" trên cùng một dòng; thiếu vị trí thì dùng chữ OCR.
        const built = rowsFromBoxes(boxes);
        const doc = prepare(built.length ? built.join('\n') + '\n' + text : text);
        const f = doc.folded;
        const name = after(doc, /(?:^|\n)\s*ho\s*(?:ong|ba)?\s*:\s*/, /\n|,|;/) ||
            after(doc, /(?:^|\n|[^a-z])(?:ong|ba)\s*:\s*/, /\n|,|;/);
        const total = number(after(doc, /duoc\s*quyen\s*su\s*dung\s*:?\s*/, /m\s*2|m²|m\b|\n/));
        // Ưu tiên dòng "Tại: Xã … Huyện … Tỉnh …" (dòng đầu "UBND Huyện" là nơi cấp, không phải địa chỉ thửa).
        const at = /(?:^|\n)\s*tai\s*:/.exec(f);
        const place = at ? {original: doc.original.slice(at.index), folded: f.slice(at.index)} : doc;
        const part = re => after(place, re, /\b(?:huyen|tinh|thanh\s*pho)\b|\n|,|;/);
        const xa = part(/\b(?:xa|phuong|thi\s*tran)\s*:\s*/), huyen = part(/\b(?:huyen|thi\s*xa)\s*:\s*/), tinh = part(/\b(?:tinh|thanh\s*pho)\s*:\s*/);
        const diaChi = [xa && 'xã ' + xa, huyen && 'huyện ' + huyen, tinh && 'tỉnh ' + tinh].filter(Boolean).join(', ');
        const book = /(?:so\s*:?\s*)?([0-9]{1,6}\s*\/?\s*qsdd\s*\/\s*[a-z0-9.\-]*)/.exec(f);
        // So hai nguồn dòng riêng để một thửa có mặt ở cả hai nguồn không bị đếm hai lần.
        const pick = list => list.map(tableRow).filter(Boolean);
        const fromBoxes = pick(built), fromText = pick(prepare(text).original.split('\n'));
        const byRow = fromBoxes.length >= fromText.length ? fromBoxes : fromText;
        const byColumn = tableFromBoxes(boxes);
        const bang = byColumn.length >= byRow.length ? byColumn : byRow;
        const rows = bang.map(r => ({to: r.soTo, thua: String(r.soThua), dt: r.dienTich, rest: [r.mucDich, r.thoiHan].filter(Boolean).join(' ')}));
        const sum = rows.reduce((a, r) => a + (r.dt || 0), 0);
        const notes = ['Mẫu bìa đỏ 1989–2004, đọc theo OCR (tạm ghi nhận, cần soát).'];
        if (total != null) notes.push(`Tổng được quyền sử dụng: ${total} m².`);
        if (rows.length) {
            notes.push('Các thửa: ' + rows.map(r => `tờ ${r.to}/thửa ${r.thua} ${r.dt ?? '?'} m²${r.rest ? ' ' + r.rest : ''}`).join('; ') + '.');
            if (total != null) notes.push(Math.abs(sum - total) < 0.5 ? 'Tổng các dòng khớp.' : `Tổng các dòng ${sum} m² chưa khớp — kiểm lại.`);
        } else notes.push('Chưa tách được bảng thửa từ chữ OCR — nhập tay từ ảnh.');
        const first = bang[0];
        if (rows.length > 1) notes.push(`Một giấy ${rows.length} thửa: xuất Excel mỗi thửa một dòng.`);
        const result = {
            mau: '1989-2004', bang, tongDienTich: total, ngayCapGiay: issueDate(f),
            soTo: first ? first.soTo : null, soThua: first ? first.soThua : null, dienTich: first ? first.dienTich : total, diaChiThua: diaChi,
            hinhThuc: '', mdsd: first ? landUses(first.mucDich) : [],
            thoiHan: first ? first.thoiHan : '',
            nguonGoc: '', soPhatHanh: '',
            soVaoSo: book ? clean(doc.original.substr(book.index + book[0].length - book[1].length, book[1].length)).toUpperCase() : '',
            ghiChu: notes.join(' '),
            chu: name ? {hoTen: clean(name).toLocaleUpperCase('vi'), namSinh: null, gioiTinh: null, soGiayTo: '', loaiGiayTo: ''} : null,
            loaiChu: /(?:^|\n)\s*ho\s*(?:gia\s*dinh)?\s*(?:ong|ba)?\s*:/.test(f) ? 'ho' : ''
        };
        result.found = [result.dienTich, result.soVaoSo, result.chu?.hoTen, diaChi, rows.length || ''].filter(v => v !== null && v !== '' && v !== undefined).length;
        return result;
    }

    // Giá trị sau nhãn, nối thêm dòng kế nếu dòng đó không mở mục mới (địa chỉ dài xuống dòng).
    function afterLines(doc, label, extra = 1) {
        const re = new RegExp(label.source, 'i');
        const m = re.exec(doc.folded);
        if (!m) return '';
        const start = m.index + m[0].length;
        const lines = doc.original.slice(start).split('\n');
        const flines = doc.folded.slice(start).split('\n');
        const out = [lines[0]];
        for (let i = 1; i <= extra && i < lines.length; i++) {
            if (!flines[i].trim() || /^\s*(?:\d{1,2}\s*[.)]|[a-g]\s*[).\/]|[ivx]+\s*[-.]|\+|muc\b|dien\s*tich|bang\s*chu|hinh\s*thuc|tong\s*dien|so\s*tang|ket\s*cau)/.test(flines[i])) break;
            out.push(lines[i]);
        }
        return clean(out.join(', ').split(/;/)[0]);
    }

    // Số tờ/thửa: số thuần → Number, có chữ (1C, 6H-I-29, 99-18) → giữ nguyên chuỗi.
    function code(doc, m) {
        if (!m) return null;
        const raw = clean(doc.original.substr(m.index + m[0].length - m[1].length, m[1].length)).toUpperCase();
        return /^\d+$/.test(raw) ? Number(raw) : raw;
    }

    const isoDate = (d, m, y) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;

    // Một hoặc hai chủ: dòng bắt đầu bằng "Ông"/"Bà" (có hoặc không dấu hai chấm, "Và vợ Bà …"), mỗi người một khối chữ riêng.
    function owners(doc) {
        const f = doc.folded;
        const re = /(?:^|\n)[^\S\n]*(?:\(?\s*va\s*(?:vo|chong)?\s*\)?\s*)?(?:ho\s*)?(ong|ba)\b(?:\s*\(\s*ba\s*\))?\s*:?[^\S\n]*(?=[a-z])/g;
        const found = [];
        let m;
        while ((m = re.exec(f)) && found.length < 2) {
            const start = m.index + m[0].length;
            const nameEnd = /\s*(?:,|;|\n|-\s*sinh|\s-\s|nam\s*sinh|sinh\s*nam|cmnd|cccd|cm\s*so|\s{3,}|$)/.exec(f.slice(start));
            const name = clean(doc.original.substr(start, nameEnd.index));
            if (name.split(/\s+/).length < 2 || name.length > 50) continue;
            found.push({at: m.index, sex: m[1] === 'ong' ? 1 : 0, name});
        }
        if (!found.length) {
            // Mẫu 2009–2024: "Ông: …" có thể không đứng đầu dòng.
            const o = /(?:^|[^a-z])((?:ho\s*)?(?:ong|ba))\s*:\s*([^\n,;]{3,60}?)\s*(?:,|;|\n|nam\s*sinh|sinh\s*nam)/.exec(f);
            if (o) found.push({at: o.index, sex: /ong$/.test(o[1]) ? 1 : 0,
                name: clean(doc.original.substr(o.index + o[0].lastIndexOf(o[2]), o[2].length))});
        }
        return found.map((p, i) => {
            const end = found[i + 1] ? found[i + 1].at : Math.min(f.length, p.at + 400);
            const block = {original: doc.original.slice(p.at, end), folded: f.slice(p.at, end)};
            const b = block.folded;
            const birth = /(?:nam\s*sinh|sinh\s*nam)\s*:?\s*(1[89]\d\d|20\d\d)/.exec(b);
            // CMND/CCCD có thể có dấu chấm hoặc cách: 210.950.884.
            const id = /(?:cccd|cmnd|can\s*cuoc[^:\n]*|chung\s*minh\s*nhan\s*dan)\s*(?:so)?\s*:?\s*(\d[\d.\s]{7,16}\d)/.exec(b);
            const digits = id ? id[1].replace(/\D/g, '') : '';
            const so = digits.length === 9 || digits.length === 12 ? digits : '';
            const issued = /(?:ngay\s*cap|cap\s*ngay)\s*:?\s*(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{4})/.exec(b);
            const place = after(block, /noi\s*cap\s*:?\s*/, /\n|;|\s-|$/) || (/cap\s*ngay[^\n]*?\btai\s+/.test(b) ? after(block, /cap\s*ngay[^\n]*?\btai\s+/, /\n|;|$/) : '');
            return {
                hoTen: p.name.toLocaleUpperCase('vi'), namSinh: birth ? Number(birth[1]) : null, gioiTinh: p.sex,
                soGiayTo: so, loaiGiayTo: so ? (so.length === 12 ? 'CCCD' : 'CMND') : '',
                ngayCap: issued ? isoDate(issued[1], issued[2], issued[3]) : '', noiCap: place,
                diaChi: afterLines(block, /dia\s*chi\s*(?:thuong\s*tru|cu\s*tru)?\s*:\s*/)
            };
        });
    }

    function gcn(text, boxes) {
        const doc = prepare(text);
        const f = doc.folded;
        const mau = kindOf(f);
        if (mau === '1989-2004') return gcnOld(text, boxes);
        const notes = [];
        const parcel = /thua\s*dat\s*so\s*:?\s*([0-9][0-9a-z\-\/]*)/.exec(f);
        // "Tờ bản đồ số: 19", "2.Bản đồ: 20", "Tờ bản đồ số: 1C (Bộ địa chính)", "6H-I-29".
        const sheet = /(?:to\s*)?ban\s*do\s*(?:so)?\s*:?\s*([0-9][0-9a-z\-]*)/.exec(f);
        // Diện tích thửa: nhãn "Diện tích" đứng ngay trước con số (bỏ qua "diện tích xây dựng / sử dụng / sàn" của nhà).
        const areaStop = /m\s*2|m²|m\b|\(|\n/;
        const areaRaw = (mau === 'bia-hong-1994-2009' && after(doc, /dien\s*tich\s*(?:dat\s*o|su\s*dung\s*dat|dat)\s*:?\s*(?=\d)/, areaStop)) ||
            after(doc, /dien\s*tich\s*:?\s*(?=\d)/, areaStop);
        const item = '(?:[a-g]\\s*[).\\/]|\\d{1,2}\\s*\\.)';
        const purpose = after(doc, /(?:muc\s*dich\s*su\s*dung|loai\s*dat)\s*(?:dat)?\s*:?\s*/, new RegExp(`\\n\\s*(?:${item}|thoi\\s*han|nguon\\s*goc|hinh\\s*thuc)|\\n\\n|$`));
        const flat = doc.original.replace(/\n/g, ' ');
        const serial = /(?:^|[^a-z0-9])([a-z]{2})\s?(\d{6,8})(?![0-9])/i.exec(flat);
        // Bìa hồng: số in ở góc trên là dãy 10–11 chữ số.
        const pinkNo = mau === 'bia-hong-1994-2009' ? /(?:^|\n)\s*(\d{10,11})\s*(?:\n|$)/.exec(doc.original) : null;
        const book = /so\s*vao\s*so(?:\s*cap\s*(?:gcn|giay\s*chung\s*nhan))?[^:\n]*:?\s*((?:[a-z]{1,4}[\s.]*)?[0-9][0-9.]{1,8}[a-z0-9\/.\-]*(?:\s*qsdd\s*\/\s*[a-z0-9.\/\-]*)?)/.exec(f);
        const goc = after(doc, /ho\s*so\s*goc\s*so\s*:?\s*/, /\s|\n|$/);
        if (goc) notes.push('Hồ sơ gốc số: ' + goc + '.');
        // Hình thức: "+Sử dụng riêng: 150 m2 / +Sử dụng chung: không" hoặc "Riêng 50,96 m2 Chung 0 m2".
        const rieng = number((/rieng\s*:?\s*(\d[\d.,]*)/.exec(f) || [])[1]);
        const chung = number((/chung\s*:?\s*(\d[\d.,]*)/.exec(f) || [])[1]);
        const hinhThuc = rieng > 0 && chung > 0 ? 'Riêng ' + rieng + ' m², chung ' + chung + ' m²' : chung > 0 ? 'Chung' : rieng > 0 ? 'Riêng'
            : after(doc, /hinh\s*thuc\s*su\s*dung\s*(?:dat)?\s*:?\s*/, /\n|;/);
        const diaChiThua = afterLines(doc, /dia\s*chi\s*(?:thua\s*dat|nha\s*o|nha\s*dat)\s*:?\s*/) ||
            afterLines(doc, /dia\s*chi(?!\s*(?:thuong\s*tru|cu\s*tru|lien\s*he))\s*:\s*/);
        const uses = landUses(purpose);
        // "Đất ở" không ghi rõ nông thôn/đô thị: thửa ở phường, quận, thị trấn, thành phố → ODT.
        const urban = /\b(?:phuong|quan|thi\s*tran|thanh\s*pho|tp)\b/.test(fold(diaChiThua));
        for (const u of uses) if (u.mdsd === 'ONT' && urban && !/nong\s*thon/.test(fold(u.ten))) u.mdsd = 'ODT';
        const soThua = code(doc, parcel), soTo = code(doc, sheet);
        if (typeof soThua === 'string') notes.push('Số thửa ghi trên giấy: ' + soThua + '.');
        if (typeof soTo === 'string') notes.push('Tờ bản đồ ghi trên giấy: ' + soTo + '.');
        const people = owners(doc);
        const result = {
            mau, soTo, soThua, dienTich: number(areaRaw), diaChiThua, hinhThuc, mdsd: uses,
            thoiHan: after(doc, /thoi\s*han\s*su\s*dung\s*(?:dat)?\s*:?\s*/, /\n|$/),
            nguonGoc: after(doc, /nguon\s*goc\s*su\s*dung\s*(?:dat)?\s*:?\s*/, /\n|$/),
            soPhatHanh: pinkNo ? pinkNo[1] : serial ? (serial[1].toUpperCase() + ' ' + serial[2]) : '',
            soVaoSo: book ? clean(doc.original.substr(book.index + book[0].length - book[1].length, book[1].length)).toUpperCase() : '',
            ghiChu: notes.join(' '),
            chu: people[0] || null,
            chu2: people[1] || null,
            loaiChu: /(?:^|\n)\s*ho\s*(?:gia\s*dinh)?\s*(?:ong|ba)\b/.test(f) ? 'ho' : '',
            ngayCapGiay: issueDate(f)
        };
        result.found = [result.soTo, result.soThua, result.dienTich, result.soPhatHanh, result.chu?.hoTen].filter(v => v !== null && v !== '' && v !== undefined).length;
        return result;
    }

    // Gộp kết quả nhiều trang của cùng một giấy: trang trước có giá trị thì giữ, trang sau chỉ điền ô trống.
    const empty = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
    function gcnPages(list) {
        const pages = (list || []).filter(p => p && p.found);
        if (!pages.length) return null;
        const out = {};
        const notes = [];
        for (const p of pages) {
            for (const [k, v] of Object.entries(p)) {
                if (k === 'ghiChu') { if (v && !notes.includes(v)) notes.push(v); continue; }
                if (k === 'found') continue;
                if (empty(out[k]) && !empty(v)) out[k] = v;
            }
        }
        out.ghiChu = notes.join(' ');
        out.found = pages.reduce((a, p) => a + p.found, 0);
        out.trang = pages.length;
        return out;
    }

    // ---------- Một hồ sơ → một dòng gCadas (sheet KeKhaiDangKy) ----------

    function round3(value) {
        if (value === null || value === undefined || value === '' || typeof value === 'boolean') return '';
        const n = Number(value);
        return Number.isFinite(n) ? Number(n.toFixed(3)) : '';
    }

    function gcadasRow(record, keys) {
        const row = new Array(keys.length).fill('');
        const set = (key, value) => {
            const i = keys.indexOf(key);
            if (i >= 0 && value !== null && value !== undefined && value !== '') row[i] = value;
        };
        const g = record.gcn || {};
        // Quy ước VN-2000 múi 3°: tamX = X (Northing ~ 1,2 triệu), tamY = Y (Easting ~ 0,6 triệu).
        set('tamX', round3(g.tamX ?? g.toaDo?.x));
        set('tamY', round3(g.tamY ?? g.toaDo?.y));
        set('soHieuToBanDo', g.soTo);
        set('soThuTuThua', g.soThua);
        set('dienTich', g.dienTich);
        set('dienTichPhapLy', g.dienTich);
        set('diaChiThua', g.diaChiThua);
        (g.mdsd || []).forEach((use, i) => {
            const n = i + 1;
            set('loaiDat' + n, use.mdsd);
            set('mdsd' + n, use.mdsd || use.ten);
            set('dienTichMDSD' + n, use.dienTich ?? ((g.mdsd.length === 1) ? g.dienTich : null));
            set('dienTichPL' + n, use.dienTich ?? ((g.mdsd.length === 1) ? g.dienTich : null));
            set('thoiHanSuDung' + n, g.thoiHan);
            set('nguonGocSuDung' + n, g.nguonGoc);
        });
        set('soPhatHanhGCN', g.soPhatHanh);
        set('soVaoSoCapGCN', g.soVaoSo);
        set('giayChungNhanSo', g.soPhatHanh);
        // Ngày ký trên giấy → cột "Ngày vào sổ" (mẫu gCadas không có cột ngày cấp giấy riêng).
        set('ngayVaoSoCapGCN', g.ngayCapGiay);
        const owner = (person, suffix) => {
            if (!person) return;
            set('hoTen' + suffix, person.hoTen);
            set('namSinh' + suffix, person.namSinh);
            set('gioiTinh' + suffix, person.gioiTinh);
            set('loaiGiayTo' + suffix, person.loaiGiayTo || (person.soGiayTo ? 'CCCD' : ''));
            set('soGiayTo' + suffix, person.soGiayTo);
            set('ngayCap' + suffix, person.ngayCap);
            set('noiCap' + suffix, person.noiCap);
            set('diaChiChu' + suffix, person.diaChi);
        };
        owner(record.chu1, '');
        owner(record.chu2, '2');
        // Đối tượng sử dụng: Hộ gia đình và Cá nhân đều là GDC (sếp chốt 04/12/2026). Dân tộc, quốc tịch: để trống, không đoán.
        if (record.loaiChu === 'ho' || record.loaiChu === 'canhan' || (!record.loaiChu && record.chu1)) set('loaiDoiTuong', 'GDC');
        set('ghiChuThuaDat', record.ghiChu || g.ghiChu);
        return row;
    }

    // ---------- Danh sách thửa của một giấy ----------
    // gcn.thua = [{soTo, soThua, dienTich, diaChiThua, mdsd:[{mdsd, ten, dienTich}], thoiHan, nguonGoc, ghiChu}]
    // Phần dùng chung của giấy: soPhatHanh, soVaoSo, ngayCapGiay, ghiChu, mau, tongDienTich.
    const PARCEL = ['soTo', 'soThua', 'dienTich', 'diaChiThua', 'mdsd', 'thoiHan', 'nguonGoc', 'ghiChu'];
    const blankVal = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
    const hasCoord = t => Number.isFinite(t?.tamX) || Number.isFinite(t?.tamY) || (t?.toaDo && Number.isFinite(t.toaDo.lat) && Number.isFinite(t.toaDo.lng));
    const parcelEmpty = t => !t || (PARCEL.every(k => blankVal(t[k])) && !hasCoord(t));
    function parcels(g) {
        g = g || {};
        if (Array.isArray(g.thua) && g.thua.length) return g.thua.map(t => ({...t, mdsd: Array.isArray(t.mdsd) ? t.mdsd.map(u => ({...u})) : [], ...(t.toaDo ? {toaDo: {...t.toaDo}} : {})}));
        const bang = Array.isArray(g.bang) ? g.bang.filter(r => r && !blankVal(r.soThua)) : [];
        if (bang.length) return bang.map(r => {
            const uses = landUses(r.mucDich || '').filter(u => u.mdsd || u.ten);
            if (uses.length === 1 && uses[0].dienTich == null) uses[0].dienTich = r.dienTich;
            return {soTo: r.soTo, soThua: r.soThua, dienTich: r.dienTich, diaChiThua: g.diaChiThua || '', mdsd: uses,
                thoiHan: r.thoiHan || '', nguonGoc: g.nguonGoc || '', ghiChu: r.mucDich ? 'Trên giấy: ' + r.mucDich : ''};
        });
        return [{soTo: g.soTo ?? null, soThua: g.soThua ?? null, dienTich: g.dienTich ?? null, diaChiThua: g.diaChiThua || '',
            mdsd: Array.isArray(g.mdsd) ? g.mdsd.map(u => ({...u})) : [], thoiHan: g.thoiHan || '', nguonGoc: g.nguonGoc || '', ghiChu: '',
            ...(g.toaDo ? {toaDo: {...g.toaDo}} : {}), ...(g.tamX != null ? {tamX: g.tamX} : {}), ...(g.tamY != null ? {tamY: g.tamY} : {})}];
    }
    // Giấy đã chuẩn hóa: phần chung + danh sách thửa; thửa đầu chép lên trên để tóm tắt / tương thích bản cũ.
    function gcnNorm(g) {
        g = g || {};
        return withFirst({mau: g.mau || '', soPhatHanh: g.soPhatHanh || '', soVaoSo: g.soVaoSo || '', ngayCapGiay: g.ngayCapGiay || '',
            ghiChu: g.ghiChu || '', tongDienTich: g.tongDienTich ?? null, hinhThuc: g.hinhThuc || '', thua: parcels(g)});
    }
    function withFirst(g) {
        const t = g.thua[0] || {};
        for (const k of ['soTo', 'soThua', 'dienTich']) g[k] = t[k] ?? null;
        for (const k of ['diaChiThua', 'thoiHan', 'nguonGoc']) g[k] = t[k] || '';
        g.mdsd = Array.isArray(t.mdsd) ? t.mdsd : [];
        delete g.bang;
        return g;
    }

    // Bìa đỏ một giấy nhiều thửa: mỗi thửa một dòng, cùng chủ, cùng số vào sổ/số phát hành.
    function gcadasRows(record, keys) {
        const g = record.gcn || {};
        if (Array.isArray(g.thua) && g.thua.length) {
            const list = g.thua.filter(t => !parcelEmpty(t));
            return (list.length ? list : [{}]).map(t => gcadasRow({...record, gcn: {...g, tamX: null, tamY: null, toaDo: null, ...t, ghiChu: [t.ghiChu, g.ghiChu].filter(Boolean).join(' ')}}, keys));
        }
        const bang = Array.isArray(g.bang) ? g.bang.filter(r => r && (r.soThua !== null && r.soThua !== '' && r.soThua !== undefined)) : [];
        if (bang.length < 2) return [gcadasRow(record, keys)];
        return bang.map(r => {
            const uses = landUses(r.mucDich || '');
            if (uses.length === 1 && uses[0].dienTich == null) uses[0].dienTich = r.dienTich;
            return gcadasRow({...record, gcn: {...g, soTo: r.soTo, soThua: r.soThua, dienTich: r.dienTich, mdsd: uses, thoiHan: r.thoiHan || g.thoiHan}}, keys);
        });
    }

    return Object.freeze({parcels, gcnNorm, withFirst, parcelEmpty, issueDate, rowsFromBoxes, tableRow, gcnPages, gcadasRows, fold, number, ddmmyyyy, titleCase, cccd, cccdFromQr, cccdFromText, cccdBack, cccdMerge, mrz, gcn, isOld, kindOf, landUses, landCode, gcadasRow});
})();

/* ============ Phần 1: Bộ đọc chữ Tesseract.js ============ */
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

function loadScript(src) {
    return new Promise((ok, fail) => {
        if (typeof document === 'undefined') return fail(new Error('Cần truyền Tesseract qua options.tesseract khi chạy ngoài trình duyệt'));
        const s = document.createElement('script');
        s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Không tải được ' + src));
        document.head.appendChild(s);
    });
}

// Chuyển mọi kiểu nguồn ảnh về canvas đã phóng/thu, chuyển xám và tăng tương phản nhẹ (giúp OCR giấy tờ chụp).
async function toCanvas(source, maxSide, enhance) {
    let bitmap;
    if (typeof source === 'string') {
        const blob = await (await fetch(source)).blob();
        bitmap = await createImageBitmap(blob);
    } else if (source instanceof Blob) {
        bitmap = await createImageBitmap(source);
    } else {
        bitmap = source; // HTMLImageElement | HTMLCanvasElement | ImageBitmap
    }
    const w0 = bitmap.naturalWidth || bitmap.width, h0 = bitmap.naturalHeight || bitmap.height;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w0 * k); canvas.height = Math.round(h0 * k);
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (enhance) {
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
        let lo = 255, hi = 0;
        for (let i = 0; i < d.length; i += 4) {
            const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
            d[i] = d[i + 1] = d[i + 2] = g; if (g < lo) lo = g; if (g > hi) hi = g;
        }
        const span = Math.max(1, hi - lo);
        for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = (d[i] - lo) * 255 / span;
        ctx.putImageData(img, 0, 0);
    }
    return {canvas, scale: k, width: w0, height: h0};
}

// Đọc mã QR (căn cước gắn chip) nếu trình duyệt hỗ trợ BarcodeDetector (Chrome/Edge/Android). Không hỗ trợ thì trả [].
async function readQr(canvas) {
    try {
        if (typeof BarcodeDetector === 'undefined') return [];
        const found = await new BarcodeDetector({formats: ['qr_code']}).detect(canvas);
        return found.map(b => b.rawValue).filter(Boolean);
    } catch { return []; }
}

/**
 * options: { lang='vie', maxSide=2400, enhance=true, psm='6' | '11', tesseract (đối tượng Tesseract có sẵn),
 *            workerPath/corePath/langPath (nếu tự host dữ liệu, không dùng CDN), logger(m) }
 * read(source, {psm, lang}) → { text, boxes, confidence, qr }
 *   boxes cùng định dạng ML Kit của app: [[[chữ, trái, trên, phải, dưới], ...] mỗi dòng].
 */
async function createEngine(options = {}) {
    const T = options.tesseract || root.Tesseract || (await loadScript(options.tesseractSrc || TESSERACT_CDN), root.Tesseract);
    if (!T) throw new Error('Chưa có Tesseract.js');
    const lang = options.lang || 'vie';
    const workerOptions = {logger: options.logger || (() => {})};
    for (const k of ['workerPath', 'corePath', 'langPath']) if (options[k]) workerOptions[k] = options[k];
    const worker = await T.createWorker(lang, 1, workerOptions);
    await worker.setParameters({tessedit_pageseg_mode: String(options.psm || '6'), preserve_interword_spaces: '1'});
    const maxSide = options.maxSide || 2400, enhance = options.enhance !== false;
    let queue = Promise.resolve();

    async function readNow(source, opts = {}) {
        const {canvas, scale} = await toCanvas(source, maxSide, enhance);
        if (opts.psm) await worker.setParameters({tessedit_pageseg_mode: String(opts.psm)});
        const {data} = await worker.recognize(canvas);
        const boxes = (data.lines || []).map(line => (line.words || [])
            .map(w => [w.text, Math.round(w.bbox.x0 / scale), Math.round(w.bbox.y0 / scale), Math.round(w.bbox.x1 / scale), Math.round(w.bbox.y1 / scale)]))
            .filter(l => l.length);
        return {text: data.text || '', boxes, confidence: data.confidence ?? null, qr: await readQr(canvas)};
    }
    // Tesseract worker không đọc song song được: xếp hàng các lời gọi.
    const read = (source, opts) => (queue = queue.then(() => readNow(source, opts), () => readNow(source, opts)));
    return {read, terminate: () => worker.terminate(), worker};
}

/** Tọa độ trong ảnh/văn bản. mode: 'auto' | 'vn' (X,Y mét VN2000) | 'wgs' (lat,lng). */
function parseCoordinates(text, mode = 'auto') { return PhotoCoordinateParser.parse(text, mode); }

/**
 * kind: 'cccd' (mặt trước), 'cccd-back' (mặt sau), 'gcn' (giấy chứng nhận đất).
 * input: kết quả engine.read() hoặc {text, qr, boxes}.
 */
function parseDocument(kind, input) {
    const {text = '', qr = [], boxes = []} = input || {};
    if (kind === 'cccd') return DocParser.cccd(text, qr);
    if (kind === 'cccd-back') return DocParser.cccdBack(text, qr);
    if (kind === 'gcn') return DocParser.gcn(text, boxes);
    throw new Error("kind phải là 'cccd', 'cccd-back' hoặc 'gcn'");
}

return {createEngine, parseCoordinates, parseDocument, PhotoCoordinateParser, DocParser};
});
