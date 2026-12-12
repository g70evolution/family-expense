import { $, $$, esc, icon, money, baht, uuid, toS, fromS, todayISO, dmy, openSheet, confirmDialog, toast, busy, resizeImage } from '../util.js';
import { state, debtPairs, debtSourceTx, memberName, txTitle, userLabel } from '../store.js';
import * as api from '../api.js';
import { debtSentence } from '../components.js';
import { go } from '../app.js';
import { loadImage } from './detail.js';

let tab = 'open';

export function renderDebts(page) {
  const pairs = debtPairs();
  const d = state.data;
  const active = pairs.filter(p => p.outstanding > 0 || p.paid > 0);
  page.innerHTML = `
    ${active.length ? '' : `<div class="card center"><div style="font-size:40px">🎉</div><b>ไม่มีหนี้ค้างระหว่างสมาชิก</b>
      <p class="small muted">เมื่อมีคนจ่ายเงินแทนกัน ระบบจะคำนวณหนี้ให้อัตโนมัติจากหน้าเพิ่มรายการ</p></div>`}
    ${active.map(p => pairCard(p)).join('')}
    <div class="seg" style="margin-top:16px"><button data-tab="open" class="${tab === 'open' ? 'on' : ''}">หนี้ค้างชำระ</button><button data-tab="history" class="${tab === 'history' ? 'on' : ''}">ประวัติการชำระ</button></div>
    <div id="debt-body">${tab === 'open' ? openList(pairs) : historyList(d)}</div>`;

  $$('[data-tab]', page).forEach(b => b.onclick = () => { tab = b.dataset.tab; renderDebts(page); });
  $$('[data-pair-pay]', page).forEach(b => b.onclick = () => {
    const [debtor, creditor] = b.dataset.pairPay.split('|');
    openDebtPay({ debtor, creditor });
  });
  $$('[data-offset]', page).forEach(b => b.onclick = () => openOffset(pairs.find(p => `${p.a}|${p.b}` === b.dataset.offset)));
  $$('[data-debt]', page).forEach(b => b.onclick = () => openDebtPay({ debt: state.idx.debt[b.dataset.debt] }));
  $$('[data-src]', page).forEach(b => b.onclick = e => { e.stopPropagation(); go('/tx/' + b.dataset.src); });
  $$('[data-void]', page).forEach(b => b.onclick = () => voidPayment(b.dataset.void));
  $$('[data-proof]', page).forEach(b => b.onclick = () => loadImage(b.dataset.proof).then(url => openSheet(`<img src="${url}" style="width:100%;border-radius:14px" alt="หลักฐาน">`, { tall: true })).catch(e => toast(e.message, 'error')));
  return { title: 'เคลียร์หนี้', back: true };
}

function pairCard(p) {
  const debtor = p.net > 0 ? p.a : p.b, creditor = p.net > 0 ? p.b : p.a;
  return `<div class="card">
    <div class="center"><div class="muted small">ยอดหนี้สุทธิหลังหักลบกัน</div>
      <div style="font-size:21px;font-weight:800;margin:4px 0" class="${p.net ? 'expense' : 'income'}">${esc(debtSentence(p))}</div></div>
    <div class="kv"><span class="k">${esc(memberName(p.b))}ต้องได้รับจาก${esc(memberName(p.a))}</span><span class="v num">${baht(p.ab)}</span></div>
    <div class="kv"><span class="k">${esc(memberName(p.a))}ต้องได้รับจาก${esc(memberName(p.b))}</span><span class="v num">${baht(p.ba)}</span></div>
    <div class="kv"><span class="k">ยอดหนี้ทั้งหมดที่ยังไม่ชำระ</span><span class="v num">${baht(p.outstanding)}</span></div>
    <div class="kv"><span class="k">ยอดที่ชำระแล้ว (โอนจริง)</span><span class="v num income">${baht(p.paid)}</span></div>
    ${p.outstanding > 0 ? `<div class="btn-row">
      ${p.ab > 0 && p.ba > 0 ? `<button class="btn btn-soft" data-offset="${esc(p.a)}|${esc(p.b)}">เคลียร์ยอดสุทธิ</button>` : ''}
      <button class="btn btn-primary" data-pair-pay="${esc(debtor)}|${esc(creditor)}">${esc(memberName(debtor))}ชำระ</button></div>
      ${p.ab > 0 && p.ba > 0 ? `<p class="hint">มีหนี้ทั้งสองทิศทาง กด "เคลียร์ยอดสุทธิ" เพื่อหักลบกันก่อน แล้วค่อยชำระส่วนต่าง</p>` : ''}` : ''}
  </div>`;
}

function openList(pairs) {
  const groups = [];
  pairs.forEach(p => {
    if (p.openAB.length) groups.push({ debtor: p.a, creditor: p.b, list: p.openAB, total: p.ab });
    if (p.openBA.length) groups.push({ debtor: p.b, creditor: p.a, list: p.openBA, total: p.ba });
  });
  if (!groups.length) return '<div class="card empty" style="margin-top:12px">ไม่มีหนี้ค้างชำระ</div>';
  return groups.map(g => `
    <div class="list-day"><span>${esc(memberName(g.debtor))}ต้องคืนเงินให้${esc(memberName(g.creditor))}</span><span class="num expense">${baht(g.total)}</span></div>
    <div class="list">${g.list.slice().sort((a, b) => (debtSourceTx(a)?.date || '').localeCompare(debtSourceTx(b)?.date || '')).map(d => {
      const t = debtSourceTx(d);
      return `<button class="tx-row" data-debt="${esc(d.debt_id)}">
        <div class="tx-main"><div class="tx-title">${esc(t ? txTitle(t) : 'รายการถูกลบ')}${d.kind === 'refund' ? ' <span class="status open">คืนเงิน</span>' : ''}</div>
        <div class="tx-sub">${t ? esc(dmy(t.date)) + ' · ยอดรายการ ' + money(t.amount) : 'คืนเงินส่วนที่ชำระไปแล้วของรายการที่ถูกลบ'}${toS(d.outstanding_amount) !== toS(d.original_amount) ? ` · หนี้เดิม ${money(d.original_amount)}` : ''}</div>
        ${t ? `<span class="link-btn small" data-src="${esc(t.transaction_id)}" role="link">ดูรายการต้นทาง</span>` : ''}</div>
        <div class="tx-amt num expense">${money(d.outstanding_amount)}</div></button>`;
    }).join('')}</div>`).join('');
}

function historyList(d) {
  const pays = (d.debt_payments || []).slice();
  const groups = {};
  pays.forEach(p => {
    const k = p.group_id || p.debt_payment_id;
    if (!groups[k]) groups[k] = { key: k, rows: [], first: p };
    groups[k].rows.push(p);
  });
  const settlements = Object.fromEntries((d.debt_settlements || []).map(s => [s.settlement_id, s]));
  const list = Object.values(groups).sort((a, b) => b.first.payment_date.localeCompare(a.first.payment_date) || String(b.first.created_at).localeCompare(String(a.first.created_at)));
  if (!list.length) return '<div class="card empty" style="margin-top:12px">ยังไม่มีประวัติการชำระ</div>';
  return `<div class="list" style="margin-top:12px">${list.map(g => {
    const p = g.first;
    const isOffset = p.method === 'offset';
    const st = isOffset ? settlements[p.settlement_id] : null;
    const voided = p.status === 'voided';
    const total = isOffset ? Number(st?.amount || 0) : g.rows.reduce((s, r) => s + Number(r.amount), 0);
    const items = g.rows.map(r => debtSourceTx(state.idx.debt[r.debt_id] || {})).filter(Boolean).map(t => txTitle(t));
    return `<div class="tx-row" style="align-items:flex-start">
      <div class="tx-main">
        <div class="tx-title">${isOffset ? `หักลบหนี้ ${esc(memberName(st?.debtor_member_id))} ⇄ ${esc(memberName(st?.creditor_member_id))}` : `${esc(memberName(p.payer_member_id))} → ${esc(memberName(p.receiver_member_id))}`}
          ${voided ? '<span class="status voided">ยกเลิกแล้ว</span>' : ''}</div>
        <div class="tx-sub">${esc(dmy(p.payment_date))} · บันทึกโดย ${esc(userLabel(p.created_by))}</div>
        ${isOffset ? `<div class="tiny muted">หักลบกันฝั่งละ ${money(total)} · ยอดสุทธิคงเหลือหลังหักลบ ${money(st?.net_amount)}</div>` : `<div class="tiny muted ellipsis">ตัดหนี้: ${esc([...new Set(items)].join(', ') || '-')}</div>`}
        ${p.note && !isOffset ? `<div class="tiny">${esc(p.note)}</div>` : ''}
        <div class="row" style="gap:12px;margin-top:4px">
          ${p.image_url ? `<button class="link-btn small" data-proof="${esc(p.image_url)}">ดูหลักฐาน</button>` : ''}
          ${!voided ? `<button class="link-btn small" style="color:var(--expense)" data-void="${esc(p.debt_payment_id)}">ยกเลิกรายการนี้</button>` : ''}
        </div>
      </div>
      <div class="tx-amt num ${voided ? 'muted' : 'income'}">${money(total)}</div></div>`;
  }).join('')}</div>`;
}

async function voidPayment(id) {
  if (!(await confirmDialog('ยกเลิกการชำระ/การหักลบนี้? ยอดหนี้คงเหลือจะกลับมาเหมือนก่อนชำระ (ประวัติยังเก็บไว้เป็น "ยกเลิกแล้ว")', { danger: true, ok: 'ยกเลิกการชำระ' }))) return;
  try { await api.call('voidDebtPayment', { debt_payment_id: id }); toast('ยกเลิกแล้ว', 'success'); } catch (e) { toast(e.message, 'error'); }
}

/** ชำระหนี้: { debt } = รายการเดียว, { debtor, creditor } = ไล่ตัดหลายรายการ (เก่าสุดก่อน) */
export function openDebtPay({ debt, debtor, creditor }) {
  if (debt) { debtor = debt.debtor_member_id; creditor = debt.creditor_member_id; }
  const pair = debtPairs().find(p => (p.a === debtor && p.b === creditor) || (p.a === creditor && p.b === debtor));
  const max = debt ? Number(debt.outstanding_amount) : (pair ? (pair.a === debtor ? pair.ab : pair.ba) : 0);
  if (!(max > 0)) { toast('ไม่มียอดค้างชำระ'); return; }
  const t = debt ? debtSourceTx(debt) : null;
  const groupId = uuid();
  let mode = 'full', image = null;
  const s = openSheet(`
    <h3 class="sheet-title">ชำระหนี้</h3>
    <p class="muted" style="margin-top:0">${esc(memberName(debtor))} ชำระให้ ${esc(memberName(creditor))}${t ? ` · ${esc(txTitle(t))}` : ' · ไล่ตัดจากรายการเก่าสุดก่อน'}</p>
    <div class="card center"><div class="muted small">ยอดหนี้คงเหลือ</div><div class="hero-amt num expense" style="font-size:28px">${baht(max, { decimals: 2 })}</div></div>
    <div class="seg" style="margin-top:12px"><button data-mode="full" class="on">ชำระทั้งหมด</button><button data-mode="part">ชำระบางส่วน</button></div>
    <div class="field"><label>จำนวนเงินที่ชำระ</label><input class="input num" id="pay-amt" inputmode="decimal" value="${max}" readonly></div>
    <div class="field"><label>วันที่ชำระ</label><input class="input" id="pay-date" type="date" value="${todayISO()}"></div>
    <div class="field"><label>รายละเอียดเพิ่มเติม</label><input class="input" id="pay-note" placeholder="เช่น โอนผ่าน PromptPay" maxlength="500"></div>
    <div class="field"><span class="field-label">หลักฐานการโอน</span><div class="thumbs" id="proof"><label class="thumb add-photo">${icon('camera')}<input type="file" accept="image/*" id="proof-file" hidden></label></div></div>
    <p class="hint" id="remain"></p><p class="err" id="pay-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-income" id="pay-ok">${icon('check')} ยืนยันการชำระ</button></div>`);
  const amt = $('#pay-amt', s.el);
  const updRemain = () => {
    const v = Number(amt.value) || 0;
    $('#remain', s.el).textContent = v > 0 && v <= max ? `คงเหลือหลังชำระ ${money(fromS(toS(max) - toS(v)), { decimals: 2 })} บาท` : '';
  };
  $$('[data-mode]', s.el).forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    $$('[data-mode]', s.el).forEach(x => x.classList.toggle('on', x === b));
    amt.readOnly = mode === 'full';
    amt.value = mode === 'full' ? max : '';
    if (mode === 'part') amt.focus();
    updRemain();
  });
  amt.oninput = updRemain;
  updRemain();
  $('#proof-file', s.el).onchange = async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    image = await resizeImage(f);
    $('#proof', s.el).innerHTML = `<div class="thumb" style="background-image:url(${image})"><button type="button" id="rm-proof">${icon('x')}</button></div>`;
    $('#rm-proof', s.el).onclick = () => { image = null; $('#proof', s.el).innerHTML = '<span class="small muted">ลบรูปแล้ว</span>'; };
  };
  $('#pay-ok', s.el).onclick = e => busy(e.currentTarget, async () => {
    const v = String(amt.value).trim();
    const err = $('#pay-err', s.el);
    if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) { err.textContent = 'กรุณากรอกจำนวนเงินให้ถูกต้อง'; return; }
    if (toS(v) > toS(max)) { err.textContent = `ห้ามชำระเกินยอดหนี้คงเหลือ (${money(max, { decimals: 2 })} บาท)`; return; }
    try {
      const imageIds = image ? await api.uploadImages([{ dataUrl: image }]) : [];
      await api.call('payDebt', {
        group_id: groupId, debt_id: debt ? debt.debt_id : undefined, debtor_member_id: debtor, creditor_member_id: creditor,
        amount: Number(v), payment_date: $('#pay-date', s.el).value || todayISO(), note: $('#pay-note', s.el).value, image_id: imageIds[0] || ''
      });
      s.close();
      toast(toS(v) === toS(max) ? 'ชำระครบแล้ว' : 'บันทึกการชำระแล้ว', 'success');
    } catch (ex) { err.textContent = ex.message; }
  });
}

function openOffset(p) {
  const off = Math.min(p.ab, p.ba);
  const net = Math.abs(p.ab - p.ba);
  const debtor = p.ab > p.ba ? p.a : p.b, creditor = debtor === p.a ? p.b : p.a;
  const sid = uuid();
  const s = openSheet(`
    <h3 class="sheet-title">เคลียร์ยอดสุทธิ</h3>
    <div class="card">
      <div class="kv"><span class="k">${esc(memberName(p.a))}ติดหนี้${esc(memberName(p.b))}</span><span class="v num">${baht(p.ab)}</span></div>
      <div class="kv"><span class="k">${esc(memberName(p.b))}ติดหนี้${esc(memberName(p.a))}</span><span class="v num">${baht(p.ba)}</span></div>
      <div class="kv"><span class="k">หักลบกันฝั่งละ</span><span class="v num"><b>${baht(off)}</b></span></div>
    </div>
    <div class="debt-preview" style="margin-top:12px">หลังหักลบ: ${net ? `${esc(memberName(debtor))}ต้องคืนเงินให้${esc(memberName(creditor))} ${baht(net)}` : 'ไม่มีหนี้คงเหลือ'}</div>
    <p class="hint">ระบบจะบันทึกประวัติการหักลบ และปรับยอดค้างของหนี้แต่ละรายการ (ตัดรายการเก่าสุดก่อน) ประวัติหนี้ต้นทางไม่ถูกลบ</p>
    <div class="field"><label>หมายเหตุ</label><input class="input" id="off-note" maxlength="500"></div>
    <p class="err" id="off-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="off-ok">ยืนยันหักลบ</button></div>`);
  $('#off-ok', s.el).onclick = e => busy(e.currentTarget, async () => {
    try {
      await api.call('offsetDebts', { settlement_id: sid, member_a: p.a, member_b: p.b, settlement_date: todayISO(), note: $('#off-note', s.el).value, expected_offset: off });
      s.close();
      toast(`หักลบหนี้ ${money(off)} บาทแล้ว`, 'success');
    } catch (ex) { $('#off-err', s.el).textContent = ex.message; }
  });
}
