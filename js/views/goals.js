import { $, $$, esc, icon, money, baht, uuid, todayISO, dmy, dmyTime, openSheet, confirmDialog, toast, busy, splitShares, fromS } from '../util.js';
import { state, goalsSorted, goalHistory, members, memberName, userLabel, canEdit, parseArr } from '../store.js';
import * as api from '../api.js';
import { memberChip } from '../components.js';
import { go } from '../app.js';
import { startGoalPayForm, goalContributions } from './form.js';

/** ข้อความผู้ชำระของรายการสะสม เช่น "เจม 500 · ฉัตร 500" */
function contribText(h) {
  const cs = parseArr(h.contributions);
  if (!cs.length) return 'ไม่ระบุผู้ชำระ';
  return cs.map(c => `${memberName(c.member_id)} ${money(c.amount)}`).join(' · ');
}

const pctOf = g => Math.round((Number(g.saved_amount) / Number(g.target_amount)) * 100) || 0;

export function renderGoals(page) {
  const list = goalsSorted();
  const saving = list.filter(g => g.status === 'saving');
  const paid = list.filter(g => g.status === 'paid');
  page.innerHTML = `
    <button class="btn btn-primary btn-block" id="new-goal">${icon('plus')} สร้างเป้าหมายใหม่</button>
    <div class="section-title"><h2>กำลังเก็บ (${saving.length})</h2></div>
    ${saving.length ? saving.map(goalCard).join('') : '<div class="card empty">ยังไม่มีเป้าหมายที่กำลังเก็บ</div>'}
    ${paid.length ? `<div class="section-title"><h2>จ่ายแล้ว (${paid.length})</h2></div>${paid.map(goalCard).join('')}` : ''}
    <p class="hint center">เงินสะสมในเป้าหมายแยกจากรายจ่ายทั่วไป ไม่ถูกนับเป็นรายจ่ายซ้ำ</p>`;
  $('#new-goal', page).onclick = () => openGoalEditor();
  bindGoalButtons(page);
  return { title: 'เป้าหมายการเก็บเงิน' };
}

function goalCard(g) {
  const pct = pctOf(g);
  const remain = Math.max(0, Number(g.target_amount) - Number(g.saved_amount));
  const reached = Number(g.saved_amount) >= Number(g.target_amount);
  return `<div class="card goal-card ${g.status === 'paid' ? 'paid' : ''}">
    <button class="card-tap" style="background:none;padding:0" data-open-goal="${esc(g.goal_id)}">
      <div class="row between"><b style="font-size:17px" class="ellipsis">${esc(g.name)}</b>
        ${g.status === 'paid' ? '<span class="status paid">จ่ายแล้ว</span>' : reached ? '<span class="status paid">บรรลุเป้าหมาย 🎉</span>' : '<span class="status pending">กำลังเก็บ</span>'}</div>
      <div class="row between" style="margin-top:8px"><span class="num"><b>${money(g.saved_amount)}</b> / ${money(g.target_amount)} บาท</span><b class="num">${pct}%</b></div>
      <div class="progress ${reached ? 'done' : ''}" style="margin-top:8px"><div style="width:${Math.min(pct, 100)}%"></div></div>
      <div class="small muted" style="margin-top:6px">${reached ? 'ครบเป้าหมายแล้ว' : `ยังขาดอีก ${baht(remain)}`}${g.due_date ? ` · กำหนด ${esc(dmy(g.due_date))}` : ''}${g.status === 'paid' ? ` · จ่ายเมื่อ ${esc(dmyTime(g.paid_at))}` : ''}</div>
    </button>
    ${g.status === 'saving' ? `<div class="btn-row" style="margin-top:12px">
      <button class="btn btn-soft btn-sm" data-add-saving="${esc(g.goal_id)}">${icon('plus')} เพิ่มเงินสะสม</button>
      <button class="btn btn-ghost btn-sm" data-pay-goal="${esc(g.goal_id)}">จ่าย</button></div>` : ''}
  </div>`;
}

function bindGoalButtons(page) {
  $$('[data-open-goal]', page).forEach(b => b.onclick = () => go('/goal/' + b.dataset.openGoal));
  $$('[data-add-saving]', page).forEach(b => b.onclick = () => openAddSaving(state.idx.goal[b.dataset.addSaving]));
  $$('[data-pay-goal]', page).forEach(b => b.onclick = () => openPayGoal(state.idx.goal[b.dataset.payGoal]));
}

export function renderGoal(page, params) {
  const g = state.idx.goal?.[params[0]];
  if (!g) { page.innerHTML = '<div class="card empty">ไม่พบเป้าหมาย</div>'; return { title: 'เป้าหมาย' }; }
  const hist = goalHistory(g.goal_id);
  const mids = parseArr(g.member_ids);
  const linked = g.paid_transaction_id ? state.idx.tx?.[g.paid_transaction_id] : null;
  page.innerHTML = `
    ${goalCard(g)}
    <div class="card">
      <div class="kv"><span class="k">ยอดเป้าหมาย</span><span class="v num">${baht(g.target_amount)}</span></div>
      <div class="kv"><span class="k">ยอดสะสมปัจจุบัน</span><span class="v num"><b>${baht(g.saved_amount)}</b></span></div>
      ${contribRows(g)}
      <div class="kv"><span class="k">ยังขาดอยู่</span><span class="v num">${baht(Math.max(0, g.target_amount - g.saved_amount))}</span></div>
      <div class="kv"><span class="k">วันที่สร้าง</span><span class="v">${esc(dmy(g.start_date))}</span></div>
      ${g.due_date ? `<div class="kv"><span class="k">วันกำหนดเป้าหมาย</span><span class="v">${esc(dmy(g.due_date))}</span></div>` : ''}
      ${mids.length ? `<div class="kv"><span class="k">ผู้รับผิดชอบ</span><span class="v">${mids.map(m => esc(memberName(m))).join(', ')}</span></div>` : ''}
      <div class="kv"><span class="k">สถานะ</span><span class="v">${g.status === 'paid' ? 'จ่ายแล้ว' : 'กำลังเก็บ'}</span></div>
      ${linked ? `<div class="kv"><span class="k">บันทึกเป็นรายจ่าย</span><span class="v"><button class="link-btn" id="go-linked">ดูรายการรายจ่าย</button></span></div>` : ''}
      ${g.note ? `<div class="kv"><span class="k">รายละเอียด</span><span class="v">${esc(g.note)}</span></div>` : ''}
      <div class="kv"><span class="k">สร้างโดย</span><span class="v">${esc(userLabel(g.created_by))}</span></div>
    </div>
    <div class="section-title"><h2>ประวัติการเพิ่มเงินสะสม (${hist.length})</h2></div>
    ${hist.length ? `<div class="list">${hist.map(h => `<div class="tx-row">
        <div class="tx-main"><div class="tx-title num">+${baht(h.amount)}</div>
          <div class="tx-sub">ผู้ชำระ: ${esc(contribText(h))}</div>
          <div class="tx-sub">${esc(dmy(h.date))} · บันทึกโดย ${esc(userLabel(h.created_by))}${h.note ? ' · ' + esc(h.note) : ''}</div></div>
        ${g.status === 'saving' && canEdit(h) ? `<button class="icon-btn" style="box-shadow:none;background:var(--card-2)" data-del-hist="${esc(h.history_id)}" aria-label="ลบรายการสะสม">${icon('trash')}</button>` : ''}
      </div>`).join('')}</div>` : '<div class="card empty">ยังไม่มีการเพิ่มเงินสะสม</div>'}
    ${canEdit(g) ? `<div class="btn-row">
      ${g.status === 'saving' ? `<button class="btn btn-ghost" id="edit-goal">${icon('edit')} แก้ไข</button>` : `<button class="btn btn-ghost" id="reopen">เปิดเก็บต่อ</button>`}
      <button class="btn btn-ghost" id="del-goal" style="color:var(--expense)">${icon('trash')} ลบเป้าหมาย</button></div>` : ''}`;
  bindGoalButtons(page);
  $('#go-linked', page)?.addEventListener('click', () => go('/tx/' + linked.transaction_id));
  $('#edit-goal', page)?.addEventListener('click', () => openGoalEditor(g));
  $$('[data-del-hist]', page).forEach(b => b.onclick = async () => {
    if (!(await confirmDialog('ลบรายการเงินสะสมนี้? ยอดสะสมจะลดลงตาม', { danger: true, ok: 'ลบ' }))) return;
    api.background('ลบรายการสะสม', () => api.call('deleteSaving', { history_id: b.dataset.delHist }), { success: 'ลบแล้ว' }).catch(() => {});
  });
  $('#reopen', page)?.addEventListener('click', async () => {
    if (!(await confirmDialog('เปลี่ยนสถานะกลับเป็น "กำลังเก็บ"?' + (linked ? '\nรายการรายจ่ายที่บันทึกไว้จะยังอยู่ (ลบเองได้จากหน้ารายการ)' : '')))) return;
    api.background('เปิดเก็บต่อ', () => api.call('reopenGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'เปิดเก็บต่อแล้ว' }).catch(() => {});
  });
  $('#del-goal', page)?.addEventListener('click', async () => {
    if (!(await confirmDialog(`ลบเป้าหมาย "${g.name}"? ประวัติจะยังเก็บไว้ในระบบ`, { danger: true, ok: 'ลบเป้าหมาย' }))) return;
    go('/goals', { replace: true });
    api.background('ลบเป้าหมาย', () => api.call('deleteGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'ลบเป้าหมายแล้ว' }).catch(() => {});
  });
  return { title: g.name, back: true };
}

function contribRows(g) {
  const c = goalContributions(g.goal_id);
  const entries = Object.entries(c.by).filter(([, v]) => v > 0);
  if (!entries.length) return '';
  return entries.map(([m, v]) => `<div class="kv"><span class="k">— ${esc(memberName(m))} สะสม</span><span class="v num">${baht(fromS(v))}</span></div>`).join('')
    + (c.known ? '' : `<div class="kv"><span class="k">— ไม่ระบุผู้ชำระ (รายการเก่า)</span><span class="v num">${baht(fromS(c.total - entries.reduce((s, [, v]) => s + v, 0)))}</span></div>`);
}

function openGoalEditor(g) {
  const id = g ? g.goal_id : uuid();
  let mids = g ? parseArr(g.member_ids) : [];
  const s = openSheet(`
    <h3 class="sheet-title">${g ? 'แก้ไขเป้าหมาย' : 'สร้างเป้าหมายใหม่'}</h3>
    <div class="field"><label>ชื่อเป้าหมาย</label><input class="input" id="g-name" maxlength="80" placeholder="เช่น เงินเที่ยว" value="${esc(g?.name || '')}"></div>
    <div class="field"><label>จำนวนเงินเป้าหมาย (บาท)</label><input class="input num" id="g-target" inputmode="decimal" value="${esc(g?.target_amount || '')}" placeholder="10000"></div>
    <div class="field"><label>วันกำหนดเป้าหมาย (ไม่บังคับ)</label><input class="input" id="g-due" type="date" value="${esc(g?.due_date || '')}"></div>
    <div class="field"><span class="field-label">สมาชิกที่รับผิดชอบ (ไม่บังคับ)</span><div class="chips" id="g-members"></div></div>
    <div class="field"><label>รายละเอียดเพิ่มเติม</label><textarea class="input" id="g-note" maxlength="1000">${esc(g?.note || '')}</textarea></div>
    <p class="err" id="g-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="g-save">บันทึก</button></div>`);
  const drawM = () => {
    $('#g-members', s.el).innerHTML = members().map(m => memberChip(m, mids.includes(m.member_id))).join('');
    $$('[data-member]', s.el).forEach(b => b.onclick = () => { const x = b.dataset.member; mids = mids.includes(x) ? mids.filter(y => y !== x) : mids.concat(x); drawM(); });
  };
  drawM();
  $('#g-save', s.el).onclick = () => {
    const target = $('#g-target', s.el).value.replace(/,/g, '').trim();
    if (!$('#g-name', s.el).value.trim()) { $('#g-err', s.el).textContent = 'กรุณาใส่ชื่อเป้าหมาย'; return; }
    if (!/^\d+(\.\d{1,2})?$/.test(target) || Number(target) <= 0) { $('#g-err', s.el).textContent = 'กรุณาใส่ยอดเป้าหมายให้ถูกต้อง'; return; }
    const payload = {
      goal_id: id, name: $('#g-name', s.el).value, target_amount: Number(target), due_date: $('#g-due', s.el).value,
      note: $('#g-note', s.el).value, member_ids: mids, expected_version: g ? Number(g.version) : undefined
    };
    s.close();
    api.background(g ? 'แก้ไขเป้าหมาย' : 'สร้างเป้าหมาย', () => api.call('saveGoal', payload), { success: g ? 'แก้ไขเป้าหมายแล้ว' : 'สร้างเป้าหมายแล้ว' }).catch(() => {});
  };
}

function openAddSaving(g) {
  const hid = uuid();
  const s = openSheet(`
    <h3 class="sheet-title">เพิ่มเงินสะสม</h3>
    <p class="muted" style="margin-top:0">${esc(g.name)} · ตอนนี้ ${baht(g.saved_amount)} / ${baht(g.target_amount)}</p>
    <div class="field"><label>จำนวนเงินที่ต้องการเพิ่ม</label><input class="input num" id="s-amt" inputmode="decimal" placeholder="0" style="font-size:24px;font-weight:700"></div>
    <div class="field"><span class="field-label">ผู้ชำระ</span><div class="chips" id="s-payers"></div>
      <p class="hint" id="s-split"></p></div>
    <div class="field"><label>วันที่</label><input class="input" id="s-date" type="date" value="${todayISO()}"></div>
    <div class="field"><label>รายละเอียดเพิ่มเติม</label><input class="input" id="s-note" maxlength="500"></div>
    <p class="hint" id="s-prev"></p><p class="err" id="s-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-income" id="s-ok">${icon('check')} ยืนยันเพิ่มยอด</button></div>`);
  setTimeout(() => $('#s-amt', s.el)?.focus(), 250);
  // ค่าเริ่มต้น: เลือกทุกคน = ออกคนละเท่ากัน
  let payers = members().map(m => m.member_id);
  const drawPayers = () => {
    $('#s-payers', s.el).innerHTML = members().map(m => memberChip(m, payers.includes(m.member_id))).join('');
    $$('[data-member]', s.el).forEach(b => b.onclick = () => {
      const x = b.dataset.member;
      payers = payers.includes(x) ? payers.filter(y => y !== x) : members().map(m => m.member_id).filter(y => y === x || payers.includes(y));
      drawPayers();
    });
    const v = Number($('#s-amt', s.el).value.replace(/,/g, '')) || 0;
    const shares = v > 0 && payers.length ? splitShares(v, payers.map((id, i) => ({ member_id: id, percent: 100 / payers.length }))) : [];
    $('#s-split', s.el).textContent = !payers.length ? 'เลือกผู้ชำระอย่างน้อย 1 คน'
      : payers.length === 1 ? `${memberName(payers[0])}ออกเงินก้อนนี้คนเดียว${v > 0 ? ` ${money(v)} บาท` : ''}`
      : `ออกคนละเท่ากัน${shares.length ? ': ' + shares.map(x => `${memberName(x.member_id)} ${money(x.share)}`).join(' · ') : ''}`;
  };
  drawPayers();
  $('#s-amt', s.el).oninput = e => {
    const v = Number(e.target.value) || 0;
    const after = Number(g.saved_amount) + v;
    $('#s-prev', s.el).textContent = v > 0 ? `หลังเพิ่ม: ${money(after)} / ${money(g.target_amount)} (${Math.round(after / g.target_amount * 100)}%)` : '';
    drawPayers();
  };
  $('#s-ok', s.el).onclick = () => {
    const v = $('#s-amt', s.el).value.replace(/,/g, '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) { $('#s-err', s.el).textContent = 'กรุณากรอกจำนวนเงินให้ถูกต้อง'; return; }
    if (!payers.length) { $('#s-err', s.el).textContent = 'กรุณาเลือกผู้ชำระอย่างน้อย 1 คน'; return; }
    const payload = { history_id: hid, goal_id: g.goal_id, amount: Number(v), payer_member_ids: payers, date: $('#s-date', s.el).value || todayISO(), note: $('#s-note', s.el).value };
    s.close();
    api.background('เพิ่มเงินสะสม', async () => {
      const res = await api.call('addSaving', payload);
      const ng = res.data.goals.find(x => x.goal_id === g.goal_id);
      toast(ng && ng.saved_amount >= ng.target_amount ? '🎉 บรรลุเป้าหมายแล้ว!' : 'เพิ่มเงินสะสมแล้ว', 'success', 2000);
      return res;
    }).catch(() => {});
  };
}

function openPayGoal(g) {
  const s = openSheet(`
    <h3 class="sheet-title">จ่ายเป้าหมาย "${esc(g.name)}"</h3>
    <p class="muted">ยอดสะสม ${baht(g.saved_amount)} จากเป้าหมาย ${baht(g.target_amount)}<br>เมื่อจ่ายแล้ว สถานะจะเปลี่ยนเป็น "จ่ายแล้ว" และย้ายไปด้านล่าง ประวัติการสะสมยังอยู่ครบ</p>
    <button class="btn btn-primary btn-block" id="pay-tx">จ่าย และบันทึกเป็นรายจ่ายจริง</button>
    <p class="hint">ผู้จ่ายจะตั้งตามยอดที่แต่ละคนสะสมไว้จริง${(() => { const c = goalContributions(g.goal_id); const e = Object.entries(c.by).filter(([, v]) => v > 0); return e.length ? ' (' + e.map(([m, v]) => `${memberName(m)} ${money(fromS(v))}`).join(' · ') + ')' : ''; })()} เลือกหมวดหมู่และการแบ่งความรับผิดชอบได้ ระบบเชื่อมรายการกับเป้าหมายเพื่อป้องกันบันทึกซ้ำ</p>
    <button class="btn btn-ghost btn-block" id="pay-only" style="margin-top:8px">จ่ายอย่างเดียว (ไม่บันทึกเป็นรายจ่าย)</button>
    <p class="hint">เหมาะกับกรณีบันทึกรายจ่ายนั้นไว้แล้ว หรือไม่ต้องการนับเป็นรายจ่าย</p>`);
  $('#pay-tx', s.el).onclick = () => { s.close(); startGoalPayForm(g); };
  $('#pay-only', s.el).onclick = () => {
    s.close();
    api.background('จ่ายเป้าหมาย', () => api.call('payGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'เปลี่ยนสถานะเป็น "จ่ายแล้ว"' }).catch(() => {});
  };
}
