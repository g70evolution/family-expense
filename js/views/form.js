// ฟอร์มเพิ่ม/แก้ไขรายการ (รวมโหมด "จ่ายเป้าหมายและบันทึกเป็นรายจ่าย")
import { $, $$, esc, icon, money, baht, uuid, toS, fromS, todayISO, dmy, splitShares, computeDebtPairs, openSheet, confirmDialog, toast, busy, resizeImage } from '../util.js';
import { state, me, members, memberName, mainCats, subCats, cat, tags, tag, allTx, txTitle, enrich, parseArr, defaultWallet, wallets, potVisible } from '../store.js';
import * as api from '../api.js';
import { catIcon, memberChip } from '../components.js';
import { go, back } from '../app.js';
import { loadImage } from './detail.js';

const PRESETS = [[50, 50], [30, 70], [70, 30]];

function equalPercents(ids) {
  const n = ids.length;
  const out = {};
  if (!n) return out;
  const base = Math.floor(10000 / n) / 100;
  ids.forEach((id, i) => { out[id] = i === n - 1 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base; });
  return out;
}

// ---------- แถบเลื่อน 2 คน (ซ้าย = สมาชิกคนแรก, ขวา = คนที่สอง) ----------
const SNAPS = [0, 25, 50, 75, 100];
/** สมาชิก 2 คนที่ใช้งานอยู่ (แถบเลื่อนใช้ได้เมื่อครอบครัวมี 2 คนพอดี) */
function pair() { const ms = members(); return ms.length === 2 ? ms : null; }
function inPair(ids) { const p = pair(); return !!p && ids.every(id => p.some(m => m.member_id === id)); }
/** ฟอร์มนี้ใช้แถบเลื่อนได้ไหม */
function twoMode(d) {
  if (!pair()) return false;
  if (!inPair(d.memberIds)) return false;
  if (d.payerMode === 'multi' && !d.lockPayers && Object.keys(d.payAmounts || {}).length && !inPair(Object.keys(d.payAmounts))) return false;
  return true;
}
/** ตั้ง % ของคนซ้ายตามสมาชิกที่เลือก: 2 คน = 50, คนเดียว = 100/0 */
function pctFromMembers(d, keep) {
  const [L, R] = pair().map(m => m.member_id);
  const hasL = d.memberIds.includes(L), hasR = d.memberIds.includes(R);
  if (hasL && hasR) d.leftPct = keep && d.leftPct > 0 && d.leftPct < 100 ? d.leftPct : 50;
  else if (hasL) d.leftPct = 100;
  else if (hasR) d.leftPct = 0;
  else d.leftPct = null;
  applyPct(d);
}
/** แปลง % ของคนซ้าย → สมาชิกที่เกี่ยวข้อง + เปอร์เซ็นต์ (คนที่ได้ 0 จะไม่ถูกนับว่าเกี่ยวข้อง) */
function applyPct(d) {
  if (!pair() || d.leftPct === null || d.leftPct === undefined) return;
  const [L, R] = pair().map(m => m.member_id);
  const p = Math.max(0, Math.min(100, Math.round(d.leftPct * 1e6) / 1e6));
  d.leftPct = p;
  if (p >= 100) { d.memberIds = [L]; d.percents = { [L]: 100 }; }
  else if (p <= 0) { d.memberIds = [R]; d.percents = { [R]: 100 }; }
  else { d.memberIds = [L, R]; d.percents = { [L]: p, [R]: Math.round((100 - p) * 1e6) / 1e6 }; }
}
/** ยอด (สตางค์) ของคนซ้าย/ขวา จาก % */
function splitS(amountS, pct) { const l = Math.round(amountS * pct / 100); return [l, amountS - l]; }

function myMember() {
  const mid = me().member_id;
  return members().some(m => m.member_id === mid) ? mid : members()[0]?.member_id;
}

function newDraft() {
  const ids = members().map(m => m.member_id);
  const w = defaultWallet();
  return {
    // ค่าเริ่มต้น "ใครเป็นคนจ่าย" = กระปุกกองกลาง (ถ้ามี) ไม่งั้นหลายคนช่วยกันจ่าย 50:50
    ...(w ? { payerMode: 'pot', potId: w.goal_id } : {}),
    mode: 'create', txId: uuid(), type: 'expense', amount: '', category_id: '', subcategory_id: '', title: '', date: todayISO(), note: '',
    tagIds: [], images: [], memberIds: ids, percents: equalPercents(ids), payerMode: w ? 'pot' : 'multi', potId: w ? w.goal_id : '', payAuto: true, payer: myMember(), payAmounts: {}, goal_id: '',
    leftPct: 50, payLeftPct: 50
  };
}

function draftFromTx(t, { keepId }) {
  const d = newDraft();
  Object.assign(d, {
    type: t.type, amount: String(t.amount), category_id: t.category_id, subcategory_id: t.subcategory_id || '', title: t.title || '',
    note: keepId ? t.note || '' : '', tagIds: t.tagIds.slice(), memberIds: t.members.map(m => m.member_id)
  });
  if (t.type === 'expense' && t.members.length) {
    d.percents = Object.fromEntries(t.members.map(m => [m.member_id, Number(m.percent)]));
  } else d.percents = equalPercents(d.memberIds);
  const potOk = t.paid_from_pot_id && state.idx.goal?.[t.paid_from_pot_id] && (keepId || (state.idx.goal[t.paid_from_pot_id].status === 'saving' && potVisible(state.idx.goal[t.paid_from_pot_id])));
  if (t.type === 'expense' && t.paid_from_pot_id) {
    if (potOk) { d.payerMode = 'pot'; d.potId = t.paid_from_pot_id; }
  } else if (t.payers.length === 1) { d.payerMode = 'single'; d.payer = t.payers[0].member_id; }
  else if (t.payers.length > 1) {
    d.payerMode = 'multi';
    // แก้ไขรายการเดิม = คงยอดเดิม; บันทึกด่วน = แบ่งเท่ากันตามยอดใหม่
    d.payAuto = !keepId;
    d.payAmounts = Object.fromEntries(t.payers.map(p => [p.member_id, String(p.paid_amount)]));
  }
  if (keepId) {
    d.mode = 'edit'; d.txId = t.transaction_id; d.expected_version = Number(t.version); d.date = t.date;
    d.images = t.imageIds.map(id => ({ id })); d.goal_id = t.goal_id || '';
    d.origPotId = t.paid_from_pot_id || ''; d.origAmount = Number(t.amount);
  } else {
    // บันทึกด่วน: ถ้าคนจ่ายเดิมไม่ใช่เรา ให้ตั้งเป็นเรา (แก้ได้)
    if (d.payerMode === 'single') d.payer = myMember();
    if (d.payerMode === 'pot' && state.idx.goal?.[d.potId]?.kind !== 'wallet') { const w = defaultWallet(); if (w) d.potId = w.goal_id; else { d.payerMode = 'multi'; d.payAuto = true; } }
  }
  // ค่าแถบเลื่อน
  if (pair()) {
    const [L] = pair().map(m => m.member_id);
    if (t.type === 'expense' && inPair(d.memberIds)) {
      d.leftPct = d.memberIds.includes(L) ? (d.memberIds.length === 1 ? 100 : Number(d.percents[L])) : 0;
    }
    if (d.payerMode === 'multi' && Number(t.amount) > 0 && inPair(Object.keys(d.payAmounts))) {
      d.payLeftPct = (toS(d.payAmounts[L] || 0) / toS(t.amount)) * 100;
    }
  }
  // ตัดสมาชิกที่ปิดใช้งานออกสำหรับรายการใหม่
  if (!keepId) {
    const active = new Set(members().map(m => m.member_id));
    d.memberIds = d.memberIds.filter(id => active.has(id));
    if (!d.memberIds.length) d.memberIds = [...active];
    if (Math.abs(d.memberIds.reduce((s, id) => s + (d.percents[id] || 0), 0) - 100) > 0.001) d.percents = equalPercents(d.memberIds);
  }
  return d;
}

/** เปิดฟอร์มแบบจ่ายเป้าหมาย */
export function startGoalPayForm(goal) {
  const d = newDraft();
  d.mode = 'goal';
  d.payerMode = 'multi'; d.potId = '';
  d.goal = goal;
  d.goal_id = goal.goal_id;
  d.amount = String(goal.saved_amount || goal.target_amount);
  d.title = goal.name;
  const gm = parseArr(goal.member_ids).filter(id => members().some(m => m.member_id === id));
  if (gm.length) { d.memberIds = gm; d.percents = equalPercents(gm); }
  if (pair() && inPair(d.memberIds)) pctFromMembers(d, false);
  // ผู้จ่าย = ยอดที่แต่ละคนสะสมไว้จริง (ล็อกไว้ไม่ให้แก้)
  const c = goalContributions(goal.goal_id);
  if (c.known && c.total > 0) {
    d.amount = String(fromS(c.total));
    d.payerMode = 'multi'; d.payAuto = false; d.lockPayers = true; d.lockAmount = true;
    d.payAmounts = Object.fromEntries(Object.entries(c.by).map(([m, v]) => [m, String(fromS(v))]));
  }
  state.formDraft = d;
  state.formReset = false;
  go('/add');
}

/** ถอนเงินจากกระปุกไปใช้จ่าย = บันทึกรายจ่ายที่ "จ่ายจากกระปุก" นี้ (ล็อกผู้จ่าย) */
export function startPotSpendForm(pot, amount) {
  const d = newDraft();
  d.payerMode = 'pot'; d.potId = pot.goal_id; d.lockPot = true;
  d.amount = amount ? String(amount) : '';
  if (pot.owner_member_id && members().some(m => m.member_id === pot.owner_member_id)) {
    d.memberIds = [pot.owner_member_id]; d.percents = { [pot.owner_member_id]: 100 };
    if (pair() && inPair(d.memberIds)) pctFromMembers(d, false);
  }
  state.formDraft = d;
  state.formReset = false;
  go('/add');
}

/** ยอดสะสมแยกตามผู้ชำระ (สตางค์) */
export function goalContributions(goalId) {
  const by = {};
  let known = true, total = 0;
  (state.idx.histByGoal?.[goalId] || []).forEach(h => {
    total += toS(h.amount);
    const cs = parseArr(h.contributions);
    if (!cs.length) { known = false; return; }
    cs.forEach(c => { by[c.member_id] = (by[c.member_id] || 0) + toS(c.amount); });
  });
  return { by, known, total };
}

/** โหมด "หลายคนช่วยกันจ่าย" อัตโนมัติ: แบ่งยอดเท่ากันในสมาชิกที่เกี่ยวข้อง */
function applyAutoPay(d) {
  if (d.payerMode !== 'multi' || !d.payAuto) return;
  const amount = parseAmount(d.amount);
  const ids = d.memberIds.length ? d.memberIds : members().map(m => m.member_id);
  if (!(amount > 0)) { d.payAmounts = Object.fromEntries(ids.map(id => [id, ''])); return; }
  const eq = equalPercents(ids);
  d.payAmounts = Object.fromEntries(splitShares(amount, ids.map(id => ({ member_id: id, percent: eq[id] }))).map(x => [x.member_id, String(x.share)]));
}

export function renderForm(page, params) {
  let d;
  if (params[0]) {
    const t = state.idx.tx?.[params[0]];
    if (!t) { page.innerHTML = '<div class="card empty">ไม่พบรายการ (อาจถูกลบแล้ว)</div>'; return { title: 'แก้ไขรายการ' }; }
    if (!state.formDraft || state.formDraft.txId !== t.transaction_id || state.formDraft.mode !== 'edit') state.formDraft = draftFromTx(enrich(t), { keepId: true });
    d = state.formDraft;
  } else {
    if (state.formReset || !state.formDraft || state.formDraft.mode === 'edit') {
      state.formDraft = state.formPrefill?.fromQuick ? draftFromTx(state.formPrefill.fromQuick, { keepId: false }) : newDraft();
      state.formPrefill = null;
      state.formReset = false;
    }
    d = state.formDraft;
  }
  draw(page, d);
  return { title: d.mode === 'edit' ? 'แก้ไขรายการ' : d.mode === 'goal' ? 'จ่ายเป้าหมาย' : 'เพิ่มรายการ', back: d.mode !== 'create' };
}

function draw(page, d) {
  const isExp = d.type === 'expense';
  const mains = mainCats(d.type);
  if (d.category_id && !mains.some(c => c.category_id === d.category_id) && cat(d.category_id)) mains.push(cat(d.category_id)); // หมวดที่ปิดแต่รายการเดิมใช้อยู่
  const subs = d.category_id ? subCats(d.category_id) : [];
  if (d.subcategory_id && !subs.some(c => c.category_id === d.subcategory_id) && cat(d.subcategory_id)) subs.push(cat(d.subcategory_id));
  const titleSuggest = [...new Set(allTx().filter(t => t.type === d.type && (!d.subcategory_id || t.subcategory_id === d.subcategory_id) && t.title).map(t => t.title))].slice(0, 30);
  const editMembers = members().concat(d.mode === 'edit' ? d.memberIds.filter(id => !members().some(m => m.member_id === id)).map(id => state.idx.member[id]).filter(Boolean) : []);

  page.innerHTML = `
    ${d.mode === 'goal' ? `<div class="card" style="background:var(--primary-soft)"><b>จ่ายเป้าหมาย "${esc(d.goal.name)}"</b><div class="small">ยอดสะสม ${baht(d.goal.saved_amount)} · รายการนี้จะถูกบันทึกเป็นรายจ่ายจริงและเชื่อมกับเป้าหมาย</div></div>` : ''}
    ${d.mode !== 'goal' ? `<div class="seg type" style="margin-bottom:12px">
      <button data-type="expense" class="${isExp ? 'on expense' : ''}">รายจ่าย</button>
      <button data-type="income" class="${!isExp ? 'on income' : ''}">รายรับ</button></div>` : ''}
    <div class="field"><span class="field-label">หัวข้อหลัก</span>
      <div class="cat-grid">${mains.map(c => `<button type="button" class="cat-btn ${d.category_id === c.category_id ? 'on' : ''}" data-cat="${esc(c.category_id)}">${catIcon(c, true)}<span class="ellipsis" style="max-width:100%">${esc(c.name)}</span></button>`).join('')}
        <button type="button" class="cat-btn" id="add-main"><span class="tx-ico" style="background:var(--card-2);color:var(--muted);width:34px;height:34px">+</span>เพิ่มหัวข้อ</button></div>
    </div>
    ${d.category_id ? `<div class="field"><span class="field-label">รายการย่อย</span><div class="chips">
      ${subs.map(c => `<button type="button" class="chip ${d.subcategory_id === c.category_id ? 'on' : ''}" data-sub="${esc(c.category_id)}">${esc(c.name)}</button>`).join('')}
      <button type="button" class="chip" id="add-sub">+ เพิ่ม</button></div></div>` : ''}

    <div class="field"><label for="title">ชื่อรายการ</label>
      <input class="input" id="title" list="title-list" placeholder="${esc(cat(d.subcategory_id)?.name || cat(d.category_id)?.name || 'เช่น ข้าวมันไก่')}" value="${esc(d.title)}" maxlength="200">
      <datalist id="title-list">${titleSuggest.map(t => `<option value="${esc(t)}">`).join('')}</datalist></div>

    <div class="field"><label for="amount">จำนวนเงิน</label>
      <div class="amount-row ${d.lockAmount ? 'locked' : ''}"><input class="num ${isExp ? 'expense' : 'income'}" id="amount" inputmode="decimal" placeholder="0" value="${esc(d.amount)}" autocomplete="off" ${d.lockAmount ? 'readonly' : ''}><span class="cur">บาท</span></div>
      ${d.lockAmount ? '<div class="hint">เท่ากับยอดเงินสะสมทั้งหมด</div>' : ''}</div>

    <div class="field"><label for="date">วันที่ทำรายการ</label>
      <div style="position:relative"><input class="input" id="date-view" readonly value="${esc(dmy(d.date))}">
      <input type="date" id="date" value="${esc(d.date)}" style="position:absolute;inset:0;opacity:0;width:100%" aria-label="เลือกวันที่"></div></div>

    <div class="inline-field"><span class="field-label">สมาชิกที่เกี่ยวข้อง</span>
      <div class="chips">${editMembers.map(m => memberChip(m, d.memberIds.includes(m.member_id))).join('')}</div></div>

    <div id="deps">${depsHtml(d, editMembers)}</div>

    <div class="chips tags-sm" style="margin-top:16px" aria-label="Tag">
      ${tagsByUsage().concat(d.tagIds.filter(id => !tags().some(t => t.tag_id === id)).map(tag).filter(Boolean)).map(t => `<button type="button" class="chip ${d.tagIds.includes(t.tag_id) ? 'on' : ''}" data-tag="${esc(t.tag_id)}">#${esc(t.name)}</button>`).join('')}
      <button type="button" class="chip" id="add-tag">+ Tag ใหม่</button></div>

    <div class="field"><label for="note">รายละเอียดเพิ่มเติม</label><textarea class="input" id="note" maxlength="2000" placeholder="ไม่บังคับ">${esc(d.note)}</textarea></div>

    <div class="field"><span class="field-label">รูปภาพประกอบ (${d.images.length}/10)</span><div class="thumbs" id="thumbs">
      ${d.images.map((im, i) => `<div class="thumb" data-img="${i}" style="${im.dataUrl ? `background-image:url(${im.dataUrl})` : ''}"><button type="button" data-rm-img="${i}" aria-label="ลบรูป">${icon('x')}</button></div>`).join('')}
      ${d.images.length < 10 ? `<label class="thumb add-photo">${icon('camera')}<input type="file" id="files" accept="image/*" multiple hidden></label>` : ''}
    </div></div>

    <p class="err" id="form-err"></p>
    <div class="form-actions"><button class="btn btn-primary btn-block" id="review">ตรวจสอบก่อนบันทึก</button></div>
    ${d.mode === 'create' ? `<div class="center" style="margin-top:8px"><button class="link-btn small" id="reset-form">ล้างฟอร์ม</button></div>` : ''}`;

  page._editMembers = editMembers;
  bind(page, d);
  // โหลดรูปที่มีอยู่แล้ว (โหมดแก้ไข)
  d.images.forEach((im, i) => {
    if (im.id && !im.dataUrl) loadImage(im.id).then(url => { const el = $(`[data-img="${i}"]`, page); if (el) el.style.backgroundImage = `url(${url})`; }).catch(() => {});
  });
}

/** Tag เรียงจากที่ใช้บ่อยสุด */
function tagsByUsage() {
  const count = {};
  allTx().forEach(t => t.tagIds.forEach(id => { count[id] = (count[id] || 0) + 1; }));
  return tags().slice().sort((a, b) => (count[b.tag_id] || 0) - (count[a.tag_id] || 0) || a.name.localeCompare(b.name, 'th'));
}

function depsHtml(d, editMembers) {
  if (d.type !== 'expense') return '';
  if (twoMode(d)) return splitSliderHtml(d) + payerHtml(d, editMembers);
  return splitHtml(d) + payerHtml(d, editMembers);
}

/** แถบเลื่อน: kind = 'share' (สัดส่วน) | 'pay' (ผู้จ่าย ระบุ) */
function sliderHtml(kind, pct, amountS) {
  const [L, R] = pair();
  const has = amountS > 0;
  const [l, r] = has ? splitS(amountS, pct) : [0, 0];
  const fmt = x => has ? money(fromS(x)) : '–';
  const p = pct ?? 50;
  return `<div class="split2" data-slider="${kind}">
    <div class="split-top">
      <div class="side">${esc(L.icon || '👤')} <span class="nm">${esc(L.name)}</span> <button type="button" class="amt-btn num" data-amt="L" style="color:${esc(L.color)}"><span>${fmt(l)}</span><small>฿</small></button></div>
      <div class="side"><button type="button" class="amt-btn num" data-amt="R" style="color:${esc(R.color)}"><span>${fmt(r)}</span><small>฿</small></button> <span class="nm">${esc(R.name)}</span> ${esc(R.icon || '👤')}</div>
    </div>
    <div class="range" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}" aria-label="${kind === 'share' ? 'สัดส่วน' : 'ยอดที่แต่ละคนจ่าย'}">
      <div class="track" style="background:linear-gradient(90deg, ${esc(L.color)} 0 ${p}%, ${esc(R.color)} ${p}% 100%)"></div>
      ${SNAPS.map(x => `<span class="step" style="left:${Math.min(99.4, Math.max(0.6, x))}%"></span>`).join('')}
      <div class="thumb" style="left:${p}%"></div>
    </div>
  </div>`;
}

function splitSliderHtml(d) {
  if (!d.memberIds.length) return `<div class="field"><span class="field-label">สัดส่วน</span><p class="err">เลือกสมาชิกที่เกี่ยวข้องอย่างน้อย 1 คน</p></div>`;
  return `<div class="field"><span class="field-label">สัดส่วน</span>${sliderHtml('share', d.leftPct ?? 50, toS(parseAmount(d.amount) || 0))}</div>`;
}

function drawDeps(page, d) {
  $('#deps', page).innerHTML = depsHtml(d, page._editMembers);
  bindDeps(page, d, page._redraw);
}

function splitHtml(d) {
  const ids = d.memberIds;
  if (!ids.length) return '';
  const amount = Number(d.amount) || 0;
  const pctSum = ids.reduce((s, id) => s + (Number(d.percents[id]) || 0), 0);
  const shares = Math.abs(pctSum - 100) < 0.001 && amount > 0 ? splitShares(amount, ids.map(id => ({ member_id: id, percent: d.percents[id] }))) : null;
  const preset = ids.length === 2 ? PRESETS.find(p => p[0] === d.percents[ids[0]] && p[1] === d.percents[ids[1]]) : null;
  return `<div class="field"><span class="field-label">สัดส่วนความรับผิดชอบ</span>
    ${ids.length === 1 ? `<div class="card small">${esc(memberName(ids[0]))} รับผิดชอบทั้งหมด ${amount ? baht(amount) : ''}</div>` : `
    <div class="chips" style="margin-bottom:10px">
      ${ids.length === 2 ? PRESETS.map(p => `<button type="button" class="chip ${preset === p ? 'on' : ''}" data-preset="${p.join(':')}">${esc(memberName(ids[0]))} ${p[0]} : ${p[1]} ${esc(memberName(ids[1]))}</button>`).join('')
        : `<button type="button" class="chip" data-preset="equal">แบ่งเท่ากัน</button>`}
    </div>
    <div class="card" style="padding:4px 14px">
      ${ids.map((id, i) => `<div class="split-row"><span class="grow"><b>${esc(memberName(id))}</b></span>
        <input class="input pct num" inputmode="decimal" data-pct="${esc(id)}" value="${esc(d.percents[id] ?? '')}" aria-label="เปอร์เซ็นต์ของ ${esc(memberName(id))}"><span>%</span>
        <span class="amt num">${shares ? money(shares[i].share, { decimals: 2 }) : '-'}</span></div>`).join('')}
    </div>
    ${Math.abs(pctSum - 100) > 0.001 ? `<p class="err">ผลรวมตอนนี้ ${Math.round(pctSum * 100) / 100}% (ต้องเท่ากับ 100%)</p>` : ''}`}
  </div>`;
}

function potPayerPreview(d) {
  const pot = state.idx.goal?.[d.potId];
  if (!pot) return '<div class="debt-preview">ไม่พบกระปุกที่เลือก</div>';
  const amount = Number(d.amount) || 0;
  // ถ้าแก้ไขรายการเดิมที่จ่ายจากกระปุกเดียวกัน ยอดเดิมถูกหักไปแล้ว
  const orig = d.mode === 'edit' && d.origPotId === d.potId ? d.origAmount : 0;
  const after = Number(pot.saved_amount) + orig - amount;
  return `<div class="debt-preview none">จ่ายจาก ${esc(pot.icon || '')} ${esc(pot.name)} · ไม่เกิดหนี้ระหว่างสมาชิก<br>
    <span class="${after < 0 ? 'expense' : ''}">คงเหลือหลังจ่าย ${baht(after)}${after < 0 ? (pot.kind === 'wallet' ? ' (ติดลบ เติมเงินภายหลังได้)' : ' — เงินในกระปุกไม่พอ') : ''}</span></div>`;
}

function payerHtml(d, editMembers) {
  applyAutoPay(d);
  const amount = Number(d.amount) || 0;
  let preview = '';
  const potChips = (d.lockPot ? [state.idx.goal?.[d.potId]].filter(Boolean)
    : wallets().concat(d.potId && !wallets().some(w => w.goal_id === d.potId) && state.idx.goal?.[d.potId] ? [state.idx.goal[d.potId]] : []))
    .map(w => `<button type="button" class="chip ${d.payerMode === 'pot' && d.potId === w.goal_id ? 'on' : ''}" data-pot="${esc(w.goal_id)}">${esc(w.icon || '👛')} ${esc(w.name)}</button>`).join('');
  const tm = twoMode(d);
  const pchips = cur => editMembers.map(m => `<button type="button" class="chip ${cur === m.member_id ? 'on' : ''}" data-payer="${esc(m.member_id)}">${esc(m.name)}</button>`).join('')
    + `<button type="button" class="chip ${cur === 'multi' ? 'on' : ''}" data-payer="multi">ระบุ</button>`;
  if (d.payerMode === 'pot') {
    // เลือกกระปุก: ไม่แสดงกล่อง "จ่ายจาก..." เตือนเฉพาะเมื่อเงินในกระปุก (ที่ไม่ใช่กองกลาง) ไม่พอ
    const pot = state.idx.goal?.[d.potId];
    const orig = d.mode === 'edit' && d.origPotId === d.potId ? d.origAmount : 0;
    const short = pot && pot.kind !== 'wallet' && amount > Number(pot.saved_amount) + orig;
    return `<div class="inline-field"><span class="field-label">ผู้จ่าย :</span>
      <div class="chips">${potChips}${d.lockPot ? '' : pchips('')}</div></div>
      ${short ? `<p class="err">เงินในกระปุก "${esc(pot.name)}" ไม่พอ (มี ${money(Number(pot.saved_amount) + orig)} บาท)</p>` : ''}`;
  }
  if (tm && !d.lockPayers) {
    const v = currentPayers(d);
    let prev = '';
    if (amount > 0 && v.ok && d.memberIds.length) {
      const pairs = computeDebtPairs(splitShares(amount, d.memberIds.map(id => ({ member_id: id, percent: d.memberIds.length === 1 ? 100 : d.percents[id] }))), v.payers);
      prev = pairs.length ? `<div class="debt-preview">${pairs.map(p => `${esc(memberName(p.debtor))}ต้องคืนเงินให้${esc(memberName(p.creditor))} ${baht(p.amount)}`).join('<br>')}</div>`
        : `<div class="debt-preview none">ไม่เกิดหนี้ระหว่างสมาชิก</div>`;
    }
    return `<div class="inline-field"><span class="field-label">ผู้จ่าย :</span>
      <div class="chips">${potChips}${pchips(d.payerMode === 'single' ? d.payer : 'multi')}</div></div>
      ${d.payerMode === 'multi' ? sliderHtml('pay', d.payLeftPct ?? 50, toS(amount)) : ''}
      ${prev}`;
  }
  const v = currentPayers(d);
  const pctOk = Math.abs(d.memberIds.reduce((s, id) => s + (Number(d.percents[id]) || 0), 0) - 100) < 0.001;
  if (amount > 0 && pctOk && d.memberIds.length && v.ok) {
    const shares = splitShares(amount, d.memberIds.length === 1 ? [{ member_id: d.memberIds[0], percent: 100 }] : d.memberIds.map(id => ({ member_id: id, percent: d.percents[id] })));
    const pairs = computeDebtPairs(shares, v.payers);
    preview = pairs.length ? `<div class="debt-preview">${pairs.map(p => `${esc(memberName(p.debtor))}ต้องคืนเงินให้${esc(memberName(p.creditor))} ${baht(p.amount)}`).join('<br>')}</div>`
      : `<div class="debt-preview none">ไม่เกิดหนี้ระหว่างสมาชิก</div>`;
  }
  const sumPaid = Object.values(d.payAmounts).reduce((s, x) => s + toS(x), 0);
  if (d.lockPayers) {
    return `<div class="field"><span class="field-label">ผู้จ่าย : (ตามยอดเงินสะสมของแต่ละคน)</span>
      <div class="card" style="padding:4px 14px">${Object.entries(d.payAmounts).map(([id, v]) => `<div class="kv"><span class="k">${esc(memberName(id))}</span><span class="v num"><b>${baht(v, { decimals: 2 })}</b></span></div>`).join('')}</div>
      <p class="hint">ยอดนี้มาจากประวัติการเพิ่มเงินสะสม แก้ไม่ได้ เพื่อให้ตรงกับเงินที่แต่ละคนออกจริง</p>${preview}</div>`;
  }
  return `<div class="field"><span class="field-label">ผู้จ่าย :</span>
    <div class="chips">${potChips}${pchips(d.payerMode === 'single' ? d.payer : 'multi')}</div>
    ${d.payerMode === 'multi' ? `<div class="row between" style="margin-top:8px"><span class="hint" style="margin:0">${d.payAuto ? 'แบ่งจ่ายเท่ากันอัตโนมัติ — แก้ยอดของแต่ละคนได้' : 'กำหนดยอดเอง'}</span>
      ${d.payAuto ? '' : `<button type="button" class="link-btn small" data-pay-equal>แบ่งจ่ายเท่ากัน</button>`}</div>` : ''}
    ${d.payerMode === 'multi' ? `<div class="card" style="padding:4px 14px;margin-top:10px">
      ${editMembers.map(m => `<div class="split-row"><span class="grow"><b>${esc(m.name)}</b> จ่าย</span>
        <input class="input pct num" style="width:130px" inputmode="decimal" data-pay="${esc(m.member_id)}" value="${esc(d.payAmounts[m.member_id] || '')}" placeholder="0"><span>฿</span>
        <button type="button" class="btn btn-soft btn-sm" data-fill="${esc(m.member_id)}">ที่เหลือ</button></div>`).join('')}
    </div>
    <p class="${sumPaid === toS(amount) ? 'hint' : 'err'}">รวมที่จ่าย ${money(fromS(sumPaid), { decimals: 2 })} / ${money(amount, { decimals: 2 })} บาท${sumPaid !== toS(amount) ? ` (ต่าง ${money(fromS(toS(amount) - sumPaid), { decimals: 2 })})` : ''}</p>` : ''}
    ${preview}
  </div>`;
}

function currentPayers(d) {
  if (d.payerMode === 'pot') return { ok: !!state.idx.goal?.[d.potId], payers: [], pot: d.potId };
  if (d.payerMode === 'multi' && !d.lockPayers && twoMode(d)) {
    const amountS = toS(parseAmount(d.amount) || 0);
    const [L, R] = pair().map(m => m.member_id);
    const [l, r] = splitS(amountS, d.payLeftPct ?? 50);
    const payers = [[L, l], [R, r]].filter(([, v]) => v > 0).map(([id, v]) => ({ member_id: id, amount: fromS(v) }));
    return { ok: amountS > 0 && payers.length > 0, payers };
  }
  if (d.payAuto && d.payerMode === 'multi') { d = { ...d }; applyAutoPay(d); }
  const amount = toS(d.amount);
  if (d.payerMode === 'single') return { ok: !!d.payer, payers: d.payer ? [{ member_id: d.payer, amount: fromS(amount) }] : [] };
  const payers = Object.entries(d.payAmounts).filter(([, v]) => toS(v) > 0).map(([id, v]) => ({ member_id: id, amount: fromS(toS(v)) }));
  return { ok: payers.length > 0 && payers.reduce((s, p) => s + toS(p.amount), 0) === amount, payers };
}

function parseAmount(v) {
  let s = String(v || '').trim();
  // คีย์บอร์ดบางภาษาใช้ "," เป็นจุดทศนิยม เช่น 12,50 → 12.50
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  s = s.replace(/,/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  return Number(s);
}

function bind(page, d) {
  const redraw = () => { const y = window.scrollY; draw(page, d); window.scrollTo(0, y); };
  page._redraw = redraw;
  const amt = $('#amount', page);
  amt.oninput = () => {
    const raw = amt.value.trim();
    d.amount = (/^\d+,\d{0,2}$/.test(raw) ? raw.replace(',', '.') : raw).replace(/[^\d.]/g, '');
    drawDeps(page, d); // อัปเดตเฉพาะส่วนที่ขึ้นกับยอดเงิน คีย์บอร์ดไม่หาย
  };
  $$('[data-type]', page).forEach(b => b.onclick = () => { if (d.type !== b.dataset.type) { d.type = b.dataset.type; d.category_id = ''; d.subcategory_id = ''; redraw(); } });
  $$('[data-cat]', page).forEach(b => b.onclick = () => { d.category_id = b.dataset.cat; d.subcategory_id = ''; redraw(); });
  $$('[data-sub]', page).forEach(b => b.onclick = () => { d.subcategory_id = d.subcategory_id === b.dataset.sub ? '' : b.dataset.sub; redraw(); });
  $('#title', page).oninput = e => { d.title = e.target.value; };
  $('#note', page).oninput = e => { d.note = e.target.value; };
  $('#date', page).onchange = e => { if (e.target.value) { d.date = e.target.value; $('#date-view', page).value = dmy(d.date); } };
  $$('[data-member]', page).forEach(b => b.onclick = () => {
    const id = b.dataset.member;
    d.memberIds = d.memberIds.includes(id) ? d.memberIds.filter(x => x !== id) : members(true).map(m => m.member_id).filter(x => x === id || d.memberIds.includes(x));
    d.percents = equalPercents(d.memberIds);
    if (d.type === 'expense' && pair() && inPair(d.memberIds)) pctFromMembers(d, false); // 2 คน = 50-50, คนเดียว = 100-0
    redraw();
  });
  bindDeps(page, d, redraw);
  $$('[data-tag]', page).forEach(b => b.onclick = () => {
    const id = b.dataset.tag;
    d.tagIds = d.tagIds.includes(id) ? d.tagIds.filter(x => x !== id) : d.tagIds.concat(id);
    b.classList.toggle('on');
  });
  $('#add-tag', page).onclick = () => quickCreate('Tag ใหม่', 'เช่น ทริปเชียงใหม่', async name => {
    const id = uuid();
    await api.call('saveTag', { tag_id: id, name });
    d.tagIds.push(id);
  }, redraw);
  $('#add-main', page).onclick = () => quickCreate(`หัวข้อหลัก${d.type === 'income' ? 'รายรับ' : 'รายจ่าย'}ใหม่`, 'เช่น สัตว์เลี้ยง', async name => {
    const id = uuid();
    await api.call('saveCategory', { category_id: id, type: d.type, parent_id: '', name, color: randomColor() });
    d.category_id = id; d.subcategory_id = '';
  }, redraw);
  $('#add-sub', page)?.addEventListener('click', () => quickCreate(`รายการย่อยใน "${cat(d.category_id)?.name}"`, 'เช่น ขนม', async name => {
    const id = uuid();
    await api.call('saveCategory', { category_id: id, type: d.type, parent_id: d.category_id, name, color: cat(d.category_id)?.color });
    d.subcategory_id = id;
  }, redraw));
  $('#files', page)?.addEventListener('change', async e => {
    const files = Array.from(e.target.files || []).slice(0, 10 - d.images.length);
    for (const f of files) {
      try { d.images.push({ dataUrl: await resizeImage(f) }); } catch (err) { toast('อ่านรูปไม่ได้: ' + f.name, 'error'); }
    }
    redraw();
  });
  $$('[data-rm-img]', page).forEach(b => b.onclick = e => { e.stopPropagation(); d.images.splice(Number(b.dataset.rmImg), 1); redraw(); });
  $('#reset-form', page)?.addEventListener('click', () => { state.formDraft = newDraft(); redraw(); });
  $('#review', page).onclick = () => review(page, d);
}

/** ผูกแถบเลื่อน: ลาก = snap 5 ระดับ, แตะตัวเลข = พิมพ์ยอดเอง (อีกคนได้ยอดที่เหลือ) */
function bindSlider(root, d, kind, commit) {
  const box = $(`[data-slider="${kind}"]`, root);
  if (!box) return;
  const range = $('.range', box);
  const [L, R] = pair();
  const getPct = () => (kind === 'share' ? d.leftPct : d.payLeftPct) ?? 50;
  const paint = pct => {
    const amountS = toS(parseAmount(d.amount) || 0);
    $('.thumb', box).style.left = pct + '%';
    $('.track', box).style.background = `linear-gradient(90deg, ${L.color} 0 ${pct}%, ${R.color} ${pct}% 100%)`;
    range.setAttribute('aria-valuenow', Math.round(pct));
    const [l, r] = splitS(amountS, pct);
    $('[data-amt="L"] span', box).textContent = amountS > 0 ? money(fromS(l)) : '–';
    $('[data-amt="R"] span', box).textContent = amountS > 0 ? money(fromS(r)) : '–';
  };
  const snapAt = clientX => {
    const rc = range.getBoundingClientRect();
    const raw = ((clientX - rc.left) / rc.width) * 100;
    return SNAPS.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
  };
  let cur = getPct(), dragging = false;
  range.addEventListener('pointerdown', e => { dragging = true; range.setPointerCapture?.(e.pointerId); cur = snapAt(e.clientX); paint(cur); e.preventDefault(); });
  range.addEventListener('pointermove', e => { if (!dragging) return; const p = snapAt(e.clientX); if (p !== cur) { cur = p; paint(cur); } });
  const end = () => { if (!dragging) return; dragging = false; commit(cur); };
  range.addEventListener('pointerup', end);
  range.addEventListener('pointercancel', end);
  range.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const now = getPct();
    const next = e.key === 'ArrowRight' ? SNAPS.find(x => x > now + 1e-9) ?? 100 : [...SNAPS].reverse().find(x => x < now - 1e-9) ?? 0;
    commit(next);
  });
  // แตะตัวเลขเพื่อพิมพ์ยอดเอง
  $$('[data-amt]', box).forEach(btn => btn.addEventListener('click', () => {
    const amountS = toS(parseAmount(d.amount) || 0);
    if (!(amountS > 0)) { toast('กรุณาใส่จำนวนเงินก่อน'); $('#amount', root.closest('main') || document)?.focus(); return; }
    const side = btn.dataset.amt;
    const [l, r] = splitS(amountS, getPct());
    const input = document.createElement('input');
    input.className = 'amt-input num';
    input.inputMode = 'decimal';
    input.value = String(fromS(side === 'L' ? l : r));
    input.style.color = btn.style.color;
    btn.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      const v = parseAmount(input.value);
      if (!ok || isNaN(v)) { commit(getPct()); return; }
      const x = Math.max(0, Math.min(amountS, toS(v)));
      const leftS = side === 'L' ? x : amountS - x; // อีกคน = ยอดที่เหลือ
      commit((leftS / amountS) * 100);
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') finish(false); });
  }));
}

function bindDeps(page, d, redraw) {
  if (twoMode(d) && d.type === 'expense') {
    // สัดส่วนเปลี่ยน → สมาชิกที่เกี่ยวข้องอาจเปลี่ยน (100-0) จึงวาดทั้งฟอร์มใหม่
    bindSlider(page, d, 'share', pct => { d.leftPct = pct; applyPct(d); (redraw || (() => drawDeps(page, d)))(); });
    bindSlider(page, d, 'pay', pct => { d.payLeftPct = pct; drawDeps(page, d); });
  }
  $$('[data-preset]', page).forEach(b => b.onclick = () => {
    if (b.dataset.preset === 'equal') d.percents = equalPercents(d.memberIds);
    else { const [a, c] = b.dataset.preset.split(':').map(Number); d.percents = { [d.memberIds[0]]: a, [d.memberIds[1]]: c }; }
    drawDeps(page, d);
  });
  $$('[data-pct]', page).forEach(inp => {
    inp.onchange = () => {
      const v = Math.max(0, Math.min(100, Number(inp.value.replace(',', '.')) || 0));
      d.percents[inp.dataset.pct] = Math.round(v * 100) / 100;
      if (d.memberIds.length === 2) { const other = d.memberIds.find(x => x !== inp.dataset.pct); d.percents[other] = Math.round((100 - v) * 100) / 100; }
      drawDeps(page, d);
    };
  });
  $$('[data-pot]', page).forEach(b => b.onclick = () => { d.payerMode = 'pot'; d.potId = b.dataset.pot; drawDeps(page, d); });
  $$('[data-payer]', page).forEach(b => b.onclick = () => {
    if (b.dataset.payer === 'multi') { d.payerMode = 'multi'; d.payAuto = true; if (d.payLeftPct === undefined || d.payLeftPct === null) d.payLeftPct = 50; }
    else { d.payerMode = 'single'; d.payer = b.dataset.payer; }
    drawDeps(page, d);
  });
  $$('[data-pay]', page).forEach(inp => inp.onchange = () => { d.payAuto = false; d.payAmounts[inp.dataset.pay] = inp.value.replace(/[^\d.]/g, ''); drawDeps(page, d); });
  $('[data-pay-equal]', page)?.addEventListener('click', () => { d.payAuto = true; drawDeps(page, d); });
  $$('[data-fill]', page).forEach(b => b.onclick = () => {
    const id = b.dataset.fill;
    d.payAuto = false;
    const others = Object.entries(d.payAmounts).filter(([k]) => k !== id).reduce((s, [, v]) => s + toS(v), 0);
    d.payAmounts[id] = String(Math.max(0, fromS(toS(d.amount) - others)));
    drawDeps(page, d);
  });
}

function randomColor() {
  const c = ['#F97316', '#0EA5E9', '#8B5CF6', '#14B8A6', '#EC4899', '#6366F1', '#EAB308', '#84CC16', '#06B6D4', '#F43F5E'];
  return c[Math.floor(Math.random() * c.length)];
}

function quickCreate(title, placeholder, save, after) {
  const s = openSheet(`<h3 class="sheet-title">${esc(title)}</h3>
    <input class="input" id="qc-name" placeholder="${esc(placeholder)}" maxlength="60">
    <p class="err" id="qc-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="qc-save">เพิ่ม</button></div>`);
  setTimeout(() => $('#qc-name', s.el)?.focus(), 250);
  $('#qc-save', s.el).onclick = e => busy(e.currentTarget, async () => {
    const name = $('#qc-name', s.el).value.trim();
    if (!name) { $('#qc-err', s.el).textContent = 'กรุณาใส่ชื่อ'; return; }
    try { await save(name); s.close(); after(); } catch (err) { $('#qc-err', s.el).textContent = err.message; }
  });
}

function validate(d) {
  const amount = parseAmount(d.amount);
  if (!(amount > 0)) return 'กรุณากรอกจำนวนเงินให้ถูกต้อง (ทศนิยมไม่เกิน 2 ตำแหน่ง)';
  if (!d.category_id) return 'กรุณาเลือกหัวข้อหลัก';
  if (!d.date) return 'กรุณาเลือกวันที่';
  if (!d.memberIds.length) return 'กรุณาเลือกสมาชิกที่เกี่ยวข้องอย่างน้อย 1 คน';
  if (d.type === 'expense') {
    if (d.memberIds.length > 1) {
      const sum = d.memberIds.reduce((s, id) => s + (Number(d.percents[id]) || 0), 0);
      if (Math.abs(sum - 100) > 0.001) return 'ผลรวมเปอร์เซ็นต์ต้องเท่ากับ 100%';
    }
    if (d.payerMode === 'multi') {
      for (const v of Object.values(d.payAmounts)) if (v && isNaN(parseAmount(v))) return 'ยอดที่ผู้จ่ายแต่ละคนจ่ายไม่ถูกต้อง';
    }
    if (d.payerMode === 'pot') {
      const pot = state.idx.goal?.[d.potId];
      if (!pot) return 'ไม่พบกระปุกที่เลือก';
      const orig = d.mode === 'edit' && d.origPotId === d.potId ? d.origAmount : 0;
      if (pot.kind !== 'wallet' && amount > Number(pot.saved_amount) + orig) return `เงินในกระปุก "${pot.name}" ไม่พอ (มี ${money(Number(pot.saved_amount) + orig)} บาท)`;
    }
    if (!currentPayers({ ...d, amount }).ok) return d.payerMode === 'single' ? 'กรุณาเลือกว่าใครเป็นคนจ่าย' : 'ยอดที่แต่ละคนจ่ายรวมกันต้องเท่ากับยอดรายการ';
  }
  return '';
}

function buildPayload(d) {
  const amount = parseAmount(d.amount);
  if (d.type === 'expense' && twoMode(d) && d.leftPct !== null && d.leftPct !== undefined) applyPct(d);
  const p = {
    transaction: {
      transaction_id: d.txId, type: d.type, category_id: d.category_id, subcategory_id: d.subcategory_id, title: d.title.trim(),
      amount, date: d.date, note: d.note.trim(), tag_ids: d.tagIds, image_ids: [], goal_id: d.goal_id || '',
      paid_from_pot_id: d.type === 'expense' && d.payerMode === 'pot' ? d.potId : ''
    },
    members: d.memberIds.map(id => ({ member_id: id, percent: d.type === 'expense' ? (d.memberIds.length === 1 ? 100 : Number(d.percents[id])) : '' })),
    payers: d.type === 'expense' ? currentPayers({ ...d, amount }).payers : []
  };
  if (d.mode === 'edit') p.expected_version = d.expected_version;
  return p;
}

function review(page, d) {
  const err = validate(d);
  $('#form-err', page).textContent = err;
  if (err) { $('#form-err', page).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  const p = buildPayload(d);
  const t = p.transaction;
  const isExp = t.type === 'expense';
  const shares = isExp ? splitShares(t.amount, p.members) : [];
  const pairs = isExp && !t.paid_from_pot_id ? computeDebtPairs(shares, p.payers) : [];
  const s = openSheet(`
    <h3 class="sheet-title">ตรวจสอบก่อนบันทึก</h3>
    <div class="hero-amt num ${isExp ? 'expense' : 'income'}">${isExp ? '-' : '+'}${baht(t.amount)}</div>
    <div class="center muted">${isExp ? 'รายจ่าย' : 'รายรับ'}</div>
    <div class="card" style="margin-top:12px">
      <div class="kv"><span class="k">หมวดหมู่</span><span class="v">${esc(cat(t.category_id)?.name)}${t.subcategory_id ? ' › ' + esc(cat(t.subcategory_id)?.name) : ''}</span></div>
      <div class="kv"><span class="k">ชื่อรายการ</span><span class="v">${esc(t.title || cat(t.subcategory_id)?.name || cat(t.category_id)?.name)}</span></div>
      <div class="kv"><span class="k">วันที่</span><span class="v">${esc(dmy(t.date))}</span></div>
      ${isExp ? shares.map(x => `<div class="kv"><span class="k">${esc(memberName(x.member_id))} รับผิดชอบ</span><span class="v num">${x.percent}% = ${baht(x.share, { decimals: 2 })}</span></div>`).join('')
        : `<div class="kv"><span class="k">สมาชิก</span><span class="v">${p.members.map(m => esc(memberName(m.member_id))).join(', ')}</span></div>`}
      ${isExp ? `<div class="kv"><span class="k">ผู้จ่ายเงินจริง</span><span class="v">${t.paid_from_pot_id ? `จ่ายจากกระปุก ${esc(state.idx.goal?.[t.paid_from_pot_id]?.icon || '')} ${esc(state.idx.goal?.[t.paid_from_pot_id]?.name || '')}` : p.payers.map(x => `${esc(memberName(x.member_id))} ${baht(x.amount)}`).join('<br>')}</span></div>` : ''}
      ${t.tag_ids.length ? `<div class="kv"><span class="k">Tag</span><span class="v">${t.tag_ids.map(id => '#' + esc(tag(id)?.name)).join(' ')}</span></div>` : ''}
      ${t.note ? `<div class="kv"><span class="k">รายละเอียด</span><span class="v">${esc(t.note)}</span></div>` : ''}
      ${d.images.length ? `<div class="kv"><span class="k">รูปภาพ</span><span class="v">${d.images.length} รูป</span></div>` : ''}
    </div>
    ${isExp ? (pairs.length ? `<div class="debt-preview">${pairs.map(x => `${esc(memberName(x.debtor))}ต้องคืนเงินให้${esc(memberName(x.creditor))} ${baht(x.amount)}`).join('<br>')}</div>` : `<div class="debt-preview none">ไม่เกิดหนี้ระหว่างสมาชิก</div>`) : ''}
    <p class="err" id="rv-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>แก้ไข</button><button class="btn ${isExp ? 'btn-primary' : 'btn-income'}" id="confirm-save">${icon('check')} ยืนยันบันทึก</button></div>`);
  $('#confirm-save', s.el).onclick = e => { e.currentTarget.disabled = true; submit(d, p, s); };
}

/** ปิดหน้าทันที แล้วบันทึกต่อเบื้องหลัง (ป้าย "กำลังบันทึก" มุมขวาบน) */
async function submit(d, p, sheet) {
  sheet.close();
  state.formDraft = null;
  if (d.mode === 'create') {
    go('/home', { replace: true });
    const res = await api.saveTransactionQueued(p, d.images);
    toast(res.offline ? 'ออฟไลน์: บันทึกไว้ในเครื่องแล้ว จะส่งให้อัตโนมัติเมื่อออนไลน์' : 'รับคำสั่งแล้ว กำลังบันทึก…', 'info', res.offline ? 4500 : 1600);
    return;
  }
  if (d.mode === 'goal') {
    go('/goal/' + d.goal_id, { replace: true });
    api.background('จ่ายเป้าหมาย', async () => {
      p.transaction.image_ids = await api.uploadImages(d.images);
      return api.call('payGoal', { goal_id: d.goal_id, expected_version: Number(d.goal.version), ...p });
    }, { success: 'จ่ายเป้าหมายและบันทึกรายจ่ายแล้ว' }).catch(() => {});
    return;
  }
  go('/tx/' + d.txId, { replace: true });
  api.background('บันทึกการแก้ไข', async () => {
    p.transaction.image_ids = await api.uploadImages(d.images);
    let res = await api.call('saveTransaction', p);
    if (res.needs_confirm) {
      if (!(await confirmDialog(res.message, { title: 'รายการนี้มีการชำระหนี้แล้ว', ok: 'ยืนยันการแก้ไข' }))) { toast('ยกเลิกการแก้ไขแล้ว'); return res; }
      res = await api.call('saveTransaction', { ...p, confirm: true });
    }
    return res;
  }, { success: 'บันทึกการแก้ไขแล้ว' }).catch(() => {});
}
