// การสื่อสารกับ backend + การซิงก์ + คิวออฟไลน์
import { state, setData, emit } from './store.js';
import { toast } from './util.js';

const CFG = window.APP_CONFIG || {};
const SESSION_KEY = 'fet_session';
const POLL_MS = 20000;

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const KEY_KEY = 'fet_key', MEMBER_KEY = 'fet_member';
export const isLinkMode = () => CFG.AUTH_MODE === 'link';
export function getKey() { return localStorage.getItem(KEY_KEY) || ''; }
export function setKey(k) { k ? localStorage.setItem(KEY_KEY, k) : localStorage.removeItem(KEY_KEY); }
export function getMember() { return localStorage.getItem(MEMBER_KEY) || ''; }
export function setMember(m) { m ? localStorage.setItem(MEMBER_KEY, m) : localStorage.removeItem(MEMBER_KEY); }
/** โทเคนที่ส่งไป backend: โหมดลิงก์ = "link:<รหัส>", โหมด Google = session */
export function getSession() {
  if (isLinkMode()) return getKey() ? 'link:' + getKey() : '';
  return localStorage.getItem(SESSION_KEY) || '';
}
export function setSession(s) { s ? localStorage.setItem(SESSION_KEY, s) : localStorage.removeItem(SESSION_KEY); }

async function rawCall(action, payload, session) {
  let res;
  try {
    // text/plain = ไม่มี CORS preflight (Apps Script ไม่รองรับ OPTIONS)
    res = await fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload, session, as_member: isLinkMode() ? getMember() : undefined }),
      redirect: 'follow'
    });
  } catch (e) {
    throw new ApiError('NETWORK', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (ออฟไลน์?)');
  }
  let json;
  try { json = await res.json(); } catch (e) { throw new ApiError('NETWORK', 'เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง'); }
  if (!json.ok) throw new ApiError(json.error?.code || 'ERROR', json.error?.message || 'เกิดข้อผิดพลาด');
  return json;
}

export function setSync(patch) {
  Object.assign(state.sync, patch);
  emit('sync');
}

/** เรียก API; จัดการ session หมดอายุ / CONFLICT / data อัปเดต */
export async function call(action, payload = {}) {
  setSync({ status: 'syncing' });
  try {
    const res = await rawCall(action, payload, getSession());
    if (res.data && typeof res.data === 'object' && Array.isArray(res.data.transactions)) setData(res.data);
    setSync({ status: 'ok', lastSync: Date.now(), error: '' });
    return res;
  } catch (e) {
    if (e.code === 'NETWORK') setSync({ status: 'offline' });
    else setSync({ status: 'ok' });
    if (e.code === 'UNAUTHORIZED') { if (isLinkMode()) setKey(''); else setSession(''); emit('logout', e.message); }
    if (e.code === 'CHOOSE_MEMBER') { setMember(''); emit('choose-member'); }
    if (e.code === 'CONFLICT') { refresh(true).catch(() => {}); }
    throw e;
  }
}

export async function login(idToken) {
  const res = await rawCall('login', { idToken });
  setSession(res.session);
  setData(res.data);
  setSync({ status: 'ok', lastSync: Date.now() });
  return res;
}

export async function logout() {
  if (!isLinkMode()) { try { await rawCall('logout', {}, getSession()); } catch (e) { /* ignore */ } }
  setSession(''); setKey(''); setMember('');
  localStorage.removeItem('fet_data');
  emit('logout');
}

export async function refresh(force = false) {
  if (!getSession()) return;
  if (!force && state.data) {
    const ping = await rawCall('ping', {}, getSession()).catch(e => { if (e.code === 'NETWORK') setSync({ status: 'offline' }); throw e; });
    if (ping.data_version === state.data.data_version) { setSync({ status: 'ok', lastSync: Date.now() }); return; }
  }
  await call('bootstrap');
}

// ---------------- คิวออฟไลน์ (IndexedDB) ----------------
const DB_NAME = 'fet', STORE = 'outbox';
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}
export const outboxAll = () => tx('readonly', s => s.getAll());
const outboxPut = item => tx('readwrite', s => s.put(item));
const outboxDel = id => tx('readwrite', s => s.delete(id));

export async function loadOutbox() {
  try {
    state.outbox = (await outboxAll()).sort((a, b) => a.createdAt - b.createdAt);
  } catch (e) { state.outbox = []; }
  setSync({ pending: state.outbox.length });
  emit('data');
}

async function uploadDataUrl(dataUrl) {
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);/)[1];
  const res = await call('uploadImage', { client_id: hashId(b64), mime, data: b64 });
  return res.image_id;
}
function hashId(s) {
  // id คงที่ต่อรูปเดียวกัน → อัปโหลดซ้ำไม่สร้างไฟล์ซ้ำ
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i += 7) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 ^ s.charCodeAt(i), 2654435761); }
  return 'img' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

/** อัปโหลดรูปใหม่ (dataURL) แล้วคืน image_ids ทั้งหมด */
export async function uploadImages(images) {
  const ids = [];
  for (const im of images) ids.push(im.id ? im.id : await uploadDataUrl(im.dataUrl));
  return ids;
}

/**
 * บันทึกรายการใหม่: ถ้าออฟไลน์ → เข้าคิว แล้วส่งให้อัตโนมัติเมื่อออนไลน์
 * images: [{id}|{dataUrl}]
 */
export async function saveTransactionQueued(payload, images) {
  try {
    payload.transaction.image_ids = await uploadImages(images);
    return await call('saveTransaction', payload);
  } catch (e) {
    if (e.code !== 'NETWORK' || payload.expected_version != null) throw e;
    await outboxPut({ id: payload.transaction.transaction_id, action: 'saveTransaction', payload, images, createdAt: Date.now() });
    await loadOutbox();
    return { queued: true };
  }
}

let flushing = false;
export async function flushOutbox() {
  if (flushing || !getSession() || !navigator.onLine) return;
  flushing = true;
  try {
    const items = (await outboxAll()).sort((a, b) => a.createdAt - b.createdAt);
    for (const item of items) {
      try {
        item.payload.transaction.image_ids = await uploadImages(item.images || []);
        await call(item.action, item.payload);
        await outboxDel(item.id);
      } catch (e) {
        if (e.code === 'NETWORK' || e.code === 'BUSY' || e.code === 'UNAUTHORIZED') break;
        // ข้อมูลไม่ผ่านการตรวจสอบ → เอาออกจากคิวแต่แจ้งผู้ใช้
        await outboxDel(item.id);
        toast(`รายการที่บันทึกตอนออฟไลน์ส่งไม่สำเร็จ: ${e.message}`, 'error', 6000);
      }
    }
  } finally {
    flushing = false;
    await loadOutbox();
  }
}

export async function discardOutboxItem(id) { await outboxDel(id); await loadOutbox(); }

// ---------------- ซิงก์อัตโนมัติ ----------------
let timer = null;
export function startSync() {
  stopSync();
  const tick = async () => {
    if (document.visibilityState !== 'visible') return;
    if (!navigator.onLine) { setSync({ status: 'offline' }); return; }
    try { await flushOutbox(); await refresh(false); } catch (e) { /* แสดงในสถานะแล้ว */ }
  };
  timer = setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
  window.addEventListener('offline', () => setSync({ status: 'offline' }));
  startSync._tick = tick;
}
export function stopSync() {
  if (timer) clearInterval(timer);
  if (startSync._tick) {
    document.removeEventListener('visibilitychange', startSync._tick);
    window.removeEventListener('online', startSync._tick);
  }
}
export const syncNow = () => startSync._tick && startSync._tick();
