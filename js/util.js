// ---------- ทั่วไป ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function html(el, markup) { el.innerHTML = markup; return el; }

// ---------- เงิน (คำนวณเป็นสตางค์) ----------
export const toS = x => Math.round(Number(x || 0) * 100);
export const fromS = s => Math.round(s) / 100;
const fmt2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
export function money(x, { sign = false, decimals = 'auto' } = {}) {
  const n = Number(x || 0);
  const abs = Math.abs(n);
  const s = decimals === 'auto' ? (Number.isInteger(Math.round(abs * 100) / 100) ? fmt0.format(abs) : fmt2.format(abs)) : fmt2.format(abs);
  const pre = n < 0 ? '-' : sign && n > 0 ? '+' : '';
  return pre + s;
}
export const baht = (x, o) => `${money(x, o)} ฿`;

/** แบ่งยอดตาม % ให้ผลรวมตรงยอดเสมอ (ตรรกะเดียวกับ backend) */
export function splitShares(amount, members) {
  const total = toS(amount);
  let used = 0;
  return members.map((m, i) => {
    const s = i === members.length - 1 ? total - used : Math.round(total * Number(m.percent) / 100);
    used += s;
    return { member_id: m.member_id, percent: Number(m.percent), share: fromS(s) };
  });
}

/** คำนวณหนี้: สุทธิ = จ่ายจริง - ส่วนที่รับผิดชอบ (ตรรกะเดียวกับ backend) */
export function computeDebtPairs(shares, payers) {
  const net = {};
  shares.forEach(s => { net[s.member_id] = (net[s.member_id] || 0) - toS(s.share); });
  payers.forEach(p => { net[p.member_id] = (net[p.member_id] || 0) + toS(p.amount); });
  const debtors = [], creditors = [];
  Object.keys(net).forEach(m => {
    if (net[m] < 0) debtors.push({ m, v: -net[m] });
    else if (net[m] > 0) creditors.push({ m, v: net[m] });
  });
  debtors.sort((a, b) => b.v - a.v || (a.m < b.m ? -1 : 1));
  creditors.sort((a, b) => b.v - a.v || (a.m < b.m ? -1 : 1));
  const pairs = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const x = Math.min(debtors[i].v, creditors[j].v);
    if (x > 0) pairs.push({ debtor: debtors[i].m, creditor: creditors[j].m, amount: fromS(x) });
    debtors[i].v -= x; creditors[j].v -= x;
    if (!debtors[i].v) i++;
    if (!creditors[j].v) j++;
  }
  return pairs;
}

// ---------- วันที่ ----------
let yearEra = 'CE';
export function setYearEra(e) { yearEra = e === 'BE' ? 'BE' : 'CE'; }
const yr = y => (yearEra === 'BE' ? Number(y) + 543 : Number(y));
export const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const thisMonth = () => todayISO().slice(0, 7);
/** YYYY-MM-DD → DD/MM/YYYY */
export function dmy(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${yr(y)}`;
}
export function dmyTime(isoDateTime) {
  if (!isoDateTime) return '';
  const d = new Date(isoDateTime);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${yr(d.getFullYear())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function timeHM(isoDateTime) {
  const d = new Date(isoDateTime);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function monthLabel(ym, short = false) {
  const [y, m] = ym.split('-').map(Number);
  return `${(short ? TH_MONTHS_SHORT : TH_MONTHS)[m - 1]} ${yr(y)}`;
}
export function addMonths(ym, n) {
  let [y, m] = ym.split('-').map(Number);
  m += n;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
}
export function dayLabel(iso) {
  const today = todayISO();
  const d = new Date(iso + 'T00:00:00');
  const t = new Date(today + 'T00:00:00');
  const diff = Math.round((t - d) / 86400000);
  const wd = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'][d.getDay()];
  if (diff === 0) return `วันนี้ · ${dmy(iso)}`;
  if (diff === 1) return `เมื่อวาน · ${dmy(iso)}`;
  return `${wd} · ${dmy(iso)}`;
}

// ---------- UI: toast / sheet / confirm ----------
export function toast(msg, type = 'info', ms = 2600) {
  let wrap = $('#toasts');
  if (!wrap) { wrap = document.createElement('div'); wrap.id = 'toasts'; document.body.appendChild(wrap); }
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  t.setAttribute('role', 'status');
  wrap.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

/** bottom sheet; คืน { el, close } */
export function openSheet(markup, { onClose, tall = false } = {}) {
  // ปิดคีย์บอร์ดที่ค้างอยู่ก่อน (กันจอเลื่อนขึ้นลงบน iPhone)
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
  const back = document.createElement('div');
  back.className = 'sheet-backdrop';
  back.innerHTML = `<div class="sheet ${tall ? 'sheet-tall' : ''}" role="dialog" aria-modal="true"><div class="sheet-grip"></div><div class="sheet-body">${markup}</div></div>`;
  document.body.appendChild(back);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => back.classList.add('open'));
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    back.classList.remove('open');
    setTimeout(() => { back.remove(); if (!$('.sheet-backdrop')) { document.body.classList.remove('no-scroll'); window.dispatchEvent(new Event('sheetclosed')); } }, 220);
    onClose && onClose();
  };
  back.addEventListener('click', e => { if (e.target === back) close(); });
  $$('[data-close]', back).forEach(b => b.addEventListener('click', close));
  return { el: $('.sheet-body', back), close };
}

export function confirmDialog(message, { ok = 'ยืนยัน', cancel = 'ยกเลิก', danger = false, title = 'ยืนยัน' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = openSheet(`
      <h3 class="sheet-title">${esc(title)}</h3>
      <p class="confirm-msg">${esc(message)}</p>
      <div class="btn-row">
        <button class="btn btn-ghost" data-act="no">${esc(cancel)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes">${esc(ok)}</button>
      </div>`, { onClose: () => { if (!done) resolve(false); } });
    $('[data-act=yes]', s.el).onclick = () => { done = true; s.close(); resolve(true); };
    $('[data-act=no]', s.el).onclick = () => { done = true; s.close(); resolve(false); };
  });
}

/** ป้องกันกดซ้ำ: ปิดปุ่มระหว่างรอ */
export async function busy(btn, fn) {
  if (!btn || btn.dataset.busy === '1') return;
  btn.dataset.busy = '1';
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> กำลังบันทึก…`;
  try { return await fn(); } finally {
    if (btn.isConnected) { btn.disabled = false; btn.innerHTML = label; }
    btn.dataset.busy = '';
  }
}

// ---------- รูปภาพ: ย่อก่อนอัปโหลด ----------
export function resizeImage(file, maxSide = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านรูปไม่ได้')); };
    img.src = url;
  });
}

export const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  history: '<path d="M4 5h16M4 12h16M4 19h10"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="3" y="8" width="18" height="12" rx="2.5"/><circle cx="16.5" cy="14" r="1.3"/>',
  goal: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  debt: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
