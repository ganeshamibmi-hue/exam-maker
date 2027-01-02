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
  // 흐린 세로 구분선 찾기용: 종이 색보다 조금이라도 어두운 점 (잉크 기준으로는 안 잡히는 연회색 선)
  const sums = new Uint16Array(gw * gh);
  const hist = new Uint32Array(766);
  for (let i = 0; i < gw * gh; i++) { sums[i] = R[i] + G[i] + B[i]; hist[sums[i]]++; }
  let acc = 0, paper = 765;
  for (let v = 765; v >= 0; v--) { acc += hist[v]; if (acc > gw * gh * 0.5) { paper = v; break; } }
  const faint = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) if (sums[i] < paper - 45) faint[i] = 1;
  out.ink = {g: inkG, gw, gh, faint};
  return out;
}

// 글자 정보가 없는(스캔) 쪽: 그림에서 단 사이 빈 줄을 찾음
// 세로 구분선: 양옆이 비어 있는 얇은(6pt 이하) 세로 띠 (스캔으로 흐리거나 기울어도)
function lineCols(f, x0, x1, ext) {
  const line = new Uint8Array(f.length);
  for (let x = x0; x < x1;) {
    if (f[x] <= 0.015) { x++; continue; }
    let j = x; while (j < x1 && f[j] > 0.015) j++;
    const w = j - x;
    let emptyL = 0, emptyR = 0;
    for (let k = x - 1; k >= Math.max(0, x - 3); k--) if (f[k] <= 0.015) emptyL++;
    for (let k = j; k < Math.min(f.length, j + 3); k++) if (f[k] <= 0.015) emptyR++;
    let mx = 0, ex = 0; for (let k = x; k < j; k++) { mx = Math.max(mx, f[k]); ex = Math.max(ex, ext[k]); }
    // 쪽 위아래로 길게 이어져야 구분선 (상자 테두리 같은 짧은 세로줄은 아님)
    if (w <= 10 && emptyL >= 3 && emptyR >= 3 && mx >= 0.02 && ex >= 0.2) for (let k = x; k < j; k++) line[k] = 1;
    x = j;
  }
  return line;
}
function inkProfile(ink) {
  const {g, gw, gh} = ink;
  const y0 = Math.floor(gh * 0.07), y1 = Math.floor(gh * 0.93), rows = y1 - y0;
  const f = new Float32Array(gw), ext = new Float32Array(gw);
  for (let x = 0; x < gw; x++) {
    let c = 0, a = -1, b = -1;
    for (let y = y0; y < y1; y++) if (g[y * gw + x]) { c++; if (a < 0) a = y; b = y; }
    f[x] = c / rows; ext[x] = a < 0 ? 0 : (b - a) / rows;
  }
  f.ext = ext;
  return f;
}
// 쪽 위아래로 길게 이어지는 가는 세로선(단 구분선) 자리 — 흐린 선도 찾음
function dividerCols(ink, x0, x1) {
  const {gw, gh, faint} = ink, out = new Uint8Array(gw);
  if (!faint) return out;
  const y0 = Math.floor(gh * 0.07), y1 = Math.floor(gh * 0.93), rows = y1 - y0;
  const fp = new Float32Array(gw);
  for (let x = Math.max(0, x0 - 8); x < Math.min(gw, x1 + 8); x++) {
    // 기울어진 선도 잡도록 한 칸 옆까지 봄
    let c = 0;
    for (let y = y0; y < y1; y++) { const o = y * gw + x; if (faint[o] || (x + 1 < gw && faint[o + 1])) c++; }
    fp[x] = c / rows;
  }
  for (let x = Math.max(4, x0); x < Math.min(gw - 4, x1); x++) {
    if (fp[x] < 0.3) continue;
    let w = 1; while (x + w < gw && fp[x + w] >= 0.3 && w < 5) w++;
    if (w >= 5) { x += w; continue; }
    // 양옆은 훨씬 비어 있어야 함 (글자 덩어리가 아님)
    const side = Math.max(fp[x - 3] || 0, fp[x - 4] || 0, fp[x + w + 2] || 0, fp[x + w + 3] || 0);
    if (side < fp[x] * 0.45) for (let k = x - 1; k < x + w + 1; k++) out[k] = 1;
    x += w;
  }
  return out;
}
// 상자가 납작한 테두리 상자(유형·개념 머리글) 안 윗부분에 있는지: 위아래 가로 테두리가 넓게 이어짐
function inHeaderFrame(ink, b, col) {
  const {g, gw, gh, faint} = ink;
  const on = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && (g[y * gw + x] || (faint && faint[y * gw + x]));
  const need = Math.max(80, col.w * 0.5);
  const runAt = (y) => {
    // 상자 왼쪽 근처에서 시작하는 긴 가로줄 (한 칸 위아래 흔들림 허용)
    let best = 0;
    for (let sx = Math.max(0, Math.floor(b.x) - 16); sx <= Math.floor(b.x) + 24; sx += 2) {
      let x = sx, gap = 0, len = 0;
      while (x < gw && gap <= 3) { if (on(x, y) || on(x, y - 1) || on(x, y + 1)) { gap = 0; len = x - sx; } else gap++; x++; }
      if (len > best) best = len;
      if (best >= need) break;
    }
    return best;
  };
  let top = -1;
  for (let y = Math.floor(b.y) - 14; y <= Math.ceil(b.y2) + 3; y++) if (runAt(y) >= need) { top = y; break; }
  if (top < 0) return false;
  for (let y = Math.ceil(b.y2) + 6; y <= top + 80; y++) if (runAt(y) >= need) return true;
  return false;
}
// 칠한 상자가 그래프 막대인지: 바닥에 상자보다 양옆으로 더 긴 가로줄(축)이 붙어 있음
function onAxis(ink, b) {
  const {g, gw, gh} = ink;
  const on = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && g[y * gw + x];
  for (let y = Math.floor(b.y2) - 1; y <= Math.ceil(b.y2) + 3; y++) {
    let l = Math.floor(b.x), r = Math.ceil(b.x2), miss = 0;
    if (!on(l + 1, y) && !on(r - 1, y)) continue;
    for (let x = l; x > l - 40 && miss <= 2; x--) { if (on(x, y)) { miss = 0; l = x; } else miss++; }
    miss = 0;
    for (let x = r; x < r + 40 && miss <= 2; x++) { if (on(x, y)) { miss = 0; r = x; } else miss++; }
    if (b.x - l >= 6 && r - b.x2 >= 6) return true;
  }
  return false;
}
// 상자 오른쪽에 바탕을 칠한 긴 띠(제목 막대)가 붙어 있는지: 띠 높이 가운데 줄들이 대부분 칠해져 있음
function titleBar(hi, b, col) {
  const k = hi.scale, cv = hi.canvas;
  const x0 = Math.round((b.x2 + 3) * k), x1 = Math.round(Math.min(col.x1 - 2, b.x2 + Math.max(80, col.w * 0.45)) * k);
  const yc = (b.y + b.y2) / 2, y0 = Math.round((yc - b.h * 0.3) * k), y1 = Math.round((yc + b.h * 0.3) * k);
  if (x1 - x0 < 40 * k || y1 - y0 < 3) return false;
  const w = x1 - x0, h = y1 - y0;
  const d = cv.getContext('2d', {willReadFrequently: true}).getImageData(x0, y0, w, h).data;
  // 쪽 바탕 밝기 (띠 위쪽 빈 곳 기준이 아니라 아주 밝은 값으로): 바탕보다 조금이라도 어두우면 칠한 것
  let full = 0;
  for (let x = 0; x < w; x++) {
    let on = 0;
    for (let y = 0; y < h; y++) { const o = (y * w + x) * 4; if (Math.min(d[o], d[o + 1], d[o + 2]) < 238) on++; }
    if (on >= h * 0.8) full++;
  }
  return full >= w * 0.75;
}
// 구분선이 없을 때: 쪽 가운데쯤에서 많은 줄이 같은 자리에서 시작하면(오른쪽 단의 왼쪽 끝) 두 단
function startSplit(ink, W) {
  const {g, gw, gh} = ink;
  const lo = Math.floor(gw * 0.3), hi = Math.ceil(gw * 0.7), y0 = Math.floor(gh * 0.06), y1 = Math.floor(gh * 0.95);
  const hist = new Uint32Array(gw);
  let inkRows = 0;
  for (let y = y0; y < y1; y++) {
    const r = y * gw;
    let any = false, blank = 99;
    for (let x = Math.max(0, lo - 14); x < hi; x++) {
      if (g[r + x]) { any = true; if (blank >= 12 && x >= lo) hist[x]++; blank = 0; } else blank++;
    }
    if (any) inkRows++;
  }
  if (inkRows < 20) return null;
  const need = Math.max(10, inkRows * 0.06) * 2;
  const sc = x => hist[x - 1] + hist[x] * 2 + hist[x + 1];
  // 왼쪽부터: 시작점이 몰린 자리 중, 바로 왼쪽 띠를 가로지르는 줄이 거의 없는 첫 자리 (번호·지시문이 본문보다 왼쪽에 있으므로)
  for (let x = lo + 1; x < hi - 1; x++) {
    const n = sc(x);
    if (n < need || n < sc(x - 1) || n < sc(x + 1)) continue;
    let cross = 0, rows = 0;
    for (let y = y0; y < y1; y++) {
      const r = y * gw; let on = false, band = false;
      for (let xx = 0; xx < gw; xx++) if (g[r + xx]) { on = true; if (xx >= x - 10 && xx <= x - 3) { band = true; break; } }
      if (on) { rows++; if (band) cross++; }
    }
    if (cross <= rows * 0.04) return (x - 6) * (W / gw);
  }
  return null;
}
function pixelSplit(ink, W, H) {
  const {gw} = ink;
  const dv = dividerCols(ink, Math.floor(gw * 0.3), Math.ceil(gw * 0.7));
  {
    let bx = -1, bd = Infinity;
    for (let x = 0; x < gw; x++) if (dv[x] && Math.abs(x - gw / 2) < bd) { bd = Math.abs(x - gw / 2); bx = x; }
    if (bx >= 0) { let j = bx; while (j + 1 < gw && dv[j + 1]) j++; ink.divider = dv; return (bx + j + 1) / 2 + (dv[bx - 1] ? 0 : 0); }
  }
  // 구분선이 없으면: 오른쪽 단 줄들이 시작하는 자리
  { let ss = null; try { ss = startSplit(ink, W); } catch (e) { ss = null; } if (ss) return ss; }
  const f = inkProfile(ink);
  const lo = Math.floor(gw * 0.3), hi = Math.ceil(gw * 0.7);
  const line = lineCols(f, Math.max(0, lo - 10), Math.min(gw, hi + 10), f.ext);
  const gut = x => f[x] <= 0.015 || line[x];
  let bs = -1, bl = 0;
  for (let x = lo; x <= hi;) {
    if (gut(x)) { let j = x; while (j <= hi && gut(j)) j++; if (j - x > bl) { bl = j - x; bs = x; } x = j; } else x++;
  }
  if (bl < 8) return null;
  let split = bs + bl / 2;
  let bestD = Infinity;
  for (let x = bs; x < bs + bl; x++) if (line[x] && Math.abs(x - gw / 2) < bestD) { bestD = Math.abs(x - gw / 2); split = x + 0.5; }   // 구분선이 있으면 그 자리
  let L = 0, R = 0;
  for (let x = 0; x < gw; x++) { if (x < split) L += f[x]; else R += f[x]; }
  if (L < (L + R) * 0.2 || R < (L + R) * 0.2) return null;
  return split;
}
function pixelLeft(ink, x0, x1, H) {
  const {g, gw, gh} = ink, starts = [];
  const pf = inkProfile(ink);
  const vline = lineCols(pf, Math.max(0, Math.floor(x0) - 4), Math.min(gw, Math.floor(x1)), pf.ext);
  const dv = dividerCols(ink, Math.max(0, Math.floor(x0) - 4), Math.min(gw, Math.floor(x1)));
  for (let x = 0; x < gw; x++) if (dv[x]) { vline[x] = 1; if (x + 1 < gw) vline[x + 1] = 1; if (x + 2 < gw) vline[x + 2] = 1; }
  for (let y = Math.floor(gh * 0.07); y < Math.floor(gh * 0.93); y++) {
    for (let x = Math.max(0, Math.floor(x0) + 4); x < Math.min(gw, Math.floor(x1)); x++) if (g[y * gw + x] && !vline[x]) { starts.push(x); break; }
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

function median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }
// 두 번호 사이에 빠진 번호 채우기
function fillGaps(finals, lines, heads, bars, hi, prevLast) {
  const chain = finals.filter(c => c.num != null && !c.alt).sort((a, b) => a.col - b.col || a.y - b.y);
  if (chain.length < 2) return;
  // 쪽 맨 앞 번호가 빠졌고 앞쪽 마지막 번호를 알면, 맨 앞에 가짜 기준을 둠
  if (prevLast != null && chain[0].num - prevLast >= 2) chain.unshift({num: prevLast, col: -1, y: -1e9, h: 0});
  const pixels = chain.filter(c => c.src === 'pixel');
  if (pixels.length < 2) return;
  const refH = median(pixels.map(c => c.h));
  const colored = pixels.filter(c => c.colored).length * 2 >= pixels.length;
  const refX = ci => { const xs = pixels.filter(c => c.col === ci).map(c => c.x); return xs.length ? median(xs) : null; };
  const refW = median(pixels.map(c => c.numBox ? c.numBox.w : 20));
  const used = new Set();
  for (let i = 0; i + 1 < chain.length; i++) {
    const a = chain[i], b = chain[i + 1], miss = b.num - a.num - 1;
    if (miss < 1 || miss > 2) continue;
    const between = lines.filter(L => {
      if (used.has(L)) return false;
      const after = a.col < 0 ? true : L.col === a.col ? L.y > a.y + a.h * 0.8 : L.col > a.col;
      const before = L.col === b.col ? L.y + L.h * 0.8 < b.y : L.col < b.col;
      if (!after || !before) return false;
      const rx = refX(L.col);
      if (rx == null || Math.abs(L.x - rx) > 5) return false;
      if (Math.abs(L.h - refH) > refH * 0.3) return false;
      if (L.colored !== colored) return false;
      if (heads.some(hd => Math.abs(hd.y - L.y) < 8 && Math.abs(hd.x - L.x) < 20)) return false;
      if (bars.some(br => L.x >= br.x - 2 && L.x <= br.x2 && L.yb >= br.y && L.y <= br.y2)) return false;
      return true;
    });
    if (between.length !== miss) continue;
    between.sort((p, q) => p.col - q.col || p.y - q.y);
    between.forEach((L, j) => {
      const v = a.num + 1 + j;
      // 읽은 글자가 있으면 그 번호와 얼마나 맞는지 봄 (너무 안 맞으면 추정 표시)
      const fit = L.glyphs && L.glyphs.length ? glyphFit(L.glyphs, v).cost : 1;
      const k = hi.scale;
      let nb;
      if (L.nb) nb = {...L.nb};
      else if (L.box) nb = {x: L.box.x / k - 1, y: L.box.y / k - 1, w: L.box.w / k + 2, h: L.box.h / k + 2, fill: '#ffffff'};
      else nb = {x: L.x - 1, y: L.y - 1, w: Math.min(L.x2 - L.x, refW) + 2, h: L.h + 2, fill: '#ffffff'};
      nb.ink = sampleInk(hi, nb);
      used.add(L);
      finals.push({src: 'pixel', x: L.x, y: L.y, h: L.h, yb: L.yb, col: L.col, num: v, guess: fit > 0.2, label: '', strong: true, colored: L.colored, numBox: nb, filled: true});
    });
  }
}

// 후보 하나가 번호 v일 때의 비용 (작을수록 그럴듯함)
function candCost(c, v) {
  if (c.fixed != null) return c.fixed === v ? 0 : Infinity;
  if (c.tessOnly) return c.tess && c.tess.num === v ? (c.tess.conf >= 88 ? 0.04 : 0.08) : Infinity;
  if (c.glyphs && c.glyphs.length) {
    const r = glyphFit(c.glyphs, v);
    let cost = r.cost;
    // 두 번째 인식기와 같으면 더 확실, 자신 있게 다르게 읽었으면 덜 확실
    // 숫자 인식기가 숫자를 전혀 못 읽었으면 글자(본문 첫 글자 등)일 수 있음
    if (c.hangul) cost += 0.3;
    else if (c.noDigit && !c.colored && cost > 0.1) cost += 0.08;
    if (c.tess) {
      if (c.tess.num === v) cost = Math.min(cost, c.tess.conf >= 80 ? 0.02 : c.tess.conf >= 60 ? 0.05 : cost);
      else if (c.tess.conf >= 85) cost += 0.08;
    }
    // 칠한 상자는 모양만으로도 문제 번호 자리라서, 숫자를 잘 못 읽어도 번호를 붙일 수 있음
    return c.src === 'badge' ? Math.min(cost, 0.24) : cost;
  }
  return c.src === 'badge' ? 0.24 : Infinity;     // 숫자를 못 읽은 칠한 상자: 번호 사이 빈자리를 채울 때만 쓰임
}
// 한글 인식기(Tesseract)로 번호 후보를 한 번 더 읽음 (최대 30번, 처음 준비는 기다리지 않음)
async function tessCheck(hi, pix) {
  if (typeof Types === 'undefined' || !Types.readDigits || !Types.ocrAvailable) return;
  if (!(await Types.digitsReady(12000))) return;
  const k = hi.scale;
  let budget = 30;
  const read = async (x, y, w, h) => {
    if (budget-- <= 0) return null;
    const a = [(x - 1) * k, (y - 1) * k, (w + 2) * k, (h + 2) * k];
    let r = await Types.readDigits(hi.canvas, ...a, 8000);
    // 한 글자는 잘 못 읽음: 두 번 나란히 놓고 다시
    if (!r || r.digits.length > 4) { r = await Types.readDigits(hi.canvas, ...a, 8000, false, true); if (r && r.conf < 50) r = null; }
    if (!r || r.digits.length > 4) return null;
    return {num: parseInt(r.digits, 10), conf: r.conf};
  };
  for (const c of pix) {
    if (!c.numBox || !c.glyphs) continue;
    if (c.ocr != null && c.ocr < 0.025 && c.colored) continue;   // 이미 아주 확실한 색 번호
    if (budget <= 0) break;
    const t = await read(c.numBox.x, c.numBox.y, c.numBox.w, c.numBox.h);
    if (t && t.num > 0) { c.tess = t; continue; }
    // 숫자로 못 읽었으면 한글로 읽어 봄: 한글 글자면 본문 첫 글자(「선」 등)
    if (budget-- <= 0) break;
    const nb = c.numBox;
    const r = await Types.readDigits(hi.canvas, (nb.x - 1) * k, (nb.y - 1) * k, (nb.w + 2) * k, (nb.h + 2) * k, 8000, true);
    c.noDigit = true;
    if (r && /[가-힣]/.test(r.text) && r.conf >= 60) c.hangul = true;
    else if (r && /^\d{1,4}$/.test(r.text) && r.conf >= 70) c.tess = {num: parseInt(r.text, 10), conf: r.conf};
  }
  // 번호 자리에 있는데 숫자로 못 읽은 줄: 본문보다 왼쪽에 튀어나온 첫 낱말만
  const bl = pix.bodyLeft || [];
  for (const L of pix.lines || []) {
    if (L.glyphs) continue;
    const left = bl[L.col];
    if (left == null || L.x > left - 6 || L.x2 - L.x > 40 || L.h < 6 || L.h > 30) continue;
    const t = await read(L.x, L.y, L.x2 - L.x, L.h);
    if (!t || !(t.num > 0) || t.conf < 75) continue;
    const nb = {x: L.x - 1, y: L.y - 1, w: L.x2 - L.x + 2, h: L.h + 2, fill: '#ffffff'};
    nb.ink = sampleInk(hi, nb);
    pix.push({src: 'pixel', tessOnly: true, tess: t, k, glyphs: null, weak: true, x: L.x, y: L.y, h: L.h, yb: L.yb, col: L.col, num: t.num, label: '', strong: true, colored: !!L.colored, ocr: 0.1, numBox: nb});
  }
}

// 읽은 글자들이 번호 v와 얼마나 맞는지. 뒤쪽 글자는 번호 뒤 표시(㊤, 아이콘)일 수 있어 떼어 볼 수 있음
function glyphFit(g, v) {
  const sv = String(v);
  let best = {cost: Infinity, L: g.length};
  for (let L = Math.max(1, sv.length); L <= g.length; L++) {
    const ds = sv.padStart(L, '0');
    if (ds.length > L) continue;
    let t = 0;
    for (let i = 0; i < L; i++) t += g[i].best[+ds[i]];
    let pen = 0;
    for (let i = L; i < g.length; i++) {
      const round = g[i].a > 0.85 && g[i].a < 1.15;   // ㊤ 같은 둥근 표시
      pen += round || g[i].score > 0.15 ? 0.02 : 0.3;  // 숫자처럼 생긴 것을 버리면 큰 벌점
    }
    const cost = t / L + pen;
    if (cost < best.cost) best = {cost, L};
  }
  return best;
}
// 후보를 버릴 때의 비용
function rejectCost(c) {
  if (c.src === 'text') return c.strong ? 0.5 : 0.22;
  if (c.src === 'badge') return 0.2;
  // 두 인식기가 같은 번호로 읽은 것은 버리기 더 아까움
  if (c.tess && c.tess.conf >= 80 && c.num === c.tess.num) return c.colored ? 0.35 : 0.2;
  return c.colored ? 0.3 : 0.12;
}
// 그 후보가 가장 그럴듯하게 읽히는 번호 몇 개
function candSeeds(c) {
  if (c.fixed != null) return [c.fixed];
  if (c.tessOnly) return c.tess ? [c.tess.num] : [];
  const extra = c.tess && c.tess.num > 0 ? [c.tess.num] : [];
  return candSeeds0(c).concat(extra.filter(v => !candSeeds0(c).includes(v)));
}
function candSeeds0(c) {
  if (!c.glyphs || !c.glyphs.length) return [];
  let beams = [{s: '', t: 0}];
  const out = [];
  for (const g of c.glyphs) {
    const order = [...Array(10).keys()].sort((a, b) => g.best[a] - g.best[b]).slice(0, 3);
    const nb = [];
    for (const bm of beams) for (const d of order) nb.push({s: bm.s + d, t: bm.t + g.best[d]});
    beams = nb.sort((a, b) => a.t - b.t).slice(0, 6);
    for (const b of beams.slice(0, 2)) out.push(parseInt(b.s, 10));   // 앞부분만 번호인 경우도
  }
  return [...new Set(out.concat(beams.map(b => parseInt(b.s, 10))))].filter(v => v > 0);
}
// 읽는 순서대로 번호가 1씩 커진다는 점을 이용해, 쪽 전체에서 가장 그럴듯한 번호 매김을 찾음
function decodeSequence(list, prevLast) {
  const n = list.length;
  if (!n) return [];
  for (const c of list) c.fixed = (c.src === 'text' || c.rightNum || (c.src === 'badge' && c.num != null && !c.glyphs)) && c.num != null ? c.num : null;
  // 살펴볼 번호 범위
  const dom = new Set();
  list.forEach((c, i) => {
    for (const v of candSeeds(c)) for (let x = v - i - 3; x <= v + (n - i) + 3; x++) if (x >= 1 && x <= 9999) dom.add(x);
  });
  if (!dom.size) {
    // 번호를 전혀 못 읽음: 상자만 문제로 (번호 없음)
    return list.filter(c => c.src === 'badge' && !c.rightNum).map(c => { c.num = null; c.guess = false; return c; });
  }
  const V = [...dom].sort((a, b) => a - b);
  const trans = k => (k === 1 ? 0 : k === 2 ? 0.12 : k >= 3 && k <= 12 ? 0.12 + 0.15 * (k - 2) : Infinity);
  const rej = list.map(rejectCost);
  const rejSum = [0]; for (const r of rej) rejSum.push(rejSum[rejSum.length - 1] + r);
  const R = (a, b) => rejSum[b] - rejSum[a];      // a..b-1 를 모두 버리는 비용
  const dp = list.map(() => new Map());
  for (let i = 0; i < n; i++) {
    for (const v of V) {
      const own = candCost(list[i], v);
      if (!isFinite(own)) continue;
      // 앞쪽의 마지막 번호 바로 다음이면 첫 번호로 더 그럴듯함
      let best = R(0, i) + (prevLast != null && v === prevLast + 1 ? -0.15 : 0), from = null;
      for (let j = 0; j < i; j++) {
        for (const [u, e] of dp[j]) {
          const t = trans(v - u);
          if (!isFinite(t)) continue;
          const cst = e.cost + t + R(j + 1, i);
          if (cst < best) { best = cst; from = [j, u]; }
        }
      }
      dp[i].set(v, {cost: best + own, from});
    }
  }
  let bestEnd = R(0, n), end = null;
  for (let i = 0; i < n; i++) for (const [v, e] of dp[i]) { const c = e.cost + R(i + 1, n); if (c < bestEnd) { bestEnd = c; end = [i, v]; } }
  const out = [];
  while (end) {
    const [i, v] = end, c = list[i];
    const own = candCost(c, v);
    c.num = v; c.guess = c.fixed == null && own > 0.13;
    // 번호 뒤 표시를 떼어 냈으면 새 번호를 쓸 자리도 숫자 부분만
    if (c.glyphs && c.numBox && c.src === 'pixel') {
      const L = glyphFit(c.glyphs, v).L;
      if (L < c.glyphs.length && c.glyphs[L - 1].px1 != null && c.k) c.numBox = {...c.numBox, w: Math.max(4, c.glyphs[L - 1].px1 / c.k + 1.5 - c.numBox.x)};
    }
    out.push(c);
    end = dp[i].get(v).from;
  }
  return out.reverse();
}
// 번호 순서로 확인된 번호의 숫자 모양을 배움
function learnFrom(finals) {
  let added = 0;
  for (let i = 0; i < finals.length; i++) {
    const c = finals[i];
    if (!c.glyphs || c.num == null) continue;
    const prev = finals[i - 1], next = finals[i + 1];
    const chained = (prev && prev.num === c.num - 1) || (next && next.num === c.num + 1);
    if (!chained || candCost(c, c.num) > 0.2) continue;
    // 번호 뒤 표시를 떼어 낸 경우엔 숫자 부분만, 자리를 맞춰서 배움
    const L = glyphFit(c.glyphs, c.num).L;
    const ds = String(c.num).padStart(L, '0');
    for (let k = 0; k < L; k++) {
      const g = c.glyphs[k], lab = +ds[k];
      if (g.learned) continue;
      // 그 글자도 이미 그 숫자에 가깝게 읽힌 것만 (잘못 배우면 다른 번호까지 틀림)
      const mn = Math.min(...g.best);
      if (g.best[lab] < 0.22 && g.best[lab] - mn < 0.07) { OCR.learn(g, lab); g.learned = true; added++; }
    }
  }
  return added > 0;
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
  // 글이 적은 쪽(그림 문제가 많은 쪽)은 글로 단을 못 나눌 수 있음: 가운데 세로 구분선이 뚜렷하면 두 단
  if (!split && boxes.ink) { try { split = startSplit(boxes.ink, W); } catch (e) { split = null; } }
  if (!split && !sparse && boxes.ink) {
    try {
      const gw = boxes.ink.gw, dv = dividerCols(boxes.ink, Math.floor(gw * 0.35), Math.ceil(gw * 0.65));
      let bx = -1, bd = Infinity;
      for (let x = 0; x < gw; x++) if (dv[x] && Math.abs(x - gw / 2) < bd) { bd = Math.abs(x - gw / 2); bx = x; }
      if (bx >= 0) {
        let j = bx; while (j + 1 < gw && dv[j + 1]) j++;
        const sx = (bx + j + 1) / 2 * (W / gw);
        const l = chunks.filter(c => c.x2 <= sx + 2).length, r = chunks.filter(c => c.x >= sx - 2).length;
        if (l >= 3 && r >= 3) split = sx;
      }
    } catch (e) { /* 그대로 한 단 */ }
  }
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
  const secs = [];    // 유형 제목 상자 (문제 유형 파악용): {col, x, y, x2, y2, right, text?, no?}
  const secText = b => {
    // 글자 정보가 있으면 같은 줄 오른쪽 글자를 제목으로
    const line = items.filter(it => it.yb > b.y - 2 && it.top < b.y2 + 2 && it.x >= b.x - 2 && it.x < cols[colOf(b.x + 2)].x1).sort((a, c) => a.x - c.x);
    return line.map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();
  };
  const addSec = (b, extra) => {
    const ci = colOf(b.x + 2);
    if (secs.some(o => o.col === ci && Math.abs(o.y - b.y) < 6)) return;
    secs.push({col: ci, x: b.x, y: b.y, x2: b.x2, y2: b.y2, right: cols[ci].x1 - 4, ...extra});
  };
  for (const b of boxes) {
    if (b.y < H * 0.03 || b.y2 > H * 0.955) continue;
    const col = cols[colOf(b.x + 2)];
    if (b.w > Math.min(150, col.w * 0.4) || b.w / b.h > 8 || b.w / b.h < 0.55) continue;
    if (b.x < col.x0 - 2) continue;
    if (b.x > col.left + Math.max(30, col.w * 0.15)) continue;
    // 번호 상자는 글줄 높이 정도: 키 큰 상자나 축 위의 막대(그래프)는 그림
    if (b.h > 26) continue;
    if (boxes.ink) { let ax = false; try { ax = onAxis(boxes.ink, b); } catch (e) { ax = false; } if (ax) continue; }
    const inside = itemsIn(items, b, 1.5);
    const txt = inside.map(i => i.s).join('').replace(/\s+/g, '');
    // 상자 옆이나 아래에 문제 글이 있어야 함
    if (!sparse) {
      const near = chunks.some(c => c.yb > b.y && c.yb < b.y2 + 48 && c.x >= b.x - 6 && c.x < b.x + col.w && !inside.some(i => c.items.includes(i)));
      if (!near) continue;
    }
    // 글자 없는 검은 덩어리는 그림일 수 있음: 흰 숫자 구멍이 있는 상자 모양만 인정
    if (b.kind === 'dark' && !txt && !sparse && !(b.fill > 0.6 && b.fill < 0.93 && b.h >= 9 && b.h <= 30 && b.w <= 70)) continue;
    if (SECTION_RE.test(txt)) { heads.push({x: b.x, y: b.y}); if (/유형|TYPE|Type/.test(txt)) addSec(b, {text: secText(b)}); continue; }   // [유형], [개념] 같은 머리글 상자
    // 글자 정보가 없어도: 납작한 테두리 상자 안의 작은 상자는 머리글
    if (sparse && boxes.ink && !/\d/.test(txt)) { let hf = false; try { hf = inHeaderFrame(boxes.ink, b, col); } catch (e) { hf = false; } if (hf) { heads.push({x: b.x, y: b.y}); addSec(b, {}); continue; } }
    // 오른쪽으로 길게 칠해진 띠가 이어지면 「개념 04 ○○○」 같은 제목 막대
    { let tb = false; try { tb = titleBar(hi, b, col); } catch (e) { tb = false; } if (tb) { heads.push({x: b.x, y: b.y}); addSec(b, {}); continue; } }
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
        on = on && on.weak ? on : null;
        let ro = null;
        try { ro = ocrRightOf(hi, {x2: b.x2, y: b.y, yb: b.y2}); } catch (e) { ro = null; }
        if (ro && !ro.weak) { cand.num = ro.num; cand.numBox = ro.numBox; cand.rightNum = true; badges.push(cand); continue; }
      }
      const right = on ? [] : items.filter(it => it.x >= b.x2 - 1 && it.x <= b.x2 + 30 && it.yb > b.y && it.top < b.y2).sort((a, c) => a.x - c.x);
      const head = right.slice(0, 3).map(i => i.s).join('');
      // 번호 뒤에 바로 글자·단위가 이어지면(예: 2 cm, 3명) 문제 본문이지 번호가 아님
      const m2 = /^\s*0*(\d{1,4})(?!\d)(?!\s*[A-Za-z가-힣%°])/.exec(head);
      if (on) {
        cand.num = on.weak ? null : on.num; cand.weak = on.weak; cand.glyphs = on.glyphs; cand.ocr = true;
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
      if (b.num == null || b.glyphs) {
        b.num = t.num; b.glyphs = null;   // 글자 정보가 있으면 그것이 정답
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
  // 글자 정보가 없는 쪽: 번호 후보를 한글 인식기(숫자만)로 한 번 더 읽어 확인하고, 못 읽은 줄에서 번호를 더 찾음
  if (sparse && !opts.noTess) { try { await tessCheck(hi, pix); } catch (e) { /* 확인 없이 진행 */ } }
  for (const c of pix) {
    // 같은 줄에서 번호 오른쪽에 있는 상자([대표], 아이콘)는 번호로 바꿈
    // 번호를 덮은 칠한 상자와 겹치는데 확실히 못 읽었으면 상자 쪽을 씀
    // (상자가 번호 전체를 감쌀 만큼 클 때만. 굵은 숫자 한 글자가 상자처럼 잡힌 경우는 그림 번호를 씀)
    if (c.weak && merged.some(o => o.src === 'badge' && o.num != null && o.col === c.col && Math.abs(o.y - c.y) < 10 && Math.abs(o.x - c.x) <= 4 && o.w >= 0.7 * c.numBox.w)) continue;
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
    secs.sort((a, b) => a.col - b.col || a.y - b.y);
    r.secs = secs;
    return r;
  }

  /* --- 번호 순서 확인: 쪽 전체를 한꺼번에 풀기 --- */
  accepted.sort((a, b) => a.col - b.col || a.y - b.y);
  // 앞쪽을 이미 살펴봤으면 그 마지막 번호를 참고 (새로 살펴보지는 않음)
  let prevLast = null;
  if (n > 1 && S.detected.has(n - 1)) {
    try { const pv = await S.detected.get(n - 1); const pk = pv.filter(f => f.num != null && !f.alt && !f.guess); if (pk.length) prevLast = Math.max(...pk.map(f => f.num)); } catch (e) { prevLast = null; }
  }
  let finals = decodeSequence(accepted, prevLast);
  // 확실한 번호에서 이 책의 숫자 모양을 배우고, 덜 확실했던 것을 다시 읽어 한 번 더 풂
  if (learnFrom(finals)) {
    for (const c of accepted) if (c.glyphs) OCR.rescore(c.glyphs);
    finals = decodeSequence(accepted, prevLast);
    learnFrom(finals);
  }
  // 두 번호 사이에 하나(또는 둘)가 빠졌으면: 그 사이에서 번호 자리(같은 x, 같은 높이·색)에 있는 줄을 찾아 채움
  if (pix.lines && pix.lines.length) {
    // 번호로 읽었지만 순서에 안 맞아 빠진 그림 번호(예: 24를 4로 읽음)도 채울 자리 후보
    const rej = accepted.filter(c => c.src === 'pixel' && !finals.includes(c)).map(c => ({x: c.x, y: c.y, x2: c.x + (c.numBox ? c.numBox.w : 20), yb: c.yb, h: c.h, col: c.col, colored: !!c.colored, glyphs: c.glyphs, nb: c.numBox}));
    try { fillGaps(finals, pix.lines.concat(rej), heads, bars, hi, prevLast); } catch (e) { /* 채우기 실패는 무시 */ }
  }
  // 앞뒤 번호가 모두 확실하고 딱 이어지면(예: 39, [40], 41) 가운데 것도 확실한 것으로 봄
  {
    const ch = finals.filter(c => c.num != null && !c.alt).sort((a, b) => a.col - b.col || a.y - b.y);
    const sure = ch.map(c => !c.guess);
    // 확실한 두 번호 사이에 추정들이 빈틈없이 이어지면 모두 확실 (예: 39, [40], [41], 42)
    for (let i = 1; i + 1 < ch.length; i++) {
      if (!ch[i].guess || !sure[i - 1]) continue;
      let j = i; while (j < ch.length && ch[j].guess) j++;
      if (j >= ch.length || j - i > 3) { i = j; continue; }
      let ok = true;
      for (let t = i - 1; t < j; t++) if (ch[t + 1].num !== ch[t].num + 1) ok = false;
      for (let t = i; t < j; t++) if (ch[t].glyphs && candCost(ch[t], ch[t].num) >= 0.35) ok = false;
      if (ok) for (let t = i; t < j; t++) ch[t].guess = false;
      i = j;
    }
  }
  // 따로 번호가 매겨진 [대표문제] 같은 것 (본 번호 순서와 별개)
  {
    const rest2 = accepted.filter(c => !finals.includes(c) && c.num != null && c.src === 'text' && PROBLEM_LABEL_RE.test(c.label || ''));
    for (const c of longestIncreasing(rest2)) { c.alt = true; finals.push(c); }
  }
  // 번호를 하나도 못 읽은 쪽: 앞쪽 마지막 번호에 이어서 추정
  if (finals.length && finals.every(c => c.num == null) && !opts.noPrev && n > 1) {
    const prev = await detect(n - 1, {noPrev: true});
    const pk = prev.filter(f => f.num != null && !f.alt);
    if (pk.length) { let g = Math.max(...pk.map(f => f.num)) + 1; for (const c of finals) { c.num = g++; c.guess = true; } }
  }

  /* --- 문제 영역 만들기 --- */
  // 번호 순서에 안 맞아 빠진 칠한 상자(예: [유형] 09)도 머리글로 봄
  for (const c of merged) if ((c.rightNum || c.src === 'badge') && !finals.includes(c)) {
    heads.push({x: c.x, y: c.y});
    // 상자 + 오른쪽 번호 모양(유형 09)은 유형 제목
    if (c.rightNum && sparse) addSec({x: c.x, y: c.y, x2: c.x2, y2: c.yb}, {no: c.num});
  }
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
    // 번호 바로 위의 지시문 줄([4~6] 다음을 계산하시오.)은 그 아래 문제의 것
    const pref = list.map((c, i) => {
      const from = i ? list[i - 1].y + list[i - 1].h + 4 : Math.max(0, c.y - 40);
      let pf = null;
      // 왼쪽 부분만 봄: 살짝 기운 스캔에서 번호 줄 오른쪽 끝이 지시문 줄과 붙지 않게
      try { pf = findPreface(hi, left, Math.min(bound, c.x + 150), from, c.y - 1, c.x, items); } catch (e) { pf = null; }
      if (pf && heads.some(hd => hd.y > pf.y0 - 4 && hd.y < c.y && hd.x >= left - 10 && hd.x < bound)) pf = null;
      return pf;
    });
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const top = pref[i] ? Math.max(0, pref[i].y0 - 2) : Math.max(0, c.y - Math.max(2, c.h * 0.45));
      let bottom = i + 1 < list.length ? (pref[i + 1] ? pref[i + 1].y0 - 3 : list[i + 1].y - Math.max(2, list[i + 1].h * 0.45)) : H * 0.985;
      // 사이에 제목 막대가 있으면 거기서 끊음
      for (const b of bars) if (b.y > c.y + c.h + 2 && b.y < bottom && b.x < bound && b.x2 > left) bottom = b.y - 2;
      for (const hd of heads) if (hd.y > c.y + c.h + 2 && hd.y - 8 < bottom && hd.x >= left - 10 && hd.x < bound) bottom = hd.y - 8;
      let nb = c.numBox ? {...c.numBox} : null;
      if (nb && !nb.ink) { nb.ink = sampleInk(hi, nb); nb.fill = '#ffffff'; }
      const r = trimRegion(hi, left, top, bound, bottom, i + 1 >= list.length, textRight, S.cutGap, nb && !nb.center ? nb.ink : null, nb ? nb.x + nb.w : null, S.keepSpace);
      if (!r) continue;
      const f = {col: ci, num: c.num, guess: !!c.guess, alt: !!c.alt, label: c.label || '', x: r.x, y: r.y, w: r.w, h: r.h, numBox: nb};
      if (pref[i]) f.instr = {x: r.x, y: pref[i].y0 - 1, w: Math.max(r.w, pref[i].x1 - r.x + 2), h: pref[i].y1 - pref[i].y0 + 2, a: pref[i].a, b: pref[i].b};
      result.push(f);
    }
  }
  // [4~6] 지시문은 범위 안의 다른 문제(5, 6번)에도 붙여서 잘라 냄
  for (const f of result) if (f.instr && f.instr.a != null && f.num === f.instr.a) {
    for (const g of result) if (g !== f && !g.instr && g.num != null && g.num > f.instr.a && g.num <= f.instr.b) g.pre = {x: f.instr.x, y: f.instr.y, w: f.instr.w, h: f.instr.h};
  }
  // 각 문제가 어느 유형 제목 아래 있는지 (읽는 순서: 왼쪽 단 위→아래, 오른쪽 단 위→아래)
  secs.sort((a, b) => a.col - b.col || a.y - b.y);
  for (const f of result) {
    let si = -1;
    secs.forEach((sc, i) => { if (sc.col < f.col || (sc.col === f.col && sc.y < f.y + 4)) si = i; });
    f.sec = si;
  }
  result.sort((a, b) => (a.num == null) - (b.num == null) || (a.num || 0) - (b.num || 0));
  result.noText = noText;
  result.secs = secs;
  return result;
}

// 번호 바로 위에 붙은 지시문 한 줄 찾기: 위로는 빈칸이 넉넉하고, 번호 왼쪽 끝 근처에서 시작하는 줄
function findPreface(hi, x0, x1, yFrom, yTo, numX, items) {
  if (yTo - yFrom < 8) return null;
  const k = hi.scale, cv = hi.canvas;
  const X0 = clamp(Math.floor(x0 * k), 0, cv.width - 1), X1 = clamp(Math.ceil(x1 * k), X0 + 1, cv.width);
  const Y0 = clamp(Math.floor(yFrom * k), 0, cv.height - 1), Y1 = clamp(Math.ceil(yTo * k), Y0 + 1, cv.height);
  const w = X1 - X0, h = Y1 - Y0;
  if (w < 10 || h < 6) return null;
  const d = cv.getContext('2d', {willReadFrequently: true}).getImageData(X0, Y0, w, h).data;
  const inkAt = (x, y) => { const o = (y * w + x) * 4; return isInkPx(d[o], d[o + 1], d[o + 2]); };
  // 세로줄(단 구분선) 칸은 뺌
  const vc = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inkAt(x, y)) vc[x]++;
  // 기울어진 선은 몇 칸에 걸쳐 있으므로 옆 칸까지 묶어서, 거의 모든 줄에 잉크가 있으면 세로줄
  const skip = new Uint8Array(w), rad = Math.max(2, Math.round(2 * k));
  for (let x = 0; x < w; x++) {
    if (vc[x] < h * 0.15) continue;
    const a = Math.max(0, x - rad), b = Math.min(w - 1, x + rad);
    let rows = 0;
    for (let y = 0; y < h; y++) for (let xx = a; xx <= b; xx++) if (inkAt(xx, y)) { rows++; break; }
    if (rows > h * 0.85) for (let xx = a; xx <= b; xx++) skip[xx] = 1;
  }
  const rowInk = new Uint32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!skip[x] && inkAt(x, y)) rowInk[y]++;
  // 아래(번호 쪽)부터 첫 줄
  let b = h - 1; while (b >= 0 && !rowInk[b]) b--;
  if (b < 0) return null;
  const gapBelow = (h - 1 - b) / k;
  let t = b; while (t > 0 && (rowInk[t - 1] || (rowInk[t - 2] && t - 2 >= 0 && b - t < 25 * k))) t--;
  const lh = (b - t + 1) / k;
  if (lh < 5 || lh > 16 || gapBelow > Math.max(14, lh * 1.6)) return null;
  // 그 위는 넉넉히 비어 있어야 (앞 문제의 마지막 줄이 아님)
  let u = t - 1; while (u >= 0 && !rowInk[u]) u--;
  const gapAbove = u < 0 ? (t + Y0 / 1) / k : (t - 1 - u) / k;
  if (u >= 0 && gapAbove < Math.max(gapBelow * 1.3, lh * 0.9)) return null;
  // 줄의 왼쪽 끝: 번호 왼쪽 끝 근처(본문처럼 들여 쓰지 않음)
  let lx = w, rx = -1;
  for (let y = t; y <= b; y++) for (let x = 0; x < w; x++) if (!skip[x] && inkAt(x, y)) { if (x < lx) lx = x; if (x > rx) rx = x; }
  const lxPt = (X0 + lx) / k, rxPt = (X0 + rx) / k;
  if (lxPt > numX + 3 || rxPt - lxPt < 30) return null;
  const y0 = (Y0 + t) / k, y1 = (Y0 + b + 1) / k;
  const out = {y0, y1, x0: lxPt, x1: rxPt, a: null, b: null};
  // 글자 정보가 있으면 지시문인지 확인하고 [a~b] 범위를 읽음
  const line = (items || []).filter(it => it.yb > y0 && it.top < y1 && it.x >= x0 - 2 && it.x < x1).sort((p, q) => p.x - q.x);
  if (line.length) {
    const txt = line.map(it => it.s).join('').replace(/\s+/g, '');
    const m = /^\[(\d{1,4})[~∼～〜\-–](\d{1,4})\]/.exec(txt);
    if (m) { out.a = +m[1]; out.b = +m[2]; if (out.b < out.a || out.b - out.a > 30) out.a = out.b = null; }
    else if (!/^[\[(［]/.test(txt) && !/시오\.?$|하여라\.?$|하라\.?$|물음에/.test(txt)) return null;
  }
  return out;
}

// 영역 안의 흰 여백을 잘라 내용에 딱 맞게 (좌표는 pt)
function trimRegion(hi, x0, y0, x1, y1, isLast, textRight, cutGap, numInk, numRight, keepSpace) {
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
  let spaceEnd = h - 1;   // 풀이 칸으로 남겨도 되는 아래 끝 (버린 꼬리말 등의 바로 위)
  // 위·아래 끝에 걸친 가로 구분선(얇고 긴 줄)은 떼어냄
  const thin = 2.5 * k;
  for (let rep = 0; rep < 2; rep++) {
    let y = bot; while (y > top && rowInk[y] > 0) y--;
    if (bot - y <= thin && rowInk[bot] > w * 0.6 && y > top) { bot = y; spaceEnd = Math.min(spaceEnd, y); while (bot > top && rowInk[bot] === 0) bot--; } else break;
  }
  {
    let y = top; while (y < bot && rowInk[y] > 0) y++;
    if (y - top <= thin && rowInk[top] > w * 0.6 && y < bot) { top = y; while (top < bot && rowInk[top] === 0) top++; }
  }
  const leftOf = L => {
    for (let x = 0; x < w; x++) if (!ruled[x]) for (let y = L.y0; y <= L.y1; y++) if (ink((y * w + x) * 4)) return x;
    return w;
  };
  const rightOf = L => {
    for (let x = w - 1; x >= 0; x--) if (!ruled[x]) for (let y = L.y0; y <= L.y1; y++) if (ink((y * w + x) * 4)) return x;
    return -1;
  };
  // 본문 크기 이상이고 폭도 있는 줄 (얼룩·세로줄 조각·작은 글씨가 아님)
  const realLine = (L, bh, r = 0.7) => L.y1 - L.y0 + 1 >= r * bh && rightOf(L) - leftOf(L) >= 1.5 * bh;
  // 얇고 긴 줄 (수직선·그래프 축 등 그림의 일부)
  const ruleLine = (L, bh) => L.y1 - L.y0 + 1 <= Math.max(0.35 * bh, 2.5 * k) && rightOf(L) - leftOf(L) >= 4 * bh;
  // 번호가 뚜렷한 색이면 그 색 (검정·회색 번호는 본문과 구별할 수 없어 쓰지 않음)
  let numColor = null;
  if (numInk && /^#[0-9a-f]{6}$/i.test(numInk)) {
    const v = [1, 3, 5].map(i => parseInt(numInk.substr(i, 2), 16));
    if (Math.max(...v) - Math.min(...v) >= 30) numColor = v;
  }
  const startsWithColor = (L, bh) => {
    const x0 = leftOf(L); let n = 0;
    for (let y = L.y0; y <= L.y1; y++) for (let x = x0; x < Math.min(w, x0 + 2 * bh); x++) {
      const o = (y * w + x) * 4;
      const r = d[o], g = d[o + 1], b = d[o + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) >= 22 && Math.abs(r - numColor[0]) + Math.abs(g - numColor[1]) + Math.abs(b - numColor[2]) < 100) n++;
    }
    return n >= bh * bh * 0.12;
  };
  // 글줄 높이의 가운데 값 (본문 글자 크기)
  const bodyHOf = (y0, y1) => {
    const hs = []; let st = -1;
    for (let y = y0; y <= y1 + 1; y++) {
      const on = y <= y1 && rowInk[y] > 0;
      if (on && st < 0) st = y; else if (!on && st >= 0) { const h = y - st; if (h >= 4 * k && h <= 30 * k) hs.push(h); st = -1; }
    }
    hs.sort((a, b) => a - b);
    return hs.length ? hs[hs.length >> 1] : 11 * k;
  };
  if (cutGap) {
    // 문제 아래로 큰 빈칸이 나오고, 그 아래가 작은 글씨·가운데 글(저작권 문구·꼬리말 등)이면 거기서 끝.
    // 빈칸 아래가 보통 크기의 글((2) 소문제 등)이나 그림이면 같은 문제로 봄
    const gapPx = Math.max(28, hi.h * 0.034) * k;
    const lines = [], mg = Math.max(2, Math.round(2 * k));
    for (let y = top; y <= bot;) {
      if (!rowInk[y]) { y++; continue; }
      let y1 = y, e = y;
      while (e <= bot && (rowInk[e] || e - y1 <= mg)) { if (rowInk[e]) y1 = e; e++; }
      lines.push({y0: y, y1, h: y1 - y + 1});
      y = y1 + 1;
    }
    for (let i = 0; i + 1 < lines.length; i++) {
      if (lines[i + 1].y0 - lines[i].y1 - 1 < gapPx) continue;
      const before = lines.slice(0, i + 1), after = lines.slice(i + 1);
      // 줄 높이 (번호가 있는 줄은 번호를 빼고 잼: 큰 번호 때문에 본문 크기를 크게 잡지 않게)
      const lineH = L => {
        if (numRight == null) return L.h;
        const xs = Math.max(0, Math.ceil((numRight + 1) * k) - X0);
        let a = -1, b2 = -1;
        for (let y = L.y0; y <= L.y1; y++) { let on = false; for (let x = xs; x < w; x++) if (!ruled[x] && ink((y * w + x) * 4)) { on = true; break; } if (on) { if (a < 0) a = y; b2 = y; } }
        return a < 0 ? L.h : b2 - a + 1;
      };
      const hs = before.map(lineH).filter(h => h >= 4 * k && h <= 30 * k).sort((a, b) => a - b);
      const bodyH = hs.length ? hs[(hs.length - 1) >> 1] : 11 * k;
      const left0 = Math.min(...before.map(leftOf));
      const nearFoot = (Y0 + after[0].y0) / k > hi.h * 0.88;
      // 쪽 맨 아래(꼬리말 자리)는 더 엄격하게
      const small = !after.some(L => realLine(L, bodyH, nearFoot ? 0.8 : 0.65) || (!nearFoot && ruleLine(L, bodyH)));
      // 빈칸 아래 첫 줄이 이 문제 번호와 같은 색 글자로 시작하면 (못 찾은) 다음 문제
      if (numColor && startsWithColor(after[0], bodyH)) { bot = lines[i].y1; spaceEnd = lines[i + 1].y0 - 1; break; }
      // 가운데 꼬리말: 본문보다 작은 글씨로, 본문 왼쪽보다 한참 오른쪽에서 시작 (들여 쓴 소문제와 구별)
      const centered = after.length <= 3 && after.every(L => L.h < 0.9 * bodyH) && leftOf(after[0]) > left0 + Math.max(w * 0.2, 40 * k);
      // 다음 문제 사이의 빈칸 아래는 같은 문제(소문제·그림·풀이 칸). 꼬리말은 단의 마지막 문제 아래에만 있음
      // 얼룩·다음 문제 끝자락 같은 자잘한 것만 있으면 어디서든 자름
      const specks = !after.some(L => (L.y1 - L.y0 + 1 >= 0.45 * bodyH && rightOf(L) - leftOf(L) >= bodyH) || ruleLine(L, bodyH));
      if (specks || (isLast && (small || centered))) { bot = lines[i].y1; spaceEnd = lines[i + 1].y0 - 1; break; }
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
      // 본문과 같은 크기로 왼쪽에 맞춘 줄((3) 소문제 등)은 꼬리말이 아님
      const L = {y0: blockTop, y1: bot}, bh = bodyHOf(top, g);
      const lh = L.y1 - L.y0 + 1;
      const footer = lh < 0.7 * bh || (lh < 0.8 * bh && rightOf(L) - leftOf(L) < 4 * bh) || leftOf(L) > leftOf({y0: top, y1: g}) + w * 0.15;
      if (g > top && gap >= gapMin && bot - blockTop < smallBlock && absTop > hi.h * 0.86 && footer) { bot = g; spaceEnd = Math.min(spaceEnd, blockTop - 1); } else break;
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
  // 풀이 칸: 문제 아래 빈 곳을 남김 (내용 높이만큼, 최대 220pt, 다음 것과 3pt 띄움)
  let extra = pad;
  if (keepSpace) extra = Math.max(pad, Math.min(spaceEnd - bot - 3 * k, Math.max(40 * k, bot - top), 220 * k));
  const rx1 = Math.min(cv.width, X0 + right + 1 + pad), ry1 = Math.min(cv.height, Y0 + bot + 1 + extra);
  return {x: rx0 / k, y: ry0 / k, w: (rx1 - rx0) / k, h: (ry1 - ry0) / k};
}
