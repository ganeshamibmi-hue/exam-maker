/* =====================================================================
   학생 관리 — 학생 메모, 숙제·기록, 오답 문제, 오답 프린트
   모든 자료는 Store(이 브라우저 안)에만 저장됩니다.
   ===================================================================== */
const KINDS = ['숙제', '메모', '상담', '시험', '기타', '오답'];

const Students = (() => {
  const C = {students: new Map(), logs: new Map(), wrongs: new Map()};
  let cur = null;
  const picked = new Set();
  let thumbs = [];

  /* ---------- 공용 ---------- */
  function get(id) { return C.students.get(id) || null; }
  function count() { return C.students.size; }
  function sorted() { return [...C.students.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')); }
  function logsOf(sid) { return [...C.logs.values()].filter(l => l.sid === sid); }
  function wrongsOf(sid) { return [...C.wrongs.values()].filter(w => w.sid === sid); }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // 한 번 더 눌러야 실행되는 버튼 (실수 방지)
  function armed(btn, label, fn) {
    if (btn.dataset.armed === '1') {
      btn.dataset.armed = ''; btn.classList.remove('armed'); btn.textContent = btn.dataset.orig || btn.textContent;
      fn(); return;
    }
    btn.dataset.orig = btn.textContent; btn.dataset.armed = '1'; btn.classList.add('armed'); btn.textContent = label;
    setTimeout(() => { if (btn.dataset.armed === '1') { btn.dataset.armed = ''; btn.classList.remove('armed'); btn.textContent = btn.dataset.orig; } }, 4000);
  }
  async function save(store, obj) {
    try { await Store.put(store, obj); C[store].set(obj.id, obj); return true; }
    catch (e) { toast('저장하지 못했습니다. 저장 공간이 부족할 수 있습니다. 백업을 내보내고 필요 없는 오답을 지워 주세요.', true); return false; }
  }
  async function touch(sid) {
    const s = get(sid); if (!s) return;
    await save('students', {...s, updated: todayStr()});
  }

  /* ---------- 시작 ---------- */
  async function init() {
    const mode = await Store.init();
    for (const k of ['students', 'logs', 'wrongs']) {
      try { for (const o of await Store.all(k)) if (o && typeof o.id === 'string' && o.id !== '__probe') C[k].set(o.id, o); } catch (e) {}
    }
    const st = $('stuStatus');
    if (mode === 'idb') {
      st.className = 'note';
      st.textContent = '학생 정보는 이 기기의 이 브라우저 안에만 자동 저장됩니다. 인터넷으로 보내지 않으므로, 이 프로그램 링크를 다른 사람과 공유해도 그 사람에게는 보이지 않습니다. 브라우저 기록(사이트 데이터)을 지우면 함께 지워지니 가끔 백업을 내보내 두세요.';
    } else {
      st.className = 'note warn';
      st.textContent = '이 화면에서는 브라우저 저장소를 쓸 수 없어, 창을 닫으면 학생 기록이 사라집니다. 작업 후 꼭 「백업 내보내기」로 저장하고, 다음에 「백업 불러오기」로 여세요. 내 컴퓨터용 프로그램 파일을 크롬이나 엣지로 열면 자동 저장됩니다.';
    }
    $('lgDate').value = todayStr();
    renderList(); refreshSelects(); renderDetail();
  }

  function refreshSelects() {
    for (const sel of [$('target'), $('listTarget')]) {
      const keep = sel.value;
      const opts = sel.id === 'target' ? [['', '시험지']] : [];
      for (const s of sorted()) opts.push([s.id, (sel.id === 'target' ? '학생 오답 노트: ' : '') + s.name + (s.info ? ' (' + s.info + ')' : '')]);
      sel.replaceChildren(...opts.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
      sel.value = opts.some(o => o[0] === keep) ? keep : (opts[0] ? opts[0][0] : '');
    }
    updateTargetUi(); updateToStu();
  }

  /* ---------- 학생 목록 ---------- */
  function renderList() {
    const q = $('stuSearch').value.trim().toLowerCase();
    const ul = $('stuList');
    const list = sorted().filter(s => !q || (s.name + ' ' + (s.info || '')).toLowerCase().includes(q));
    ul.replaceChildren(...list.map(s => {
      const li = el('li'), b = el('button');
      b.type = 'button';
      b.setAttribute('aria-current', s.id === cur ? 'true' : 'false');
      const wr = wrongsOf(s.id).filter(w => !w.solved).length;
      const hw = logsOf(s.id).filter(l => l.kind === '숙제' && !l.done).length;
      b.append(el('strong', '', s.name), el('small', '', [s.info, '오답 ' + wr, '안 한 숙제 ' + hw].filter(Boolean).join(' · ')));
      b.addEventListener('click', () => select(s.id));
      li.appendChild(b); return li;
    }));
    $('stuNone').hidden = C.students.size > 0;
    $('stuNone').textContent = '아직 등록한 학생이 없습니다.';
    if (C.students.size && !list.length) { $('stuNone').hidden = false; $('stuNone').textContent = '찾는 학생이 없습니다.'; }
  }

  async function addStudent() {
    const name = $('stuName').value.trim().slice(0, 40);
    const info = $('stuInfo').value.trim().slice(0, 60);
    if (!name) { toast('학생 이름을 넣어 주세요.', true); $('stuName').focus(); return; }
    const same = [...C.students.values()].some(s => s.name === name && (s.info || '') === info);
    const s = {id: newId(), name, info, memo: '', created: todayStr(), updated: todayStr()};
    if (!await save('students', s)) return;
    $('stuName').value = ''; $('stuInfo').value = '';
    renderList(); refreshSelects(); select(s.id);
    toast(name + ' 학생을 추가했습니다.' + (same ? ' (같은 이름·반의 학생이 이미 있습니다)' : ''));
  }

  function select(id) {
    cur = id; picked.clear();
    renderList(); renderDetail();
  }

  /* ---------- 학생 상세 ---------- */
  function renderDetail() {
    const s = cur && get(cur);
    $('sd').hidden = !s; $('sdEmpty').hidden = !!s;
    if (!s) return;
    if (document.activeElement !== $('sdName')) $('sdName').value = s.name;
    if (document.activeElement !== $('sdInfo')) $('sdInfo').value = s.info || '';
    if (document.activeElement !== $('sdMemo')) $('sdMemo').value = s.memo || '';
    $('sdMemoState').textContent = '';
    renderLogs(); renderWrongs();
  }

  let memoTimer = 0;
  function onEdit(e) {
    if (!e.isTrusted || !cur) return;
    const sid = cur;
    $('sdMemoState').textContent = '· 저장 중…';
    clearTimeout(memoTimer);
    memoTimer = setTimeout(async () => {
      const s = get(sid); if (!s) return;
      const name = $('sdName').value.trim().slice(0, 40);
      const o = {...s, name: name || s.name, info: $('sdInfo').value.trim().slice(0, 60), memo: $('sdMemo').value.slice(0, 20000), updated: todayStr()};
      if (await save('students', o)) {
        $('sdMemoState').textContent = name ? '· 저장됨' : '· 이름이 비어 있어 이름은 저장하지 않았습니다';
        renderList(); refreshSelects();
      }
    }, 500);
  }

  async function deleteStudent() {
    const s = get(cur); if (!s) return;
    const logs = logsOf(s.id).map(l => l.id), wr = wrongsOf(s.id).map(w => w.id);
    try { await Store.delStudent(s.id, logs, wr); }
    catch (e) { toast('삭제하지 못했습니다.', true); return; }
    C.students.delete(s.id); logs.forEach(id => C.logs.delete(id)); wr.forEach(id => C.wrongs.delete(id));
    cur = null; renderList(); refreshSelects(); renderDetail();
    toast(s.name + ' 학생과 기록을 삭제했습니다.');
  }

  /* ---------- 숙제·기록 ---------- */
  async function addLog(kind, text, date) {
    if (!cur) return;
    const t = String(text || '').trim().slice(0, 2000);
    if (!t) { toast('기록할 내용을 넣어 주세요.', true); $('lgText').focus(); return false; }
    const d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : todayStr();
    const o = {id: newId(), sid: cur, date: d, kind: KINDS.includes(kind) ? kind : '기타', text: t, done: false, created: Date.now()};
    if (!await save('logs', o)) return false;
    await touch(cur);
    renderLogs(); renderList();
    return true;
  }

  function renderLogs() {
    const f = $('lgFilter').value;
    let list = logsOf(cur).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0));
    const total = list.length, todo = list.filter(l => l.kind === '숙제' && !l.done).length;
    if (f === 'hw') list = list.filter(l => l.kind === '숙제');
    if (f === 'todo') list = list.filter(l => l.kind === '숙제' && !l.done);
    $('lgCount').textContent = '기록 ' + total + '개 · 안 한 숙제 ' + todo + '개';
    $('lgList').replaceChildren(...list.map(l => {
      const li = el('li', l.done ? 'done' : '');
      const first = el('span');
      if (l.kind === '숙제') {
        const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = !!l.done; ck.style.width = ck.style.height = '20px';
        ck.setAttribute('aria-label', '숙제 완료');
        ck.addEventListener('change', async () => { if (await save('logs', {...l, done: ck.checked})) { renderLogs(); renderList(); } });
        first.appendChild(ck);
      }
      const head = el('span');
      head.append(el('span', 'kind k' + l.kind, l.kind), document.createTextNode(' '), el('span', 'date', l.date));
      const txt = el('span', 'txt', l.text);
      const del = el('button', 'btn sm', '삭제'); del.type = 'button';
      del.addEventListener('click', () => armed(del, '정말 삭제', async () => {
        try { await Store.del('logs', l.id); C.logs.delete(l.id); renderLogs(); renderList(); } catch (e) { toast('삭제하지 못했습니다.', true); }
      }));
      li.append(first, head, txt, del);
      return li;
    }));
  }

  /* ---------- 오답 ---------- */
  async function addWrongs(sid, items) {
    if (!get(sid)) { toast('학생을 찾을 수 없습니다.', true); return {added: 0, again: 0}; }
    let added = 0, again = 0;
    for (const it of items) {
      const ex = it.num != null ? [...C.wrongs.values()].find(w => w.sid === sid && w.src === it.src && w.page === it.page && w.num === it.num) : null;
      if (ex) {
        if (await save('wrongs', {...ex, count: (ex.count || 1) + 1, last: todayStr(), solved: false})) again++;
        continue;
      }
      const w = {id: newId(), sid, src: it.src, page: it.page, num: it.num, label: it.label || '', w: it.w, h: it.h,
        numBox: it.numBox || null, blob: it.blob, created: todayStr(), last: todayStr(), count: 1, solved: false};
      if (await save('wrongs', w)) added++;
    }
    await touch(sid);
    renderList(); if (cur === sid) renderWrongs();
    return {added, again};
  }

  function visibleWrongs() {
    const show = $('wrShowSolved').checked;
    return wrongsOf(cur).filter(w => show || !w.solved)
      .sort((a, b) => (b.last || '').localeCompare(a.last || '') || (a.src || '').localeCompare(b.src || '') || a.page - b.page || (a.num || 0) - (b.num || 0));
  }

  function renderWrongs() {
    thumbs.forEach(u => URL.revokeObjectURL(u)); thumbs = [];
    const all = wrongsOf(cur), list = visibleWrongs();
    for (const id of [...picked]) if (!list.some(w => w.id === id)) picked.delete(id);
    $('wrCount').textContent = '(풀 문제 ' + all.filter(w => !w.solved).length + ' · 해결 ' + all.filter(w => w.solved).length + ')';
    $('wrNone').hidden = list.length > 0;
    $('wrNone').textContent = all.length ? '해결하지 않은 오답이 없습니다.' : '아직 저장한 오답이 없습니다.';
    $('wrGrid').replaceChildren(...list.map(w => {
      const lab = el('label', w.solved ? 'solved' : '');
      const top = el('span', 'top');
      const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = picked.has(w.id); ck.style.width = ck.style.height = '20px';
      ck.addEventListener('change', () => { if (ck.checked) picked.add(w.id); else picked.delete(w.id); updateWrButtons(); });
      top.append(ck, el('span', '', w.page + '쪽 ' + (w.label ? w.label + ' ' : '') + (w.num ? w.num + '번' : '')), el('span', 'cnt', (w.count || 1) > 1 ? (w.count + '번 틀림') : ''));
      const img = document.createElement('img');
      try { if (w.blob) { const u = URL.createObjectURL(w.blob); thumbs.push(u); img.src = u; } } catch (e) {}
      img.alt = w.page + '쪽 ' + (w.num || '') + '번 문제';
      const meta = el('small', '', (w.src || '') + ' · ' + (w.last || w.created || '') + (w.solved ? ' · 해결' : ''));
      meta.style.color = 'var(--mute)'; meta.style.overflowWrap = 'anywhere';
      lab.append(top, img, meta);
      return lab;
    }));
    updateWrButtons();
  }
  function updateWrButtons() {
    const n = picked.size, list = visibleWrongs();
    $('wrPrint').textContent = n ? '선택한 ' + n + '문제로 오답 프린트' : '풀 문제 전체로 오답 프린트';
    $('wrPrint').disabled = !list.some(w => !w.solved) && !n;
    $('wrSolve').disabled = !n; $('wrDel').disabled = !n;
    $('wrAll').textContent = n && n === list.length ? '선택 해제' : '전체 선택';
    $('wrAll').disabled = !list.length;
    const allSolved = n && [...picked].every(id => C.wrongs.get(id) && C.wrongs.get(id).solved);
    $('wrSolve').textContent = allSolved ? '다시 풀 문제로' : '해결로 표시';
  }

  async function printWrongs(force) {
    const s = get(cur); if (!s) return;
    const list = picked.size ? visibleWrongs().filter(w => picked.has(w.id)) : visibleWrongs().filter(w => !w.solved);
    if (!list.length) return;
    if (list.length > MAX_ITEMS) { toast('한 번에 최대 ' + MAX_ITEMS + '문제까지 출력할 수 있습니다.', true); return; }
    const btn = $('wrPrint');
    if (S.items.length && force !== true) { armed(btn, '시험지의 ' + S.items.length + '문제를 비우고 만들까요? 한 번 더 누르기', () => printWrongs(true)); return; }
    busy(true, '오답 프린트를 준비하는 중…');
    try {
      const items = list.map(w => ({id: ++S.seq, src: w.src, page: w.page, num: w.num, label: w.label || '', w: w.w, h: w.h,
        blob: w.blob, url: URL.createObjectURL(w.blob), numBox: w.numBox ? {...w.numBox} : null}));
      await replaceItems(items, s.name + ' 오답 노트', safeFileName(s.name + '_오답노트_' + todayStr()).replace(/\.pdf$/, ''));
      await addLog('오답', '오답 프린트 ' + items.length + '문제 만듦', todayStr());
      busy(false);
      showTab('maker');
      toast(s.name + ' 오답 ' + items.length + '문제로 시험지를 채웠습니다. 확인 후 「PDF로 저장」을 누르세요.');
    } catch (e) {
      busy(false);
      toast('오답 문제를 불러오지 못했습니다. 일부 그림이 손상되었을 수 있습니다.', true);
    }
  }

  async function toggleSolved() {
    const ids = [...picked];
    const allSolved = ids.every(id => C.wrongs.get(id) && C.wrongs.get(id).solved);
    for (const id of ids) { const w = C.wrongs.get(id); if (w) await save('wrongs', {...w, solved: !allSolved}); }
    picked.clear(); renderWrongs(); renderList();
    toast(ids.length + '문제를 ' + (allSolved ? '다시 풀 문제로 돌렸습니다.' : '해결로 표시했습니다.'));
  }
  async function deleteWrongs() {
    const ids = [...picked];
    try { for (const id of ids) { await Store.del('wrongs', id); C.wrongs.delete(id); } }
    catch (e) { toast('일부를 삭제하지 못했습니다.', true); }
    picked.clear(); renderWrongs(); renderList();
    toast(ids.length + '문제를 오답에서 지웠습니다.');
  }

  /* ---------- 백업 ---------- */
  function blobToB64(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  }
  function b64ToBlob(b64, type) {
    const bin = atob(b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], {type});
  }
  async function exportBackup() {
    if (!C.students.size) { toast('내보낼 학생 정보가 없습니다.', true); return; }
    const name = '시험지만들기_학생백업_' + todayStr() + '.json';
    const ctx = await prepareSave(name, '백업 파일', 'application/json', '.json');
    if (ctx.cancel) { toast('저장을 취소했습니다.'); return; }
    busy(true, '백업 파일을 만드는 중…');
    let file;
    try {
      const wr = [];
      for (const w of C.wrongs.values()) { const {blob, ...rest} = w; wr.push({...rest, png: blob ? await blobToB64(blob) : null}); }
      const data = {app: 'exam-maker-students', version: 1, exported: new Date().toISOString(), students: [...C.students.values()], logs: [...C.logs.values()], wrongs: wr};
      file = new Blob([JSON.stringify(data)], {type: 'application/json'});
    } catch (e) { busy(false); toast('백업 파일을 만들지 못했습니다.', true); return; }
    busy(false);
    await finishSave(ctx, file, name);
  }

  const okId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
  const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
  const dstr = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : todayStr());
  const num = (v, lo, hi, d) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : d);
  const color = (v, d) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
  function cleanNumBox(b) {
    if (!b || typeof b !== 'object') return null;
    const o = {x: num(b.x, -10, 5000, NaN), y: num(b.y, -10, 5000, NaN), w: num(b.w, 0.1, 5000, NaN), h: num(b.h, 0.1, 5000, NaN)};
    if (Object.values(o).some(Number.isNaN)) return null;
    o.fill = color(b.fill, '#ffffff'); o.ink = color(b.ink, '#111111'); o.center = !!b.center;
    return o;
  }
  async function importBackup(file) {
    if (!file) return;
    if (file.size > 800 * 1024 * 1024) { toast('파일이 너무 큽니다.', true); return; }
    busy(true, '백업을 불러오는 중…');
    try {
      let data;
      try { data = JSON.parse(await file.text()); } catch (e) { throw {msg: '백업 파일을 읽을 수 없습니다. 손상되었거나 다른 파일입니다.'}; }
      if (!data || data.app !== 'exam-maker-students' || !Array.isArray(data.students)) throw {msg: '이 프로그램의 학생 백업 파일이 아닙니다.'};
      let ns = 0, nl = 0, nw = 0;
      const sids = new Set(C.students.keys());
      for (const s of data.students) {
        if (!s || !okId(s.id)) continue;
        const name = str(s.name, 40).trim(); if (!name) continue;
        const o = {id: s.id, name, info: str(s.info, 60).trim(), memo: str(s.memo, 20000), created: dstr(s.created), updated: dstr(s.updated)};
        if (await save('students', o)) { sids.add(o.id); ns++; }
      }
      for (const l of Array.isArray(data.logs) ? data.logs : []) {
        if (!l || !okId(l.id) || !sids.has(l.sid)) continue;
        const text = str(l.text, 2000).trim(); if (!text) continue;
        const o = {id: l.id, sid: l.sid, date: dstr(l.date), kind: KINDS.includes(l.kind) ? l.kind : '기타', text, done: !!l.done, created: num(l.created, 0, 1e14, Date.now())};
        if (await save('logs', o)) nl++;
      }
      for (const w of Array.isArray(data.wrongs) ? data.wrongs : []) {
        if (!w || !okId(w.id) || !sids.has(w.sid) || typeof w.png !== 'string' || w.png.length > 40e6 || !/^[A-Za-z0-9+/=]+$/.test(w.png.slice(0, 200))) continue;
        let blob; try { blob = b64ToBlob(w.png, 'image/png'); } catch (e) { continue; }
        const o = {id: w.id, sid: w.sid, src: str(w.src, 200), page: Math.round(num(w.page, 0, 100000, 0)),
          num: Number.isInteger(w.num) && w.num > 0 && w.num < 10000 ? w.num : null, label: str(w.label, 10),
          w: num(w.w, 1, 5000, 100), h: num(w.h, 1, 5000, 100), numBox: cleanNumBox(w.numBox), blob,
          created: dstr(w.created), last: dstr(w.last), count: Math.round(num(w.count, 1, 999, 1)), solved: !!w.solved};
        if (await save('wrongs', o)) nw++;
      }
      busy(false);
      renderList(); refreshSelects(); renderDetail();
      toast('백업을 불러왔습니다: 학생 ' + ns + '명, 기록 ' + nl + '개, 오답 ' + nw + '문제.');
    } catch (e) {
      busy(false);
      toast((e && e.msg) || '백업을 불러오지 못했습니다.', true);
    }
  }

  /* ---------- 이벤트 ---------- */
  $('stuAdd').addEventListener('click', addStudent);
  for (const id of ['stuName', 'stuInfo']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') addStudent(); });
  $('stuSearch').addEventListener('input', renderList);
  for (const id of ['sdName', 'sdInfo', 'sdMemo']) $(id).addEventListener('input', onEdit);
  $('sdDel').addEventListener('click', () => armed($('sdDel'), '기록·오답까지 모두 삭제? 한 번 더 누르기', deleteStudent));
  const doLog = async () => { if (await addLog($('lgKind').value, $('lgText').value, $('lgDate').value)) { $('lgText').value = ''; $('lgText').focus(); } };
  $('lgAdd').addEventListener('click', doLog);
  $('lgText').addEventListener('keydown', e => { if (e.key === 'Enter') doLog(); });
  $('lgFilter').addEventListener('change', renderLogs);
  $('wrShowSolved').addEventListener('change', () => { picked.clear(); renderWrongs(); });
  $('wrAll').addEventListener('click', () => {
    const list = visibleWrongs();
    if (picked.size === list.length) picked.clear(); else list.forEach(w => picked.add(w.id));
    renderWrongs();
  });
  $('wrPrint').addEventListener('click', () => printWrongs(false));
  $('wrSolve').addEventListener('click', toggleSolved);
  $('wrDel').addEventListener('click', () => armed($('wrDel'), '선택한 ' + picked.size + '문제 삭제? 한 번 더', deleteWrongs));
  $('bkOut').addEventListener('click', exportBackup);
  $('bkIn').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; importBackup(f); });

  return {init, get, count, addWrongs, refreshSelects};
})();

/* ---------- 탭 ---------- */
function showTab(name) {
  const stu = name === 'students';
  $('viewMaker').hidden = stu; $('viewStudents').hidden = !stu;
  $('tabMaker').setAttribute('aria-selected', String(!stu));
  $('tabStudents').setAttribute('aria-selected', String(stu));
  const want = stu ? '#students' : '';
  if ((location.hash || '') !== want) {
    try { history.replaceState(null, '', want || (location.pathname + location.search)); } catch (e) { if (stu) location.hash = 'students'; }
  }
  if (!stu && S.pdf) setTimeout(() => showPage(S.page), 0);
}
$('tabMaker').addEventListener('click', () => showTab('maker'));
$('tabStudents').addEventListener('click', () => showTab('students'));
window.addEventListener('hashchange', () => showTab(location.hash === '#students' ? 'students' : 'maker'));
if (location.hash === '#students') showTab('students');

renderList();
Students.init().catch(() => toast('학생 저장소를 여는 중 문제가 생겼습니다.', true));
