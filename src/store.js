/* =====================================================================
   학생 자료 저장소 — 이 기기의 이 브라우저(IndexedDB)에만 저장
   인터넷으로 보내지 않습니다. 쓸 수 없는 환경이면 메모리에만 둡니다.
   ===================================================================== */
const Store = (() => {
  // wrongs: 학생이 푼 문제(그림·채점 기록), prints: 학생에게 준 프린트
  const STORES = ['students', 'logs', 'wrongs', 'prints'];
  const mem = {students: new Map(), logs: new Map(), wrongs: new Map(), prints: new Map()};
  let db = null, mode = 'memory';

  function openDb() {
    return new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open('exam-maker-students', 2); } catch (e) { rej(e); return; }
      const t = setTimeout(() => rej(new Error('timeout')), 6000);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('students')) d.createObjectStore('students', {keyPath: 'id'});
        for (const s of ['logs', 'wrongs', 'prints']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, {keyPath: 'id'}).createIndex('sid', 'sid');
      };
      r.onsuccess = () => { clearTimeout(t); res(r.result); };
      r.onerror = () => { clearTimeout(t); rej(r.error); };
      r.onblocked = () => { clearTimeout(t); rej(new Error('blocked')); };
    });
  }
  async function init() {
    try {
      if (!('indexedDB' in window) || !window.indexedDB) throw new Error('no idb');
      db = await openDb();
      db.onversionchange = () => { try { db.close(); } catch (e) {} };
      // 실제로 쓰고 지울 수 있는지 확인 (그림 파일 포함)
      const probe = {id: '__probe', blob: new Blob(['x'], {type: 'text/plain'})};
      await run('wrongs', os => os.put(probe));
      await run('wrongs', os => os.delete('__probe'));
      mode = 'idb';
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    } catch (e) {
      db = null; mode = 'memory';
    }
    return mode;
  }
  function run(store, fn, rw = 'readwrite') {
    return new Promise((res, rej) => {
      let tx;
      try { tx = db.transaction(store, rw); } catch (e) { rej(e); return; }
      let out;
      const r = fn(tx.objectStore(store));
      if (r) r.onsuccess = () => { out = r.result; };
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('abort'));
    });
  }
  async function all(store) {
    if (!db) return [...mem[store].values()];
    return run(store, os => os.getAll(), 'readonly');
  }
  async function put(store, obj) {
    if (!db) { mem[store].set(obj.id, obj); return; }
    await run(store, os => os.put(obj));
  }
  async function del(store, id) {
    if (!db) { mem[store].delete(id); return; }
    await run(store, os => os.delete(id));
  }
  // 학생과 그 학생의 기록·오답을 한 번에 삭제
  async function delStudent(sid, logIds, wrongIds, printIds = []) {
    if (!db) {
      mem.students.delete(sid);
      logIds.forEach(id => mem.logs.delete(id));
      wrongIds.forEach(id => mem.wrongs.delete(id));
      printIds.forEach(id => mem.prints.delete(id));
      return;
    }
    await new Promise((res, rej) => {
      const tx = db.transaction(STORES, 'readwrite');
      tx.objectStore('students').delete(sid);
      logIds.forEach(id => tx.objectStore('logs').delete(id));
      wrongIds.forEach(id => tx.objectStore('wrongs').delete(id));
      printIds.forEach(id => tx.objectStore('prints').delete(id));
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort'));
    });
  }
  return {init, all, put, del, delStudent, get mode() { return mode; }};
})();

function newId() {
  try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
