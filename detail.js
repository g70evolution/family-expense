import { $, $$, esc, icon, money, baht, dmy, dmyTime, openSheet, confirmDialog, toast, busy } from '../util.js';
import { state, enrich, txTitle, memberName, userLabel, canEdit, tag, emit } from '../store.js';
import * as api from '../api.js';
import { tagPills } from '../components.js';
import { go } from '../app.js';
import { openDebtPay } from './debts.js';

const imgCache = new Map();
export function loadImage(id) {
  if (!imgCache.has(id)) {
    imgCache.set(id, api.call('getImage', { image_id: id }).then(r => `data:${r.mime};base64,${r.base64}`).catch(e => { imgCache.delete(id); throw e; }));
  }
  return imgCache.get(id);
}

export function openTx(id, pending) {
  if (!pending) return go('/tx/' + id);
  const item = state.outbox.find(o => o.id === id);
  if (!item) return;
  const t = item.payload.transaction;
  const s = openSheet(`<h3 class="sheet-title">รายการรอซิงก์</h3>
    <p class="muted">${esc(t.title || 'รายการใหม่')} · ${baht(t.amount)} · ${esc(dmy(t.date))}<br>บันทึกไว้ในเครื่องตอนออฟไลน์ จะส่งขึ้น Google Sheets อัตโนมัติเมื่อออนไลน์</p>
    <div class="btn-row"><button class="btn btn-danger" id="pd-del">ลบออกจากคิว</button><button class="btn btn-primary" id="pd-send">ส่งตอนนี้</button></div>`);
  $('#pd-send', s.el).onclick = e => busy(e.currentTarget, async () => { await api.flushOutbox(); s.close(); });
  $('#pd-del', s.el).onclick = async () => {
    if (await confirmDialog('ลบรายการนี้ออกจากคิว? รายการจะไม่ถูกบันทึก', { danger: true, ok: 'ลบ' })) { await api.discardOutboxItem(id); s.close(); }
  };
}

export function renderDetail(page, params) {
  const raw = state.idx.tx?.[params[0]];
  if (!raw) { page.innerHTML = '<div class="card empty">ไม่พบรายการนี้ (อาจถูกลบแล้ว)</div>'; return { title: 'รายละเอียด' }; }
  const t = enrich(raw);
  const isExp = t.type === 'expense';
  const editable = canEdit(raw);
  const goal = t.goal_id ? state.idx.goal?.[t.goal_id] : null;
  const debts = t.debts.filter(d => d.status !== 'cancelled');

  page.innerHTML = `
    <div class="card">
      <div class="center muted small">${isExp ? 'รายจ่าย' : 'รายรับ'} · ${esc(dmy(t.date))}</div>
      <div class="hero-amt num ${isExp ? 'expense' : 'income'}">${isExp ? '-' : '+'}${baht(t.amount)}</div>
      <div class="center" style="font-weight:700;font-size:18px">${esc(txTitle(t))}</div>
      <div class="center muted">${esc(t.main?.name || '')}${t.sub ? ' › ' + esc(t.sub.name) : ''}${t.main?.status === 'inactive' ? ' (หมวดปิดใช้งาน)' : ''}</div>
      ${t.tagIds.length ? `<div class="center" style="margin-top:6px">${tagPills(t.tagIds)}</div>` : ''}
    </div>

    <div class="section-title"><h2>${isExp ? 'การแบ่งค่าใช้จ่าย' : 'สมาชิกที่เกี่ยวข้อง'}</h2></div>
    <div class="card">
      ${t.members.map(m => `<div class="kv"><span class="k">${esc(memberName(m.member_id))}</span><span class="v num">${isExp ? `${Number(m.percent)}% = <b>${baht(m.share_amount, { decimals: 2 })}</b>` : 'เกี่ยวข้อง'}</span></div>`).join('')}
      ${isExp ? `<div class="kv"><span class="k">ผู้จ่ายเงินจริง</span><span class="v">${t.paid_from_pot_id ? `<button class="link-btn" id="go-pot">จ่ายจากกระปุก ${esc(state.idx.goal?.[t.paid_from_pot_id]?.icon || '')} ${esc(state.idx.goal?.[t.paid_from_pot_id]?.name || '(ถูกลบ)')}</button>` : t.payers.map(p => `${esc(memberName(p.member_id))} ${baht(p.paid_amount)}`).join('<br>') || '-'}</span></div>` : ''}
    </div>

    ${isExp && !t.paid_from_pot_id ? `<div class="section-title"><h2>หนี้จากรายการนี้</h2></div>
    <div class="card">${debts.length ? debts.map(d => {
      const paid = (state.idx.payByDebt?.[d.debt_id] || []).reduce((s, p) => s + Number(p.amount), 0);
      return `<div class="kv"><span class="k">${esc(memberName(d.debtor_member_id))} → ${esc(memberName(d.creditor_member_id))}${d.kind === 'refund' ? '<br><span class="tiny">(คืนเงินส่วนที่ชำระเกิน)</span>' : ''}</span>
        <span class="v"><span class="status ${d.status}">${d.status === 'paid' ? 'ชำระแล้ว' : 'ค้าง ' + money(d.outstanding_amount)}</span>
        <div class="tiny muted">หนี้ ${money(d.original_amount)} · ชำระแล้ว ${money(paid)}</div>
        ${d.status === 'open' ? `<button class="btn btn-soft btn-sm" data-pay-debt="${esc(d.debt_id)}" style="margin-top:6px">ชำระ</button>` : ''}</span></div>`;
    }).join('') : '<div class="small muted">ไม่เกิดหนี้ระหว่างสมาชิก</div>'}</div>` : ''}

    ${goal ? `<div class="card" style="margin-top:12px"><div class="kv"><span class="k">เชื่อมกับเป้าหมาย</span><span class="v"><button class="link-btn" id="go-goal">${esc(goal.name)}</button></span></div></div>` : ''}

    ${t.note ? `<div class="section-title"><h2>รายละเอียดเพิ่มเติม</h2></div><div class="card" style="white-space:pre-wrap">${esc(t.note)}</div>` : ''}

    ${t.imageIds.length ? `<div class="section-title"><h2>รูปภาพ (${t.imageIds.length})</h2></div>
      <div class="photo-grid">${t.imageIds.map((id, i) => `<button class="ph" data-ph="${i}">กำลังโหลด…</button>`).join('')}</div>` : ''}

    <div class="section-title"><h2>ข้อมูลการบันทึก</h2></div>
    <div class="card small">
      <div class="kv"><span class="k">ผู้บันทึก</span><span class="v">${esc(userLabel(t.created_by))}</span></div>
      <div class="kv"><span class="k">สร้างเมื่อ</span><span class="v">${esc(dmyTime(t.created_at))}</span></div>
      ${Number(t.version) > 1 ? `<div class="kv"><span class="k">แก้ไขล่าสุด</span><span class="v">${esc(userLabel(t.updated_by))} · ${esc(dmyTime(t.updated_at))}</span></div>` : ''}
      <button class="link-btn" id="show-audit">ดูประวัติการแก้ไข</button>
      <div id="audit"></div>
    </div>

    ${editable ? `<div class="btn-row"><button class="btn btn-ghost" id="del" style="color:var(--expense)">${icon('trash')} ลบ</button>
      <button class="btn btn-primary" id="edit">${icon('edit')} แก้ไข</button></div>` : `<p class="hint center">คุณไม่มีสิทธิ์แก้ไขรายการที่ผู้อื่นบันทึก</p>`}`;

  $('#go-goal', page)?.addEventListener('click', () => go('/goal/' + goal.goal_id));
  $('#go-pot', page)?.addEventListener('click', () => go('/goal/' + t.paid_from_pot_id));
  $$('[data-pay-debt]', page).forEach(b => b.onclick = () => openDebtPay({ debt: state.idx.debt[b.dataset.payDebt] }));
  $$('[data-ph]', page).forEach(b => {
    const id = t.imageIds[Number(b.dataset.ph)];
    loadImage(id).then(url => { b.textContent = ''; b.style.backgroundImage = `url(${url})`; b.onclick = () => openSheet(`<img src="${url}" style="width:100%;border-radius:14px" alt="">`, { tall: true }); })
      .catch(() => { b.textContent = 'โหลดรูปไม่ได้'; });
  });
  $('#show-audit', page).onclick = e => busy(e.currentTarget, async () => {
    const ids = [t.transaction_id, ...t.debts.map(d => d.debt_id)];
    const res = await api.call('getAudit', { entity_ids: ids });
    $('#audit', page).innerHTML = res.logs.length ? res.logs.map(l => `<div class="audit-item"><b>${esc(auditLabel(l))}</b> · ${esc(l.user_email)}<br><span class="muted">${esc(dmyTime(l.at))}</span>${auditDiff(l)}</div>`).join('') : '<p class="muted">ไม่มีประวัติ</p>';
    $('#show-audit', page)?.remove();
  });
  $('#edit', page)?.addEventListener('click', () => go('/edit/' + t.transaction_id));
  $('#del', page)?.addEventListener('click', async () => {
    const hasDebt = debts.length > 0;
    if (!(await confirmDialog(`ลบรายการ "${txTitle(t)}" ${baht(t.amount)}?${hasDebt ? '\nหนี้ที่เกิดจากรายการนี้จะถูกปรับตามไปด้วย' : ''}`, { danger: true, ok: 'ลบรายการ', title: 'ยืนยันการลบ' }))) return;
    // ซ่อนรายการทันที แล้วลบเบื้องหลัง
    const unhide = () => { state.hiddenTx.delete(t.transaction_id); emit('data'); };
    state.hiddenTx.add(t.transaction_id);
    go('/history', { replace: true });
    api.background('ลบรายการ', async () => {
      let res = await api.call('deleteTransaction', { transaction_id: t.transaction_id, expected_version: Number(t.version) });
      if (res.needs_confirm) {
        if (!(await confirmDialog(res.message, { danger: true, ok: 'ยืนยันการลบ', title: 'มีการชำระหนี้แล้ว' }))) { unhide(); toast('ยกเลิกการลบแล้ว'); return res; }
        res = await api.call('deleteTransaction', { transaction_id: t.transaction_id, expected_version: Number(t.version), confirm: true });
      }
      state.hiddenTx.delete(t.transaction_id);
      return res;
    }, { success: 'ลบรายการแล้ว', onError: unhide }).catch(() => {});
  });
  return { title: 'รายละเอียด' };
}

function auditLabel(l) {
  const ent = { Transaction: 'รายการ', Debt: 'หนี้', DebtPayment: 'ชำระหนี้' }[l.entity] || l.entity;
  const act = { create: 'สร้าง', update: 'แก้ไข', delete: 'ลบ', recalculate: 'คำนวณใหม่', void: 'ยกเลิก' }[l.action] || l.action;
  return `${act}${ent}`;
}

function auditDiff(l) {
  if (l.entity !== 'Transaction' || l.action !== 'update') return '';
  try {
    const b = JSON.parse(l.before_json).transaction, a = JSON.parse(l.after_json).transaction;
    const fields = { amount: 'จำนวนเงิน', title: 'ชื่อ', date: 'วันที่', note: 'รายละเอียด', category_id: 'หมวดหลัก', subcategory_id: 'หมวดย่อย', tag_ids: 'Tag' };
    const ch = Object.keys(fields).filter(k => String(b[k] ?? '') !== String(a[k] ?? ''));
    const fmt = (k, v) => k === 'category_id' || k === 'subcategory_id' ? (state.idx.cat?.[v]?.name || '-') : k === 'date' ? dmy(v) : k === 'tag_ids' ? (JSON.parse(v || '[]').map(id => tag(id)?.name).join(', ') || '-') : (v || '-');
    const bm = JSON.parse(l.before_json), am = JSON.parse(l.after_json);
    const sp = x => x.members.map(m => `${memberName(m.member_id)} ${m.percent}%`).join(' / ') + ' · จ่าย: ' + x.payers.map(p => `${memberName(p.member_id)} ${p.paid_amount}`).join(', ');
    const extra = sp(bm) !== sp(am) ? `<br>การแบ่ง/ผู้จ่าย: ${esc(sp(bm))} → ${esc(sp(am))}` : '';
    return (ch.length ? '<br>' + ch.map(k => `${fields[k]}: ${esc(fmt(k, b[k]))} → ${esc(fmt(k, a[k]))}`).join('<br>') : '') + extra;
  } catch (e) { return ''; }
}
