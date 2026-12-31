/* =====================================================================
   문제 자동 인식
   세 가지 단서를 함께 씁니다.
   1) 글자 정보: "12.", "0012", "대표문제 03", "[5]", "예제 2" 같은 번호
   2) 그림 정보: 주황색·파란색·검은색 등으로 칠한 번호 상자(뱃지)
      - 상자 안 숫자가 글자이면 그대로 읽고, 그림이면 앞뒤 번호로 추정
   3) 번호 순서: 읽는 순서대로 번호가 커지는지 확인해 엉뚱한 숫자를 걸러냄
   ===================================================================== */
const LABEL_SRC = '대표\\s*문제|대표|필수\\s*예제|기본\\s*예제|예제|유제|기출\\s*문제|문제|Q|No\\.?|#';
const NUM_RE = new RegExp('^\\s*(?:(' + LABEL_SRC + ')\\s*)?(?:\\[\\s*0*(\\d{1,4})\\s*\\]|0*(\\d{1,4})(?!\\d)(?![,.]\\d))(\\s*[.)．。:]|\\s*번(?!\\s*째))?');
// 문제가 아니라 단원·유형 머리글에 쓰이는 말
const SECTION_RE = /유형|개념|단원|단계|테마|주제|핵심|정리|STEP|Step|LEVEL|Level|THEME|Theme|PART|Part|CHAPTER|Chapter|UNIT|Unit/;
// 번호 바로 뒤에 붙는 문제 표시 (예: 39 대표문제, 42 서술형)
const TAG_RE = /^\s*(대표|서술형|신유형|중요|빈출|고난도|필수|기출|교과서|발전|심화|응용|창의|융합|문제|[상중하](?![가-힣]))/;
const PROBLEM_LABEL_RE = /대표|예제|유제|기출|문제/;
const UNIT_RE = /^(cm|mm|km|kg|mg|g|m|L|mL|l|%|°|개|명|원|시간|시|분|초|학년도|학년|년|월|일|회|차|쪽|권|점|배|살|등|번째|가지|자리|층|장|마리|대|명의|인)/;

function detect(n, opts) {
  if (S.detected.has(n)) return S.detected.get(n);
  const p = detectRaw(n, opts || {}).catch(() => []);
  S.detected.set(n, p);
  return p;
}

async function readText(hi) {
  const {page, vp1} = hi;
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (typeof it.str !== 'string' || !it.str.trim()) continue;
    const t = pdfjsLib.Util.transform(vp1.transform, it.transform);
    if (Math.abs(t[1]) > 0.02 * Math.abs(t[0]) + 0.01 || Math.abs(t[2]) > 0.02 * Math.abs(t[3]) + 0.01) continue; // 가로 글자만
    const fh = Math.abs(t[3]) || Math.abs(t[0]) || 10;
    const sx = Math.abs(t[0]) / (Math.abs(it.transform[0]) || 1);
    const w = Math.max(0, (it.width || 0) * (sx || 1));
    items.push({s: it.str, x: t[4], x2: t[4] + w, yb: t[5], top: t[5] - fh * 0.85, h: fh, w});
  }
  return items;
}

function makeChunks(items) {
  const sorted = [...items].sort((a, b) => a.yb - b.yb || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    let L = null;
    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 8; i--) {
      if (Math.abs(lines[i].yb - it.yb) < 0.45 * Math.min(lines[i].h, it.h)) { L = lines[i]; break; }
    }
    if (!L) { L = {yb: it.yb, h: it.h, items: []}; lines.push(L); }
    L.items.push(it); L.h = Math.max(L.h, it.h);
  }
  const chunks = [];
  lines.forEach((L, li) => {
    L.items.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const it of L.items) {
      const gap = cur ? it.x - cur.x2 : 0;
      if (!cur || gap > Math.max(1.8 * it.h, 14)) {
        cur = {x: it.x, x2: it.x2, yb: L.yb, h: it.h, text: it.s, items: [it], line: li};
        chunks.push(cur);
      } else {
        cur.text += (gap > 0.25 * it.h ? ' ' : '') + it.s;
        cur.items.push(it);
        cur.x2 = Math.max(cur.x2, it.x2); cur.h = Math.max(cur.h, it.h);
      }
    }
  });
  return chunks;
}

// 두 단짜리 쪽인지 알아내고 가운데 경계를 돌려줌 (한 단이면 null)
function findSplit(chunks, W, H) {
  const body = chunks.filter(c => c.yb > H * 0.06 && c.yb < H * 0.94);
  if (body.length < 6) return null;
  // 쪽 전체를 가로지르는 줄(저작권 문구·제목 등)은 몇 개 있어도 단 판단에서 뺌
  const wide = body.filter(c => c.x2 - c.x > W * 0.5);
  if (wide.length > body.length * 0.25) return null;
  const narrow = body.filter(c => c.x2 - c.x <= W * 0.5);
  const lo = Math.floor(W * 0.3), hi = Math.ceil(W * 0.7), cnt = [];
  for (let x = lo; x <= hi; x++) {
    let n = 0;
    for (const c of narrow) if (c.x < x - 1 && c.x2 > x + 1) n++;
    cnt.push(n);
  }
  const min = Math.min(...cnt);
  if (min > Math.max(3, body.length * 0.08)) return null;
  let bs = -1, bl = 0;
  for (let i = 0; i < cnt.length;) {
    if (cnt[i] === min) { let j = i; while (j < cnt.length && cnt[j] === min) j++; if (j - i > bl) { bl = j - i; bs = i; } i = j; } else i++;
  }
  if (bl < 6) return null;
  const split = lo + bs + bl / 2;
  const left = body.filter(c => c.x2 <= split), right = body.filter(c => c.x >= split);
  if (left.length < body.length * 0.15 || right.length < body.length * 0.15) return null;
  // 양쪽 모두 긴 글줄(문장)이 있어야 진짜 두 단
  const longL = left.filter(c => c.x2 - c.x > split * 0.4).length;
  const longR = right.filter(c => c.x2 - c.x > (W - split) * 0.4).length;
  if (longL < 3 || longR < 3) return null;
  return split;
}

// 칠해진 상자(뱃지)와 긴 띠(제목 막대) 찾기 — 좌표는 pt
function findBoxes(hi) {
  const k = hi.scale, cv = hi.canvas;
  const gw = Math.max(1, Math.floor(hi.w)), gh = Math.max(1, Math.floor(hi.h));
  const data = cv.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, cv.width, cv.height).data;
  const colr = new Uint8Array(gw * gh), dark = new Uint8Array(gw * gh);
  const R = new Uint8Array(gw * gh), G = new Uint8Array(gw * gh), B = new Uint8Array(gw * gh);
  const inkG = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    const py = Math.min(cv.height - 1, Math.round((y + 0.5) * k));
    for (let x = 0; x < gw; x++) {
      const px = Math.min(cv.width - 1, Math.round((x + 0.5) * k));
      const o = (py * cv.width + px) * 4, r = data[o], g = data[o + 1], b = data[o + 2];
      const i = y * gw + x, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      R[i] = r; G[i] = g; B[i] = b;
      if (mx - mn >= 60 && mx >= 100) colr[i] = 1;
      else if (r + g + b < 210) dark[i] = 1;
      if (isInkPx(r, g, b)) inkG[i] = 1;
    }
  }
  const out = [];
  const stack = new Int32Array(gw * gh);
  const seen = new Uint8Array(gw * gh);
  for (const [mask, kind] of [[colr, 'color'], [dark, 'dark']]) {
    seen.fill(0);
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || seen[s]) continue;
      let sp = 0, cnt = 0, x0 = gw, y0 = gh, x1 = 0, y1 = 0, sr = 0, sg = 0, sb = 0;
      stack[sp++] = s; seen[s] = 1;
      while (sp) {
        const i = stack[--sp], x = i % gw, y = (i - x) / gw;
        cnt++; sr += R[i]; sg += G[i]; sb += B[i];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1; }
        if (x < gw - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1; }
        if (y > 0 && mask[i - gw] && !seen[i - gw]) { seen[i - gw] = 1; stack[sp++] = i - gw; }
        if (y < gh - 1 && mask[i + gw] && !seen[i + gw]) { seen[i + gw] = 1; stack[sp++] = i + gw; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, fill = cnt / (w * h);
      if (h < 7 || h > 46 || w < 9) continue;
      const minFill = kind === 'color' ? 0.42 : 0.6;
      if (fill < minFill) continue;
      const rgb = [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)];
      out.push({x: x0, y: y0, w, h, x2: x0 + w, y2: y0 + h, kind, fill, rgb});
    }
  }
  out.ink = {g: inkG, gw, gh};
  return out;
}

// 글자 정보가 없는(스캔) 쪽: 그림에서 단 사이 빈 줄을 찾음
function pixelSplit(ink, W, H) {
  const {g, gw, gh} = ink;
  const y0 = Math.floor(gh * 0.07), y1 = Math.floor(gh * 0.93), rows = y1 - y0;
  const f = new Float32Array(gw);
  let total = 0;
  for (let x = 0; x < gw; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) c += g[y * gw + x];
    f[x] = c / rows; total += c;
  }
  const lo = Math.floor(gw * 0.3), hi = Math.ceil(gw * 0.7);
  const gut = x => f[x] <= 0.015 || (f[x] >= 0.5 && (f[x - 3] || 0) <= 0.02 && (f[x + 3] || 0) <= 0.02);
  let bs = -1, bl = 0;
  for (let x = lo; x <= hi;) {
    if (gut(x)) { let j = x; while (j <= hi && gut(j)) j++; if (j - x > bl) { bl = j - x; bs = x; } x = j; } else x++;
  }
  if (bl < 8) return null;
  const split = bs + bl / 2;
  let L = 0, R = 0;
  for (let x = 0; x < gw; x++) { if (x < split) L += f[x]; else R += f[x]; }
  if (L < (L + R) * 0.2 || R < (L + R) * 0.2) return null;
  return split;
}
function pixelLeft(ink, x0, x1, H) {
  const {g, gw, gh} = ink, starts = [];
  for (let y = Math.floor(gh * 0.07); y < Math.floor(gh * 0.93); y++) {
    for (let x = Math.max(0, Math.floor(x0) + 4); x < Math.min(gw, Math.floor(x1)); x++) if (g[y * gw + x]) { starts.push(x); break; }
  }
  starts.sort((a, b) => a - b);
  return starts.length ? starts[Math.floor(starts.length * 0.05)] : x0 + 30;
}

function hex(rgb) { return '#' + rgb.map(v => clamp(v | 0, 0, 255).toString(16).padStart(2, '0')).join(''); }
function lum(rgb) { return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]; }

// 영역 안 글자 색 고르기 (번호를 새로 쓸 때 같은 색으로)
function sampleInk(hi, box) {
  const k = hi.scale, cv = hi.canvas;
  const X0 = clamp(Math.floor(box.x * k), 0, cv.width - 1), Y0 = clamp(Math.floor(box.y * k), 0, cv.height - 1);
  const w = clamp(Math.ceil(box.w * k), 1, cv.width - X0), h = clamp(Math.ceil(box.h * k), 1, cv.height - Y0);
  const d = cv.getContext('2d', {willReadFrequently: true}).getImageData(X0, Y0, w, h).data;
  let best = null, bestL = 999;
  for (let o = 0; o < d.length; o += 4) {
    const L = lum([d[o], d[o + 1], d[o + 2]]);
    if (L < bestL) { bestL = L; best = [d[o], d[o + 1], d[o + 2]]; }
  }
  return best && bestL < 170 ? hex(best) : '#111111';
}

function itemsIn(items, r, pad) {
  return items.filter(it => {
    const cx = (it.x + it.x2) / 2, cy = it.yb - it.h * 0.35;
    return cx > r.x - pad && cx < r.x2 + pad && cy > r.y - pad && cy < r.y2 + pad;
  }).sort((a, b) => a.x - b.x);
}

// 덩어리 앞부분의 번호 글자가 차지하는 폭
function tokenBox(chunk, tokLen) {
  let acc = 0, x2 = chunk.x;
  for (const it of chunk.items) {
    const L = it.s.length || 1;
    if (acc + L >= tokLen) { x2 = it.x + it.w * Math.min(1, (tokLen - acc + 0.3) / L); break; }
    acc += L; x2 = it.x2;
  }
  return {x: chunk.x - 1, y: chunk.yb - chunk.h * 1.0, w: Math.max(x2 - chunk.x + 2, chunk.h * 0.6), h: chunk.h * 1.3};
}

function longestIncreasing(arr) {
  const n = arr.length, len = new Array(n).fill(1), prev = new Array(n).fill(-1);
  let best = 0;
  for (let i = 0; i < n; i++) {
    // 한 쪽 안에서 번호는 조금씩 커짐: 9 → 39처럼 크게 건너뛰는 것은 같은 줄기로 보지 않음
    for (let j = 0; j < i; j++) if (arr[j].num < arr[i].num && arr[i].num - arr[j].num <= 12 && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
    if (len[i] > len[best]) best = i;
  }
  const out = [];
  for (let i = n ? best : -1; i >= 0; i = prev[i]) out.push(arr[i]);
  return out.reverse();
}

async function detectRaw(n, opts) {
  const hi = await getHi(n);
  const W = hi.w, H = hi.h;
  const items = await readText(hi);
  const chunks = makeChunks(items);
  const noText = items.length === 0;

  /* --- 단(열) 나누기 --- */
  let boxes = [];
  try { boxes = findBoxes(hi); } catch (e) { boxes = []; }
  // 글자 정보가 쪽 번호 정도뿐이면(본문이 그림·윤곽선) 스캔본처럼 그림으로 판단
  const sparse = noText || chunks.filter(c => c.yb > H * 0.07 && c.yb < H * 0.93).length < 12;
  let split = noText ? null : findSplit(chunks, W, H);
  if (!split && sparse && boxes.ink) split = pixelSplit(boxes.ink, W, H);
  const cols = split ? [{x0: 0, x1: split}, {x0: split, x1: W}] : [{x0: 0, x1: W}];
  const colOf = x => (split && x >= split ? 1 : 0);
  for (const col of cols) {
    const starts = chunks.filter(c => c.x >= col.x0 - 2 && c.x < col.x1 && c.yb > H * 0.06 && c.yb < H * 0.94).map(c => c.x).sort((a, b) => a - b);
    col.left = starts.length && !sparse ? starts[Math.floor(starts.length * 0.05)] : (boxes.ink ? pixelLeft(boxes.ink, col.x0, col.x1, H) : col.x0 + 30);
    col.w = col.x1 - col.x0;
    // 글자 정보가 없는 번호(그림·윤곽선)는 본문보다 왼쪽에 있을 수 있음
    col.pleft = col.left;
    if (boxes.ink && !noText) { const pl = pixelLeft(boxes.ink, col.x0, col.x1, H); if (pl < col.left - 3) col.pleft = pl; }
  }

  /* --- 칠해진 상자 --- */
  const bars = boxes.filter(b => b.kind === 'color' && b.w >= cols[colOf(b.x)].w * 0.45 && b.fill > 0.6);
  const badges = [];
  const heads = [];   // [유형] 같은 머리글 위치: 문제 영역을 여기서 끊음
  for (const b of boxes) {
    if (b.y < H * 0.03 || b.y2 > H * 0.955) continue;
    const col = cols[colOf(b.x + 2)];
    if (b.w > Math.min(150, col.w * 0.4) || b.w / b.h > 8 || b.w / b.h < 0.55) continue;
    if (b.x < col.x0 - 2) continue;
    if (b.x > col.left + Math.max(30, col.w * 0.15)) continue;
    const inside = itemsIn(items, b, 1.5);
    const txt = inside.map(i => i.s).join('').replace(/\s+/g, '');
    // 상자 옆이나 아래에 문제 글이 있어야 함
    if (!sparse) {
      const near = chunks.some(c => c.yb > b.y && c.yb < b.y2 + 48 && c.x >= b.x - 6 && c.x < b.x + col.w && !inside.some(i => c.items.includes(i)));
      if (!near) continue;
    }
    // 글자 없는 검은 덩어리는 그림일 수 있음: 흰 숫자 구멍이 있는 상자 모양만 인정
    if (b.kind === 'dark' && !txt && !sparse && !(b.fill > 0.6 && b.fill < 0.93 && b.h >= 9 && b.h <= 30 && b.w <= 70)) continue;
    if (SECTION_RE.test(txt)) { heads.push({x: b.x, y: b.y}); continue; }   // [유형], [개념] 같은 머리글 상자
    const cand = {src: 'badge', x: b.x, y: b.y, w: b.w, x2: b.x2, h: b.h, yb: b.y2, col: colOf(b.x + 2), num: null, label: '', strong: true, numBox: null};
    const m = /(\d{1,4})(?!.*\d)/.exec(txt);
    const fillHex = hex(b.rgb), ink = lum(b.rgb) < 165 ? '#ffffff' : '#111111';
    if (m && +m[1] > 0) {
      cand.num = +m[1];
      cand.label = txt.replace(/\d+/g, '').replace(/[^가-힣A-Za-z]/g, '').slice(0, 8);
      cand.numBox = {x: b.x, y: b.y, w: b.w, h: b.h, fill: fillHex, ink, center: true};
    } else {
      cand.label = txt.replace(/[^가-힣A-Za-z]/g, '').slice(0, 8);
      // 상자 바로 오른쪽의 번호 (예: [대표문제] 17)
      // 글자 없는 상자는 먼저 그림 속 숫자를 읽어 봄
      let on = null;
      if (!txt) { try { on = ocrBadge(hi, b); } catch (e) { on = null; } }
      // 상자 안을 확실히 못 읽었는데 오른쪽에 번호가 있으면 [글자 상자] + 번호 모양 (예: [유형] 09, [대표문제] 17)
      if ((!on || on.weak) && sparse) {
        let ro = null;
        try { ro = ocrRightOf(hi, {x2: b.x2, y: b.y, yb: b.y2}); } catch (e) { ro = null; }
        if (ro && !ro.weak) { cand.num = ro.num; cand.numBox = ro.numBox; cand.rightNum = true; badges.push(cand); continue; }
      }
      const right = on ? [] : items.filter(it => it.x >= b.x2 - 1 && it.x <= b.x2 + 30 && it.yb > b.y && it.top < b.y2).sort((a, c) => a.x - c.x);
      const head = right.slice(0, 3).map(i => i.s).join('');
      // 번호 뒤에 바로 글자·단위가 이어지면(예: 2 cm, 3명) 문제 본문이지 번호가 아님
      const m2 = /^\s*0*(\d{1,4})(?!\d)(?!\s*[A-Za-z가-힣%°])/.exec(head);
      if (on) {
        cand.num = on.num; cand.weak = on.weak; cand.ocr = true;
        cand.numBox = {x: b.x, y: b.y, w: b.w, h: b.h, fill: fillHex, ink, center: true};
      } else if (m2 && +m2[1] > 0) {
        cand.num = +m2[1];
        const f = right[0];
        const tl = m2[0].trim().length;
        const w = f.s.trim().length <= tl + 1 ? f.w : f.w * Math.min(1, (tl + 0.3) / f.s.length);
        const nb = {x: f.x - 1, y: f.yb - f.h, w: w + 2, h: f.h * 1.3};
        nb.ink = sampleInk(hi, nb); nb.fill = '#ffffff';
        cand.numBox = nb;
      } else {
        // 숫자를 못 읽음 → 앞뒤 번호로 추정, 새 번호는 상자 전체를 덮어 씀
        cand.numBox = {x: b.x, y: b.y, w: b.w, h: b.h, fill: fillHex, ink, center: true};
      }
    }
    badges.push(cand);
  }
  // 겹치는 뱃지 정리 (큰 것 하나만)
  badges.sort((a, b) => a.y - b.y || a.x - b.x);
  const bdg = [];
  for (const c of badges) {
    if (bdg.some(o => Math.abs(o.y - c.y) < 10 && Math.abs(o.x - c.x) < 40)) continue;
    bdg.push(c);
  }

  /* --- 글자 번호 후보 --- */
  const bodyH = (() => { const hs = items.map(i => i.h).sort((a, b) => a - b); return hs.length ? hs[Math.floor(hs.length / 2)] : 10; })();
  const texts = [];
  for (const c of chunks) {
    const m = NUM_RE.exec(c.text);
    if (!m) continue;
    const num = +(m[2] || m[3]);
    if (!num) continue;
    const top = c.yb - c.h;
    if (top < H * 0.03 || c.yb > H * 0.955) continue;
    const punct = !!m[4];
    const rest = c.text.slice(m[0].length);
    const restT = rest.trim();
    // 번호만 따로 크게 쓰인 경우 (예: 큰 주황 39 뒤에 [대표]문제)
    const first = c.items[0];
    const bigAlone = first && /^\s*\d{1,4}\s*$/.test(first.s) && first.h >= bodyH * 1.15;
    const tagged = TAG_RE.test(rest);
    if (!punct && !bigAlone && !tagged) {
      if (/^[\/\-+×÷=%~,·^*<>]/.test(rest)) continue;      // 수식의 일부
      if (/^[가-힣]/.test(rest)) continue;                       // 3개, 5명처럼 붙은 단위·조사
      if (UNIT_RE.test(restT) && !/^[가-힣]{2,}/.test(restT.replace(UNIT_RE, '') ? restT : '')) {
        if (/^(cm|mm|km|kg|mg|g|m|L|mL|l|%|°)(?![A-Za-z])/.test(restT) || /^(학년도|학년|년|월|일|회|차|쪽|권|점|배|살|등|번째)(?![가-힣])/.test(restT)) continue;
      }
    }
    // 같은 줄·같은 단에서 맨 앞 덩어리여야 함
    const ci = colOf(c.x);
    if (chunks.some(o => o.line === c.line && o !== c && o.x < c.x && colOf(o.x) === ci)) continue;
    // 제목 막대 안의 번호는 제외
    if (bars.some(b => c.x >= b.x - 2 && c.x <= b.x2 && c.yb >= b.y && c.yb <= b.y2 + 3)) continue;
    const label = m[1] ? m[1].replace(/\s+/g, '') : '';
    const strong = punct || !!label || c.h >= bodyH * 1.08 || !!m[2] || bigAlone || tagged;
    const tok = m[0].replace(/\s+$/, '');
    const nb = tokenBox(c, tok.length);
    texts.push({src: 'text', x: c.x, y: top, yb: c.yb, h: c.h, col: ci, num, label: label === 'Q' || label === '#' ? '' : label, strong, numBox: nb, chunk: c});
  }
  // 뱃지와 겹치는 글자 후보는 뱃지로 합침
  const bdg0 = bdg.map(b => ({x: b.x, y: b.y, num: b.num, ocr: b.ocr}));
  const merged = [...bdg];
  for (const t of texts) {
    const b = bdg.find(o => t.yb >= o.y - 3 && t.y <= o.yb + 4 && t.x >= o.x - 4 && t.x <= o.x2 + 30);
    if (b) {
      if (b.num == null) {
        b.num = t.num;
        if (!b.label) b.label = t.label;
        if (t.x >= b.x2 - 2) { const nb = {...t.numBox}; nb.ink = sampleInk(hi, nb); nb.fill = '#ffffff'; b.numBox = nb; }
      }
      continue;
    }
    merged.push(t);
  }

  // 번호를 못 찾은 상자: 오른쪽에 그림으로 된 번호가 있는지
  for (const b of bdg) {
    if (b.num != null) continue;
    const o = ocrRightOf(hi, b);
    if (o) { b.num = o.num; b.weak = o.weak; b.numBox = o.numBox; }
  }
  // 그림으로 된 번호 (연한 색 번호, 스캔본 등)
  let pix = [];
  try { pix = findPixelNumbers(hi, cols, H, items, sparse); } catch (e) { pix = []; }
  for (const c of pix) {
    // 같은 줄에서 번호 오른쪽에 있는 상자([대표], 아이콘)는 번호로 바꿈
    const right = merged.filter(o => o.src === 'badge' && o.col === c.col && Math.abs(o.y - c.y) < 10 && o.x > c.x - 4);
    for (const o of right) {
      merged.splice(merged.indexOf(o), 1);
      if (!c.label && o.label) c.label = o.label;
      // 번호를 감싼 칠한 상자였으면 새 번호도 그 상자에 씀
      if (Math.abs(o.x - c.x) <= 4 && o.numBox && o.numBox.center && o.w * o.h >= 0.8 * c.numBox.w * c.numBox.h) c.numBox = o.numBox;
    }
    if (merged.some(o => o.col === c.col && Math.abs(o.y - c.y) < 10)) continue;
    if (bars.some(b => c.x >= b.x - 2 && c.x <= b.x2 && c.yb >= b.y && c.y <= b.y2)) continue;
    merged.push(c);
  }
  // 글자 번호 오른쪽의 상자도 같은 방법으로 정리
  for (const t of merged.filter(o => o.src === 'text')) {
    for (const o of merged.filter(o => o.src === 'badge' && o.col === t.col && Math.abs((o.y + o.yb) / 2 - (t.y + t.yb) / 2) < 10 && o.x > t.x + 2 && o.x < t.x + 90)) {
      merged.splice(merged.indexOf(o), 1);
      if (!t.label && o.label && PROBLEM_LABEL_RE.test(o.label)) t.label = o.label;
    }
  }
  detectRaw.dbg = {cols, pix, merged: merged.slice(), split, texts, bdg0};

  /* --- 단 왼쪽 가장자리에 있는 것만 --- */
  const accepted = [];
  for (let ci = 0; ci < cols.length; ci++) {
    const col = cols[ci];
    const list = merged.filter(c => c.col === ci);
    // 번호들이 모여 있는 x 위치
    const xs = list.filter(c => c.strong).map(c => c.x).sort((a, b) => a - b);
    let edge = null, bestCnt = 1;
    for (const x of xs) {
      const cnt = xs.filter(o => Math.abs(o - x) <= 6).length;
      if (cnt > bestCnt) { bestCnt = cnt; edge = x; }
    }
    for (const c of list) {
      if (c.src === 'badge' || c.src === 'pixel') { accepted.push(c); continue; }
      if (c.x <= col.left + 6 || (edge != null && Math.abs(c.x - edge) <= 6) || (c.strong && c.x <= col.left + col.w * 0.2)) accepted.push(c);
    }
  }
  if (!accepted.length) {
    const r = [];
    r.noText = noText;
    return r;
  }

  /* --- 번호 순서 확인 --- */
  accepted.sort((a, b) => a.col - b.col || a.y - b.y);
  const known = accepted.filter(c => c.num != null);
  const main = new Set(longestIncreasing(known));
  const rest2 = known.filter(c => !main.has(c) && PROBLEM_LABEL_RE.test(c.label || ''));
  const alt = new Set(longestIncreasing(rest2));
  const finals = accepted.filter(c => c.num == null || main.has(c) || alt.has(c));
  for (const c of finals) if (alt.has(c)) c.alt = true;

  // 덜 확실하게 읽은 번호는 바로 앞이나 뒤 번호와 1 차이로 이어질 때만 인정
  {
    const sq = finals.filter(c => !c.alt);
    const bad = [];
    for (let i = 0; i < sq.length; i++) {
      const c = sq[i];
      if (!c.weak || c.num == null) continue;
      const fits = (o, d) => o && o.num != null && !o.weak && c.num - o.num === d;
      const fitsW = (o, d) => o && o.num != null && c.num - o.num === d;
      if (!(fits(sq[i - 1], 1) || fits(sq[i + 1], -1) || (fitsW(sq[i - 1], 1) && fitsW(sq[i + 1], -1)) || fitsW(sq[i - 1], 1) && !sq[i + 1] || fitsW(sq[i + 1], -1) && !sq[i - 1])) bad.push(c);
    }
    // 그림에서 읽은 것은 버리고, 칠한 상자(모양이 확실함)는 번호만 비워 추정
    for (const c of bad) {
      if (c.src === 'pixel') finals.splice(finals.indexOf(c), 1);
      else c.num = null;
    }
  }
  // 숫자를 못 읽은 상자는 앞뒤 번호로 추정
  const seq = finals.filter(c => !c.alt);
  for (let i = 0; i < seq.length; i++) {
    const c = seq[i];
    if (c.num != null) continue;
    let p = -1, q = -1;
    for (let j = i - 1; j >= 0; j--) if (seq[j].num != null && !seq[j].guess) { p = j; break; }
    for (let j = i + 1; j < seq.length; j++) if (seq[j].num != null && !seq[j].guess) { q = j; break; }
    let g = null;
    if (p >= 0) g = seq[p].num + (i - p);
    else if (q >= 0) g = seq[q].num - (q - i);
    else if (!opts.noPrev && n > 1) {
      const prev = await detect(n - 1, {noPrev: true});
      const pk = prev.filter(f => f.num != null && !f.alt);
      if (pk.length) g = Math.max(...pk.map(f => f.num)) + 1 + seq.slice(0, i).length;
    }
    if (g != null && q >= 0 && g >= seq[q].num) g = null;
    if (g != null && g >= 1 && !seq.some(o => o.num === g)) { c.num = g; c.guess = true; }
  }

  /* --- 문제 영역 만들기 --- */
  // 번호 순서에 안 맞아 빠진 칠한 상자(예: [유형] 09)도 머리글로 봄
  for (const c of merged) if ((c.rightNum || c.src === 'badge') && !finals.includes(c)) heads.push({x: c.x, y: c.y});
  const result = [];
  for (let ci = 0; ci < cols.length; ci++) {
    const col = cols[ci];
    const list = finals.filter(c => c.col === ci).sort((a, b) => a.y - b.y);
    if (!list.length) continue;
    const left = Math.max(col.x0, Math.min(...list.map(c => c.x), col.left) - 6);
    const yTop = Math.min(...list.map(c => c.y)) - 2;
    const inCol = chunks.filter(o => o.x >= left - 2 && o.x < col.x1 - 2 && o.yb >= yTop && o.yb <= H * 0.95);
    let textRight = inCol.length ? Math.max(...inCol.map(o => o.x2)) : col.x1;
    textRight = Math.min(textRight, col.x1 - 2);
    const bound = ci === 0 && split ? split - 1 : Math.min(W, textRight + Math.max(14, W * 0.03));
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const top = Math.max(0, c.y - Math.max(2, c.h * 0.45));
      let bottom = i + 1 < list.length ? list[i + 1].y - Math.max(2, list[i + 1].h * 0.45) : H * 0.985;
      // 사이에 제목 막대가 있으면 거기서 끊음
      for (const b of bars) if (b.y > c.y + c.h + 2 && b.y < bottom && b.x < bound && b.x2 > left) bottom = b.y - 2;
      for (const hd of heads) if (hd.y > c.y + c.h + 2 && hd.y - 8 < bottom && hd.x >= left - 10 && hd.x < bound) bottom = hd.y - 8;
      const r = trimRegion(hi, left, top, bound, bottom, i + 1 >= list.length, textRight, S.cutGap);
      if (!r) continue;
      let nb = c.numBox ? {...c.numBox} : null;
      if (nb && !nb.ink) { nb.ink = sampleInk(hi, nb); nb.fill = '#ffffff'; }
      result.push({col: ci, num: c.num, guess: !!c.guess, alt: !!c.alt, label: c.label || '', x: r.x, y: r.y, w: r.w, h: r.h, numBox: nb});
    }
  }
  result.sort((a, b) => (a.num == null) - (b.num == null) || (a.num || 0) - (b.num || 0));
  result.noText = noText;
  return result;
}

// 영역 안의 흰 여백을 잘라 내용에 딱 맞게 (좌표는 pt)
function trimRegion(hi, x0, y0, x1, y1, isLast, textRight, cutGap) {
  const k = hi.scale, cv = hi.canvas;
  const X0 = clamp(Math.floor(x0 * k), 0, cv.width - 1), X1 = clamp(Math.ceil(x1 * k), X0 + 1, cv.width);
  const Y0 = clamp(Math.floor(y0 * k), 0, cv.height - 1), Y1 = clamp(Math.ceil(y1 * k), Y0 + 1, cv.height);
  const w = X1 - X0, h = Y1 - Y0;
  if (w < 4 || h < 4) return null;
  const d = cv.getContext('2d', {willReadFrequently: true}).getImageData(X0, Y0, w, h).data;
  const ink = o => isInkPx(d[o], d[o + 1], d[o + 2]);
  const rowInk = new Uint32Array(h), colInk = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    let o = y * w * 4;
    for (let x = 0; x < w; x++, o += 4) if (ink(o)) { rowInk[y]++; colInk[x]++; }
  }
  // 단 사이 세로줄(구분선)은 무시
  const gutterStart = (textRight + 2) * k - X0;
  const ruled = new Uint8Array(w);
  // 스캔본은 세로줄이 기울거나 흐려서 몇 픽셀 폭으로 퍼져 있음 → 주변 폭까지 합쳐서 판단
  const win = Math.max(1, Math.round(1.2 * k)), cs = new Uint32Array(w + 1);
  for (let x = 0; x < w; x++) cs[x + 1] = cs[x] + colInk[x];
  const near = x => cs[Math.min(w, x + win + 1)] - cs[Math.max(0, x - win)];
  for (let x = 0; x < w; x++) {
    const edge = x > gutterStart || x < 8 * k || x > w - 12 * k;
    if (edge && colInk[x] > 0 && (colInk[x] > h * 0.8 || near(x) > h * 0.9 && colInk[x] > h * 0.15)) {
      ruled[x] = 1; colInk[x] = 0;
      for (let y = 0; y < h; y++) if (ink((y * w + x) * 4)) rowInk[y]--;
    }
  }
  let top = 0; while (top < h && rowInk[top] === 0) top++;
  if (top >= h) return null;
  let bot = h - 1; while (bot > top && rowInk[bot] === 0) bot--;
  // 위·아래 끝에 걸친 가로 구분선(얇고 긴 줄)은 떼어냄
  const thin = 2.5 * k;
  for (let rep = 0; rep < 2; rep++) {
    let y = bot; while (y > top && rowInk[y] > 0) y--;
    if (bot - y <= thin && rowInk[bot] > w * 0.6 && y > top) { bot = y; while (bot > top && rowInk[bot] === 0) bot--; } else break;
  }
  {
    let y = top; while (y < bot && rowInk[y] > 0) y++;
    if (y - top <= thin && rowInk[top] > w * 0.6 && y < bot) { top = y; while (top < bot && rowInk[top] === 0) top++; }
  }
  if (cutGap) {
    // 문제 아래로 큰 빈칸이 나오면 문제는 거기서 끝 (그 아래 저작권 문구·꼬리말 등은 버림)
    const gapPx = Math.max(28, hi.h * 0.034) * k;
    let blank = 0;
    for (let y = top; y <= bot; y++) {
      if (rowInk[y] > 0) blank = 0;
      else if (++blank >= gapPx) { bot = y - blank; while (bot > top && rowInk[bot] === 0) bot--; break; }
    }
  }
  if (isLast) {
    // 쪽 아래 꼬리말(쪽 번호 등)을 떼어냄
    const gapMin = Math.round(hi.h * 0.025 * k), smallBlock = hi.h * 0.03 * k;
    const mergeGap = Math.max(2, Math.round(hi.h * 0.012 * k));
    for (let rep = 0; rep < 2; rep++) {
      let y = bot, blank = 0, blockTop = bot;
      while (y > top) {
        if (rowInk[y] > 0) { blockTop = y; blank = 0; }
        else if (++blank >= mergeGap) break;
        y--;
      }
      let g = blockTop - 1; while (g > top && rowInk[g] === 0) g--;
      const gap = blockTop - 1 - g;
      const absTop = (Y0 + blockTop) / k;
      if (g > top && gap >= gapMin && bot - blockTop < smallBlock && absTop > hi.h * 0.86) bot = g; else break;
    }
  }
  // 남긴 줄(top~bot)만 보고 좌우 여백 계산
  colInk.fill(0);
  for (let y = top; y <= bot; y++) {
    let o = y * w * 4;
    for (let x = 0; x < w; x++, o += 4) if (!ruled[x] && ink(o)) colInk[x]++;
  }
  let left = 0; while (left < w && colInk[left] === 0) left++;
  let right = w - 1; while (right > left && colInk[right] === 0) right--;
  const pad = 4 * k;
  const rx0 = Math.max(0, X0 + left - pad), ry0 = Math.max(0, Y0 + top - pad);
  const rx1 = Math.min(cv.width, X0 + right + 1 + pad), ry1 = Math.min(cv.height, Y0 + bot + 1 + pad);
  return {x: rx0 / k, y: ry0 / k, w: (rx1 - rx0) / k, h: (ry1 - ry0) / k};
}
