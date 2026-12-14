// โครงแอป: เข้าสู่ระบบ, เส้นทาง (router), แถบบน/ล่าง
import { $, $$, esc, icon, toast } from './util.js';
import { state, on, loadCachedData, debtPairs, settings } from './store.js';
import * as api from './api.js';
import { syncLabel, savingCount } from './components.js';
import { renderHome } from './views/home.js';
import { renderHistory } from './views/history.js';
import { renderForm } from './views/form.js';
import { renderDetail } from './views/detail.js';
import { renderGoals, renderGoal } from './views/goals.js';
import { renderDebts } from './views/debts.js';
import { renderSettings } from './views/settings.js';

const CFG = window.APP_CONFIG || {};
const app = $('#app');

const ROUTES = [
  { re: /^\/home$/, view: renderHome, tab: 'home', live: true },
  { re: /^\/history$/, view: renderHistory, tab: 'history', live: true },
  { re: /^\/add$/, view: renderForm, tab: 'add', live: false },
  { re: /^\/edit\/(.+)$/, view: renderForm, tab: 'add', live: false, back: true },
  { re: /^\/tx\/(.+)$/, view: renderDetail, tab: 'history', live: true, back: true },
  { re: /^\/goals$/, view: renderGoals, tab: 'goals', live: true },
  { re: /^\/goal\/(.+)$/, view: renderGoal, tab: 'goals', live: true, back: true },
  { re: /^\/debts$/, view: renderDebts, tab: 'debts', live: true, back: true },
  { re: /^\/settings(?:\/(.+))?$/, view: renderSettings, tab: 'settings', live: true }
];

export function go(path, { replace = false } = {}) {
  const h = '#' + path;
  if (replace) history.replaceState(null, '', h); else history.pushState(null, '', h);
  route();
}
export function back(fallback = '/home') {
  if (history.length > 1 && state.navDepth > 0) history.back();
  else go(fallback, { replace: true });
}
state.navDepth = 0;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/home';
  const [path, qs] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

let current = null;
function route() {
  if (!api.getSession()) return api.isLinkMode() ? renderKeyScreen() : renderLogin();
  if (!state.data) return renderLoading();
  if (api.isLinkMode() && !state.data.me?.member_id) return renderWhoAmI();
  const { path, query } = parseHash();
  const r = ROUTES.find(x => x.re.test(path));
  if (!r) return go('/home', { replace: true });
  const m = path.match(r.re);
  current = { route: r, params: m.slice(1), query, path };
  renderShell();
}

function renderShell() {
  const r = current.route;
  if (!$('#page')) {
    app.innerHTML = `
      <header class="topbar" id="topbar"></header>
      <main class="page" id="page"></main>
      <nav class="bottom-nav" aria-label="เมนูหลัก"><div class="inner">
        <button class="nav-item" data-nav="/home" data-tab="home">${icon('home')}หน้าหลัก</button>
        <button class="nav-item" data-nav="/history" data-tab="history">${icon('history')}ประวัติ</button>
        <div class="nav-add"><button data-nav="/add" aria-label="เพิ่มรายการ">${icon('plus')}</button></div>
        <button class="nav-item" data-nav="/goals" data-tab="goals">${icon('wallet')}การเงิน</button>
        <button class="nav-item" data-nav="/settings" data-tab="settings">${icon('settings')}ตั้งค่า</button>
      </div></nav>`;
    $$('[data-nav]', app).forEach(b => b.addEventListener('click', () => {
      const p = b.dataset.nav;
      if (p === '/add') { state.formReset = true; }
      go(p);
    }));
  }
  $$('.nav-item', app).forEach(b => b.classList.toggle('active', b.dataset.tab === r.tab));
  const page = $('#page');
  page.innerHTML = '';
  const meta = r.view(page, current.params, current.query) || {};
  renderTopbar(meta.title || '', r.back || meta.back);
  window.scrollTo(0, 0);
}

function renderTopbar(title, showBack) {
  const tb = $('#topbar');
  const pairs = debtPairs().filter(p => p.outstanding > 0);
  tb.innerHTML = `
    ${showBack ? `<button class="icon-btn" id="tb-back" aria-label="ย้อนกลับ">${icon('back')}</button>` : ''}
    <h1 class="ellipsis">${esc(title)}</h1>
    <span class="sync-pill saving-pill ${savingCount() ? '' : 'hidden'}" id="tb-saving" role="status" aria-live="polite"><span class="spinner" style="width:12px;height:12px;border-width:2px"></span><span id="saving-text">กำลังบันทึก</span></span>
    <button class="sync-pill ${esc(state.sync.status)}" id="tb-sync" aria-label="สถานะการซิงก์"><span class="sync-dot"></span><span id="sync-text">${esc(syncLabel())}</span></button>
    <button class="icon-btn" id="tb-debts" aria-label="เคลียร์หนี้">${icon('debt')}${pairs.length ? `<span class="badge">${pairs.length}</span>` : ''}</button>`;
  tb.classList.toggle('is-saving', !!savingCount());
  $('#tb-back')?.addEventListener('click', () => back());
  $('#tb-sync').addEventListener('click', async () => {
    try { await api.flushOutbox(); await api.refresh(true); toast('ซิงก์ข้อมูลล่าสุดแล้ว', 'success'); } catch (e) { toast(e.message, 'error'); }
  });
  $('#tb-debts').addEventListener('click', () => go('/debts'));
}

function updateSyncPill() {
  const sv = $('#tb-saving');
  if (sv) {
    const n = savingCount();
    sv.classList.toggle('hidden', !n);
    $('#topbar')?.classList.toggle('is-saving', !!n);
    $('#saving-text').textContent = n > 1 ? `กำลังบันทึก ${n}` : 'กำลังบันทึก';
  }
  const pill = $('#tb-sync');
  if (!pill) return;
  pill.className = `sync-pill ${state.sync.status}`;
  $('#sync-text').textContent = syncLabel();
}

function renderLoading() {
  app.innerHTML = `<div class="login"><span class="spinner" style="width:34px;height:34px;color:var(--primary)"></span><p class="muted">กำลังโหลดข้อมูล…</p></div>`;
}

// ---------- โหมดลิงก์ ----------
/** ดึงรหัสจากลิงก์ (?k=... หรือ #k=...) หรือรับรหัสตรง ๆ */
export function extractKey(text) {
  const m = String(text || '').match(/[?&#]k=([A-Za-z0-9]{16,128})/);
  if (m) return m[1];
  const raw = String(text || '').trim();
  return /^[A-Za-z0-9]{16,128}$/.test(raw) ? raw : '';
}

function renderKeyScreen(message = '') {
  $('#page') && ($('#page').id = '');
  app.innerHTML = `<div class="login">
    <img class="logo" src="icons/icon-192.png" alt="">
    <h1>บันทึกรายรับรายจ่าย</h1>
    <p class="muted">เปิดจากลิงก์ที่ได้รับจากคนในครอบครัว<br>หรือวางลิงก์ไว้ในช่องนี้</p>
    <div class="box"><div class="card" style="text-align:left">
      <div class="field" style="margin-top:0"><label for="key-in">ลิงก์เข้าใช้งาน</label>
      <input class="input" id="key-in" placeholder="https://…?k=…" autocomplete="off" autocapitalize="off"></div>
      <button class="btn btn-primary btn-block" id="key-ok" style="margin-top:14px">เข้าใช้งาน</button>
    </div><p class="err" id="login-err">${esc(message)}</p></div></div>`;
  $('#key-ok').onclick = async () => {
    const k = extractKey($('#key-in').value);
    if (!k) { $('#login-err').textContent = 'ลิงก์ไม่ถูกต้อง'; return; }
    api.setKey(k);
    history.replaceState(null, '', location.pathname + '?k=' + k + '#/home');
    await enterWithKey();
  };
}

async function enterWithKey() {
  renderLoading();
  try { await api.refresh(true); afterLogin(); }
  catch (e) {
    if (e.code === 'NETWORK' && state.data) return afterLogin();
    if (e.code !== 'UNAUTHORIZED') renderKeyScreen(e.message);
  }
}

function renderWhoAmI() {
  $('#page') && ($('#page').id = '');
  const ms = (state.data.members || []).filter(m => m.status === 'active');
  app.innerHTML = `<div class="login">
    <img class="logo" src="icons/icon-192.png" alt="">
    <h1>คุณคือใคร?</h1>
    <p class="muted">ใช้แสดงชื่อผู้บันทึก และเป็นค่าเริ่มต้นของ "ใครเป็นคนจ่าย"<br>เลือกครั้งเดียว เปลี่ยนได้ในหน้าตั้งค่า</p>
    <div class="box">${ms.map(m => `<button class="btn btn-block" data-me="${esc(m.member_id)}" style="margin-top:10px;background:${esc(m.color)};color:#fff">${esc(m.name)}</button>`).join('')}</div>
    <p class="err" id="login-err"></p></div>`;
  $$('[data-me]', app).forEach(b => b.onclick = async () => {
    api.setMember(b.dataset.me);
    b.disabled = true;
    try { await api.refresh(true); history.replaceState(null, '', location.pathname + location.search + '#/home'); app.innerHTML = ''; route(); }
    catch (e) { $('#login-err').textContent = e.message; b.disabled = false; }
  });
}

function renderLogin(message = '') {
  $('#page') && ($('#page').id = '');
  app.innerHTML = `<div class="login">
    <img class="logo" src="icons/icon-192.png" alt="">
    <h1>บันทึกรายรับรายจ่าย</h1>
    <p class="muted">ของครอบครัว · ข้อมูลซิงก์ร่วมกันผ่าน Google Sheets</p>
    <div class="box">
      ${CFG.DEV_LOGIN ? `
        <div class="card" style="text-align:left">
          <div class="field" style="margin-top:0"><label>โหมดทดสอบในเครื่อง: อีเมล</label>
          <input class="input" id="dev-email" type="email" value="jem@example.com" autocomplete="email"></div>
          <button class="btn btn-primary btn-block" id="dev-login" style="margin-top:14px">เข้าสู่ระบบ</button>
        </div>` : `
        <div id="gsi-btn"></div>
        <p class="hint">ใช้บัญชี Google ที่ผู้ดูแลเชิญเข้าครอบครัวแล้ว</p>
        <button class="link-btn small" id="redirect-login">เข้าสู่ระบบไม่ได้จากไอคอนหน้าจอโฮม? ลองแบบเปลี่ยนหน้า</button>`}
      <p class="err" id="login-err">${esc(message)}</p>
    </div></div>`;
  const doLogin = async token => {
    $('#login-err').textContent = '';
    try { await api.login(token); afterLogin(); } catch (e) { $('#login-err').textContent = e.message; }
  };
  if (CFG.DEV_LOGIN) {
    $('#dev-login').onclick = () => doLogin('dev:' + $('#dev-email').value.trim());
    return;
  }
  const init = (uxMode) => {
    if (!window.google?.accounts?.id) { setTimeout(() => init(uxMode), 300); return; }
    const opts = { client_id: CFG.GOOGLE_CLIENT_ID, callback: r => doLogin(r.credential), ux_mode: uxMode, auto_select: false, cancel_on_tap_outside: true, itp_support: true };
    if (uxMode === 'redirect') opts.login_uri = CFG.API_URL;
    google.accounts.id.initialize(opts);
    google.accounts.id.renderButton($('#gsi-btn'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'th', width: 300 });
  };
  init(localStorage.getItem('fet_login_mode') || 'popup');
  $('#redirect-login').onclick = () => {
    localStorage.setItem('fet_login_mode', 'redirect');
    toast('เปลี่ยนเป็นแบบเปลี่ยนหน้าแล้ว กดปุ่ม Google อีกครั้ง');
    init('redirect');
  };
}

function afterLogin() {
  api.startSync();
  api.loadOutbox().then(() => api.flushOutbox());
  if (!location.hash || location.hash.startsWith('#login')) history.replaceState(null, '', '#/home');
  app.innerHTML = '';
  route();
}

// ---------------- events ----------------
on('data', () => {
  if (!current || !$('#page')) return;
  const typing = document.activeElement && $('#page')?.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (current.route.live && !document.querySelector('.sheet-backdrop') && !typing) { const y = window.scrollY; renderShell(); window.scrollTo(0, y); }
  else {
    if (current.route.live) state.staleView = true;
    renderTopbar($('#topbar h1')?.textContent || '', current.route.back);
  }
});
window.addEventListener('sheetclosed', () => {
  if (state.staleView && current?.route.live && $('#page')) { state.staleView = false; const y = window.scrollY; renderShell(); window.scrollTo(0, y); }
});
on('sync', updateSyncPill);
on('logout', msg => {
  api.stopSync(); state.data = null; app.innerHTML = '';
  if (api.isLinkMode()) renderKeyScreen(typeof msg === 'string' ? msg : '');
  else renderLogin('กรุณาเข้าสู่ระบบอีกครั้ง');
});
on('choose-member', () => { if (state.data) { state.data.me.member_id = ''; route(); } });
window.addEventListener('popstate', () => { state.navDepth = Math.max(0, state.navDepth - 1); route(); });
const origPush = history.pushState.bind(history);
history.pushState = (...a) => { state.navDepth++; return origPush(...a); };

// ---------------- คีย์บอร์ดบนมือถือ ----------------
// iPhone: เวลาคีย์บอร์ดเปิด แถบเมนูล่างจะลอยขึ้นกลางจอ → ซ่อนไว้ก่อน และดันหน้าต่าง (sheet) ให้อยู่เหนือคีย์บอร์ด
(function keyboardWatch() {
  const isText = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'file', 'date', 'month', 'range'].includes(el.type)));
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const vv = window.visualViewport;
  const update = () => {
    const kb = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    document.documentElement.style.setProperty('--kb', (kb > 80 ? kb : 0) + 'px');
    const typing = coarse && isText(document.activeElement);
    document.body.classList.toggle('kb-open', kb > 80 || typing);
  };
  if (vv) { vv.addEventListener('resize', update); vv.addEventListener('scroll', update); }
  // เริ่มพิมพ์ = ซ่อนทันที; แตะปุ่มอื่น (ปุ่มได้โฟกัส) ไม่ต้องทำอะไรทันที รอ focusout ที่หน่วงไว้
  document.addEventListener('focusin', e => { if (isText(e.target)) update(); });
  // หน่วงก่อนแสดงแถบเมนูกลับมา: ไม่ให้แถบเด้งมาทับปุ่มที่กำลังถูกแตะอยู่ (เช่น ปุ่มตรวจสอบก่อนบันทึก)
  document.addEventListener('focusout', () => setTimeout(update, 350));
})();

// ---------------- start ----------------
async function start() {
  // ผลลัพธ์จากการเข้าสู่ระบบแบบเปลี่ยนหน้า (#login=<session>)
  const m = location.hash.match(/^#login=([A-Za-z0-9]+)/);
  if (m) { api.setSession(m[1]); history.replaceState(null, '', '#/home'); }
  // โหมดลิงก์: รับรหัสจาก ?k=... (คงไว้ใน URL เพื่อให้ "เพิ่มไปยังหน้าจอโฮม" ติดรหัสไปด้วย) หรือ #k=...
  if (api.isLinkMode()) {
    const k = extractKey(location.search) || extractKey(location.hash);
    if (k) {
      if (k !== api.getKey()) { api.setKey(k); localStorage.removeItem('fet_data'); }
      if (!extractKey(location.search)) history.replaceState(null, '', location.pathname + '?k=' + k + '#/home');
    }
  }
  if ('serviceWorker' in navigator && !CFG.DEV_LOGIN) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!api.getSession()) return route();
  loadCachedData();
  route();
  try {
    await api.refresh(true);
    if (!current) route();
  } catch (e) {
    if (e.code === 'NETWORK' && state.data) toast('ออฟไลน์: แสดงข้อมูลล่าสุดที่บันทึกไว้ในเครื่อง', 'info', 4000);
    else if (e.code !== 'UNAUTHORIZED') toast(e.message, 'error');
  }
  api.startSync();
  api.loadOutbox().then(() => api.flushOutbox());
}
start();

export { settings };
