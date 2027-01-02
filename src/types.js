/* =====================================================================
   문제 유형 파악 — 문제 위의 「유형 09 약수의 개수 구하기」 제목을 읽음
   - 글자 정보가 있으면 그 글자를, 없으면 그림에서 읽음
     (번호: 숫자 인식, 이름: Tesseract.js 한글 인식 — 이 기기 안에서만 처리)
   - 잘못 읽은 이름은 고칠 수 있고, 고친 이름은 그 책 전체에 적용
   ===================================================================== */
const Types = (() => {
  const cache = new Map();      // 'doc|page|idx' -> Promise<{no,name}>
  let tess = null;              // Promise<worker|null>
  let tessFailed = false;

  /* ---------- 고친 이름 (이 브라우저에 저장, 학생 정보 아님) ---------- */
  const FIX_KEY = 'exam-maker-type-names';
  function fixes() { try { return JSON.parse(localStorage.getItem(FIX_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function setFix(key, name) {
    const f = fixes();
    if (name) f[key] = String(name).slice(0, 40); else delete f[key];
    try { localStorage.setItem(FIX_KEY, JSON.stringify(f)); } catch (e) {}
  }
  // 같은 번호가 다른 단원에 또 나올 수 있어 이름 앞 세 글자도 붙임
  function keyOf(book, no, name) {
    const head = String(name || '').replace(/[^가-힣A-Za-z]/g, '').slice(0, 3);
    return (book || '') + '#' + (no != null ? 'n' + no : '') + '#' + head;
  }
  function make(book, no, name) {
    const key = keyOf(book, no, name);
    const fixed = fixes()[key];
    return {key, book: book || '', no: no != null ? no : null, name: fixed || name || ''};
  }
  function label(t) {
    if (!t) return '';
    const name = fixes()[t.key] || t.name;
    return (t.no != null ? '유형 ' + String(t.no).padStart(2, '0') : '유형') + (name ? ' ' + name : '');
  }

  /* ---------- 한글 인식 불러오기 (처음 한 번) ---------- */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = res; s.onerror = () => { s.remove(); rej(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function getTess() {
    if (tess) return tess;
    tess = makeWorker({tessedit_pageseg_mode: '7', preserve_interword_spaces: '1'});
    return tess;
  }
  // 숫자만 읽는 일꾼 (문제 번호를 한 번 더 확인할 때)
  let tessD = null;
  function getDigits() {
    if (!tessD) tessD = makeWorker({tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789'});
    return tessD;
  }
  function makeWorker(params) {
    return (async () => {
      // 1) 사이트에 같이 올려 둔 파일  2) 공개 CDN (사이트 파일이 없는 내려받은 파일·Claude 안)
      const bases = ['ocr/', 'https://cdn.jsdelivr.net/npm/'];
      for (const base of bases) {
        try {
          const local = base === 'ocr/';
          if (!window.Tesseract) await loadScript(local ? base + 'tesseract.min.js' : base + 'tesseract.js@7.0.0/dist/tesseract.min.js');
          const opt = local
            ? {workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true}
            : {workerPath: base + 'tesseract.js@7.0.0/dist/worker.min.js', corePath: base + 'tesseract.js-core@7.0.0/', langPath: base + '@tesseract.js-data/kor@1.0.0/4.0.0_best_int', gzip: true};
          const w = await Promise.race([
            window.Tesseract.createWorker('kor', 1, opt),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 60000)),
          ]);
          await w.setParameters(params);
          return w;
        } catch (e) { /* 다음 방법 */ }
      }
      tessFailed = true;
      return null;
    })();
  }
  // 숫자 일꾼이 ms 안에 준비되면 true (준비가 안 되면 그 쪽은 확인 없이 진행)
  async function digitsReady(ms) {
    if (tessFailed) return false;
    try { const w = await Promise.race([getDigits(), new Promise(res => setTimeout(() => res(null), ms))]); return !!w; } catch (e) { return false; }
  }
  // 그림의 한 부분(번호 자리)을 숫자로 읽음 → {digits, conf} 또는 null
  async function readDigits(src, x, y, w, h, waitMs, kor, twice) {
    if (tessFailed || w < 2 || h < 2) return null;
    let wk;
    try {
      wk = await Promise.race([kor ? getTess() : getDigits(), new Promise(res => setTimeout(() => res('late'), waitMs || 15000))]);
    } catch (e) { return null; }
    if (!wk || wk === 'late') return null;
    // 글자 한 개는 잘 못 읽어서, 넉넉한 여백을 두고 같은 그림을 두 번 나란히 놓고 읽음 (같은 숫자가 두 번 나와야 함)
    const S2 = twice ? Math.max(0.5, Math.min(6, 36 / h)) : Math.max(1, Math.min(6, 44 / h));
    const gw = Math.round(w * S2), gh = Math.round(h * S2), pad = twice ? 30 : 12, sep = Math.round(gh * 0.7);
    const c = document.createElement('canvas');
    c.width = (twice ? gw * 2 + sep : gw) + pad * 2; c.height = gh + pad * 2;
    const g = c.getContext('2d', {willReadFrequently: true});
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, x, y, w, h, pad, pad, gw, gh);
    if (twice) g.drawImage(src, x, y, w, h, pad + gw + sep, pad, gw, gh);
    const d = g.getImageData(0, 0, c.width, c.height), a = d.data, n = c.width * c.height, L = new Uint8Array(n), hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) { L[i] = Math.min(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]); hist[L[i]]++; }
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break;
      sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, bt = wB * wF * (mB - mF) * (mB - mF);
      if (bt > best) { best = bt; th = t; }
    }
    for (let i = 0; i < n; i++) { const v = L[i] <= th ? 0 : 255; a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = v; }
    g.putImageData(d, 0, 0);
    try {
      const out = await wk.recognize(c);
      const half = t => { t = String(t || '').replace(/\s+/g, ''); const n = t.length; return n % 2 === 0 && n && t.slice(0, n / 2) === t.slice(n / 2) ? t.slice(0, n / 2) : null; };
      const text = twice ? half(out.data.text) : String(out.data.text || '').replace(/\s+/g, '');
      if (text == null) return null;             // 두 번 똑같이 못 읽으면 믿지 않음
      const digits = text.replace(/\D/g, '');
      if (kor) return {digits, text, conf: +out.data.confidence || 0};
      return digits ? {digits, conf: +out.data.confidence || 0} : null;
    } catch (e) { return null; }
  }

  /* ---------- 제목 글자 정리 ---------- */
  function parse(txt, noHint) {
    let t = String(txt || '').replace(/[|｜_~`'"“”‘’]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^.*?유\s*형/, '');   // 「유형」 글자까지 읽혔으면 그 뒤부터
    let no = noHint != null ? noHint : null;
    const m = /^\D{0,3}?(\d{1,3})(?!\s*-\s*\d)/.exec(t);
    if (m) { if (no == null) no = +m[1]; t = t.slice(m.index + m[0].length); }
    // 오른쪽 「개념 01-3」 같은 참고 표시는 뺌
    t = t.replace(/(개\s*[념녕별넘념]|개념|concept).*$/i, '').replace(/\d+\s*-\s*\d+.*$/, '');
    // 한글·영문·숫자·기본 기호만 남김
    t = t.replace(/[^가-힣A-Za-z0-9()+\-×÷=<>., ]/g, ' ').replace(/\s+/g, ' ').trim();
    // 앞뒤의 한 글자짜리 찌꺼기 제거
    t = t.replace(/^[A-Za-z0-9.,\- ]{1,2}\s+/, '').replace(/\s+[A-Za-z0-9.,\- ]{1,2}$/, '').trim();
    return {no, name: t.slice(0, 40)};
  }

  /* ---------- 그림에서 제목 읽기 ---------- */
  async function ocrSec(n, sec) {
    const hi = await getHi(n);
    const k = hi.scale;
    const x0 = sec.x2 + 1, x1 = Math.max(x0 + 40, sec.right);
    const y0 = sec.y - 3, y1 = sec.y2 + 3;
    // 번호: 숫자 인식으로 (빠르고 정확)
    let no = sec.no != null ? sec.no : null;
    if (no == null) {
      try {
        const r = OCR.readNumber(hi.canvas, x0 * k, y0 * k, Math.min(40, x1 - x0) * k, (y1 - y0) * k, 'auto', {minHr: 0.65, maxDigits: 3, colorCut: true, prefixLim: OCR_OK, minPrefix: 1, gapCut: true});
        if (r && r.num && r.score < 0.12) no = r.num;
      } catch (e) {}
    }
    // 이름: 한글 인식 (없으면 번호만)
    const w = await getTess();
    if (!w) return {no, name: ''};
    const S2 = Math.max(1, 40 / ((y1 - y0) * k));
    const c = document.createElement('canvas');
    c.width = Math.round((x1 - x0) * k * S2) + 20; c.height = Math.round((y1 - y0) * k * S2) + 20;
    const x = c.getContext('2d', {willReadFrequently: true});
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(hi.canvas, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, 10, 10, c.width - 20, c.height - 20);
    // 흑백으로 (글자 진하기 기준, 영역에 맞춘 문턱값)
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data, L = new Uint8Array(c.width * c.height), hist = new Uint32Array(256);
    for (let i = 0; i < L.length; i++) { L[i] = Math.min(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]); hist[L[i]]++; }
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue; const wF = L.length - wB; if (!wF) break;
      sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, bt = wB * wF * (mB - mF) * (mB - mF);
      if (bt > best) { best = bt; th = t; }
    }
    for (let i = 0; i < L.length; i++) { const v = L[i] <= th ? 0 : 255; a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = v; }
    // 제목 뒤 큰 빈칸(그 뒤 「개념 01-3」 같은 표시) 에서 자름
    {
      const W = c.width, Hh = c.height, colInk = new Uint16Array(W);
      for (let yy = 0; yy < Hh; yy++) for (let xx = 0; xx < W; xx++) if (!a[(yy * W + xx) * 4]) colInk[xx]++;
      const gapNeed = Math.round((c.height - 20) * 1.3);
      let seen = -1, blank = 0, cut = W;
      for (let xx = 0; xx < W; xx++) {
        if (colInk[xx]) { if (seen < 0) seen = xx; if (blank >= gapNeed && xx - blank - seen > gapNeed * 2) { cut = xx - blank + Math.round(blank / 2); break; } blank = 0; }
        else if (seen >= 0) blank++;
      }
      if (cut < W) { x.fillStyle = '#fff'; x.fillRect(cut, 0, W - cut, Hh); d.data.set(x.getImageData(0, 0, W, Hh).data); for (let yy = 0; yy < Hh; yy++) for (let xx = cut; xx < W; xx++) { const o = (yy * W + xx) * 4; a[o] = a[o + 1] = a[o + 2] = 255; } }
    }
    x.putImageData(d, 0, 0);
    try {
      const out = await w.recognize(c, {}, {blocks: true, text: true});
      let text = out.data.text;
      // 낱말 위치로 정리: 글자가 작아지거나(「개념」 표시) 큰 빈칸 뒤는 제목이 아님
      const words = [];
      for (const b of out.data.blocks || []) for (const pa of b.paragraphs || []) for (const ln of pa.lines || []) for (const wd of ln.words || []) words.push(wd);
      if (words.length) {
        const hs = words.map(wd => wd.bbox.y1 - wd.bbox.y0).filter(h => h > 4).sort((p, q) => p - q);
        const big = hs.length ? hs[Math.floor(hs.length * 0.5)] : 20;
        const keep = [];
        for (const wd of words) {
          const h = wd.bbox.y1 - wd.bbox.y0, t = (wd.text || '').trim();
          if (!t) continue;
          const prev = keep[keep.length - 1];
          const hangul = /[가-힣]/.test(t);
          if (keep.some(k => /[가-힣]/.test(k.text))) {
            if (prev && wd.bbox.x0 - prev.bbox.x1 > big * 1.4) break;
            if (h < big * 0.66 && !/^[()]/.test(t)) break;
            if (/\d\s*-\s*\d|^\d{2,}$/.test(t)) break;
            if (!hangul && /^[^A-Za-z]{1,3}$/.test(t)) break;
          }
          keep.push(wd);
        }
        // 낱말 사이가 좁으면 붙여 씀 (한 글자씩 나뉘어 읽히는 경우)
        if (keep.length) text = keep.map((k, i) => (i && k.bbox.x0 - keep[i - 1].bbox.x1 > big * 0.3 ? ' ' : '') + k.text.trim()).join('');
      }
      const p = parse(text, no);
      return {no: p.no, name: p.name};
    } catch (e) { return {no, name: ''}; }
  }

  function readSec(n, found, idx) {
    const key = S.docName + '|' + n + '|' + idx;
    if (cache.has(key)) return cache.get(key);
    const sec = found.secs[idx];
    const p = (async () => {
      if (sec.text) { const r = parse(sec.text, sec.no); if (r.name || r.no != null) return r; }
      return ocrSec(n, sec);
    })().catch(() => ({no: null, name: ''}));
    cache.set(key, p);
    return p;
  }

  // 쪽 n의 (col, y) 위치에 있는 문제의 유형. 이 쪽에 제목이 없으면 앞쪽(최대 4쪽)에서 찾음
  async function resolveAt(n, col, y, sec) {
    if (!S.pdf) return null;
    const book = S.docName;
    let found = await detect(n);
    let idx = sec;
    if (idx == null) {
      idx = -1;
      (found.secs || []).forEach((sc, i) => { if (sc.col < col || (sc.col === col && sc.y < y + 4)) idx = i; });
    }
    let page = n;
    for (let back = 1; idx < 0 && back <= 4 && page > 1; back++) {
      page = n - back;
      found = await detect(page);
      const ss = found.secs || [];
      if (ss.length) idx = ss.length - 1;
    }
    if (idx < 0 || !found.secs || !found.secs[idx]) return null;
    const r = await readSec(page, found, idx);
    if (r.no == null && !r.name) return null;
    return make(book, r.no, r.name);
  }

  function reset() { cache.clear(); }
  function nameOf(t) { return t ? (fixes()[t.key] || t.name || '') : ''; }
  return {readDigits, digitsReady, resolveAt, label, nameOf, make, setFix, fixes, keyOf, reset, parse, get ocrAvailable() { return !tessFailed; }};
})();
