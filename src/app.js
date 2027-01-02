/* ---------- 기본 설정 ---------- */
const HI = 3;                 // 문제를 잘라낼 때의 해상도 배율 (72dpi x 3 = 216dpi)
const A4 = {w: 595.28, h: 841.89};
const MAX_ITEMS = 300;        // 시험지 한 개에 담을 수 있는 최대 문제 수
const MAX_PER_PAGE = 6;

const $ = id => document.getElementById(id);
const S = {
  pdf: null, docName: '', loadToken: 0,
  page: 1, pageW: 0, pageH: 0,
  detected: new Map(),   // 쪽 -> 찾은 문제 목록 (Promise)
  hiCache: new Map(),    // 쪽 -> 고해상도 렌더 (Promise)
  sel: null,             // 지금 선택한 영역 {x,y,w,h,num,numBox}
  items: [],             // 담은 문제
  bitmaps: new Map(),    // id -> ImageBitmap/Image (미리보기·저장용)
  seq: 0, busy: false, renderTask: null, cutGap: true, keepSpace: true, skew: new Map()
};

/* ---------- 라이브러리 준비 ---------- */
let libsOk = true;
try {
  if (!window.pdfjsLib || !window.PDFLib) throw new Error('lib');
  const b64 = $('pdfw').textContent.trim();
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const wurl = URL.createObjectURL(new Blob([u8], {type: 'text/javascript'}));
  pdfjsLib.GlobalWorkerOptions.workerSrc = wurl;
  $('pdfw').textContent = '';
} catch (e) {
  libsOk = false;
}

/* ---------- 작은 도우미 ---------- */
let toastTimer = 0;
function toast(msg, err) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'on' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, err ? 6000 : 3500);
}
// 몇 초 동안 떠 있다가 사라지는 안내 상자
let noticeTimer = 0;
function notice(title, line, sub, ms = 9000) {
  $('noticeT').textContent = title; $('noticeP').textContent = line; $('noticeS').textContent = sub || '';
  const bar = $('noticeBar'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = 'shrink ' + ms + 'ms linear forwards';
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, ms);
}
function busy(on, msg) {
  S.busy = on;
  $('busyMsg').textContent = msg || '처리 중…';
  $('busy').className = on ? 'on' : '';
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function parseNums(str) {
  // "3, 5, 7-9" -> [3,5,7,8,9]  (잘못된 부분은 bad 에 모음)
  const out = [], bad = [];
  const parts = String(str).replace(/[~〜∼]/g, '-').split(/[,，\s]+/).filter(Boolean);
  for (const p of parts) {
    let m;
    if ((m = /^(\d{1,4})$/.exec(p))) {
      const n = +m[1]; if (n >= 1 && n <= 9999) out.push(n); else bad.push(p);
    } else if ((m = /^(\d{1,4})-(\d{1,4})$/.exec(p))) {
      let a = +m[1], b = +m[2];
      if (a > b) [a, b] = [b, a];
      if (a < 1 || b - a > 200) { bad.push(p); continue; }
      for (let n = a; n <= b; n++) out.push(n);
    } else bad.push(p);
  }
  return {nums: [...new Set(out)], bad};
}

function safeFileName(raw) {
  let n = String(raw || '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ').trim()
    .replace(/\.pdf$/i, '').replace(/[. ]+$/g, '').replace(/^[. ]+/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = '_' + n;
  if (n.length > 100) n = n.slice(0, 100).trim();
  return (n || '시험지') + '.pdf';
}

/* ---------- PDF 열기 ---------- */
async function openFile(file) {
  if (!file) return;
  if (!libsOk) { toast('프로그램 구성 요소를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요.', true); return; }
  if (S.busy) return;
  const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  if (!isPdf) { toast('PDF 파일만 열 수 있습니다.', true); return; }
  if (file.size === 0) { toast('빈 파일입니다.', true); return; }
  const token = ++S.loadToken;
  busy(true, 'PDF를 여는 중…');
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const head = new TextDecoder('latin1').decode(data.subarray(0, 1024));
    if (!head.includes('%PDF')) throw {msg: 'PDF 형식이 아닌 파일입니다.'};
    const task = pdfjsLib.getDocument({data, isEvalSupported: false, disableAutoFetch: true});
    const pdf = await task.promise;
    if (token !== S.loadToken) { pdf.destroy(); return; }
    if (S.pdf) { try { S.pdf.destroy(); } catch (e) {} }
    S.pdf = pdf; S.docName = file.name;
    S.detected.clear(); S.hiCache.clear(); S.skew.clear(); S.sel = null; S.scanWarned = false;
    OCR.reset(); Types.reset();
    $('docName').textContent = file.name + ' · ' + pdf.numPages + '쪽';
    $('pgCount').textContent = '/ ' + pdf.numPages;
    $('qPage').max = pdf.numPages; $('pg').max = pdf.numPages;
    ['prev', 'next', 'pg', 'qAdd'].forEach(i => $(i).disabled = false);
    $('empty').style.display = 'none';
    $('stage').classList.add('on');
    busy(false);
    await showPage(1);
  } catch (e) {
    busy(false);
    const name = e && e.name;
    let msg = (e && e.msg) || 'PDF를 열지 못했습니다. 파일이 손상되었을 수 있습니다.';
    if (name === 'PasswordException' || (e && /password/i.test(e.message || ''))) msg = '암호가 걸린 PDF는 열 수 없습니다. 암호를 푼 PDF로 다시 시도해 주세요.';
    toast(msg, true);
  }
}

/* ---------- 기울기 바로잡기 ---------- */
// 글줄이 가로로 반듯할 때 줄마다 잉크가 가장 뭉침 → 여러 각도로 기울여 보며 가장 뭉치는 각도를 찾음 (도 단위)
function estimateSkew(src) {
  // 가로 1pt 정도 해상도로 줄여서 잉크 점을 모음
  const f = Math.max(1, src.width / 1400);
  const W = Math.max(50, Math.round(src.width / f)), H = Math.max(50, Math.round(src.height / f));
  const t = document.createElement('canvas'); t.width = W; t.height = H;
  const tx = t.getContext('2d', {willReadFrequently: true});
  tx.drawImage(src, 0, 0, W, H);
  const d = tx.getImageData(0, 0, W, H).data;
  // 종이 밝기(가장 흔한 밝기)에 맞춘 기준: 종이보다 확실히 어두운 점만 잉크
  const hist = new Uint32Array(256);
  for (let i = 0; i < W * H; i++) { const o = i * 4; hist[(d[o] * 3 + d[o + 1] * 6 + d[o + 2]) / 10 | 0]++; }
  let acc = 0, paper = 255; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > W * H * 0.5) { paper = v; break; } }
  // 가장 어두운 2% 밝기와 종이 밝기의 중간을 기준으로 (흐리고 연한 스캔도 글자 점이 충분히 모이게)
  let dark = 0; acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > W * H * 0.02) { dark = v; break; } }
  const th = paper - Math.max(35, Math.min(90, (paper - dark) * 0.5));
  const xs = [], ys = [];
  const mx = Math.floor(W * 0.04), my = Math.floor(H * 0.03);
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) {
    const o = (y * W + x) * 4;
    if ((d[o] * 3 + d[o + 1] * 6 + d[o + 2]) / 10 < th) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 800) return 0;
  const step = Math.max(1, Math.floor(xs.length / 150000));
  // 반듯한 각도에서는 글줄 사이가 깨끗하게 비어 줄별 잉크 양이 크게 오르내림 → 이웃 줄 차이의 제곱합이 큼
  const score = a => {
    const tn = Math.tan(a * Math.PI / 180), off = Math.ceil(W * 0.06) + 2;
    const h = new Float64Array(H + 2 * off + 2);
    for (let i = 0; i < xs.length; i += step) { const r = Math.round(ys[i] - (xs[i] - W / 2) * tn) + off; if (r >= 0 && r < h.length) h[r]++; }
    let sc = 0; for (let r = 1; r < h.length; r++) { const dd = h[r] - h[r - 1]; sc += dd * dd; }
    return sc;
  };
  let best = 0, bs = -1;
  for (let a = -3; a <= 3.0001; a += 0.1) { const sc = score(a); if (sc > bs) { bs = sc; best = a; } }
  let b2 = best;
  for (let a = best - 0.1; a <= best + 0.1001; a += 0.02) { const sc = score(a); if (sc > bs) { bs = sc; b2 = a; } }
  // 0도보다 확실히 나을 때만
  return bs > score(0) * 1.008 ? Math.round(b2 * 100) / 100 : 0;
}
function rotateCanvas(src, deg) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d', {willReadFrequently: true});
  // 바깥(새로 드러나는 모서리)은 종이 색으로
  const sx = src.getContext('2d', {willReadFrequently: true}).getImageData(2, 2, 1, 1).data;
  x.fillStyle = 'rgb(' + sx[0] + ',' + sx[1] + ',' + sx[2] + ')'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(-deg * Math.PI / 180); x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/* ---------- 고해상도 렌더 (잘라내기·자동인식용) ---------- */
function getHi(n) {
  if (S.hiCache.has(n)) return S.hiCache.get(n);
  const pdf = S.pdf;
  const p = (async () => {
    const page = await pdf.getPage(n);
    const vp1 = page.getViewport({scale: 1});
    let scale = HI;
    // 아주 큰 쪽은 캔버스 한도를 넘지 않도록 배율을 줄임
    const maxSide = 5000;
    scale = Math.min(scale, maxSide / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({scale});
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const ctx = c.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({canvasContext: ctx, viewport: vp}).promise;
    // 스캔이 기울어져 있으면 바로 세움 (자동 인식·잘라내기 모두 세운 그림을 씀)
    // (글자 정보가 많은 쪽은 글자 위치와 그림이 어긋나지 않게 그대로 둠)
    let angle = 0, chars = 0;
    try { const tc = await page.getTextContent(); for (const it of tc.items) chars += (it.str || '').trim().length; } catch (e) { chars = 0; }
    if (chars < 150) { try { angle = estimateSkew(c); } catch (e) { angle = 0; } }
    let canvas = c;
    if (Math.abs(angle) >= 0.12) { canvas = rotateCanvas(c, angle); S.skew.set(n, angle); } else S.skew.delete(n);
    return {canvas, scale, w: vp1.width, h: vp1.height, page, vp1, angle};
  })();
  S.hiCache.set(n, p);
  p.catch(() => S.hiCache.delete(n));
  // 메모리를 아끼기 위해 최근 4쪽만 보관
  while (S.hiCache.size > 4) {
    const k = S.hiCache.keys().next().value;
    S.hiCache.delete(k);
  }
  return p;
}

/* ---------- 화면에 쪽 보여주기 ---------- */
async function showPage(n) {
  if (!S.pdf) return;
  n = clamp(Math.round(+n) || 1, 1, S.pdf.numPages);
  S.page = n; S.sel = null;
  $('pg').value = n;
  if (!$('qPage').value || document.activeElement !== $('qPage')) $('qPage').value = n;
  $('prev').disabled = n <= 1; $('next').disabled = n >= S.pdf.numPages;
  const pdf = S.pdf;
  try {
    const page = await pdf.getPage(n);
    if (pdf !== S.pdf || n !== S.page) return;
    const vp1 = page.getViewport({scale: 1});
    S.pageW = vp1.width; S.pageH = vp1.height;
    const cssW = Math.min($('stageWrap').clientWidth - 20, 820) || 600;
    const scale = Math.max(0.5, cssW / vp1.width * (window.devicePixelRatio || 1));
    const vp = page.getViewport({scale: Math.min(scale, 4)});
    const cv = $('view');
    if (S.renderTask) { try { S.renderTask.cancel(); } catch (e) {} }
    const tmp = document.createElement('canvas');
    tmp.width = Math.ceil(vp.width); tmp.height = Math.ceil(vp.height);
    const task = page.render({canvasContext: tmp.getContext('2d'), viewport: vp});
    S.renderTask = task;
    await task.promise;
    if (pdf !== S.pdf || n !== S.page) return;
    cv.width = tmp.width; cv.height = tmp.height;
    cv.getContext('2d').drawImage(tmp, 0, 0);
    $('stage').style.aspectRatio = vp1.width + ' / ' + vp1.height;
    drawOverlay();
    const found = await detect(n);
    if (pdf !== S.pdf || n !== S.page) return;
    // 기울기를 바로잡은 쪽은 화면에도 세운 모양으로 보여 줌 (찾은 상자와 위치가 맞게)
    if (S.skew.has(n)) {
      const x = cv.getContext('2d');
      x.save(); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
      x.translate(cv.width / 2, cv.height / 2); x.rotate(-S.skew.get(n) * Math.PI / 180); x.drawImage(tmp, -tmp.width / 2, -tmp.height / 2); x.restore();
    }
    drawOverlay();
    // 다음 쪽을 미리 살펴 둠 (넘길 때 바로 보이게, 번호 이어짐도 참고)
    if (n < pdf.numPages && !S.detected.has(n + 1)) {
      setTimeout(() => { if (pdf === S.pdf && S.page === n && !S.detected.has(n + 1)) detect(n + 1).catch(() => {}); }, 400);
    }
    if (found.noText && !found.length && !S.scanWarned) { S.scanWarned = true; toast('이 PDF는 글자 정보가 없는(스캔) 파일이라 문제를 자동으로 찾지 못합니다. 문제 영역을 마우스로 끌어 선택해 주세요.'); }
  } catch (e) {
    if (e && e.name === 'RenderingCancelledException') return;
    toast(n + '쪽을 그리지 못했습니다.', true);
  }
}

/* ---------- 겹쳐 그리기 (찾은 상자 / 선택 영역) ---------- */
function pct(v, total) { return (v / total * 100) + '%'; }
async function drawOverlay() {
  const ov = $('overlay');
  ov.replaceChildren();
  if (!S.pdf || !S.pageW) return;
  const n = S.page;
  const found = S.detected.has(n) ? await S.detected.get(n) : [];
  if (n !== S.page) return;
  ov.replaceChildren();
  found.forEach((f, idx) => {
    const b = document.createElement('div');
    const added = f.num != null && S.items.some(it => it.src === S.docName && it.page === n && it.num === f.num);
    b.className = 'box' + (added ? ' added' : '') + (f.num == null ? ' unk' : f.guess ? ' guess' : '');
    Object.assign(b.style, {left: pct(f.x, S.pageW), top: pct(f.y, S.pageH), width: pct(f.w, S.pageW), height: pct(f.h, S.pageH)});
    const lab = document.createElement('span');
    lab.textContent = boxLabel(f) + (added ? ' ✓' : '');
    b.appendChild(lab);
    b.dataset.idx = idx;
    ov.appendChild(b);
  });
  if (S.sel) {
    const s = document.createElement('div');
    s.className = 'sel';
    Object.assign(s.style, {left: pct(S.sel.x, S.pageW), top: pct(S.sel.y, S.pageH), width: pct(S.sel.w, S.pageW), height: pct(S.sel.h, S.pageH)});
    for (const h of ['nw', 'ne', 'sw', 'se']) {
      const d = document.createElement('div'); d.className = 'h'; d.dataset.h = h; s.appendChild(d);
    }
    // 고른 상자 바로 아래(아래가 모자라면 위)에 담기 버튼
    const go = document.createElement('div');
    go.className = 'selgo' + (S.sel.y + S.sel.h > S.pageH * 0.93 ? ' up' : '');
    const b1 = document.createElement('button'); b1.type = 'button'; b1.className = 'go';
    b1.textContent = targetSid() ? '학생 오답에 담기' : '시험지에 담기';
    b1.addEventListener('click', e => { e.stopPropagation(); addSelection(); });
    const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'no'; b2.textContent = '취소';
    b2.addEventListener('click', e => { e.stopPropagation(); S.sel = null; drawOverlay(); });
    go.append(b1, b2);
    s.appendChild(go);
    ov.appendChild(s);
  }
  $('selBar').hidden = !S.sel;
  $('selDel').hidden = !(S.sel && S.sel.found);
  if (S.sel) {
    $('selInfo').textContent = S.page + '쪽에서 영역을 골랐습니다.';
    if (document.activeElement !== $('selNum')) $('selNum').value = S.sel.num != null ? S.sel.num : '';
  }
  $('numTool').hidden = !found.length;
}
function boxLabel(f) {
  if (f.num == null) return (f.label ? f.label + ' ' : '') + '번호?';
  return (f.label ? f.label + ' ' : '') + f.num + '번' + (f.guess ? ' (추정)' : '');
}

/* 마우스·터치로 영역 고르기 */
{
  const ov = $('overlay');
  let drag = null;
  const pt = e => {
    const r = ov.getBoundingClientRect();
    return {x: clamp((e.clientX - r.left) / r.width * S.pageW, 0, S.pageW), y: clamp((e.clientY - r.top) / r.height * S.pageH, 0, S.pageH)};
  };
  ov.addEventListener('pointerdown', e => {
    if (!S.pdf || e.button > 0) return;
    if (e.target.closest && e.target.closest('.selgo')) return;   // 담기·취소 버튼은 그냥 누르기
    e.preventDefault();
    const p = pt(e);
    const t = e.target;
    drag = {sx: p.x, sy: p.y, moved: false, target: t, mode: 'new', orig: S.sel ? {...S.sel} : null};
    if (t.classList.contains('h')) drag.mode = 'resize:' + t.dataset.h;
    else if (t.classList.contains('sel')) drag.mode = 'move';
    try { ov.setPointerCapture(e.pointerId); } catch (er) {}
  });
  ov.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = pt(e);
    const dx = p.x - drag.sx, dy = p.y - drag.sy;
    const r = ov.getBoundingClientRect();
    if (!drag.moved && Math.hypot(dx / S.pageW * r.width, dy / S.pageH * r.height) < 5) return;
    drag.moved = true;
    if (drag.mode === 'new') {
      S.sel = {x: Math.min(drag.sx, p.x), y: Math.min(drag.sy, p.y), w: Math.abs(dx), h: Math.abs(dy), num: null, numBox: null};
    } else if (drag.mode === 'move' && drag.orig) {
      const o = drag.orig;
      S.sel = {...o, x: clamp(o.x + dx, 0, S.pageW - o.w), y: clamp(o.y + dy, 0, S.pageH - o.h)};
      if (o.numBox) S.sel.numBox = {...o.numBox, x: o.numBox.x + (S.sel.x - o.x), y: o.numBox.y + (S.sel.y - o.y)};
    } else if (drag.mode.startsWith('resize') && drag.orig) {
      const o = drag.orig, h = drag.mode.slice(7);
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      if (h.includes('w')) x0 = p.x; if (h.includes('e')) x1 = p.x;
      if (h.includes('n')) y0 = p.y; if (h.includes('s')) y1 = p.y;
      S.sel = {...o, x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0)};
    }
    drawOverlay();
  });
  const end = async e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) {
      const box = d.target.closest && d.target.closest('.box');
      if (box) {
        const found = await detect(S.page);
        const f = found[+box.dataset.idx];
        if (f) S.sel = {x: f.x, y: f.y, w: f.w, h: f.h, num: f.num, label: f.label || '', numBox: f.numBox ? {...f.numBox} : null, found: f};
      } else if (!d.target.closest || !d.target.closest('.sel')) S.sel = null;
    } else if (S.sel && (S.sel.w < 8 || S.sel.h < 8)) {
      S.sel = null;
    }
    drawOverlay();
  };
  ov.addEventListener('pointerup', end);
  ov.addEventListener('pointercancel', end);
}

/* ---------- 문제 담기 ---------- */
async function cropToItem(n, r, num, numBox, label) {
  const hi = await getHi(n);
  const k = hi.scale;
  const x = clamp(r.x, 0, hi.w), y = clamp(r.y, 0, hi.h);
  const w = clamp(r.w, 1, hi.w - x), h = clamp(r.h, 1, hi.h - y);
  // 같은 지시문([4~6] 다음을 계산하시오.)을 문제 위에 붙임
  let pre = null;
  if (r.pre && r.pre.h > 2 && r.pre.h < 40) {
    const px = clamp(r.pre.x, 0, hi.w), py = clamp(r.pre.y, 0, hi.h);
    pre = {x: px, y: py, w: clamp(r.pre.w, 1, hi.w - px), h: clamp(r.pre.h, 1, hi.h - py)};
  }
  const gap = pre ? 6 : 0, ph = pre ? pre.h + gap : 0;
  const W2 = pre ? Math.max(w, pre.w) : w, H2 = h + ph;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W2 * k)); c.height = Math.max(1, Math.round(H2 * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  if (pre) ctx.drawImage(hi.canvas, Math.round(pre.x * k), Math.round(pre.y * k), Math.round(pre.w * k), Math.round(pre.h * k), 0, 0, Math.round(pre.w * k), Math.round(pre.h * k));
  const bw = Math.round(w * k), bh = Math.round(h * k);
  ctx.drawImage(hi.canvas, Math.round(x * k), Math.round(y * k), bw, bh, 0, Math.round(ph * k), bw, bh);
  const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/png'));
  let nb = null;
  if (numBox) {
    const bx = numBox.x - x, by = numBox.y - y;
    if (bx > -4 && by > -4 && bx < w && by < h) nb = {x: Math.max(0, bx), y: Math.max(0, by) + ph, w: numBox.w, h: numBox.h, fill: numBox.fill || '#ffffff', ink: numBox.ink || '#111111', center: !!numBox.center};
  }
  return {id: ++S.seq, src: S.docName, page: n, num: num || null, label: label || '', w: W2, h: H2, blob, url: URL.createObjectURL(blob), numBox: nb, type: null};
}

/* ---------- 담은 문제의 유형 읽기 (뒤에서 차례로) ---------- */
let typeQueue = Promise.resolve();
function attachType(it, n, col, y, sec) {
  const doc = S.pdf;
  typeQueue = typeQueue.then(async () => {
    if (doc !== S.pdf) return;
    try { it.type = await Types.resolveAt(n, col, y, sec); } catch (e) { it.type = null; }
    it.typeDone = true;
    if (S.items.includes(it)) renderList();
    if (it.onType) it.onType(it.type);
  });
  return typeQueue;
}
// 직접 그린 영역이 어느 단인지 (찾은 문제들의 단 위치로 판단)
function colAt(found, x) {
  const right = found.filter(f => f.col === 1);
  if (!right.length) return 0;
  return x >= Math.min(...right.map(f => f.x)) - 20 ? 1 : 0;
}

async function addItems(newOnes) {
  for (const it of newOnes) {
    let bmp;
    try { bmp = await createImageBitmap(it.blob); }
    catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = it.url; }); }
    S.bitmaps.set(it.id, bmp);
    S.items.push(it);
  }
  renderList(); drawOverlay(); schedulePreview();
}

function targetSid() { const v = $('target').value; return v ? v : null; }
function updateTargetUi() {
  const sid = targetSid();
  const st = sid ? Students.get(sid) : null;
  $('qAdd').textContent = st ? st.name + ' 오답에 저장' : '시험지에 추가';
  $('selAdd').textContent = st ? '이 영역을 ' + st.name + ' 오답에 저장' : '이 영역을 시험지에 추가';
}
// 담기: 시험지 또는 학생 오답
async function deliverItems(list) {
  const sid = targetSid();
  if (sid) {
    const r = await Students.addWrongs(sid, list);
    for (const it of list) URL.revokeObjectURL(it.url);
    return r;
  }
  await addItems(list);
  return null;
}

async function quickAdd() {
  if (!S.pdf || S.busy) return;
  const n = Math.round(+$('qPage').value);
  if (!Number.isFinite(n) || n < 1 || n > S.pdf.numPages) { toast('쪽 번호는 1부터 ' + S.pdf.numPages + ' 사이로 넣어 주세요.', true); $('qPage').focus(); return; }
  const {nums, bad} = parseNums($('qNums').value);
  if (bad.length) { toast('알아볼 수 없는 번호: ' + bad.join(', '), true); $('qNums').focus(); return; }
  if (!nums.length) { toast('문제 번호를 넣어 주세요. 예: 3, 5, 7-9', true); $('qNums').focus(); return; }
  if (!targetSid() && S.items.length + nums.length > MAX_ITEMS) { toast('한 시험지에는 최대 ' + MAX_ITEMS + '문제까지 담을 수 있습니다.', true); return; }
  busy(true, n + '쪽에서 문제를 찾는 중…');
  try {
    const found = await detect(n);
    const got = [], missing = [], dup = [];
    const sid = targetSid();
    for (const num of nums) {
      const f = found.find(x => x.num === num && !x.alt) || found.find(x => x.num === num);
      if (!f) { missing.push(num); continue; }
      if (!sid && S.items.some(it => it.src === S.docName && it.page === n && it.num === num)) { dup.push(num); continue; }
      const it = await cropToItem(n, f, num, f.numBox, f.label);
      attachType(it, n, f.col || 0, f.y, f.sec != null && f.sec >= 0 ? f.sec : null);
      got.push(it);
    }
    const res = got.length ? await deliverItems(got) : null;
    busy(false);
    if (n !== S.page) await showPage(n);
    const msgs = [];
    const guessed = nums.filter(num => found.some(x => x.num === num && x.guess));
    if (got.length) msgs.push(res ? Students.get(sid).name + ' 오답에 ' + got.length + '문제를 저장했습니다' + (res.again ? ' (다시 틀린 문제 ' + res.again + '개는 횟수 +1)' : '') : got.length + '문제를 담았습니다');
    if (guessed.length) msgs.push(guessed.join(', ') + '번은 번호를 추정한 것이니 확인하세요');
    if (dup.length) msgs.push(dup.join(', ') + '번은 이미 담겨 있어 건너뜀');
    if (missing.length) {
      msgs.push(missing.join(', ') + '번은 ' + n + '쪽에서 찾지 못했습니다' + (found.noText ? ' (글자 정보가 없는 스캔 PDF라 자동 인식이 안 됩니다)' : '') + '. 페이지에서 직접 끌어 선택해 주세요');
    }
    toast(msgs.join(' · ') + '.', missing.length > 0 && !got.length);
    if (got.length) $('qNums').value = '';
  } catch (e) {
    busy(false);
    toast('문제를 담는 중에 오류가 났습니다. 다시 시도해 주세요.', true);
  }
}

async function addSelection() {
  if (!S.sel || S.busy) return;
  if (!targetSid() && S.items.length >= MAX_ITEMS) { toast('한 시험지에는 최대 ' + MAX_ITEMS + '문제까지 담을 수 있습니다.', true); return; }
  const typed = $('selNum').value.trim();
  if (typed !== '') {
    const v = Math.round(+typed);
    if (!Number.isFinite(v) || v < 1 || v > 9999) { toast('번호는 1~9999 사이의 숫자로 넣어 주세요.', true); $('selNum').focus(); return; }
    S.sel.num = v;
  }
  busy(true, '영역을 잘라 담는 중…');
  try {
    const s = {...S.sel};
    if (s.num == null) {
      // 직접 그린 영역 안(위쪽)에 자동으로 찾은 문제 번호가 있으면 그 번호를 씀
      const found = await detect(S.page);
      const inside = found.filter(f => {
        if (!f.numBox) return false;
        const cx = f.numBox.x + f.numBox.w / 2, cy = f.numBox.y + f.numBox.h / 2;
        return cx > s.x && cx < s.x + s.w && cy > s.y && cy < s.y + s.h;
      })
        .sort((a, b) => a.numBox.y - b.numBox.y);
      if (inside.length && inside[0].numBox.y - s.y < Math.max(40, s.h * 0.25)) { s.num = inside[0].num; s.numBox = {...inside[0].numBox}; s.label = inside[0].label || ''; }
    } else if (!s.numBox) {
      const found = await detect(S.page);
      const f = found.find(o => o.numBox && o.numBox.x + o.numBox.w / 2 > s.x && o.numBox.x + o.numBox.w / 2 < s.x + s.w && o.numBox.y + o.numBox.h / 2 > s.y && o.numBox.y + o.numBox.h / 2 < s.y + s.h);
      if (f) s.numBox = {...f.numBox};
    }
    const it = await cropToItem(S.page, s, s.num, s.numBox, s.label);
    { const fd = await detect(S.page); attachType(it, S.page, colAt(fd, s.x), s.y, null); }
    const sid = targetSid();
    const res = await deliverItems([it]);
    S.sel = null; busy(false); drawOverlay();
    toast(S.page + '쪽 ' + (it.num ? it.num + '번 ' : '') + (res ? '문제를 ' + Students.get(sid).name + ' 오답에 저장했습니다' + (res.again ? ' (다시 틀림, 횟수 +1)' : '') + '.' : '문제를 담았습니다.'));
  } catch (e) {
    busy(false); toast('영역을 담지 못했습니다.', true);
  }
}

function removeItem(id) {
  const i = S.items.findIndex(x => x.id === id);
  if (i < 0) return;
  const [it] = S.items.splice(i, 1);
  URL.revokeObjectURL(it.url);
  const b = S.bitmaps.get(id); if (b && b.close) b.close();
  S.bitmaps.delete(id);
  renderList(); drawOverlay(); schedulePreview();
}
function moveItem(id, dir) {
  const i = S.items.findIndex(x => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= S.items.length) return;
  [S.items[i], S.items[j]] = [S.items[j], S.items[i]];
  renderList(); schedulePreview();
}

function settings() {
  const perPage = clamp(Math.round(+$('perPage').value) || 4, 1, MAX_PER_PAGE);
  let cols = +$('cols').value === 1 ? 1 : 2;
  if (perPage === 1) cols = 1;
  return {perPage, cols, title: $('title').value.trim().slice(0, 60), nameLine: $('nameLine').checked, renum: $('renum').checked};
}

function renderList() {
  const ul = $('list');
  const st = settings();
  ul.replaceChildren();
  S.items.forEach((it, i) => {
    if (i > 0 && i % st.perPage === 0) {
      const br = document.createElement('li');
      br.className = 'pagebreak'; br.style.display = 'block'; br.style.border = '0'; br.style.padding = '0'; br.style.background = 'none';
      br.textContent = '— ' + (i / st.perPage + 1) + '페이지 —';
      ul.appendChild(br);
    }
    const li = document.createElement('li');
    const ck = document.createElement('input'); ck.type = 'checkbox'; ck.className = 'ck'; ck.checked = !!it.checked;
    ck.setAttribute('aria-label', (i + 1) + '번 문제 선택');
    ck.addEventListener('change', () => { it.checked = ck.checked; updateToStu(); });
    const n = document.createElement('span'); n.className = 'n'; n.textContent = i + 1;
    const img = document.createElement('img'); img.src = it.url; img.alt = (i + 1) + '번 문제 미리보기';
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = it.page + '쪽 ' + (it.label ? it.label + ' ' : '') + (it.num ? it.num + '번' : '직접 선택');
    const ty = document.createElement('small'); ty.className = 'ty';
    ty.textContent = it.type ? Types.label(it.type) : (it.typeDone ? '유형 모름' : '유형 읽는 중…');
    meta.appendChild(ty);
    const sm = document.createElement('small'); sm.textContent = it.src; meta.appendChild(sm);
    const acts = document.createElement('div'); acts.className = 'acts';
    const mk = (txt, label, fn, dis) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = label; b.setAttribute('aria-label', label); b.disabled = !!dis; b.addEventListener('click', fn); return b; };
    acts.append(
      mk('▲', '위로', () => moveItem(it.id, -1), i === 0),
      mk('▼', '아래로', () => moveItem(it.id, 1), i === S.items.length - 1),
      mk('✕', '빼기', () => removeItem(it.id))
    );
    li.append(ck, n, img, meta, acts);
    ul.appendChild(li);
  });
  const pages = Math.ceil(S.items.length / st.perPage);
  $('count').textContent = S.items.length + '문제 · ' + pages + '페이지';
  $('listEmpty').hidden = S.items.length > 0;
  $('save').disabled = S.items.length === 0;
  $('clearAll').disabled = S.items.length === 0;
  updateToStu();
  try { Students.updateRec(); } catch (e) { /* 학생 관리 준비 전 */ }
}
function updateToStu() {
  const n = S.items.filter(it => it.checked).length;
  $('toStuBar').hidden = !S.items.length || !Students.count();
  $('toStu').textContent = n ? '체크한 ' + n + '문제를 오답에 저장' : '문제를 체크하세요';
  $('toStu').disabled = !n;
}

/* ---------- 시험지 한 쪽 그리기 (미리보기·저장 공용) ---------- */
const FONT = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic",sans-serif';
function drawSheet(ctx, k, list, startNo, pageNo, totalPages, st) {
  const W = A4.w, H = A4.h, M = 36;
  ctx.save();
  ctx.scale(k, k);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#111'; ctx.strokeStyle = '#111'; ctx.textBaseline = 'alphabetic';
  let y = M;
  const hasHeader = st.title || st.nameLine;
  if (hasHeader) {
    if (st.title) {
      ctx.font = '700 20px ' + FONT; ctx.textAlign = 'center';
      ctx.fillText(st.title, W / 2, y + 18, W - 2 * M);
      y += 28;
    }
    if (st.nameLine) {
      ctx.font = '400 10.5px ' + FONT; ctx.textAlign = 'right';
      ctx.fillText('이름 ____________    점수 ________', W - M, y + 12);
      ctx.textAlign = 'left';
      ctx.fillText(pageNo + ' / ' + totalPages, M, y + 12);
      y += 18;
    }
    y += 4;
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
    y += 12;
  }
  const bottom = H - M;
  // 쪽 번호
  ctx.font = '400 9px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = '#444';
  ctx.fillText('- ' + pageNo + ' -', W / 2, H - 16);
  ctx.fillStyle = '#111';

  const cols = st.cols, rows = Math.ceil(st.perPage / cols), gapX = 22, gapY = 30;
  const cw = (W - 2 * M - (cols - 1) * gapX) / cols;
  const ch = (bottom - y - (rows - 1) * gapY) / rows;
  if (cols === 2) {
    ctx.strokeStyle = '#999'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(W / 2, y); ctx.lineTo(W / 2, bottom); ctx.stroke();
    ctx.strokeStyle = '#111';
  }
  list.forEach((it, i) => {
    const c = cols === 2 ? Math.floor(i / rows) : 0;
    const r = cols === 2 ? i % rows : i;
    const cx = M + c * (cw + gapX), cy = y + r * (ch + gapY);
    const no = startNo + i;
    const useCover = st.renum && it.numBox;
    const labelH = st.renum && !it.numBox ? 18 : 0;
    const s = Math.min(1, cw / it.w, Math.max(10, ch - labelH - 12) / it.h); // 아래쪽에 빈칸을 남겨 문제를 확실히 구분
    const iw = it.w * s, ih = it.h * s;
    const bmp = S.bitmaps.get(it.id);
    if (labelH) {
      ctx.font = '700 13px ' + FONT; ctx.textAlign = 'left';
      ctx.fillText(no + '.', cx, cy + 13);
    }
    if (bmp) ctx.drawImage(bmp, cx, cy + labelH, iw, ih);
    if (useCover) {
      const nb = it.numBox;
      const bx = cx + nb.x * s, by = cy + nb.y * s, bw = nb.w * s, bh = nb.h * s;
      ctx.fillStyle = nb.fill || '#ffffff'; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = nb.ink || '#111111';
      ctx.textBaseline = 'middle';
      if (nb.center) {
        const txt = String(no);
        const fs = Math.max(7, Math.min(bh * 0.72, bw / (txt.length * 0.62 + 0.4)));
        ctx.font = '700 ' + fs.toFixed(1) + 'px ' + FONT; ctx.textAlign = 'center';
        ctx.fillText(txt, bx + bw / 2, by + bh / 2 + fs * 0.04);
      } else {
        const fs = Math.max(9, Math.min(16, bh * 0.78));
        ctx.font = '700 ' + fs.toFixed(1) + 'px ' + FONT; ctx.textAlign = 'left';
        ctx.fillText(no + '.', bx, by + bh / 2);
      }
      ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#111';
    }
  });
  ctx.restore();
}

function pagesOf(st) {
  const out = [];
  for (let i = 0; i < S.items.length; i += st.perPage) out.push(S.items.slice(i, i + st.perPage));
  return out;
}

/* ---------- 미리보기 ---------- */
let pvTimer = 0, pvGen = 0;
function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 150); }
async function renderPreview() {
  const gen = ++pvGen;
  try { await document.fonts.load('700 20px "Noto Sans KR"'); } catch (e) {}
  if (gen !== pvGen) return;
  const box = $('preview');
  const st = settings();
  const pages = pagesOf(st);
  if (!pages.length) {
    const p = document.createElement('p'); p.className = 'hint'; p.textContent = '문제를 담으면 시험지 모양이 여기에 나타납니다.';
    box.replaceChildren(p); return;
  }
  const k = 1.4;
  const frag = [];
  pages.forEach((list, pi) => {
    const c = document.createElement('canvas');
    c.width = Math.round(A4.w * k); c.height = Math.round(A4.h * k);
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', '시험지 ' + (pi + 1) + '페이지 미리보기');
    drawSheet(c.getContext('2d'), k, list, pi * st.perPage + 1, pi + 1, pages.length, st);
    frag.push(c);
  });
  box.replaceChildren(...frag);
}

/* ---------- PDF로 저장 ---------- */
let downloadsP = null;
function getDownloads() {
  if (!downloadsP) {
    downloadsP = (async () => {
      try {
        if (!window.claude || typeof window.claude.use !== 'function') return null;
        return await Promise.race([window.claude.use('downloads'), sleep(15000).then(() => null)]);
      } catch (e) { return null; }
    })();
  }
  return downloadsP;
}

async function buildPdf(name, st, pages) {
  try { await document.fonts.load('700 20px "Noto Sans KR"'); await document.fonts.load('400 10px "Noto Sans KR"'); } catch (e) {}
  const doc = await PDFLib.PDFDocument.create();
  doc.setTitle(st.title || name.replace(/\.pdf$/i, ''));
  doc.setCreator('문제집 시험지 만들기');
  const k = 3;
  const c = document.createElement('canvas');
  c.width = Math.round(A4.w * k); c.height = Math.round(A4.h * k);
  const ctx = c.getContext('2d');
  for (let i = 0; i < pages.length; i++) {
    $('busyMsg').textContent = 'PDF를 만드는 중… (' + (i + 1) + '/' + pages.length + ')';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawSheet(ctx, k, pages[i], i * st.perPage + 1, i + 1, pages.length, st);
    const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/jpeg', 0.95));
    const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const pg = doc.addPage([A4.w, A4.h]);
    pg.drawImage(img, {x: 0, y: 0, width: A4.w, height: A4.h});
    await sleep(0);
  }
  c.width = c.height = 1;
  return new Blob([await doc.save()], {type: 'application/pdf'});
}

// 파일 저장 (Claude 안: 저장 기능 / 크롬·엣지: 저장 위치 고르기 / 그 밖: 다운로드)
async function prepareSave(name, desc, mime, ext) {
  const dl = await getDownloads();
  let handle = null;
  if (!dl && typeof window.showSaveFilePicker === 'function' && window.top === window) {
    try {
      handle = await window.showSaveFilePicker({suggestedName: name, types: [{description: desc, accept: {[mime]: [ext]}}]});
    } catch (e) {
      if (e && e.name === 'AbortError') return {cancel: true};
      handle = null;
    }
  }
  return {dl, handle};
}
async function finishSave(ctx, file, name) {
  if (ctx.dl) {
    try {
      await ctx.dl.save({filename: name, data: file});
      notice('저장했습니다', '「' + name + '」 → 다운로드 폴더', whereTip());
      return true;
    } catch (e) {
      const code = e && e.code;
      if (code === 'declined') toast('저장을 취소했습니다.');
      else if (code === 'rate_limited') toast('저장 창이 이미 떠 있습니다. 잠시 뒤 다시 눌러 주세요.', true);
      else if (code === 'host_unavailable') toast('이 앱에서는 파일을 저장할 수 없습니다. 브라우저나 컴퓨터에서 열어 주세요.', true);
      else toast('저장하지 못했습니다. 다시 시도해 주세요.', true);
      return false;
    }
  }
  if (ctx.handle) {
    try {
      const w = await ctx.handle.createWritable();
      await w.write(file); await w.close();
      notice('저장했습니다', '「' + (ctx.handle.name || name) + '」 → 저장 창에서 고른 폴더', '못 찾겠으면 ' + whereTip());
      return true;
    } catch (e) {
      toast('선택한 위치에 저장하지 못해 다운로드 폴더로 저장합니다.', true);
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  notice('저장했습니다', '「' + name + '」 → 다운로드 폴더', whereTip());
  return true;
}
function whereTip() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (mobile) return '휴대폰: 「파일」(내 파일) 앱의 다운로드 폴더를 열어 보세요.';
  return '브라우저에서 ' + (mac ? '⌘ + Shift + J' : 'Ctrl + J') + '를 누르면 저장한 파일 목록이 나오고, 「폴더에서 보기」로 바로 열 수 있어요.';
}

async function savePdf() {
  if (S.busy || !S.items.length) return;
  if (!libsOk) { toast('프로그램 구성 요소를 불러오지 못했습니다.', true); return; }
  const name = safeFileName($('fname').value);
  const st = settings();
  const pages = pagesOf(st);
  const ctx = await prepareSave(name, 'PDF 파일', 'application/pdf', '.pdf');
  if (ctx.cancel) { toast('저장을 취소했습니다.'); return; }
  busy(true, 'PDF를 만드는 중… (0/' + pages.length + ')');
  let file;
  try {
    file = await buildPdf(name, st, pages);
  } catch (e) {
    busy(false);
    toast('PDF를 만들지 못했습니다. 문제 수를 줄여 다시 시도해 주세요.', true);
    return;
  }
  busy(false);
  await finishSave(ctx, file, name);
}

// 오답 프린트 등: 시험지 내용을 통째로 바꿈
async function replaceItems(list, title, fname) {
  for (const it of [...S.items]) removeItem(it.id);
  await addItems(list);
  if (title != null) $('title').value = title;
  if (fname != null) $('fname').value = fname;
  renderList(); schedulePreview();
}

// 이 쪽 번호를 한꺼번에 매기기 (스캔본·번호를 못 읽은 경우)
async function applyNumbering() {
  if (!S.pdf) return;
  const v = Math.round(+$('numStart').value);
  if (!Number.isFinite(v) || v < 1 || v > 9999) { toast('첫 문제 번호를 1~9999 사이로 넣어 주세요.', true); $('numStart').focus(); return; }
  const found = await detect(S.page);
  const order = [...found].sort((a, b) => (a.col || 0) - (b.col || 0) || a.y - b.y);
  order.forEach((f, i) => { f.num = v + i; f.guess = false; f.alt = false; });
  found.sort((a, b) => a.num - b.num);
  drawOverlay();
  toast(S.page + '쪽 문제 ' + order.length + '개에 ' + v + '~' + (v + order.length - 1) + '번을 매겼습니다.');
}

/* ---------- 이벤트 연결 ---------- */
$('file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; openFile(f); });
const wrap = $('stageWrap');
['dragenter', 'dragover'].forEach(t => wrap.addEventListener(t, e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); wrap.classList.add('drag'); } }));
['dragleave', 'drop'].forEach(t => wrap.addEventListener(t, e => { wrap.classList.remove('drag'); }));
wrap.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; openFile(f); });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

$('prev').addEventListener('click', () => showPage(S.page - 1));
$('next').addEventListener('click', () => showPage(S.page + 1));
$('pg').addEventListener('change', () => showPage($('pg').value));
$('pg').addEventListener('keydown', e => { if (e.key === 'Enter') showPage($('pg').value); });
$('qPage').addEventListener('change', () => { const v = Math.round(+$('qPage').value); if (S.pdf && v >= 1 && v <= S.pdf.numPages && v !== S.page) showPage(v); });
$('qAdd').addEventListener('click', quickAdd);
$('qNums').addEventListener('keydown', e => { if (e.key === 'Enter') quickAdd(); });
$('selAdd').addEventListener('click', addSelection);
$('selNum').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addSelection(); } });
$('numApply').addEventListener('click', applyNumbering);
$('noticeX').addEventListener('click', () => { clearTimeout(noticeTimer); $('notice').hidden = true; });
for (const id of ['cutGap', 'keepSpace']) $(id).addEventListener('change', () => {
  S.cutGap = $('cutGap').checked; S.keepSpace = $('keepSpace').checked;
  try { localStorage.setItem('exam-maker-keepSpace', S.keepSpace ? '1' : '0'); } catch (e) {}
  S.detected.clear(); S.sel = null;
  if (S.pdf) showPage(S.page);
});
try { if (localStorage.getItem('exam-maker-keepSpace') === '0') { S.keepSpace = false; $('keepSpace').checked = false; } } catch (e) {}
$('numStart').addEventListener('keydown', e => { if (e.key === 'Enter') applyNumbering(); });
$('target').addEventListener('change', updateTargetUi);
$('toStu').addEventListener('click', async () => {
  const sid = $('listTarget').value;
  const st = sid && Students.get(sid);
  const list = S.items.filter(it => it.checked);
  if (!st || !list.length) return;
  const res = await Students.addWrongs(sid, list);
  for (const it of list) it.checked = false;
  renderList();
  toast(st.name + ' 오답에 ' + list.length + '문제를 저장했습니다' + (res && res.again ? ' (다시 틀린 문제 ' + res.again + '개는 횟수 +1)' : '') + '.');
});
$('selCancel').addEventListener('click', () => { S.sel = null; drawOverlay(); });
// 잘못 찾은 상자(개념 설명 등)를 이 쪽 목록에서 지움
$('selDel').addEventListener('click', async () => {
  if (!S.sel || !S.sel.found || S.busy) return;
  const found = await detect(S.page);
  const i = found.indexOf(S.sel.found);
  if (i >= 0) found.splice(i, 1);
  S.sel = null; drawOverlay();
  toast('상자를 지웠습니다. 필요하면 빈 곳을 끌어 직접 영역을 그리세요.');
});
$('clearAll').addEventListener('click', () => {
  const b = $('clearAll');
  if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = '정말 모두 지울까요? 한 번 더 누르기'; setTimeout(() => { b.dataset.armed = ''; b.textContent = '모두 지우기'; }, 4000); return; }
  b.dataset.armed = ''; b.textContent = '모두 지우기';
  for (const it of [...S.items]) removeItem(it.id);
});
['perPage', 'cols', 'title', 'nameLine', 'renum'].forEach(id => $(id).addEventListener(id === 'title' ? 'input' : 'change', () => { renderList(); schedulePreview(); }));
$('save').addEventListener('click', savePdf);
document.addEventListener('keydown', e => {
  if (!S.pdf || /INPUT|SELECT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName)) return;
  if (e.key === 'ArrowLeft') showPage(S.page - 1);
  else if (e.key === 'ArrowRight') showPage(S.page + 1);
  else if (e.key === 'Escape' && S.sel) { S.sel = null; drawOverlay(); }
  else if (e.key === 'Enter' && S.sel && !e.target.closest('button')) addSelection();
});
let rsTimer = 0;
window.addEventListener('resize', () => { clearTimeout(rsTimer); rsTimer = setTimeout(() => { if (S.pdf) showPage(S.page); }, 250); });
if (!libsOk) toast('프로그램 구성 요소를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요.', true);
setTimeout(getDownloads, 0);

/* 테스트용 (개발 확인에 사용) */
window.__exam = {Types: () => Types, inHeaderFrame: (...a) => inHeaderFrame(...a), estimateSkew: (c) => estimateSkew(c), findBoxes: (h) => findBoxes(h), inkProfile: (i) => inkProfile(i), lineCols: (...a) => lineCols(...a), dbg: () => detectRaw.dbg, OCR: () => OCR, findSplit: (...a) => findSplit(...a), makeChunks: (...a) => makeChunks(...a), readText: (...a) => readText(...a), getHi: (...a) => getHi(...a), S, detect, parseNums, safeFileName, openFile, trimRegion, Store: () => Store, Students: () => Students};
