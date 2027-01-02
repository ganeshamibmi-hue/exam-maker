/* =====================================================================
   그림 속 숫자 읽기 (간단한 숫자 OCR)
   - 번호가 글자가 아니라 그림(스캔·윤곽선)으로 들어간 경우에 씀
   - 0~9를 여러 글꼴로 그려 본보기를 만들고, 쪽에서 떼어 낸 글자 모양과 비교
   ===================================================================== */
// 흰 바탕이 아닌 "글자"인지: 어두운 색이거나, 연해도 색이 뚜렷하면 글자로 봄
function isInkPx(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return r + g + b < 600 || (mx - mn >= 50);
}
function isColorPx(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx - mn >= 50;
}

const OCR = (() => {
  const TW = 16, TH = 24;
  let T = null;
  const small = document.createElement('canvas'); small.width = TW; small.height = TH;
  const sctx = small.getContext('2d', {willReadFrequently: true});

  // 글자 그림(흑백) → 16x24 크기의 숫자 배열 (1=글자)
  function normalize(src, sx, sy, sw, sh) {
    sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, TW, TH);
    sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(src, sx, sy, sw, sh, 0, 0, TW, TH);
    const d = sctx.getImageData(0, 0, TW, TH).data, v = new Float32Array(TW * TH);
    for (let i = 0; i < v.length; i++) v[i] = 1 - (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765;
    return v;
  }
  function templates() {
    if (T) return T;
    T = [];
    const fonts = ['Arial', 'Helvetica', '"Malgun Gothic"', '"Apple SD Gothic Neo"', '"Noto Sans KR"', '"Nanum Gothic"', 'Verdana', 'Tahoma', '"Segoe UI"', 'Roboto', 'sans-serif', 'serif', '"Times New Roman"', 'Georgia', 'monospace'];
    const c = document.createElement('canvas'); c.width = 110; c.height = 110;
    const ctx = c.getContext('2d', {willReadFrequently: true});
    const seen = new Set();
    for (const f of fonts) for (const w of ['400', '700', '900']) for (let dgt = 0; dgt < 10; dgt++) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 110, 110);
      ctx.fillStyle = '#000'; ctx.font = w + ' 72px ' + f; ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(dgt), 20, 88);
      const d = ctx.getImageData(0, 0, 110, 110).data;
      let x0 = 110, y0 = 110, x1 = -1, y1 = -1;
      for (let y = 0; y < 110; y++) for (let x = 0; x < 110; x++) {
        if (d[(y * 110 + x) * 4] < 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 < 0) continue;
      const v = normalize(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      const key = dgt + ':' + Array.from(v, q => (q * 4) | 0).join('');
      if (seen.has(key)) continue;
      seen.add(key);
      T.push({d: dgt, a: (x1 - x0 + 1) / (y1 - y0 + 1), v});
      // 흐린 저화질 스캔처럼 망가진 모양도 본보기로: 작게 줄였다가(뭉개짐) 진하게/옅게 잘라 봄
      for (const hpx of [9, 13]) for (const cut of [0.3, 0.62]) {
        const dv = degrade(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, hpx, cut);
        if (dv) T.push({d: dgt, a: dv.a, v: dv.v, deg: true});
      }
    }
    return T;
  }
  const dc = document.createElement('canvas');
  const dcx = dc.getContext('2d', {willReadFrequently: true});
  const bc = document.createElement('canvas');
  const bcx = bc.getContext('2d', {willReadFrequently: true});
  function degrade(src, sx, sy, sw, sh, hpx, cut) {
    const wpx = Math.max(2, Math.round(sw / sh * hpx));
    dc.width = wpx + 2; dc.height = hpx + 2;
    dcx.fillStyle = '#fff'; dcx.fillRect(0, 0, dc.width, dc.height);
    dcx.imageSmoothingEnabled = true; dcx.imageSmoothingQuality = 'high';
    dcx.drawImage(src, sx, sy, sw, sh, 1, 1, wpx, hpx);
    // 다시 크게 늘려(번짐) 기준값으로 자르면 스캔에서 떼어 낸 글자와 비슷해짐
    const S = 4;
    bc.width = dc.width * S; bc.height = dc.height * S;
    bcx.imageSmoothingEnabled = true; bcx.imageSmoothingQuality = 'high';
    bcx.fillStyle = '#fff'; bcx.fillRect(0, 0, bc.width, bc.height);
    bcx.drawImage(dc, 0, 0, bc.width, bc.height);
    const d = bcx.getImageData(0, 0, bc.width, bc.height).data;
    const th = 255 * (1 - cut);
    let x0 = bc.width, y0 = bc.height, x1 = -1, y1 = -1;
    for (let y = 0; y < bc.height; y++) for (let x = 0; x < bc.width; x++) {
      const o = (y * bc.width + x) * 4;
      const on = d[o] < th;
      d[o] = d[o + 1] = d[o + 2] = on ? 0 : 255;
      if (on) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    bcx.putImageData(new ImageData(d, bc.width, bc.height), 0, 0);
    return {v: normalize(bc, x0, y0, x1 - x0 + 1, y1 - y0 + 1), a: (x1 - x0 + 1) / (y1 - y0 + 1)};
  }
  // 글자 하나 읽기 → {d, score} (score가 작을수록 확실)
  // 이 책에서 배운 숫자 모양 (확실히 읽은 번호에서 모음)
  let learned = [];
  function learn(g, d) {
    if (!g || !g.v || d < 0 || d > 9) return;
    if (!(g.a >= 0.28 && g.a <= 0.95)) return;     // 두 글자가 붙은 덩어리 등은 배우지 않음
    const same = learned.filter(t => t.d === d);
    if (same.length >= 16) learned.splice(learned.indexOf(same[0]), 1);
    learned.push({d, a: g.a, v: g.v, own: true});
  }
  function reset() { learned = []; }
  function learnedCount() { return learned.length; }
  function readGlyph(v, aspect) {
    const tp = learned.length ? templates().concat(learned) : templates();
    const best = new Array(10).fill(Infinity);
    for (const t of tp) {
      if (t.own && Math.abs(aspect - t.a) > 0.2) continue;   // 배운 모양은 폭 비율이 비슷할 때만
      let s = 0;
      for (let i = 0; i < v.length; i++) { const e = v[i] - t.v[i]; s += e * e; }
      s = s / v.length + 0.08 * Math.abs(aspect - t.a);
      if (t.own) s *= 0.8;   // 이 책의 글꼴과 같으면 더 믿음
      if (s < best[t.d]) best[t.d] = s;
    }
    let d = 0;
    for (let i = 1; i < 10; i++) if (best[i] < best[d]) d = i;
    const sorted = [...best].sort((a, b) => a - b);
    return {d, score: best[d], margin: sorted[1] - sorted[0], best};
  }
  // 저장해 둔 글자 모양을 (배운 모양까지 써서) 다시 읽기
  function rescore(glyphs) {
    for (const g of glyphs) { const r = readGlyph(g.v, g.a); g.best = r.best; g.d = r.d; g.score = r.score; }
  }

  // 사각형(px) 안의 마스크에서 글자 덩어리를 나눠 숫자로 읽음
  // inkFn(r,g,b) → 글자 픽셀 여부. 실패하면 null
  function readNumber(canvas, rx, ry, rw, rh, inkFn, opt = {}) {
    rx = Math.max(0, Math.floor(rx)); ry = Math.max(0, Math.floor(ry));
    rw = Math.min(canvas.width - rx, Math.ceil(rw)); rh = Math.min(canvas.height - ry, Math.ceil(rh));
    if (rw < 4 || rh < 4 || rw * rh > 400000) return null;
    const d = canvas.getContext('2d', {willReadFrequently: true}).getImageData(rx, ry, rw, rh).data;
    const m = new Uint8Array(rw * rh);
    if (inkFn === 'auto' || inkFn === 'autoLow') {
      // 스캔본: 글자 진하기(255 - 가장 어두운 색 성분)로 보고, 이 영역에 맞는 기준(오츠)으로 나눔
      const sv = new Uint8Array(rw * rh), hist = new Uint32Array(256);
      for (let i = 0; i < sv.length; i++) { const v = 255 - Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); sv[i] = v; hist[v]++; }
      let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
      let wB = 0, sB = 0, best = 0, th = 128;
      for (let t = 0; t < 256; t++) {
        wB += hist[t]; if (!wB) continue;
        const wF = sv.length - wB; if (!wF) break;
        sB += t * hist[t];
        const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best) { best = between; th = t; }
      }
      if (th < 30) return null;
      if (inkFn === 'autoLow') th = Math.max(25, Math.round(th * 0.6));   // 흐린 스캔: 더 옅은 부분까지 글자로
      for (let i = 0; i < m.length; i++) if (sv[i] > th) m[i] = 1;
    } else {
      for (let i = 0; i < m.length; i++) if (inkFn(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])) m[i] = 1;
    }
    // 연결된 덩어리 찾기 (8방향)
    const lab = new Int32Array(rw * rh), comps = [];
    const st = new Int32Array(rw * rh);
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || lab[s]) continue;
      const id = comps.length + 1;
      let sp = 0, x0 = rw, y0 = rh, x1 = -1, y1 = -1, n = 0;
      st[sp++] = s; lab[s] = id;
      while (sp) {
        const i = st[--sp], x = i % rw, y = (i - x) / rw; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
          const j = ny * rw + nx;
          if (m[j] && !lab[j]) { lab[j] = id; st[sp++] = j; }
        }
      }
      comps.push({id, x0, y0, x1, y1, n});
    }
    // 영역 가장자리를 둘러싼 큰 덩어리(상자 테두리·배경)는 숫자가 아님
    for (let i = comps.length - 1; i >= 0; i--) {
      const c = comps[i];
      const touch = c.x0 === 0 || c.y0 === 0 || c.x1 === rw - 1 || c.y1 === rh - 1;
      if (touch && (c.x1 - c.x0 + 1 > rw * 0.6 || c.y1 - c.y0 + 1 > rh * 0.95 && c.x1 - c.x0 + 1 > rh)) comps.splice(i, 1);
    }
    if (!comps.length) return null;
    const maxH = Math.max(...comps.map(c => c.y1 - c.y0 + 1));
    // 작은 점(마침표·얼룩)은 버림, 위아래로 겹치는 조각은 한 글자로 합침
    let gl = comps.filter(c => c.y1 - c.y0 + 1 >= maxH * 0.45 && c.n >= 6).sort((a, b) => a.x0 - b.x0);
    const merged = [];
    for (const c of gl) {
      const p = merged[merged.length - 1];
      // 다른 덩어리 안에 쏙 들어간 덩어리 → ①②처럼 동그라미 친 숫자 (문제 번호 아님)
      if (p && c.x0 > p.x0 && c.x1 < p.x1 && c.y0 > p.y0 && c.y1 < p.y1) { p.circled = true; p.ids.push(c.id); continue; }
      if (p && Math.min(p.x1, c.x1) - Math.max(p.x0, c.x0) > 0.5 * Math.min(p.x1 - p.x0 + 1, c.x1 - c.x0 + 1)) {
        p.x0 = Math.min(p.x0, c.x0); p.x1 = Math.max(p.x1, c.x1); p.y0 = Math.min(p.y0, c.y0); p.y1 = Math.max(p.y1, c.y1); p.ids.push(c.id);
      } else merged.push({...c, ids: [c.id]});
    }
    gl = merged;
    // 동그라미 글자가 맨 앞이면 번호 아님(①), 뒤에 있으면(번호 뒤 ㊤ 표시) 거기서 끊음
    {
      const ci = gl.findIndex(c => c.circled);
      if (ci === 0) return null;
      if (ci > 0) gl = gl.slice(0, ci);
    }
    // 색이 다른 글자(번호 뒤 초록 아이콘, 분홍 [대표] 등)가 나오면 거기서 끊음
    if (opt.colorCut && gl.length > 1) {
      const meanOf = c => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
          const li = lab[y * rw + x];
          if (li && c.ids.includes(li)) { const o = (y * rw + x) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
        }
        return n ? [r / n, g / n, b / n] : [0, 0, 0];
      };
      const c0 = meanOf(gl[0]);
      for (let i = 1; i < gl.length; i++) {
        const ci = meanOf(gl[i]);
        if (Math.hypot(ci[0] - c0[0], ci[1] - c0[1], ci[2] - c0[2]) > 40) { gl = gl.slice(0, i); break; }
      }
    }
    // 숫자 높이에 비해 넓은 빈칸이 나오면 번호는 거기서 끝
    if (opt.gapCut && gl.length > 1) {
      const h0 = gl[0].y1 - gl[0].y0 + 1;
      for (let i = 1; i < gl.length; i++) {
        const gap = gl[i].x0 - gl[i - 1].x1;
        // 가는 숫자 1은 글자 폭이 좁아 사이가 넓어 보임 (11, 71 등): 좁은 글자 앞뒤는 조금 더 봐 줌
        const narrow = c => (c.x1 - c.x0 + 1) / (c.y1 - c.y0 + 1) < 0.42 && (c.y1 - c.y0 + 1) >= 0.85 * h0;
        const digitLike = c => (c.x1 - c.x0 + 1) / (c.y1 - c.y0 + 1) <= 0.85 && (c.y1 - c.y0 + 1) >= 0.85 * h0;
        const lim = digitLike(gl[i]) && (narrow(gl[i]) || narrow(gl[i - 1])) ? (narrow(gl[i]) ? 1.0 : 0.8) : 0.6;
        if (gap > lim * h0) { gl = gl.slice(0, i); break; }
      }
    }
    if (!gl.length || gl.length > (opt.maxDigits || 4)) return null;
    const minHr = opt.minHr || 0.7;
    const gh = Math.max(...gl.map(c => c.y1 - c.y0 + 1));
    if (gh < 6) return null;
    let digits = '', worst = 0, minMargin = 1;
    const glyphs = [];
    const gc = document.createElement('canvas');
    const onAt = (c, x, y) => { const li = lab[y * rw + x]; return li && c.ids.includes(li); };
    for (const c of gl) {
      const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1;
      if (h < gh * minHr) return null;
      if (w / h < 0.1) return null;
      // 붙어 버린 숫자(스캔에서 흔함)는 가장 얇은 곳을 찾아 나눔
      const parts = [];
      if (w / h > 1.05) {
        const n = Math.round(w / h / 0.6);
        if (n < 2 || n > 4) return null;
        const prof = new Uint16Array(w);
        for (let x = 0; x < w; x++) for (let y = c.y0; y <= c.y1; y++) if (onAt(c, c.x0 + x, y)) prof[x]++;
        let a = 0;
        for (let j = 1; j < n; j++) {
          const t = Math.round(j * w / n), r = Math.max(1, Math.round(w / n / 3));
          let bx = t;
          for (let x = Math.max(a + 1, t - r); x <= Math.min(w - 2, t + r); x++) if (prof[x] < prof[bx]) bx = x;
          parts.push([a, bx]); a = bx + 1;
        }
        parts.push([a, w - 1]);
      } else parts.push([0, w - 1]);
      for (const [pa, pb] of parts) {
        let py0 = h, py1 = -1, px0 = w, px1 = -1;
        for (let y = 0; y < h; y++) for (let x = pa; x <= pb; x++) if (onAt(c, c.x0 + x, c.y0 + y)) {
          if (y < py0) py0 = y; if (y > py1) py1 = y; if (x < px0) px0 = x; if (x > px1) px1 = x;
        }
        if (py1 < 0) return null;
        const pw = px1 - px0 + 1, ph = py1 - py0 + 1;
        if (ph < gh * minHr * 0.9 || pw / ph > 1.05) return null;
        gc.width = pw; gc.height = ph;
        const gx = gc.getContext('2d');
        const img = gx.createImageData(pw, ph);
        for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
          const on = onAt(c, c.x0 + px0 + x, c.y0 + py0 + y);
          const o = (y * pw + x) * 4;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = on ? 0 : 255; img.data[o + 3] = 255;
        }
        gx.putImageData(img, 0, 0);
        const gv = normalize(gc, 0, 0, pw, ph);
        const r = readGlyph(gv, pw / ph);
        digits += r.d; worst = Math.max(worst, r.score); minMargin = Math.min(minMargin, r.margin);
        glyphs.push({d: r.d, score: r.score, x0: c.x0 + px0, x1: c.x0 + px1, ph, px1: rx + c.x0 + px1, best: r.best, v: gv, a: pw / ph});
      }
    }
    // 뒤쪽 글자가 숫자가 아니면(아이콘·표시 등) 앞부분만 번호로 씀
    if (opt.prefixLim && worst > opt.prefixLim) {
      let L = glyphs.length - 1, w2 = 0;
      for (; L >= 1; L--) {
        // 버리는 글자는 확실히 숫자가 아닌 것이어야 함 (애매한 숫자를 잘라 45 → 4가 되지 않게)
        if (glyphs[L].score < 0.16) { L = 0; break; }
        // 바로 붙어 있고 키·폭이 앞 숫자와 같으면 숫자 (이 책 글꼴의 9 등이 본보기와 달라도 39 → 3이 되지 않게)
        const g = glyphs[L], p = glyphs[L - 1];
        if (g.a >= 0.38 && g.a <= 0.85 && Math.abs(g.ph - p.ph) <= 0.12 * p.ph && g.x0 - p.x1 <= 0.3 * p.ph && glyphs[L].score < 0.3) { L = 0; break; }
        w2 = Math.max(...glyphs.slice(0, L).map(g => g.score));
        if (w2 <= opt.prefixLim) break;
      }
      if (L >= (opt.minPrefix || 2)) {
        const keepX = glyphs[L - 1].x1;
        gl = gl.filter(c => c.x0 <= keepX);
        digits = digits.slice(0, L); worst = w2; glyphs.length = L;
        if (gl.length) { const lastG = gl[gl.length - 1]; lastG.x1 = Math.min(lastG.x1, keepX); }
      }
    }
    if (digits.length > (opt.maxDigits || 4) + (opt.prefixLim ? 2 : 0)) return null;
    const left = Math.min(...gl.map(c => c.x0)), right = Math.max(...gl.map(c => c.x1));
    const top = Math.min(...gl.map(c => c.y0)), bot = Math.max(...gl.map(c => c.y1));
    // 숫자 뒤의 마침표 (예: 19.)
    const dot = comps.some(c => c.x0 > right - 1 && c.y1 >= bot - gh * 0.25 && c.y1 - c.y0 < gh * 0.35 && c.x1 - c.x0 < gh * 0.4);
    return {num: parseInt(digits, 10), digits, dot, glyphs, mean: glyphs.reduce((t, g) => t + g.score, 0) / glyphs.length, score: worst, margin: minMargin, box: {x: rx + left, y: ry + top, w: right - left + 1, h: bot - top + 1}};
  }
  return {readNumber, templates, learn, reset, rescore, learnedCount};
})();

const OCR_OK = 0.085;      // 이보다 점수가 작으면 숫자로 인정
const OCR_STRICT = 0.06;   // 검은 글씨(본문과 헷갈릴 수 있음)는 더 엄격하게

// 단 왼쪽 가장자리에서 그림으로 된 번호 찾기
function findPixelNumbers(hi, cols, H, items, noText) {
  const k = hi.scale, cv = hi.canvas, out = [];
  // 번호 자리에 있지만 번호로 못 읽은 줄 (나중에 빠진 번호를 채울 때 씀)
  out.lines = [];
  for (let ci = 0; ci < cols.length; ci++) {
    const col = cols[ci];
    const base = col.pleft ?? col.left;
    const sx = Math.max(0, Math.floor((Math.max(col.x0 + 3, base - 30)) * k));
    const ex = Math.min(cv.width, Math.ceil(Math.min(col.x1, Math.max(base, col.left) + 70) * k));
    const sy = Math.floor(H * 0.03 * k), ey = Math.min(cv.height, Math.ceil(H * 0.955 * k));
    const w = ex - sx, h = ey - sy;
    if (w < 10 || h < 10) continue;
    const d = cv.getContext('2d', {willReadFrequently: true}).getImageData(sx, sy, w, h).data;
    // 세로로 길게 이어진 줄(단 구분선·테두리)은 지움: 안 지우면 모든 줄이 하나로 붙음
    {
      const vc = new Uint32Array(w);
      for (let y = 0; y < h; y++) { let o = y * w * 4; for (let x = 0; x < w; x++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) vc[x]++; }
      // 기울어진 선은 여러 칸에 나뉘어 있으므로 옆 칸까지 합쳐서 봄
      const rad = Math.max(1, Math.round(1.5 * k)), kill = new Uint8Array(w);
      for (let x = 0; x < w; x++) {
        if (vc[x] < h * 0.08) continue;
        // 이 근처(±1.5pt)에 잉크가 있는 줄 수 — 세로줄이면 거의 모든 줄, 글자 칸이면 글줄이 있는 곳만
        // 끊김 없이(짧은 틈 허용) 길게 이어진 길이 — 그래프 축 같은 짧은 세로줄은 남김
        let rows = 0, run = 0, miss = 0;
        const a = Math.max(0, x - rad), b = Math.min(w - 1, x + rad), gapOk = 3 * k;
        for (let y = 0; y < h; y++) {
          let on = false, o = (y * w + a) * 4;
          for (let xx = a; xx <= b; xx++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) { on = true; break; }
          if (on) { run += miss + 1; miss = 0; if (run > rows) rows = run; }
          else if (++miss > gapOk) { run = 0; miss = 0; }
        }
        // 가운데 칸 하나만의 좁은 줄이어야 함 (양옆 바깥은 비어 있음)
        const side = (xx) => xx < 0 || xx >= w ? 0 : vc[xx];
        if (rows > h * 0.45 && side(x - 3 * rad) < h * 0.2 && side(x + 3 * rad) < h * 0.2) for (let xx = a; xx <= b; xx++) kill[xx] = 1;
      }
      for (let x = 0; x < w; x++) if (kill[x]) for (let y = 0; y < h; y++) { const o = (y * w + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; }
    }
    const rowInk = new Uint16Array(h);
    for (let y = 0; y < h; y++) {
      let o = y * w * 4, n = 0;
      for (let x = 0; x < w; x++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) n++;
      rowInk[y] = n;
    }
    // 줄 나누기
    const segs = [];
    for (let y = 0; y < h;) {
      if (!rowInk[y]) { y++; continue; }
      let e = y, blank = 0;
      while (e < h && blank < 1.5 * k) { if (rowInk[e]) blank = 0; else blank++; e++; }
      segs.push([y, e - blank]);
      y = e;
    }
    // 줄들이 가장 많이 시작하는 왼쪽 끝 (본문 왼쪽). 번호는 보통 이보다 왼쪽에 튀어나와 있음
    const starts = [];
    for (const [y0, y1] of segs) {
      let x0 = w;
      for (let y = y0; y < y1 && x0 > 0; y++) { let o = y * w * 4; for (let x = 0; x < x0; x++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) { x0 = x; break; } }
      if (x0 < w) starts.push(Math.round((sx + x0) / k));
    }
    let bodyLeft = null;
    {
      const cnt = new Map();
      for (const v of starts) for (let dv = -2; dv <= 2; dv++) cnt.set(v + dv, (cnt.get(v + dv) || 0) + (dv ? 1 : 2));
      let best = 0;
      for (const [v, n] of cnt) if (n > best) { best = n; bodyLeft = v; }
      if (best < 6) bodyLeft = null;
    }
    (out.bodyLeft || (out.bodyLeft = []))[ci] = bodyLeft;
    for (const [y0, y1] of segs) {
      const sh = y1 - y0;
      if (sh < 5 * k || sh > 30 * k) continue;
      // 줄의 첫 단어
      const colInk = new Uint16Array(w);
      let colored = 0, total = 0;
      for (let y = y0; y < y1; y++) {
        let o = (y * w) * 4;
        for (let x = 0; x < w; x++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) colInk[x]++;
      }
      let wx0 = 0; while (wx0 < w && !colInk[wx0]) wx0++;
      if (wx0 >= w) continue;
      const leftPt = (sx + wx0) / k;
      // 본문 왼쪽 끝을 알면: 그보다 왼쪽에서 시작하는 줄(매달린 번호)도 봄
      const leftLim = Math.max(Math.max(base, col.left) + (noText ? 18 : 12), bodyLeft != null ? bodyLeft - 6 : -Infinity);
      if (leftPt > leftLim || leftPt < base - 32) continue;
      // 첫 단어(번호)의 끝: 먼저 큰 빈칸 기준으로 자르고, 너무 길면 작은 빈칸 기준으로
      const wordEnd = gapNeed => {
        let e = wx0, blank = 0;
        for (let x = wx0; x < w; x++) {
          if (colInk[x]) { e = x; blank = 0; } else if (++blank >= gapNeed) break;
        }
        return e;
      };
      let wx1 = wordEnd(Math.max(0.75 * sh, 2 * k));
      // 길면(번호 바로 뒤에 [대표] 같은 표시가 붙음) 앞부분만 잘라서, 숫자 높이 기준 빈칸으로 번호 끝을 찾음
      if (wx1 - wx0 + 1 > sh * 3.6) wx1 = wx0 + Math.floor(sh * 3.6) - 1;
      let ww = wx1 - wx0 + 1;
      if (ww > sh * 3.6 || ww < sh * 0.15) continue;
      let sr = 0, sg = 0, sb = 0;
      for (let y = y0; y < y1; y++) {
        let o = (y * w + wx0) * 4;
        for (let x = wx0; x <= wx1; x++, o += 4) if (isInkPx(d[o], d[o + 1], d[o + 2])) {
          total++; sr += d[o]; sg += d[o + 1]; sb += d[o + 2];
          if (isColorPx(d[o], d[o + 1], d[o + 2])) colored++;
        }
      }
      // 색 번호인지: 픽셀 대부분이 색이거나, 평균 색이 뚜렷하게 색을 띰 (스캔으로 바랜 색 포함)
      const avgSat = total ? (Math.max(sr, sg, sb) - Math.min(sr, sg, sb)) / total : 0;
      const isColored = total > 0 && (colored / total > 0.5 || avgSat >= 30);
      // 글자 정보가 있는 쪽에서 이미 글자로 된 것은 건너뜀
      const bx = {x: (sx + wx0) / k, y: (sy + y0) / k, x2: (sx + wx1 + 1) / k, y2: (sy + y1) / k};
      if (!noText && items.some(it => it.x2 > bx.x - 1 && it.x < bx.x2 + 1 && it.yb > bx.y && it.top < bx.y2 && /\d/.test(it.s))) continue;
      const inkFn = noText ? 'auto' : isColored ? isColorPx : isInkPx;
      const popt = {gapCut: true, colorCut: isColored, minHr: isColored ? 0.7 : 0.8, prefixLim: isColored ? OCR_OK : OCR_STRICT, minPrefix: isColored ? 1 : 2};
      let r = OCR.readNumber(cv, sx + wx0 - 1, sy + y0 - 1, ww + 2, sh + 2, inkFn, popt);
      // 덜 확실하면 글자를 나누는 기준을 바꿔 가며 다시 읽고, 가장 그럴듯한 것을 씀 (흐린 스캔·연한 색)
      if (!r || r.mean > OCR_OK) {
        const alts = noText ? ['autoLow', isColored ? isColorPx : isInkPx] : [isColored ? 'auto' : 'autoLow'];
        const rank = q => q.score - 0.02 * q.glyphs.length;
        for (const fn of alts) {
          let q = null;
          try { q = OCR.readNumber(cv, sx + wx0 - 1, sy + y0 - 1, ww + 2, sh + 2, fn, {...popt, minHr: 0.7}); } catch (e) { q = null; }
          if (q && q.glyphs.length && (!r || rank(q) < rank(r))) r = q;
        }
      }
      // 번호와 뒤 글((1) 등)이 가깝게 붙어 한 단어로 묶였으면, 더 작은 빈칸에서 잘라 다시 읽음
      // (원래 읽은 것이 어차피 버려질 만큼 나쁠 때만: 두 자리 번호의 숫자 사이를 자르지 않게)
      if (!r || r.mean > (isColored ? 0.45 : noText ? 0.2 : 0.1)) {
        const wx1b = wordEnd(Math.max(0.28 * sh, 1.5 * k));
        if (wx1b < wx1 && wx1b - wx0 + 1 >= sh * 0.15) {
          const wwb = wx1b - wx0 + 1;
          for (const fn of [inkFn, noText ? 'autoLow' : isColored ? 'auto' : 'autoLow']) {
            let q = null;
            try { q = OCR.readNumber(cv, sx + wx0 - 1, sy + y0 - 1, wwb + 2, sh + 2, fn, {...popt, minHr: 0.7}); } catch (e) { q = null; }
            if (q && q.glyphs.length && (!r || (q.score < r.score - 0.02 && (r.glyphs.length >= 3 || q.glyphs.length >= r.glyphs.length)))) { r = q; ww = wwb; wx1 = wx1b; bx.x2 = (sx + wx1 + 1) / k; }
          }
        }
      }
      if (r && r.digits.length > 4) r = null;
      if (window.__ocrdbg) window.__ocrdbg.push([ci, Math.round((sy + y0) / k), Math.round((sx + wx0) / k), Math.round(ww / k), Math.round(sh / k), isColored, r && r.digits, r && +r.score.toFixed(3)]);
      const line = {x: bx.x, y: bx.y, x2: bx.x2, yb: bx.y2, h: bx.y2 - bx.y, col: ci, colored: isColored, glyphs: r ? r.glyphs : null, box: r ? r.box : null};
      out.lines.push(line);
      if (!r) continue;
      const lim = isColored ? OCR_OK : OCR_STRICT;
      // 검은 숫자 한 글자는 보기 번호(1 2 3…)일 수 있어서, 마침표가 있거나 두 자리 이상일 때만
      // 단, 본문보다 왼쪽에 따로 튀어나온 숫자(매달린 번호)는 한 글자여도 후보로 둠 — 괄호 (1) 같은 것은 제외
      const hanging = bodyLeft != null && bx.x <= bodyLeft - 6 && r.box.x / k - bx.x < 1.5 && r.glyphs.length === r.digits.length;
      if (!isColored && r.digits.length < 2 && !r.dot && !hanging) continue;
      // 번호처럼 생긴 것은 일단 후보로 두고, 번호 순서(앞뒤 문제)와 함께 최종 판단
      const loose = isColored ? 0.45 : (noText ? 0.2 : 0.1);
      if (r.mean > loose) continue;
      const weak = !r.num || r.score > lim;
      const nb = {x: r.box.x / k - 1, y: r.box.y / k - 1, w: r.box.w / k + 2, h: r.box.h / k + 2, fill: '#ffffff'};
      nb.ink = sampleInk(hi, nb);
      out.lines.pop();
      out.push({src: 'pixel', k, glyphs: r.glyphs, weak, x: bx.x, y: bx.y, h: bx.y2 - bx.y, yb: bx.y2, col: ci, num: r.num, label: '', strong: true, colored: isColored, ocr: r.score, numBox: nb});
    }
  }
  return out;
}

// 칠한 상자 안의 흰(밝은) 숫자 읽기
function ocrBadge(hi, b) {
  const k = hi.scale;
  const L = lum(b.rgb);
  // 상자보다 밝은 숫자(흰 숫자)와 어두운 숫자를 둘 다 읽어 보고 더 확실한 쪽을 씀
  const fns = [
    (r, g, bb) => 0.299 * r + 0.587 * g + 0.114 * bb > Math.min(L + 35, 250),
    (r, g, bb) => 0.299 * r + 0.587 * g + 0.114 * bb < L - 60,
  ];
  let best = null;
  for (const fn of fns) {
    let r = null;
    try { r = OCR.readNumber(hi.canvas, (b.x + 1) * k, (b.y + 1) * k, (b.w - 2) * k, (b.h - 2) * k, fn, {minHr: 0.65}); } catch (e) { r = null; }
    if (r && r.glyphs.length && r.mean <= 0.3 && (!best || r.mean < best.mean)) best = r;
  }
  // 덜 확실하면 weak: 번호 순서와 함께 판단
  return best ? {num: best.num, weak: best.score > OCR_OK, glyphs: best.glyphs} : null;
}

// 상자(예: 「대표문제」) 바로 오른쪽에 그림으로 된 번호 읽기
function ocrRightOf(hi, b) {
  const k = hi.scale;
  let r = null;
  try { r = OCR.readNumber(hi.canvas, (b.x2 + 1) * k, (b.y - 2) * k, 34 * k, (b.yb - b.y + 4) * k, 'auto', {minHr: 0.65, maxDigits: 4, colorCut: true, prefixLim: OCR_OK, minPrefix: 1}); } catch (e) { r = null; }
  if (!r || !r.num || r.score > 0.12) return null;
  const nb = {x: r.box.x / k - 1, y: r.box.y / k - 1, w: r.box.w / k + 2, h: r.box.h / k + 2, fill: '#ffffff'};
  nb.ink = sampleInk(hi, nb);
  return {num: r.num, weak: r.score > OCR_OK, numBox: nb};
}
