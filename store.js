// สถานะแอป + ข้อมูลที่คำนวณจากข้อมูลดิบ
import { toS, fromS, thisMonth, setYearEra, splitShares } from './util.js';

export const state = {
  data: null,
  idx: {},
  outbox: [],
  sync: { status: 'idle', lastSync: 0, pending: 0, error: '' },
  ui: { month: thisMonth(), scope: 'family', historyFilters: {}, historyTab: 'list' }
};

const listeners = {};
export function on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); }
export function emit(evt, arg) { (listeners[evt] || []).forEach(fn => fn(arg)); }

export function setData(data) {
  // กันผลลัพธ์ที่มาช้า (ข้อมูลเก่ากว่า) เขียนทับข้อมูลใหม่
  if (state.data && data.server_time && state.data.server_time && data.server_time < state.data.server_time && data.me?.user_id === state.data.me?.user_id) return;
  state.data = data;
  buildIndex();
  setYearEra(data.settings?.year_era);
  try { localStorage.setItem('fet_data', JSON.stringify(data)); } catch (e) { /* storage full */ }
  emit('data');
}

export function loadCachedData() {
  try {
    const d = JSON.parse(localStorage.getItem('fet_data') || 'null');
    if (d) { state.data = d; buildIndex(); setYearEra(d.settings?.year_era); }
  } catch (e) { /* ignore */ }
}

const byKey = (arr, k) => Object.fromEntries((arr || []).map(x => [x[k], x]));
const group = (arr, k) => (arr || []).reduce((m, x) => ((m[x[k]] = m[x[k]] || []).push(x), m), {});
const parseArr = v => { if (Array.isArray(v)) return v; try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };

function buildIndex() {
  const d = state.data;
  state.idx = {
    member: byKey(d.members, 'member_id'),
    user: byKey(d.users, 'user_id'),
    cat: byKey(d.categories, 'category_id'),
    tag: byKey(d.tags, 'tag_id'),
    tx: byKey(d.transactions, 'transaction_id'),
    tmByTx: group(d.transaction_members, 'transaction_id'),
    payByTx: group(d.transaction_payments, 'transaction_id'),
    debtsByTx: group(d.debts, 'transaction_id'),
    debt: byKey(d.debts, 'debt_id'),
    payByDebt: group((d.debt_payments || []).filter(p => p.status !== 'voided'), 'debt_id'),
    goal: byKey(d.goals, 'goal_id'),
    histByGoal: group(d.savings_history, 'goal_id'),
    valByGoal: group(d.pot_valuations || [], 'goal_id')
  };
}

// ---------- ตัวช่วยอ่านข้อมูล ----------
export const me = () => state.data?.me || {};
export const isAdmin = () => me().role === 'admin';
export const settings = () => state.data?.settings || {};
export const members = (all = false) => (state.data?.members || []).filter(m => all || m.status === 'active').sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
export const memberName = id => state.idx.member?.[id]?.name || '?';
export const memberColor = id => state.idx.member?.[id]?.color || '#64748B';
export const userLabel = uid => {
  if (String(uid || '').startsWith('link-')) return memberName(String(uid).slice(5));
  const u = state.idx.user?.[uid];
  if (!u) return '-';
  return u.member_id ? memberName(u.member_id) : u.email;
};
export function mainCats(type, all = false) {
  return (state.data?.categories || []).filter(c => c.type === type && !c.parent_id && (all || c.status === 'active')).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
}
export function subCats(parentId, all = false) {
  return (state.data?.categories || []).filter(c => c.parent_id === parentId && (all || c.status === 'active')).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
}
export const cat = id => state.idx.cat?.[id];
export const tags = () => (state.data?.tags || []).filter(t => t.status === 'active').sort((a, b) => a.name.localeCompare(b.name, 'th'));
export const tag = id => state.idx.tag?.[id];

export function canEdit(record) {
  if (!record) return false;
  if (isAdmin()) return true;
  if (settings().edit_policy !== 'own') return true;
  return record.created_by === me().user_id;
}

// ---------- รายการ ----------
export function enrich(t, pending = false) {
  const tm = state.idx.tmByTx?.[t.transaction_id] || [];
  return {
    ...t,
    pending,
    amount: Number(t.amount),
    tagIds: parseArr(t.tag_ids),
    imageIds: parseArr(t.image_ids),
    members: tm,
    payers: state.idx.payByTx?.[t.transaction_id] || [],
    debts: (state.idx.debtsByTx?.[t.transaction_id] || []),
    main: cat(t.category_id),
    sub: cat(t.subcategory_id)
  };
}

function pendingTx() {
  // ข้ามรายการที่เซิร์ฟเวอร์บันทึกแล้ว (กันแสดงซ้ำช่วงสั้น ๆ ระหว่างลบออกจากคิว)
  return (state.outbox || []).filter(o => o.action === 'saveTransaction' && !state.idx.tx?.[o.id]).map(o => {
    const p = o.payload;
    const t = { ...p.transaction, status: 'active', created_by: me().user_id, created_at: new Date(o.createdAt).toISOString(), version: 0 };
    const e = enrich(t, true);
    e.members = (p.members || []).map(m => ({ member_id: m.member_id, percent: m.percent, share_amount: null }));
    if (t.type === 'expense') {
      splitShares(t.amount, p.members.length === 1 ? [{ member_id: p.members[0].member_id, percent: 100 }] : p.members)
        .forEach((s, i) => { e.members[i].share_amount = s.share; });
    }
    e.payers = (p.payers || []).map(x => ({ member_id: x.member_id, paid_amount: x.amount }));
    return e;
  });
}

/** รายการที่กดลบแล้ว กำลังลบเบื้องหลัง (ซ่อนไว้ก่อน) */
state.hiddenTx = new Set();
export function allTx() {
  const list = (state.data?.transactions || []).filter(t => !state.hiddenTx.has(t.transaction_id)).map(t => enrich(t)).concat(pendingTx());
  return list.sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
}

export const txTitle = t => t.title || t.sub?.name || t.main?.name || 'ไม่มีชื่อ';

/** ยอดของรายการตามมุมมอง: family = ยอดเต็ม, member = ส่วนที่รับผิดชอบ */
export function amountFor(t, scope) {
  if (scope === 'family') return t.amount;
  const row = t.members.find(m => m.member_id === scope);
  if (!row) return 0;
  if (t.type === 'expense') return Number(row.share_amount || 0);
  return fromS(Math.round(toS(t.amount) / t.members.length)); // รายรับหลายคน: แบ่งเท่ากันเพื่อแสดงผลเท่านั้น
}

export function filterTx(list, f) {
  const q = (f.q || '').trim().toLowerCase();
  return list.filter(t => {
    if (f.month && !t.date.startsWith(f.month)) return false;
    if (f.type && t.type !== f.type) return false;
    if (f.category && t.category_id !== f.category) return false;
    if (f.sub && t.subcategory_id !== f.sub) return false;
    if (f.member && !t.members.some(m => m.member_id === f.member)) return false;
    if (f.tag && !t.tagIds.includes(f.tag)) return false;
    if (q) {
      const hay = [txTitle(t), t.note, t.main?.name, t.sub?.name, ...t.tagIds.map(id => tag(id)?.name)].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function summarize(list, scope = 'family') {
  const s = { income: 0, expense: 0, count: 0, byMain: {}, bySub: {}, incomeByCat: {}, byMember: {}, byTag: {} };
  list.forEach(t => {
    const a = toS(amountFor(t, scope));
    if (scope !== 'family' && !a) return;
    s.count++;
    if (t.type === 'income') {
      s.income += a;
      s.incomeByCat[t.category_id] = (s.incomeByCat[t.category_id] || 0) + a;
    } else {
      s.expense += a;
      s.byMain[t.category_id] = (s.byMain[t.category_id] || 0) + a;
      const subKey = t.subcategory_id || `${t.category_id}:none`;
      s.bySub[subKey] = (s.bySub[subKey] || 0) + a;
      t.members.forEach(m => { s.byMember[m.member_id] = (s.byMember[m.member_id] || 0) + toS(m.share_amount); });
      t.tagIds.forEach(id => { s.byTag[id] = (s.byTag[id] || 0) + a; });
    }
  });
  const conv = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fromS(v)]));
  return {
    income: fromS(s.income), expense: fromS(s.expense), net: fromS(s.income - s.expense), count: s.count,
    byMain: conv(s.byMain), bySub: conv(s.bySub), incomeByCat: conv(s.incomeByCat), byMember: conv(s.byMember), byTag: conv(s.byTag)
  };
}

// ---------- บันทึกด่วน ----------
const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
export const quickKey = t => `${t.type}|${t.subcategory_id || t.category_id}|${norm(txTitle(t))}`;

export function quickItems(limit = 8) {
  const groups = {};
  allTx().forEach(t => {
    if (t.goal_id) return;
    const k = quickKey(t);
    if (!groups[k]) groups[k] = { key: k, count: 0, latest: t };
    groups[k].count++;
    if (t.date > groups[k].latest.date) groups[k].latest = t;
  });
  const s = settings();
  const pins = parseArr(s.quick_pins), hidden = parseArr(s.quick_hidden);
  const valid = g => g.latest.main?.status === 'active' && (!g.latest.subcategory_id || g.latest.sub?.status === 'active');
  const pinned = pins.map(k => groups[k]).filter(g => g && valid(g));
  const rest = Object.values(groups).filter(g => !pins.includes(g.key) && !hidden.includes(g.key) && valid(g))
    .sort((a, b) => b.count - a.count || b.latest.date.localeCompare(a.latest.date));
  return pinned.map(g => ({ ...g, pinned: true })).concat(rest).slice(0, limit);
}
export function allQuickGroups() {
  const groups = {};
  allTx().forEach(t => {
    if (t.goal_id) return;
    const k = quickKey(t);
    if (!groups[k]) groups[k] = { key: k, count: 0, latest: t };
    groups[k].count++;
  });
  return Object.values(groups).sort((a, b) => b.count - a.count);
}

// ---------- หนี้ ----------
export function debtOutstanding(d) { return Number(d.outstanding_amount || 0); }

/** สรุปหนี้ต่อคู่สมาชิก */
export function debtPairs() {
  const d = state.data;
  if (!d) return [];
  const pairs = {};
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const get = (a, b) => {
    const k = key(a, b);
    if (!pairs[k]) { const [x, y] = k.split('|'); pairs[k] = { a: x, b: y, ab: 0, ba: 0, paid: 0, openAB: [], openBA: [] }; }
    return pairs[k];
  };
  d.debts.forEach(debt => {
    const p = get(debt.debtor_member_id, debt.creditor_member_id);
    const out = toS(debt.outstanding_amount);
    if (debt.status === 'open' && out > 0) {
      if (debt.debtor_member_id === p.a) { p.ab += out; p.openAB.push(debt); } else { p.ba += out; p.openBA.push(debt); }
    }
  });
  (d.debt_payments || []).filter(x => x.status !== 'voided' && x.method === 'payment').forEach(x => {
    get(x.payer_member_id, x.receiver_member_id).paid += toS(x.amount);
  });
  return Object.values(pairs).map(p => ({
    ...p, ab: fromS(p.ab), ba: fromS(p.ba), paid: fromS(p.paid),
    net: fromS(p.ab - p.ba), // บวก = a ต้องจ่าย b
    outstanding: fromS(p.ab + p.ba)
  }));
}

export function debtSourceTx(debt) {
  const t = state.idx.tx?.[debt.transaction_id];
  return t ? enrich(t) : null;
}

// ---------- กระปุก (หน้า การเงิน) ----------
export const POT_KIND = {
  wallet: { label: 'กองกลางใช้จ่าย', icon: '👛', order: 1 },
  saving: { label: 'เงินเก็บ', icon: '🐷', order: 2 },
  investment: { label: 'ลงทุน', icon: '📈', order: 3 },
  goal: { label: 'เป้าหมาย', icon: '🎯', order: 4 }
};
export const potKind = g => (g && POT_KIND[g.kind] ? g.kind : 'goal');
/** กระปุกที่ผู้ใช้คนนี้เห็น: ใช้ร่วมกัน + ของส่วนตัวตัวเอง (ซ่อนของคนอื่นเพื่อไม่ให้รก) */
export function potVisible(g) { return !g.owner_member_id || g.owner_member_id === me().member_id; }
export function pots() {
  return (state.data?.goals || []).filter(g => g.status !== 'deleted' && potVisible(g)).sort((a, b) =>
    (a.status === 'paid') - (b.status === 'paid') || POT_KIND[potKind(a)].order - POT_KIND[potKind(b)].order ||
    (a.status === 'paid' ? String(b.paid_at).localeCompare(String(a.paid_at)) : String(b.created_at).localeCompare(String(a.created_at))));
}
/** กระปุกกองกลางเริ่มต้นสำหรับ "ใครเป็นคนจ่าย" (ใช้ร่วมกันก่อน แล้วค่อยของตัวเอง, สร้างก่อนก่อน) */
export function wallets() {
  return pots().filter(g => potKind(g) === 'wallet' && g.status === 'saving')
    .sort((a, b) => (a.owner_member_id ? 1 : 0) - (b.owner_member_id ? 1 : 0) || String(a.created_at).localeCompare(String(b.created_at)));
}
export const defaultWallet = () => wallets()[0] || null;
export const isDeposit = h => !h.kind || h.kind === 'deposit';
export function potMovements(id) {
  return (state.idx.histByGoal?.[id] || []).slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
}
export function potStats(id) {
  let dep = 0, out = 0;
  const byMember = {};
  (state.idx.histByGoal?.[id] || []).forEach(h => {
    if (isDeposit(h)) {
      dep += toS(h.amount);
      parseArr(h.contributions).forEach(c => { byMember[c.member_id] = (byMember[c.member_id] || 0) + toS(c.amount); });
    } else out += toS(h.amount);
  });
  const vals = (state.idx.valByGoal?.[id] || []).slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
  return { deposits: fromS(dep), outflow: fromS(out), net: fromS(dep - out), byMember: Object.fromEntries(Object.entries(byMember).map(([k, v]) => [k, fromS(v)])), valuation: vals[0] || null, valuations: vals };
}
/** เงินที่ฝากเข้ากระปุก (ไม่รวมกองกลาง) ในเดือนนั้น; scope = family หรือ member_id (นับตามส่วนที่คนนั้นออก) */
export function savedInMonth(ym, scope = 'family') {
  let sum = 0;
  pots().forEach(g => {
    if (potKind(g) === 'wallet') return;
    (state.idx.histByGoal?.[g.goal_id] || []).forEach(h => {
      if (!isDeposit(h) || !String(h.date).startsWith(ym)) return;
      if (scope === 'family') sum += toS(h.amount);
      else parseArr(h.contributions).forEach(c => { if (c.member_id === scope) sum += toS(c.amount); });
    });
  });
  return fromS(sum);
}

// ---------- เป้าหมาย ----------
export function goalsSorted() {
  const gs = (state.data?.goals || []).slice();
  const saving = gs.filter(g => g.status === 'saving').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const paid = gs.filter(g => g.status === 'paid').sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at)));
  return saving.concat(paid);
}
export const goalHistory = id => (state.idx.histByGoal?.[id] || []).slice().sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
export { parseArr };
