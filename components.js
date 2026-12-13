// ชิ้นส่วน UI ที่ใช้ร่วมกัน
import { esc, money, baht, monthLabel, icon, dmy, dayLabel, toast, $$ } from './util.js';
import { state, members, memberName, memberColor, txTitle, amountFor, tag, userLabel } from './store.js';

const firstChar = s => Array.from(String(s || '?').replace(/^[\sะ-๎]+/, ''))[0] || '?';

/** ไอคอนของหมวด: อีโมจิที่ผู้ใช้ตั้ง (หมวดย่อยใช้ของหมวดหลักถ้าไม่ได้ตั้งเอง) หรือตัวอักษรแรกของชื่อ */
export function catIcon(c, small = false) {
  const color = /^#[0-9A-Fa-f]{6}$/.test(c?.color || '') ? c.color : '#94A3B8';
  const emoji = c?.icon || (c?.parent_id ? state.idx.cat?.[c.parent_id]?.icon : '') || '';
  const size = small ? ';width:34px;height:34px' : '';
  if (emoji) return `<span class="tx-ico emoji" style="background:${color}2E${size}">${esc(emoji)}</span>`;
  return `<span class="tx-ico" style="background:${color}${size}">${esc(firstChar(c?.name))}</span>`;
}

export function txRow(t, scope = 'family') {
  const amt = amountFor(t, scope);
  const isInc = t.type === 'income';
  const sub = [t.sub?.name || t.main?.name, t.members.map(m => memberName(m.member_id)).join(' · ')].filter(Boolean).join(' • ');
  const extra = scope !== 'family' && amt !== t.amount ? `<span class="tiny muted">จาก ${money(t.amount)}</span>` : '';
  const flags = [t.pending ? `<span class="status pending">${navigator.onLine ? 'กำลังบันทึก' : 'รอซิงก์'}</span>` : '', t.imageIds.length ? '📎' : '', t.debts.some(d => d.status === 'open') ? '<span class="status open">มีหนี้</span>' : ''].join(' ');
  return `<button class="tx-row" data-tx="${esc(t.transaction_id)}" ${t.pending ? 'data-pending="1"' : ''}>
    ${catIcon(t.sub || t.main)}
    <div class="tx-main"><div class="tx-title">${esc(txTitle(t))} ${flags}</div><div class="tx-sub">${esc(sub)}</div></div>
    <div class="tx-amt num ${isInc ? 'income' : 'expense'}">${isInc ? '+' : '-'}${money(amt)}${extra}</div>
  </button>`;
}

export function txListGrouped(list, scope) {
  if (!list.length) return `<div class="empty">ยังไม่มีรายการ</div>`;
  const groups = {};
  list.forEach(t => { (groups[t.date] = groups[t.date] || []).push(t); });
  return Object.keys(groups).sort().reverse().map(d => {
    const items = groups[d];
    const net = items.reduce((s, t) => s + (t.type === 'income' ? 1 : -1) * amountFor(t, scope), 0);
    return `<div class="list-day"><span>${esc(dayLabelSafe(d))}</span><span class="num ${net >= 0 ? 'income' : 'expense'}">${net >= 0 ? '+' : ''}${money(net)}</span></div>
      <div class="list">${items.map(t => txRow(t, scope)).join('')}</div>`;
  }).join('');
}
const dayLabelSafe = d => { try { return dayLabel(d); } catch (e) { return dmy(d); } };

export function monthSwitcher(ym) {
  return `<div class="month-switch">
    <button class="icon-btn" data-month="-1" aria-label="เดือนก่อน">${icon('left')}</button>
    <label class="label" style="position:relative">${esc(monthLabel(ym))}
      <input type="month" value="${esc(ym)}" data-month-pick style="position:absolute;inset:0;opacity:0;width:100%" aria-label="เลือกเดือน"></label>
    <button class="icon-btn" data-month="1" aria-label="เดือนถัดไป">${icon('right')}</button>
  </div>`;
}

export function scopeSeg(scope) {
  const opts = [['family', 'ทั้งครอบครัว']].concat(members().map(m => [m.member_id, m.name]));
  return `<div class="seg" role="tablist">${opts.map(([v, l]) => `<button data-scope="${esc(v)}" class="${scope === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
}

export function debtSentence(pair) {
  if (!pair || pair.net === 0) return 'ไม่มียอดหนี้ค้าง';
  const debtor = pair.net > 0 ? pair.a : pair.b;
  const creditor = pair.net > 0 ? pair.b : pair.a;
  return `${memberName(debtor)}ต้องคืนเงินให้${memberName(creditor)} ${baht(Math.abs(pair.net))}`;
}

export function memberChip(m, on) {
  return `<button type="button" class="chip member ${on ? 'on' : ''}" data-member="${esc(m.member_id)}" style="${on ? `background:${esc(m.color)};border-color:${esc(m.color)}` : ''}">
    <span class="dot" style="background:${on ? '#fff' : esc(m.color)}"></span>${esc(m.name)}</button>`;
}

export function tagPills(ids) {
  return ids.map(id => tag(id)).filter(Boolean).map(t => `<span class="tag-pill" style="${t.status === 'deleted' ? 'text-decoration:line-through' : ''}">#${esc(t.name)}</span>`).join('');
}

export const creatorLabel = t => userLabel(t.created_by);

// ---------- charts (SVG ทำเอง ไม่ต้องโหลดไลบรารี) ----------
export function donut(items, { size = 150, thick = 24, center = '' } = {}) {
  const total = items.reduce((s, x) => s + x.value, 0);
  const r = (size - thick) / 2, c = size / 2, C = 2 * Math.PI * r;
  let off = 0;
  const arcs = total ? items.map(x => {
    const len = (x.value / total) * C;
    const seg = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${esc(x.color)}" stroke-width="${thick}" stroke-dasharray="${Math.max(len - 1.5, 0.01)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${c} ${c})"/>`;
    off += len;
    return seg;
  }).join('') : `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--card-2)" stroke-width="${thick}"/>`;
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="สัดส่วนรายจ่าย">${arcs}
    <text x="${c}" y="${c - 4}" text-anchor="middle" font-size="12" fill="var(--muted)">รวม</text>
    <text x="${c}" y="${c + 15}" text-anchor="middle" font-size="15" font-weight="700" fill="var(--text)">${esc(center)}</text></svg>`;
}

export function legend(items, total) {
  return `<div class="legend">${items.map(x => `<div class="legend-item"><span class="sw" style="background:${esc(x.color)}"></span><span class="ellipsis">${esc(x.label)}</span>
    <span class="val num">${money(x.value)} <span class="muted tiny">${total ? Math.round((x.value / total) * 100) : 0}%</span></span></div>`).join('')}</div>`;
}

export function barList(items, color) {
  const max = Math.max(...items.map(x => x.value), 1);
  return `<div class="bar-list">${items.map(x => `<div class="bar-item"><div class="bar-head"><span class="ellipsis">${esc(x.label)}</span><span class="num" style="font-weight:600">${money(x.value)}</span></div>
    <div class="bar"><div style="width:${(x.value / max) * 100}%;background:${esc(x.color || color)}"></div></div></div>`).join('')}</div>`;
}

/** กราฟแท่งรายรับ / รายจ่าย / เก็บเงิน หลายเดือน */
export function incomeExpenseBars(months) {
  const W = 340, H = 150, pad = 22, bw = 10;
  const max = Math.max(...months.flatMap(m => [m.income, m.expense, m.saved || 0]), 1);
  const step = (W - pad) / months.length;
  const y = v => H - 22 - (v / max) * (H - 36);
  const bars = months.map((m, i) => {
    const x = pad + i * step + step / 2;
    return `<rect x="${x - bw * 1.5 - 1}" y="${y(m.income)}" width="${bw}" height="${H - 22 - y(m.income)}" rx="3" fill="var(--income)"/>
      <rect x="${x - bw / 2}" y="${y(m.expense)}" width="${bw}" height="${H - 22 - y(m.expense)}" rx="3" fill="var(--expense)"/>
      <rect x="${x + bw / 2 + 1}" y="${y(m.saved || 0)}" width="${bw}" height="${H - 22 - y(m.saved || 0)}" rx="3" fill="var(--primary)"/>
      <text x="${x}" y="${H - 5}" text-anchor="middle" font-size="11" fill="${m.current ? 'var(--text)' : 'var(--muted)'}" font-weight="${m.current ? 700 : 400}">${esc(m.label)}</text>`;
  }).join('');
  const grid = [0.5, 1].map(f => `<line x1="${pad}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line)" stroke-dasharray="3 4"/>
    <text x="0" y="${y(max * f) + 4}" font-size="9.5" fill="var(--muted)">${shortNum(max * f)}</text>`).join('');
  const key = (c, l) => `<span class="row" style="gap:6px"><span class="sw" style="width:10px;height:10px;border-radius:3px;background:${c}"></span>${l}</span>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="กราฟรายรับ รายจ่าย และเงินเก็บ">${grid}${bars}</svg>
    <div class="row small muted" style="justify-content:center;gap:16px">${key('var(--income)', 'รายรับ')}${key('var(--expense)', 'รายจ่าย')}${key('var(--primary)', 'เก็บเงิน')}</div>`;
}
function shortNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : Math.round(n); }

export const syncLabel = () => {
  const s = state.sync;
  if (s.status === 'syncing') return 'กำลังซิงก์…';
  if (s.status === 'offline') return `ออฟไลน์${s.pending ? ` · รอส่ง ${s.pending}` : ''}`;
  if (s.pending) return `รอส่ง ${s.pending}`;
  if (!s.lastSync) return 'ยังไม่ซิงก์';
  const d = new Date(s.lastSync);
  return `ซิงก์ ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
// ---------- อีโมจิ (ใช้ร่วมกันหลายหน้า) ----------
export const EMOJI_SUGGEST = ['🍜', '🍚', '🥬', '☕', '🧋', '🍱', '🧾', '💡', '💧', '📶', '📱', '🚗', '⛽', '🛣️', '🚌', '🏠', '🧹', '🔧', '💊', '🏥', '📚', '🎓', '🛍️', '👕', '🎁', '🐶', '👶', '✈️', '🎮', '💄', '💼', '💰', '💸', '🏪', '📈', '📦'];
export function emojiSuggest(list = EMOJI_SUGGEST) {
  return `<div class="chips" style="margin-top:10px">${list.map(e => `<button type="button" class="chip" data-emoji="${e}" style="font-size:20px;padding:6px 10px;min-height:40px">${e}</button>`).join('')}</div>
    <p class="hint">แตะเลือก หรือพิมพ์อีโมจิจากคีย์บอร์ด (iPhone: กดปุ่ม 🙂 หรือ 🌐 ที่คีย์บอร์ด)</p>`;
}
/** เก็บอีโมจิตัวล่าสุดที่พิมพ์ 1 ตัว (รองรับอีโมจิแบบผสม เช่น 👨‍👩‍👧 และธงชาติ) */
export function pickEmoji(text) {
  const str = String(text || '').trim();
  if (!str) return '';
  const isEmoji = g => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g);
  let parts;
  if (window.Intl?.Segmenter) parts = Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(str), x => x.segment);
  else parts = str.match(/\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*|./gsu) || [];
  const emojis = parts.filter(isEmoji);
  return emojis.length ? emojis[emojis.length - 1] : '';
}
export function bindEmojiInput(root, input, onChange) {
  input.addEventListener('input', () => {
    const e = pickEmoji(input.value);
    if (input.value && !e) toast('กรุณาใส่อีโมจิ 1 ตัว', 'error', 1800);
    input.value = e;
    onChange();
  });
  $$('[data-emoji]', root).forEach(b => b.onclick = () => { input.value = b.dataset.emoji; onChange(); });
}

export const POT_EMOJI = ['👛', '🐷', '📈', '🎯', '💰', '💵', '🏦', '🪙', '🥇', '🆘', '✈️', '🏖️', '🎓', '👶', '🏠', '🚗', '💍', '🎁', '📊', '💹'];

/** ไอคอนสมาชิก (ตั้งได้ในหน้าสมาชิก; ค่าเริ่มต้น เจม 👨 ฉัตร 👩) */
export const memberIcon = id => state.idx.member?.[id]?.icon || '👤';

/** ป้ายเจ้าของกระปุก: 🏠 ใช้ร่วมกัน หรือ 👨/👩 ชื่อเจ้าของ */
export function ownerTag(g, withText = true) {
  if (!g.owner_member_id) return `<span class="owner-tag shared" title="ใช้ร่วมกัน">🏠${withText ? ' ใช้ร่วมกัน' : ''}</span>`;
  return `<span class="owner-tag" title="ส่วนตัว">${esc(memberIcon(g.owner_member_id))}${withText ? ' ' + esc(memberName(g.owner_member_id)) : ''}</span>`;
}

export function potIcon(g, size = 42) {
  return `<span class="tx-ico emoji" style="width:${size}px;height:${size}px;background:var(--primary-soft)">${esc(g.icon || '💰')}</span>`;
}

export const savingCount = () => (state.sync.saving || 0) + (navigator.onLine ? (state.outbox || []).length : 0);
export { memberColor };
