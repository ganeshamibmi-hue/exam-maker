/* =====================================================================
   학생 관리 — 메모, 숙제·진도 기록, 프린트 채점, 오답·오오답 프린트,
   약한 유형 정리, 문제 보관함
   모든 자료는 Store(이 브라우저 안)에만 저장됩니다.
   ===================================================================== */
const KINDS = ['숙제', '진도', '메모', '상담', '시험', '기타', '오답'];

// 0: 프린트, 1: 오답, 2: 오오답, 3: 오오오답 …
function roundName(r) {
  if (!r) return '프린트';
  if (r <= 4) return '오'.repeat(r) + '답';
  return '오답 ' + r + '차';
}

const Students = (() => {
  // wrongs = 학생이 푼 문제 (이름은 예전 저장소와 맞추려고 그대로 둠)
  const C = {students: new Map(), logs: new Map(), wrongs: new Map(), prints: new Map()};
  let cur = null;
  const picked = new Set();
  const urls = {box: [], pp: []};

  /* ---------- 공용 ---------- */
  function get(id) { return C.students.get(id) || null; }
  function count() { return C.students.size; }
  function sorted() { return [...C.students.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko')); }
  function logsOf(sid) { return [...C.logs.values()].filter(l => l.sid === sid); }
  function probsOf(sid) { return [...C.wrongs.values()].filter(w => w.sid === sid); }
  function printsOf(sid) { return [...C.prints.values()].filter(p => p.sid === sid); }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(txt, cls, fn, title) { const b = el('button', 'btn sm' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; if (title) { b.title = title; b.setAttribute('aria-label', title); } b.addEventListener('click', fn); return b; }
  function thumb(kind, blob, alt) {
    const img = document.createElement('img'); img.alt = alt || '';
    try { if (blob) { const u = URL.createObjectURL(blob); urls[kind].push(u); img.src = u; } } catch (e) {}
    return img;
  }
  function freeUrls(kind) { urls[kind].forEach(u => URL.revokeObjectURL(u)); urls[kind] = []; }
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
    catch (e) { toast('저장하지 못했습니다. 저장 공간이 부족할 수 있습니다. 백업을 내보내고 필요 없는 문제를 지워 주세요.', true); return false; }
  }
  async function touch(sid) {
    const s = get(sid); if (!s) return;
    await save('students', {...s, updated: todayStr()});
  }
  const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);

  /* ---------- 문제 상태 ---------- */
  function attemptsOf(p) { return Array.isArray(p.attempts) ? p.attempts : []; }
  // 지금 틀린 상태인지: 마지막 채점이 틀림, 또는 오답으로 바로 저장한 문제
  function isWrong(p) {
    if (p.solved) return false;
    const at = attemptsOf(p);
    if (at.length) return !at[at.length - 1].ok;
    return p.origin !== 'print';
  }
  // 정답률 계산용 (예전에 오답으로 저장한 문제는 틀린 횟수만큼 틀림으로 셈)
  function tally(p) {
    const at = attemptsOf(p);
    if (at.length) return {ok: at.filter(a => a.ok).length, n: at.length};
    if (p.origin !== 'print') { const c = Math.max(1, p.count || 1); return {ok: 0, n: c}; }
    return {ok: 0, n: 0};
  }
  function probLabel(p) { return (p.page ? p.page + '쪽 ' : '') + (p.label ? p.label + ' ' : '') + (p.num ? p.num + '번' : '직접 선택'); }

  /* ---------- 시작 ---------- */
  async function init() {
    const mode = await Store.init();
    for (const k of ['students', 'logs', 'wrongs', 'prints']) {
      try { for (const o of await Store.all(k)) if (o && typeof o.id === 'string' && o.id !== '__probe') C[k].set(o.id, o); } catch (e) {}
    }
    const st = $('stuStatus');
    if (mode === 'idb') {
      st.className = 'note';
      st.textContent = '학생 정보는 이 기기의 이 브라우저 안에만 자동 저장됩니다. 인터넷으로 보내지 않으므로, 이 프로그램 링크를 다른 사람과 공유해도 그 사람에게는 보이지 않습니다. 브라우저 기록(사이트 데이터)을 지우면 함께 지워지니 가끔 백업을 내보내 두세요.';
    } else {
      st.className = 'note warn';
      st.textContent = '이 화면에서는 브라우저 저장소를 쓸 수 없어, 창을 닫으면 학생 기록이 사라집니다. 작업 후 꼭 「백업 내보내기」로 저장하고, 다음에 「백업 불러오기」로 여세요.';
    }
    $('lgDate').value = todayStr();
    renderList(); refreshSelects(); renderDetail();
  }

  function refreshSelects() {
    for (const sel of [$('target'), $('listTarget'), $('recStu')]) {
      const keep = sel.value;
      const opts = sel.id === 'target' ? [['', '시험지']] : [];
      for (const s of sorted()) opts.push([s.id, (sel.id === 'target' ? '학생 오답: ' : '') + s.name + (s.info ? ' (' + s.info + ')' : '')]);
      sel.replaceChildren(...opts.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
      sel.value = opts.some(o => o[0] === keep) ? keep : (opts[0] ? opts[0][0] : '');
    }
    updateTargetUi(); updateToStu(); updateRec();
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
      const wr = probsOf(s.id).filter(isWrong).length;
      const hw = logsOf(s.id).filter(l => l.kind === '숙제' && !l.done).length;
      const ungraded = printsOf(s.id).filter(p => !p.graded).length;
      b.append(el('strong', '', s.name), el('small', '', [s.info, '틀린 문제 ' + wr, '안 한 숙제 ' + hw, ungraded ? '채점 전 ' + ungraded : ''].filter(Boolean).join(' · ')));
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
    cur = id; picked.clear(); closePanel();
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
    renderSummary(); renderProgress(); renderTypes(); renderPrints(); renderLogs(); renderBox();
  }
  function renderAll() { renderList(); if (cur) { renderSummary(); renderProgress(); renderTypes(); renderPrints(); renderBox(); } }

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
    const logs = logsOf(s.id).map(l => l.id), wr = probsOf(s.id).map(w => w.id), pr = printsOf(s.id).map(p => p.id);
    try { await Store.delStudent(s.id, logs, wr, pr); }
    catch (e) { toast('삭제하지 못했습니다.', true); return; }
    C.students.delete(s.id); logs.forEach(id => C.logs.delete(id)); wr.forEach(id => C.wrongs.delete(id)); pr.forEach(id => C.prints.delete(id));
    cur = null; closePanel(); renderList(); refreshSelects(); renderDetail();
    toast(s.name + ' 학생과 모든 기록을 삭제했습니다.');
  }

  /* ---------- 학습 현황·진도 ---------- */
  function renderSummary() {
    const probs = probsOf(cur);
    let ok = 0, n = 0;
    for (const p of probs) { const t = tally(p); ok += t.ok; n += t.n; }
    const prints = printsOf(cur);
    const cells = [
      [n ? pct(ok, n) + '%' : '—', '정답률 (채점 ' + n + '문제)'],
      [String(prints.length), '프린트 (채점 전 ' + prints.filter(p => !p.graded).length + ')'],
      [String(probs.filter(isWrong).length), '지금 틀린 문제'],
      [String(probs.filter(p => p.weak && !p.solved).length), '약점 문제'],
      [String(logsOf(cur).filter(l => l.kind === '숙제' && !l.done).length), '안 한 숙제'],
    ];
    $('stSum').replaceChildren(...cells.map(([b, s]) => { const d = el('div'); d.append(el('b', '', b), el('small', '', s)); return d; }));
  }

  function renderProgress() {
    const out = [];
    // 직접 적은 진도 (가장 최근)
    const pl = logsOf(cur).filter(l => l.kind === '진도').sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0))[0];
    if (pl) { const li = el('li', '', '직접 기록: ' + pl.text); li.appendChild(el('small', '', pl.date)); out.push(li); }
    // 처음 푼 프린트(오답 아님)에서 책마다 가장 뒤쪽 문제
    const books = new Map();
    for (const pr of printsOf(cur).filter(p => !p.round)) {
      for (const pid of pr.pids || []) {
        const p = C.wrongs.get(pid); if (!p || !p.src) continue;
        const b = books.get(p.src) || {last: null, date: '', n: 0};
        b.n++;
        if (!b.last || p.page > b.last.page || (p.page === b.last.page && (p.num || 0) > (b.last.num || 0))) b.last = p;
        if ((pr.date || '') > b.date) b.date = pr.date || '';
        books.set(p.src, b);
      }
    }
    for (const [src, b] of [...books.entries()].sort((x, y) => y[1].date.localeCompare(x[1].date))) {
      const p = b.last;
      const li = el('li', '', src.replace(/\.pdf$/i, '') + ' · ' + p.page + '쪽' + (p.num ? ' ' + p.num + '번' : '') + '까지' + (p.type ? ' · ' + Types.label(p.type) : ''));
      li.appendChild(el('small', '', '마지막 프린트 ' + (b.date || '—') + ' · 이 책에서 푼 문제 ' + b.n + '개'));
      out.push(li);
    }
    $('prgList').replaceChildren(...out);
    $('prgNone').hidden = out.length > 0;
  }

  /* ---------- 약한 유형 ---------- */
  function typeGroups(sid) {
    const g = new Map();
    for (const p of probsOf(sid)) {
      const key = p.type && p.type.key ? p.type.key : '__none';
      const o = g.get(key) || {key, type: p.type && p.type.key ? p.type : null, ok: 0, n: 0, weak: 0, wrong: 0, probs: []};
      const t = tally(p);
      o.ok += t.ok; o.n += t.n; o.probs.push(p);
      if (p.weak && !p.solved) o.weak++;
      if (isWrong(p)) o.wrong++;
      g.set(key, o);
    }
    return [...g.values()].filter(o => o.n > 0 || o.weak > 0)
      .sort((a, b) => (a.key === '__none') - (b.key === '__none') || (a.n ? a.ok / a.n : 1) - (b.n ? b.ok / b.n : 1) || b.weak - a.weak || b.n - a.n);
  }
  function renderTypes() {
    const groups = typeGroups(cur);
    $('tyNone').hidden = groups.length > 0;
    $('tyList').replaceChildren(...groups.map(o => {
      const acc = o.n ? o.ok / o.n : 1;
      const row = el('div', 'ty' + (o.n && acc < 0.5 ? ' bad' : o.n && acc < 0.75 ? ' weak' : ''));
      const nm = el('div', 'nm');
      const title = o.type ? Types.label(o.type) : '유형 모름';
      nm.append(document.createTextNode(title));
      nm.appendChild(el('small', '', [o.type && o.type.book ? o.type.book.replace(/\.pdf$/i, '') : '', '문제 ' + o.probs.length + '개', o.wrong ? '틀린 문제 ' + o.wrong : '', o.weak ? '약점 ' + o.weak : ''].filter(Boolean).join(' · ')));
      const barBox = el('div');
      const bar = el('div', 'bar'); const fill = el('i'); fill.style.width = Math.round(acc * 100) + '%'; bar.appendChild(fill);
      barBox.append(bar, el('div', 'pc', o.n ? '정답률 ' + Math.round(acc * 100) + '% (' + o.ok + '/' + o.n + ')' : '채점 전'));
      const acts = el('div', 'acts');
      const targets = o.probs.filter(p => isWrong(p) || (p.weak && !p.solved));
      const pb = button('프린트', '', () => printFromProbs(targets.map(p => p.id), 1, (get(cur) || {}).name + ' ' + (Types.nameOf(o.type) || title) + ' 오답', null, pb), '이 유형의 틀린·약점 문제로 오답 프린트');
      pb.disabled = !targets.length;
      acts.appendChild(pb);
      if (o.type) acts.appendChild(button('✎', '', () => editTypeName(nm, o.type), '유형 이름 고치기'));
      row.append(nm, barBox, acts);
      return row;
    }));
  }
  function editTypeName(nm, type) {
    const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 40;
    inp.value = Types.nameOf(type); inp.setAttribute('aria-label', '유형 이름');
    const small = nm.querySelector('small');
    nm.replaceChildren(inp); if (small) nm.appendChild(small);
    inp.focus(); inp.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      if (ok) { Types.setFix(type.key, inp.value.trim()); toast('유형 이름을 고쳤습니다. 이 책의 같은 유형에 모두 적용됩니다.'); }
      renderAll();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
  }

  /* ---------- 프린트 기록 ---------- */
  // 시험지 문제 하나를 학생 문제로 (같은 문제는 하나로 합침)
  async function ensureProb(sid, it, origin) {
    let ex = null;
    if (it.pid && C.wrongs.get(it.pid) && C.wrongs.get(it.pid).sid === sid) ex = C.wrongs.get(it.pid);
    if (!ex && it.num != null) ex = probsOf(sid).find(w => w.src === it.src && w.page === it.page && w.num === it.num) || null;
    if (ex) {
      if (!ex.type && it.type) { const o = {...ex, type: it.type}; if (await save('wrongs', o)) ex = o; }
      return ex;
    }
    const w = {id: newId(), sid, src: it.src, page: it.page, num: it.num, label: it.label || '', w: it.w, h: it.h,
      numBox: it.numBox || null, blob: it.blob, type: it.type || null, origin, attempts: [], weak: false,
      created: todayStr(), last: todayStr(), count: 0, solved: false};
    return (await save('wrongs', w)) ? w : null;
  }

  async function recordPrint(sid, items, title, round, parent) {
    const pids = [];
    for (const it of items) { const p = await ensureProb(sid, it, 'print'); if (p) pids.push(p.id); }
    if (!pids.length) return null;
    const pr = {id: newId(), sid, title: String(title || '프린트').slice(0, 60), date: todayStr(), round: round || 0, parent: parent || null,
      pids, graded: false, wrong: [], weakSet: [], created: Date.now()};
    if (!await save('prints', pr)) return null;
    await touch(sid);
    return pr;
  }

  // 「프린트 만들기」의 지금 시험지를 학생 기록에 저장
  async function recordSheet(sid) {
    const s = get(sid);
    if (!s || !S.items.length) return;
    const sig = S.items.map(it => it.id).join(',');
    if (S.origin && S.origin.sid === sid && S.origin.sig === sig && C.prints.has(S.origin.pid)) {
      toast('이 프린트는 이미 ' + s.name + ' 학생 기록에 있습니다.'); return;
    }
    busy(true, '유형을 확인하고 저장하는 중…');
    try {
      await typeQueue;   // 유형 읽기가 끝날 때까지
      const pr = await recordPrint(sid, S.items, $('title').value.trim() || '프린트', 0, null);
      busy(false);
      if (!pr) return;
      if (pr.pids.length === S.items.length) S.items.forEach((it, i) => { it.pid = pr.pids[i]; });
      S.origin = {sid, pid: pr.id, sig};
      updateRec();
      if (cur === sid) renderAll(); else renderList();
      toast(s.name + ' 학생 기록에 프린트(' + pr.pids.length + '문제)를 저장했습니다. 수업 후 「학생 관리」에서 채점하세요.');
    } catch (e) { busy(false); toast('저장하지 못했습니다.', true); }
  }
  function updateRec() {
    const show = Students.count() > 0 && S.items.length > 0;
    $('recCard').hidden = !show;
    if (!show) return;
    const sid = $('recStu').value;
    const sig = S.items.map(it => it.id).join(',');
    const same = S.origin && S.origin.sig === sig && C.prints.has(S.origin.pid);
    const o = same ? C.prints.get(S.origin.pid) : null;
    $('recInfo').textContent = o ? '지금 시험지는 ' + ((get(o.sid) || {}).name || '') + ' 학생의 「' + roundName(o.round) + ': ' + o.title + '」 기록입니다.' : '';
    $('recSave').disabled = !sid || (same && S.origin.sid === sid);
  }

  // 학생 문제들로 시험지를 채움 (프린트 만들기 탭으로 이동)
  async function loadToMaker(pr, force) {
    const s = get(pr.sid);
    const probs = (pr.pids || []).map(id => C.wrongs.get(id)).filter(p => p && p.blob);
    if (!probs.length) { toast('이 프린트의 문제 그림을 찾을 수 없습니다.', true); return false; }
    if (probs.length > MAX_ITEMS) { toast('한 번에 최대 ' + MAX_ITEMS + '문제까지 출력할 수 있습니다.', true); return false; }
    busy(true, '프린트를 준비하는 중…');
    try {
      const items = probs.map(w => ({id: ++S.seq, src: w.src, page: w.page, num: w.num, label: w.label || '', w: w.w, h: w.h,
        blob: w.blob, url: URL.createObjectURL(w.blob), numBox: w.numBox ? {...w.numBox} : null, type: w.type || null, typeDone: true, pid: w.id}));
      const title = (pr.round ? (s ? s.name + ' ' : '') + roundName(pr.round) + ' 프린트' : pr.title);
      await replaceItems(items, title, safeFileName((s ? s.name + '_' : '') + (pr.round ? roundName(pr.round) : pr.title) + '_' + pr.date).replace(/\.pdf$/, ''));
      S.origin = {sid: pr.sid, pid: pr.id, sig: S.items.map(it => it.id).join(',')};
      if ($('recStu').querySelector('option[value="' + pr.sid + '"]')) $('recStu').value = pr.sid;
      updateRec();
      busy(false);
      showTab('maker');
      return true;
    } catch (e) { busy(false); toast('문제 그림을 불러오지 못했습니다. 일부 그림이 손상되었을 수 있습니다.', true); return false; }
  }

  // 고른 문제로 새 오답 프린트 (round 차수)
  // btn: 누른 버튼. 시험지에 학생 기록이 아닌 문제가 담겨 있으면 한 번 더 눌러야 비우고 만듦
  async function printFromProbs(pids, round, title, parent, btn) {
    if (!cur || !pids.length) return false;
    const sig = S.items.map(it => it.id).join(',');
    const fromStudent = S.origin && S.origin.sig === sig;
    if (btn && S.items.length && !fromStudent) {
      armed(btn, '지금 시험지의 ' + S.items.length + '문제를 비우고 만들까요? 한 번 더', () => printFromProbs(pids, round, title, parent, null));
      return false;
    }
    const s = get(cur);
    const items = pids.map(id => C.wrongs.get(id)).filter(Boolean);
    const pr = await recordPrint(cur, items.map(p => ({...p, pid: p.id})), title || (s.name + ' ' + roundName(round)), round, parent || null);
    if (!pr) return false;
    if (panel) closePanel();
    renderAll();
    if (await loadToMaker(pr)) { toast(s.name + ' ' + roundName(round) + ' 프린트(' + pr.pids.length + '문제)를 만들어 학생 기록에도 남겼습니다. 확인 후 「PDF로 저장」을 누르세요.'); return true; }
    return false;
  }

  function renderPrints() {
    const list = printsOf(cur).sort((a, b) => (b.created || 0) - (a.created || 0));
    $('prCount').textContent = list.length ? '(' + list.length + '개)' : '';
    $('prNone').hidden = list.length > 0;
    $('prList').replaceChildren(...list.map(pr => {
      const li = el('li');
      const t = el('div', 't');
      const rd = el('span', 'rd r' + Math.min(3, pr.round || 0), roundName(pr.round));
      t.append(rd, document.createTextNode(pr.title));
      const sc = pr.graded ? (pr.score ? pr.score.ok + '/' + pr.score.n + ' (' + pct(pr.score.ok, pr.score.n) + '%)' : '') : '채점 전';
      const par = pr.parent && C.prints.get(pr.parent);
      t.appendChild(el('small', '', [pr.date, (pr.pids || []).length + '문제', sc, par ? '← ' + roundName(par.round) + ' ' + par.date : ''].filter(Boolean).join(' · ')));
      const acts = el('div', 'acts');
      acts.appendChild(button(pr.graded ? '다시 채점' : '채점', pr.graded ? '' : 'primary', () => openPanel('grade', pr.id)));
      acts.appendChild(button('출력', '', () => loadToMaker(pr).then(ok => ok && toast('프린트를 시험지에 불러왔습니다. 「PDF로 저장」을 누르세요.')), '이 프린트를 다시 출력'));
      if (pr.graded && (pr.wrong || []).length) acts.appendChild(button('틀린 문제로 ' + roundName((pr.round || 0) + 1), '', () => openPanel('pick', pr.id)));
      const del = button('삭제', 'danger', () => armed(del, '정말 삭제', () => deletePrint(pr.id)), '프린트 기록 삭제');
      acts.appendChild(del);
      li.append(t, acts);
      return li;
    }));
  }
  async function deletePrint(id) {
    const pr = C.prints.get(id); if (!pr) return;
    // 이 프린트의 채점 기록도 뺌 (문제 자체는 보관함에 남김)
    for (const pid of pr.pids || []) {
      const p = C.wrongs.get(pid); if (!p) continue;
      const at = attemptsOf(p).filter(a => a.pid !== id);
      if (at.length !== attemptsOf(p).length) await save('wrongs', {...p, attempts: at});
    }
    try { await Store.del('prints', id); C.prints.delete(id); } catch (e) { toast('삭제하지 못했습니다.', true); return; }
    if (panel && panel.pid === id) closePanel();
    renderAll();
    toast('프린트 기록을 삭제했습니다.');
  }

  /* ---------- 채점 / 다음 차수 고르기 패널 ---------- */
  let panel = null;   // {mode, pid, wrong:Set, weak:Set, pick:Set}
  function closePanel() { panel = null; $('pp').hidden = true; freeUrls('pp'); }
  function openPanel(mode, pid) {
    const pr = C.prints.get(pid); if (!pr) return;
    const wrong = new Set(pr.wrong || []);
    const weak = new Set(pr.graded ? (pr.weakSet || []) : []);
    panel = {mode, pid, wrong, weak, pick: new Set(mode === 'pick' ? wrong : [])};
    renderPanel();
    $('pp').hidden = false;
    $('pp').scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }
  function renderPanel() {
    if (!panel) return;
    const pr = C.prints.get(panel.pid); if (!pr) { closePanel(); return; }
    const grade = panel.mode === 'grade';
    const weakable = (pr.round || 0) >= 2;
    $('ppTitle').textContent = (grade ? '채점: ' : roundName((pr.round || 0) + 1) + ' 만들기: ') + roundName(pr.round) + ' · ' + pr.title;
    $('ppHint').textContent = grade
      ? '틀린 문제를 누르세요 (다시 누르면 취소).' + (weakable ? ' ' + roundName(pr.round) + '에서도 틀린 문제는 약점으로 표시됩니다 (체크를 빼면 약점 제외).' : '')
      : '다음 프린트에 넣을 문제를 고르세요. 틀린 문제가 미리 골라져 있습니다.';
    $('ppAll').hidden = !grade;
    freeUrls('pp');
    const probs = (pr.pids || []).map(id => C.wrongs.get(id));
    $('ppGrid').replaceChildren(...probs.map((p, i) => {
      if (!p) { const d = el('div', 'it', (i + 1) + '번: 지운 문제'); return d; }
      const on = grade ? panel.wrong.has(p.id) : panel.pick.has(p.id);
      const it = el('div', 'it' + (on ? (grade ? ' x' : ' pk') : ''));
      it.tabIndex = 0; it.setAttribute('role', 'button'); it.setAttribute('aria-pressed', String(on));
      it.append(el('span', 'no', (i + 1) + '번'), thumb('pp', p.blob, (i + 1) + '번 문제'), el('small', '', probLabel(p) + (p.type ? ' · ' + Types.label(p.type) : '')));
      if (grade && on && weakable) {
        const lab = el('label', 'wk'); const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = panel.weak.has(p.id);
        ck.addEventListener('click', e => e.stopPropagation());
        ck.addEventListener('change', () => { if (ck.checked) panel.weak.add(p.id); else panel.weak.delete(p.id); });
        lab.addEventListener('click', e => e.stopPropagation());
        lab.append(ck, document.createTextNode('약점으로'));
        it.appendChild(lab);
      }
      const toggle = () => {
        const set = grade ? panel.wrong : panel.pick;
        if (set.has(p.id)) { set.delete(p.id); panel.weak.delete(p.id); }
        else { set.add(p.id); if (grade && weakable) panel.weak.add(p.id); }
        renderPanel();
      };
      it.addEventListener('click', toggle);
      it.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      return it;
    }));
    const n = probs.filter(Boolean).length;
    if (grade) {
      $('ppScore').textContent = '맞음 ' + (n - panel.wrong.size) + ' / ' + n + ' (' + pct(n - panel.wrong.size, n) + '%)';
      $('ppGo').textContent = '채점 저장';
      $('ppGo').disabled = !n;
    } else {
      $('ppScore').textContent = panel.pick.size + '문제 선택';
      $('ppGo').textContent = panel.pick.size ? panel.pick.size + '문제로 ' + roundName((pr.round || 0) + 1) + ' 프린트 만들기' : '문제를 고르세요';
      $('ppGo').disabled = !panel.pick.size;
    }
  }
  async function panelGo() {
    if (!panel) return;
    const pr = C.prints.get(panel.pid); if (!pr) return;
    if (panel.mode === 'pick') {
      const order = (pr.pids || []).filter(id => panel.pick.has(id));
      const s = get(pr.sid);
      await printFromProbs(order, (pr.round || 0) + 1, (s ? s.name + ' ' : '') + roundName((pr.round || 0) + 1), pr.id, $('ppGo'));
      return;
    }
    // 채점 저장
    const d = todayStr();
    let ok = 0, n = 0, newWeak = 0;
    for (const pid of pr.pids || []) {
      const p = C.wrongs.get(pid); if (!p) continue;
      const right = !panel.wrong.has(pid);
      n++; if (right) ok++;
      const at = attemptsOf(p).filter(a => a.pid !== pr.id);
      at.push({pid: pr.id, r: pr.round || 0, d, ok: right});
      const o = {...p, attempts: at.slice(-200), last: d};
      if (!right) { o.solved = false; o.count = (p.count || 0) + 1; }
      if (!right && panel.weak.has(pid) && !p.weak) { o.weak = true; newWeak++; }
      await save('wrongs', o);
    }
    const upd = {...pr, graded: true, wrong: [...panel.wrong].filter(id => (pr.pids || []).includes(id)), weakSet: [...panel.weak], score: {ok, n}, gradedAt: d};
    await save('prints', upd);
    await touch(pr.sid);
    closePanel();
    renderAll();
    toast('채점을 저장했습니다: ' + ok + '/' + n + ' (' + pct(ok, n) + '%)' + (newWeak ? ' · 약점 ' + newWeak + '문제 추가' : '') + (n - ok ? ' · 「틀린 문제로 ' + roundName((pr.round || 0) + 1) + '」로 다음 프린트를 만들 수 있습니다.' : ''));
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
    renderLogs(); renderList(); renderSummary(); renderProgress();
    return true;
  }

  function renderLogs() {
    const f = $('lgFilter').value;
    let list = logsOf(cur).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0));
    const total = list.length, todo = list.filter(l => l.kind === '숙제' && !l.done).length;
    if (f === 'hw') list = list.filter(l => l.kind === '숙제');
    if (f === 'todo') list = list.filter(l => l.kind === '숙제' && !l.done);
    if (f === 'prg') list = list.filter(l => l.kind === '진도');
    $('lgCount').textContent = '기록 ' + total + '개 · 안 한 숙제 ' + todo + '개';
    $('lgList').replaceChildren(...list.map(l => {
      const li = el('li', l.done ? 'done' : '');
      const first = el('span');
      if (l.kind === '숙제') {
        const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = !!l.done; ck.style.width = ck.style.height = '20px';
        ck.setAttribute('aria-label', '숙제 완료');
        ck.addEventListener('change', async () => { if (await save('logs', {...l, done: ck.checked})) { renderLogs(); renderList(); renderSummary(); } });
        first.appendChild(ck);
      }
      const head = el('span');
      head.append(el('span', 'kind k' + l.kind, l.kind), document.createTextNode(' '), el('span', 'date', l.date));
      const txt = el('span', 'txt', l.text);
      const del = el('button', 'btn sm', '삭제'); del.type = 'button';
      del.addEventListener('click', () => armed(del, '정말 삭제', async () => {
        try { await Store.del('logs', l.id); C.logs.delete(l.id); renderLogs(); renderList(); renderSummary(); renderProgress(); } catch (e) { toast('삭제하지 못했습니다.', true); }
      }));
      li.append(first, head, txt, del);
      return li;
    }));
  }

  /* ---------- 문제 보관함 ---------- */
  // 「프린트 만들기」에서 바로 오답으로 저장 (틀림 1번으로 기록)
  async function addWrongs(sid, items) {
    if (!get(sid)) { toast('학생을 찾을 수 없습니다.', true); return {added: 0, again: 0}; }
    let added = 0, again = 0;
    const d = todayStr();
    for (const it of items) {
      const before = it.num != null ? probsOf(sid).find(w => w.src === it.src && w.page === it.page && w.num === it.num) : null;
      const p = before || await ensureProb(sid, it, 'wrong');
      if (!p) continue;
      const o = {...p, attempts: attemptsOf(p).concat([{pid: null, r: 0, d, ok: false}]).slice(-200), last: d, solved: false, count: (p.count || 0) + 1};
      if (await save('wrongs', o)) { if (before) again++; else added++; }
    }
    await touch(sid);
    if (cur === sid) renderAll(); else renderList();
    return {added, again};
  }

  function visibleProbs() {
    const v = $('wrView').value;
    let list = probsOf(cur);
    if (v === 'wrong') list = list.filter(isWrong);
    else if (v === 'weak') list = list.filter(p => p.weak && !p.solved);
    else if (v === 'solved') list = list.filter(p => p.solved);
    return list.sort((a, b) => (b.last || '').localeCompare(a.last || '') || (a.src || '').localeCompare(b.src || '') || a.page - b.page || (a.num || 0) - (b.num || 0));
  }
  function renderBox() {
    freeUrls('box');
    const all = probsOf(cur), list = visibleProbs();
    for (const id of [...picked]) if (!list.some(w => w.id === id)) picked.delete(id);
    $('wrCount').textContent = '(틀린 문제 ' + all.filter(isWrong).length + ' · 약점 ' + all.filter(p => p.weak && !p.solved).length + ' · 전체 ' + all.length + ')';
    $('wrNone').hidden = list.length > 0;
    $('wrNone').textContent = all.length ? '이 보기에는 문제가 없습니다.' : '아직 문제가 없습니다.';
    $('wrGrid').replaceChildren(...list.map(w => {
      const lab = el('label', w.solved ? 'solved' : '');
      const top = el('span', 'top');
      const ck = document.createElement('input'); ck.type = 'checkbox'; ck.checked = picked.has(w.id); ck.style.width = ck.style.height = '20px';
      ck.addEventListener('change', () => { if (ck.checked) picked.add(w.id); else picked.delete(w.id); updateBoxButtons(); });
      const t = tally(w);
      const wrongN = t.n - t.ok;
      top.append(ck, el('span', '', probLabel(w)), el('span', 'cnt', wrongN > 1 ? wrongN + '번 틀림' : ''));
      const meta = el('small', '', [w.type ? Types.label(w.type) : '', (w.src || '').replace(/\.pdf$/i, ''), w.last || w.created || '', w.solved ? '해결' : ''].filter(Boolean).join(' · '));
      meta.style.color = 'var(--mute)'; meta.style.overflowWrap = 'anywhere';
      lab.append(top, thumb('box', w.blob, probLabel(w)), meta);
      if (w.weak && !w.solved) lab.appendChild(el('small', 'wkb', '약점'));
      return lab;
    }));
    updateBoxButtons();
  }
  function updateBoxButtons() {
    const n = picked.size, list = visibleProbs();
    const wrongs = list.filter(isWrong);
    $('wrPrint').textContent = n ? '선택한 ' + n + '문제로 오답 프린트' : '틀린 문제 전체로 오답 프린트';
    $('wrPrint').disabled = !n && !wrongs.length;
    $('wrSolve').disabled = !n; $('wrDel').disabled = !n; $('wrWeak').disabled = !n;
    $('wrAll').textContent = n && n === list.length ? '선택 해제' : '전체 선택';
    $('wrAll').disabled = !list.length;
    const sel = [...picked].map(id => C.wrongs.get(id)).filter(Boolean);
    $('wrSolve').textContent = sel.length && sel.every(w => w.solved) ? '다시 풀 문제로' : '해결로 표시';
    $('wrWeak').textContent = sel.length && sel.every(w => w.weak) ? '약점 해제' : '약점으로 표시';
  }
  async function boxPrint() {
    const list = picked.size ? visibleProbs().filter(w => picked.has(w.id)) : visibleProbs().filter(isWrong);
    if (!list.length) return;
    const s = get(cur);
    if (await printFromProbs(list.map(w => w.id), 1, s.name + ' 오답', null, $('wrPrint'))) picked.clear();
  }
  async function toggleField(field) {
    const sel = [...picked].map(id => C.wrongs.get(id)).filter(Boolean);
    const allOn = sel.every(w => w[field]);
    for (const w of sel) await save('wrongs', {...w, [field]: !allOn});
    picked.clear(); renderAll();
    toast(sel.length + '문제를 ' + (field === 'solved' ? (allOn ? '다시 풀 문제로 돌렸습니다.' : '해결로 표시했습니다.') : (allOn ? '약점에서 뺐습니다.' : '약점으로 표시했습니다.')));
  }
  async function deleteProbs() {
    const ids = [...picked];
    try { for (const id of ids) { await Store.del('wrongs', id); C.wrongs.delete(id); } }
    catch (e) { toast('일부를 삭제하지 못했습니다.', true); }
    picked.clear(); renderAll();
    toast(ids.length + '문제를 보관함에서 지웠습니다. (이 문제가 들어 있던 프린트에는 「지운 문제」로 남습니다)');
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
    const name = '과외준비실_학생백업_' + todayStr() + '.json';
    const ctx = await prepareSave(name, '백업 파일', 'application/json', '.json');
    if (ctx.cancel) { toast('저장을 취소했습니다.'); return; }
    busy(true, '백업 파일을 만드는 중…');
    let file;
    try {
      const wr = [];
      for (const w of C.wrongs.values()) { const {blob, ...rest} = w; wr.push({...rest, png: blob ? await blobToB64(blob) : null}); }
      const data = {app: 'exam-maker-students', version: 2, exported: new Date().toISOString(), students: [...C.students.values()], logs: [...C.logs.values()], wrongs: wr, prints: [...C.prints.values()], typeNames: Types.fixes()};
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
  function cleanType(t) {
    if (!t || typeof t !== 'object' || typeof t.key !== 'string') return null;
    return {key: str(t.key, 300), book: str(t.book, 200), no: Number.isInteger(t.no) && t.no >= 0 && t.no < 1000 ? t.no : null, name: str(t.name, 40)};
  }
  async function importBackup(file) {
    if (!file) return;
    if (file.size > 800 * 1024 * 1024) { toast('파일이 너무 큽니다.', true); return; }
    busy(true, '백업을 불러오는 중…');
    try {
      let data;
      try { data = JSON.parse(await file.text()); } catch (e) { throw {msg: '백업 파일을 읽을 수 없습니다. 손상되었거나 다른 파일입니다.'}; }
      if (!data || data.app !== 'exam-maker-students' || !Array.isArray(data.students)) throw {msg: '이 프로그램의 학생 백업 파일이 아닙니다.'};
      let ns = 0, nl = 0, nw = 0, np = 0;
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
      const wids = new Set(C.wrongs.keys());
      for (const w of Array.isArray(data.wrongs) ? data.wrongs : []) {
        if (!w || !okId(w.id) || !sids.has(w.sid) || typeof w.png !== 'string' || w.png.length > 40e6 || !/^[A-Za-z0-9+/=]+$/.test(w.png.slice(0, 200))) continue;
        let blob; try { blob = b64ToBlob(w.png, 'image/png'); } catch (e) { continue; }
        const attempts = (Array.isArray(w.attempts) ? w.attempts : []).slice(-200).filter(a => a && typeof a === 'object')
          .map(a => ({pid: okId(a.pid) ? a.pid : null, r: Math.round(num(a.r, 0, 50, 0)), d: dstr(a.d), ok: !!a.ok}));
        const o = {id: w.id, sid: w.sid, src: str(w.src, 200), page: Math.round(num(w.page, 0, 100000, 0)),
          num: Number.isInteger(w.num) && w.num > 0 && w.num < 10000 ? w.num : null, label: str(w.label, 10),
          w: num(w.w, 1, 5000, 100), h: num(w.h, 1, 5000, 100), numBox: cleanNumBox(w.numBox), blob,
          type: cleanType(w.type), origin: w.origin === 'print' ? 'print' : 'wrong', attempts, weak: !!w.weak,
          created: dstr(w.created), last: dstr(w.last), count: Math.round(num(w.count, 0, 999, 1)), solved: !!w.solved};
        if (await save('wrongs', o)) { nw++; wids.add(o.id); }
      }
      for (const p of Array.isArray(data.prints) ? data.prints : []) {
        if (!p || !okId(p.id) || !sids.has(p.sid)) continue;
        const ids = a => (Array.isArray(a) ? a : []).filter(id => okId(id) && wids.has(id)).slice(0, 1000);
        const pids = ids(p.pids); if (!pids.length) continue;
        const o = {id: p.id, sid: p.sid, title: str(p.title, 60) || '프린트', date: dstr(p.date), round: Math.round(num(p.round, 0, 50, 0)),
          parent: okId(p.parent) ? p.parent : null, pids, graded: !!p.graded, wrong: ids(p.wrong), weakSet: ids(p.weakSet),
          score: p.score && typeof p.score === 'object' ? {ok: Math.round(num(p.score.ok, 0, 1000, 0)), n: Math.round(num(p.score.n, 0, 1000, 0))} : null,
          created: num(p.created, 0, 1e14, Date.now())};
        if (await save('prints', o)) np++;
      }
      if (data.typeNames && typeof data.typeNames === 'object') {
        for (const [k, v] of Object.entries(data.typeNames).slice(0, 5000)) if (typeof k === 'string' && k.length < 300 && typeof v === 'string') Types.setFix(k, v.slice(0, 40));
      }
      busy(false);
      renderList(); refreshSelects(); renderDetail();
      toast('백업을 불러왔습니다: 학생 ' + ns + '명, 기록 ' + nl + '개, 문제 ' + nw + '개, 프린트 ' + np + '개.');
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
  $('sdDel').addEventListener('click', () => armed($('sdDel'), '프린트·기록·문제까지 모두 삭제? 한 번 더 누르기', deleteStudent));
  const doLog = async () => { if (await addLog($('lgKind').value, $('lgText').value, $('lgDate').value)) { $('lgText').value = ''; $('lgText').focus(); } };
  $('lgAdd').addEventListener('click', doLog);
  $('lgText').addEventListener('keydown', e => { if (e.key === 'Enter') doLog(); });
  $('lgFilter').addEventListener('change', renderLogs);
  $('wrView').addEventListener('change', () => { picked.clear(); renderBox(); });
  $('wrAll').addEventListener('click', () => {
    const list = visibleProbs();
    if (picked.size === list.length) picked.clear(); else list.forEach(w => picked.add(w.id));
    renderBox();
  });
  $('wrPrint').addEventListener('click', boxPrint);
  $('wrSolve').addEventListener('click', () => toggleField('solved'));
  $('wrWeak').addEventListener('click', () => toggleField('weak'));
  $('wrDel').addEventListener('click', () => armed($('wrDel'), '선택한 ' + picked.size + '문제 삭제? 한 번 더', deleteProbs));
  $('ppClose').addEventListener('click', closePanel);
  $('ppGo').addEventListener('click', panelGo);
  $('ppAll').addEventListener('click', () => { if (panel) { panel.wrong.clear(); panel.weak.clear(); renderPanel(); } });
  $('recSave').addEventListener('click', () => recordSheet($('recStu').value));
  $('recStu').addEventListener('change', updateRec);
  $('bkOut').addEventListener('click', exportBackup);
  $('bkIn').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; importBackup(f); });

  return {init, get, count, addWrongs, refreshSelects, updateRec, recordSheet};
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
