// หน้า "การเงิน": กระปุก 4 แบบ (กองกลาง / เงินเก็บ / ลงทุน / เป้าหมาย)
import { $, $$, esc, icon, money, baht, uuid, todayISO, thisMonth, dmy, dmyTime, openSheet, confirmDialog, toast, splitShares, fromS, toS } from '../util.js';
import { state, members, memberName, userLabel, canEdit, parseArr, pots, potKind, POT_KIND, potStats, potMovements, savedInMonth, isDeposit, me } from '../store.js';
import * as api from '../api.js';
import { memberChip, ownerTag, potIcon, emojiSuggest, bindEmojiInput, POT_EMOJI, memberIcon } from '../components.js';
import { go } from '../app.js';
import { startGoalPayForm, startPotSpendForm, goalContributions } from './form.js';

const LOW_WALLET = 500;
const KIND_ORDER = ['wallet', 'saving', 'investment', 'goal'];

/** ข้อความผู้ชำระของรายการฝาก เช่น "เจม 500 · ฉัตร 500" */
function contribText(h) {
  const cs = parseArr(h.contributions);
  if (!cs.length) return 'ไม่ระบุผู้ชำระ';
  return cs.map(c => `${memberName(c.member_id)} ${money(c.amount)}`).join(' · ');
}

// ---------------- รายการกระปุก ----------------
export function renderGoals(page) {
  const list = pots();
  const active = list.filter(g => g.status === 'saving');
  const paid = list.filter(g => g.status === 'paid');
  const ym = thisMonth();
  const saved = savedInMonth(ym);
  const total = active.reduce((s, g) => s + toS(g.saved_amount), 0);
  page.innerHTML = `
    <div class="card">
      <div class="stat-grid" style="margin-top:0">
        <div class="stat sav"><div class="k">เก็บเงินเดือนนี้</div><div class="v num">+${money(saved)}</div></div>
        <div class="stat" style="background:var(--card-2)"><div class="k">เงินในกระปุกทั้งหมด</div><div class="v num">${money(fromS(total))}</div></div>
      </div>
      <p class="hint" style="margin-bottom:0">เงินที่ฝากเข้ากระปุกไม่นับเป็นรายจ่าย · การเติมกองกลางไม่นับเป็นเงินเก็บ</p>
    </div>
    <button class="btn btn-primary btn-block" id="new-pot" style="margin-top:12px">${icon('plus')} สร้างกระปุกใหม่</button>
    ${KIND_ORDER.map(k => {
      const items = active.filter(g => potKind(g) === k);
      if (!items.length) return '';
      return `<div class="section-title"><h2>${POT_KIND[k].icon} ${POT_KIND[k].label}</h2></div>${items.map(potCard).join('')}`;
    }).join('')}
    ${!active.length ? '<div class="card empty" style="margin-top:12px">ยังไม่มีกระปุก กด "สร้างกระปุกใหม่"</div>' : ''}
    ${paid.length ? `<div class="section-title"><h2>✓ เป้าหมายที่จ่ายแล้ว (${paid.length})</h2></div>${paid.map(potCard).join('')}` : ''}`;
  $('#new-pot', page).onclick = () => openPotEditor();
  bindPotButtons(page);
  return { title: 'การเงิน' };
}

function potCard(g, { detail = false } = {}) {
  const k = potKind(g);
  const st = potStats(g.goal_id);
  const bal = Number(g.saved_amount);
  let body = '';
  if (k === 'goal') {
    const pct = Math.round((bal / Number(g.target_amount)) * 100) || 0;
    const reached = bal >= Number(g.target_amount);
    body = `<div class="row between" style="margin-top:8px"><span class="num"><b>${money(bal)}</b> / ${money(g.target_amount)} บาท</span><b class="num">${pct}%</b></div>
      <div class="progress ${reached ? 'done' : ''}" style="margin-top:8px"><div style="width:${Math.min(pct, 100)}%"></div></div>
      <div class="small muted" style="margin-top:6px">${g.status === 'paid' ? `จ่ายแล้ว ${esc(dmyTime(g.paid_at))}` : reached ? 'ครบเป้าหมายแล้ว 🎉' : `ยังขาดอีก ${baht(Number(g.target_amount) - bal)}`}${g.due_date ? ` · กำหนด ${esc(dmy(g.due_date))}` : ''}</div>`;
  } else if (k === 'investment') {
    const v = st.valuation;
    const diff = v ? Number(v.portfolio_value) - st.net : 0;
    const pctv = v && st.net > 0 ? (diff / st.net) * 100 : 0;
    body = `<div class="kv"><span class="k">ใส่ไปแล้ว (เงินต้นสุทธิ)</span><span class="v num"><b>${baht(st.net)}</b></span></div>
      <div class="kv"><span class="k">มูลค่าพอร์ต${v ? ` (${esc(dmy(v.date))})` : ''}</span><span class="v num">${v ? `<b>${baht(v.portfolio_value)}</b><br><span class="small nowrap ${diff >= 0 ? 'income' : 'expense'}">${diff >= 0 ? '▲ +' : '▼ '}${money(diff)} (${pctv >= 0 ? '+' : ''}${pctv.toFixed(1)}%)</span>` : '<span class="muted">ยังไม่ได้ใส่</span>'}</span></div>`;
  } else {
    const target = Number(g.target_amount) || 0;
    body = `<div class="row between" style="margin-top:6px"><span class="muted small">${k === 'wallet' ? 'คงเหลือ' : 'ยอดเงินเก็บ'}</span>
      <b class="num ${bal < 0 ? 'expense' : ''}" style="font-size:20px">${baht(bal)}</b></div>
      ${target ? `<div class="progress" style="margin-top:8px"><div style="width:${Math.min(100, Math.max(0, bal / target * 100))}%"></div></div><div class="tiny muted" style="margin-top:4px">เป้า ${money(target)} บาท</div>` : ''}
      ${k === 'wallet' && bal < LOW_WALLET ? `<div class="warn-banner">⚠️ ${bal < 0 ? 'กองกลางติดลบ' : 'เงินกองกลางใกล้หมด'} กด "เติมเงิน" ได้เลย</div>` : ''}`;
  }
  const btn = (attr, label, cls = 'btn-soft') => `<button class="btn ${cls} btn-sm" ${attr}="${esc(g.goal_id)}">${label}</button>`;
  const actions = g.status !== 'saving' ? '' : k === 'goal' ? btn('data-deposit', '+ ฝาก') + btn('data-pay-goal', 'จ่าย', 'btn-ghost')
    : k === 'wallet' ? btn('data-deposit', '+ เติมเงิน') + btn('data-withdraw', 'ถอน', 'btn-ghost')
    : k === 'investment' ? btn('data-deposit', '+ ฝาก') + btn('data-withdraw', 'ถอน', 'btn-ghost') + btn('data-value', 'อัปเดตมูลค่า', 'btn-ghost')
    : btn('data-deposit', '+ ฝาก') + btn('data-withdraw', 'ถอน', 'btn-ghost');
  return `<div class="card goal-card ${g.status === 'paid' ? 'paid' : ''}">
    <button class="card-tap" style="background:none;padding:0;color:inherit" ${detail ? '' : `data-open-pot="${esc(g.goal_id)}"`}>
      <div class="row">${potIcon(g)}<div class="grow"><b style="font-size:17px" class="ellipsis">${esc(g.name)}</b>
        <div class="row" style="gap:6px;margin-top:2px">${ownerTag(g)}<span class="tiny muted">${POT_KIND[k].label}</span></div></div></div>
      ${body}
    </button>
    ${actions ? `<div class="pot-actions">${actions}</div>` : ''}
  </div>`;
}

function bindPotButtons(page) {
  $$('[data-open-pot]', page).forEach(b => b.onclick = () => go('/goal/' + b.dataset.openPot));
  $$('[data-deposit]', page).forEach(b => b.onclick = () => openDeposit(state.idx.goal[b.dataset.deposit]));
  $$('[data-withdraw]', page).forEach(b => b.onclick = () => openWithdraw(state.idx.goal[b.dataset.withdraw]));
  $$('[data-value]', page).forEach(b => b.onclick = () => openValuation(state.idx.goal[b.dataset.value]));
  $$('[data-pay-goal]', page).forEach(b => b.onclick = () => openPayGoal(state.idx.goal[b.dataset.payGoal]));
}

// ---------------- รายละเอียดกระปุก ----------------
export function renderGoal(page, params) {
  const g = state.idx.goal?.[params[0]];
  if (!g || g.status === 'deleted') { page.innerHTML = '<div class="card empty">ไม่พบกระปุก</div>'; return { title: 'กระปุก' }; }
  const k = potKind(g);
  const st = potStats(g.goal_id);
  const moves = potMovements(g.goal_id);
  const linked = g.paid_transaction_id ? state.idx.tx?.[g.paid_transaction_id] : null;
  const contrib = Object.entries(st.byMember).filter(([, v]) => v > 0);
  const legacy = moves.filter(h => isDeposit(h) && !parseArr(h.contributions).length).reduce((s, h) => s + Number(h.amount), 0);
  const items = moves.map(h => ({ t: 'm', h, d: h.date, c: h.created_at })).concat(st.valuations.map(v => ({ t: 'v', v, d: v.date, c: v.created_at })))
    .sort((a, b) => b.d.localeCompare(a.d) || String(b.c).localeCompare(String(a.c)));

  page.innerHTML = `
    ${potCard(g, { detail: true })}
    <div class="card">
      ${contrib.map(([m, v]) => `<div class="kv"><span class="k">${esc(memberIcon(m))} ${esc(memberName(m))} ${k === 'wallet' ? 'เติมไปแล้ว' : 'ฝากไปแล้ว'}</span><span class="v num">${baht(v)}</span></div>`).join('')}
      ${legacy ? `<div class="kv"><span class="k">ฝากแบบไม่ระบุผู้ชำระ (รายการเก่า)</span><span class="v num">${baht(legacy)}</span></div>` : ''}
      ${st.outflow ? `<div class="kv"><span class="k">${k === 'wallet' ? 'ใช้จ่ายและถอนออก' : 'ถอนออก / ใช้จ่าย'}</span><span class="v num expense">-${baht(st.outflow)}</span></div>` : ''}
      <div class="kv"><span class="k">${k === 'wallet' ? 'คงเหลือ' : 'ยอดในกระปุก'}</span><span class="v num"><b>${baht(g.saved_amount)}</b></span></div>
      ${k === 'wallet' && contrib.length > 1 ? `<p class="hint">กองกลางไม่คิดหนี้ระหว่างกัน แต่ละคนเติมไม่เท่ากันได้</p>` : ''}
      <div class="kv"><span class="k">เจ้าของ</span><span class="v">${ownerTag(g)}</span></div>
      <div class="kv"><span class="k">สร้างเมื่อ</span><span class="v">${esc(dmy(g.start_date))}</span></div>
      ${linked ? `<div class="kv"><span class="k">บันทึกเป็นรายจ่าย</span><span class="v"><button class="link-btn" id="go-linked">ดูรายการรายจ่าย</button></span></div>` : ''}
      ${g.note ? `<div class="kv"><span class="k">รายละเอียด</span><span class="v">${esc(g.note)}</span></div>` : ''}
    </div>
    <div class="section-title"><h2>ประวัติ (${items.length})</h2></div>
    ${items.length ? `<div class="list">${items.map(it => it.t === 'v' ? `<div class="tx-row">
        <span class="tx-ico emoji" style="background:var(--card-2)">📊</span>
        <div class="tx-main"><div class="tx-title">อัปเดตมูลค่าพอร์ต</div><div class="tx-sub">${esc(dmy(it.v.date))} · ${esc(userLabel(it.v.created_by))}${it.v.note ? ' · ' + esc(it.v.note) : ''}</div></div>
        <div class="tx-amt num">${money(it.v.portfolio_value)}</div></div>` : moveRow(g, it.h)).join('')}</div>` : '<div class="card empty">ยังไม่มีประวัติ</div>'}
    <div class="btn-row">
      ${g.status === 'saving' ? `<button class="btn btn-ghost" id="edit-pot">${icon('edit')} แก้ไข</button>` : `<button class="btn btn-ghost" id="reopen">เปิดเก็บต่อ</button>`}
      <button class="btn btn-ghost" id="del-pot" style="color:var(--expense)">${icon('trash')} ลบกระปุก</button></div>`;

  bindPotButtons(page);
  $('#go-linked', page)?.addEventListener('click', () => go('/tx/' + linked.transaction_id));
  $$('[data-open-tx]', page).forEach(b => b.onclick = () => go('/tx/' + b.dataset.openTx));
  $('#edit-pot', page)?.addEventListener('click', () => openPotEditor(g));
  $$('[data-del-hist]', page).forEach(b => b.onclick = async () => {
    if (!(await confirmDialog('ลบรายการนี้? ยอดในกระปุกจะปรับตาม', { danger: true, ok: 'ลบ' }))) return;
    api.background('ลบรายการ', () => api.call('deleteSaving', { history_id: b.dataset.delHist }), { success: 'ลบแล้ว' }).catch(() => {});
  });
  $('#reopen', page)?.addEventListener('click', async () => {
    if (!(await confirmDialog('เปลี่ยนสถานะกลับเป็น "กำลังเก็บ"?' + (linked ? '\nรายการรายจ่ายที่บันทึกไว้จะยังอยู่ (ลบเองได้จากหน้ารายการ)' : '')))) return;
    api.background('เปิดเก็บต่อ', () => api.call('reopenGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'เปิดเก็บต่อแล้ว' }).catch(() => {});
  });
  $('#del-pot', page)?.addEventListener('click', async () => {
    if (!(await confirmDialog(`ลบกระปุก "${g.name}"? ประวัติจะยังเก็บไว้ในระบบ${k === 'wallet' ? '\nรายจ่ายที่เคยจ่ายจากกระปุกนี้จะยังอยู่' : ''}`, { danger: true, ok: 'ลบกระปุก' }))) return;
    go('/goals', { replace: true });
    api.background('ลบกระปุก', () => api.call('deleteGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'ลบกระปุกแล้ว' }).catch(() => {});
  });
  return { title: g.name, back: true };
}

function moveRow(g, h) {
  const kind = h.kind || 'deposit';
  const label = kind === 'deposit' ? (potKind(g) === 'wallet' ? 'เติมเงิน' : 'ฝาก') : kind === 'withdraw' ? 'ถอน' : 'จ่ายค่า';
  const sign = kind === 'deposit' ? '+' : '-';
  const canDel = g.status === 'saving' && kind !== 'spend' && canEdit(h);
  return `<div class="tx-row" ${kind === 'spend' && h.transaction_id ? `data-open-tx="${esc(h.transaction_id)}" role="button"` : ''}>
    <div class="tx-main"><div class="tx-title">${label}${kind === 'spend' ? ' ' + esc(h.note || '') : ''}</div>
      ${kind === 'deposit' ? `<div class="tx-sub">ผู้ชำระ: ${esc(contribText(h))}</div>` : ''}
      <div class="tx-sub">${esc(dmy(h.date))} · ${esc(userLabel(h.created_by))}${h.note && kind !== 'spend' ? ' · ' + esc(h.note) : ''}</div></div>
    <div class="tx-amt num ${kind === 'deposit' ? 'income' : 'expense'}">${sign}${money(h.amount)}</div>
    ${canDel ? `<button class="icon-btn" style="box-shadow:none;background:var(--card-2);width:36px;height:36px" data-del-hist="${esc(h.history_id)}" aria-label="ลบรายการ">${icon('trash')}</button>` : ''}
  </div>`;
}

// ---------------- สร้าง/แก้ไขกระปุก ----------------
function openPotEditor(g) {
  const id = g ? g.goal_id : uuid();
  let kind = g ? potKind(g) : 'saving';
  let owner = g ? (g.owner_member_id || '') : '';
  let emoji = g ? (g.icon || '') : POT_KIND[kind].icon;
  let emojiTouched = !!g;
  const s = openSheet(`
    <h3 class="sheet-title">${g ? 'แก้ไขกระปุก' : 'สร้างกระปุกใหม่'}</h3>
    <div class="field"><span class="field-label">ลักษณะการใช้งาน${g ? ' (เปลี่ยนไม่ได้)' : ''}</span><div class="seg" id="p-kind" style="grid-auto-flow:row;grid-template-columns:1fr 1fr"></div><p class="hint" id="p-kind-hint"></p></div>
    <div class="field"><label>ชื่อกระปุก</label><input class="input" id="p-name" maxlength="80" value="${esc(g?.name || '')}" placeholder="เช่น เงินสำรองฉุกเฉิน"></div>
    <div class="field"><span class="field-label">ใครใช้กระปุกนี้</span><div class="chips" id="p-owner"></div>
      <p class="hint">กระปุกส่วนตัวจะแสดงเฉพาะเจ้าของ (ซ่อนจากอีกคนเพื่อไม่ให้รก)</p></div>
    <div class="field"><span class="field-label">ไอคอน</span>
      <div class="row"><span class="emoji-preview" id="p-prev" style="background:var(--primary-soft)"></span>
      <input class="input" id="p-emoji" style="font-size:24px;text-align:center;width:90px" value="${esc(emoji)}" autocomplete="off" aria-label="อีโมจิ"></div>
      ${emojiSuggest(POT_EMOJI)}</div>
    <div id="p-extra"></div>
    <div class="field"><label>รายละเอียดเพิ่มเติม</label><textarea class="input" id="p-note" maxlength="1000">${esc(g?.note || '')}</textarea></div>
    <p class="err" id="p-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="p-save">บันทึก</button></div>`);
  const HINT = {
    wallet: 'เติมเงินเข้า แล้วเลือก "จ่ายจากกระปุกนี้" ตอนบันทึกรายจ่าย ไม่คิดหนี้ระหว่างกัน',
    saving: 'ฝากบ่อย ๆ ถอนออกเมื่อต้องใช้ ไม่มีวันจบ',
    investment: 'ฝาก/ถอนได้ และกด "อัปเดตมูลค่า" เพื่อดูกำไร/ขาดทุนของพอร์ต',
    goal: 'มียอดเป้าหมาย เก็บจนครบแล้วกด "จ่าย"'
  };
  const draw = () => {
    $('#p-kind', s.el).innerHTML = KIND_ORDER.map(k => `<button type="button" data-k="${k}" class="${kind === k ? 'on' : ''}" ${g ? 'disabled' : ''}>${POT_KIND[k].icon} ${POT_KIND[k].label}</button>`).join('');
    $('#p-kind-hint', s.el).textContent = HINT[kind];
    $('#p-owner', s.el).innerHTML = `<button type="button" class="chip ${!owner ? 'on' : ''}" data-owner="">🏠 ใช้ร่วมกัน</button>` +
      members().map(m => `<button type="button" class="chip ${owner === m.member_id ? 'on' : ''}" data-owner="${esc(m.member_id)}">${esc(memberIcon(m.member_id))} ${esc(m.name)} (ส่วนตัว)</button>`).join('');
    const ex = $('#p-extra', s.el);
    const prevTarget = $('#p-target', s.el)?.value ?? (g?.target_amount || '');
    const prevDue = $('#p-due', s.el)?.value ?? (g?.due_date || '');
    ex.innerHTML = kind === 'goal'
      ? `<div class="field"><label>ยอดเป้าหมาย (บาท)</label><input class="input num" id="p-target" inputmode="decimal" value="${esc(prevTarget)}" placeholder="10000"></div>
         <div class="field"><label>วันกำหนดเป้าหมาย (ไม่บังคับ)</label><input class="input" id="p-due" type="date" value="${esc(prevDue)}"></div>`
      : kind === 'saving' ? `<div class="field"><label>เป้าหมาย (ไม่บังคับ)</label><input class="input num" id="p-target" inputmode="decimal" value="${esc(prevTarget)}" placeholder="เช่น 50000"></div>` : '';
    $('#p-prev', s.el).textContent = $('#p-emoji', s.el).value || '💰';
    $$('[data-k]', s.el).forEach(b => b.onclick = () => {
      kind = b.dataset.k;
      if (!emojiTouched) $('#p-emoji', s.el).value = POT_KIND[kind].icon;
      draw();
    });
    $$('[data-owner]', s.el).forEach(b => b.onclick = () => { owner = b.dataset.owner; draw(); });
  };
  draw();
  bindEmojiInput(s.el, $('#p-emoji', s.el), () => { emojiTouched = true; $('#p-prev', s.el).textContent = $('#p-emoji', s.el).value || '💰'; });
  $('#p-save', s.el).onclick = () => {
    const err = $('#p-err', s.el);
    const name = $('#p-name', s.el).value.trim();
    if (!name) { err.textContent = 'กรุณาใส่ชื่อกระปุก'; return; }
    const target = ($('#p-target', s.el)?.value || '').replace(/,/g, '').trim();
    if (kind === 'goal' && (!/^\d+(\.\d{1,2})?$/.test(target) || Number(target) <= 0)) { err.textContent = 'กรุณาใส่ยอดเป้าหมายให้ถูกต้อง'; return; }
    if (target && !/^\d+(\.\d{1,2})?$/.test(target)) { err.textContent = 'ยอดเป้าหมายไม่ถูกต้อง'; return; }
    const payload = {
      goal_id: id, name, kind, owner_member_id: owner, icon: $('#p-emoji', s.el).value, target_amount: target ? Number(target) : '',
      due_date: $('#p-due', s.el)?.value || '', note: $('#p-note', s.el).value, member_ids: g ? parseArr(g.member_ids) : [],
      expected_version: g ? Number(g.version) : undefined
    };
    s.close();
    api.background(g ? 'แก้ไขกระปุก' : 'สร้างกระปุก', () => api.call('saveGoal', payload), { success: g ? 'แก้ไขกระปุกแล้ว' : 'สร้างกระปุกแล้ว' }).catch(() => {});
  };
}

// ---------------- ฝาก / เติมเงิน ----------------
function openDeposit(g) {
  const hid = uuid();
  const isWallet = potKind(g) === 'wallet';
  const s = openSheet(`
    <h3 class="sheet-title">${isWallet ? 'เติมเงิน' : 'ฝากเงิน'} · ${esc(g.icon || '')} ${esc(g.name)}</h3>
    <p class="muted" style="margin-top:0">ตอนนี้ ${baht(g.saved_amount)}${potKind(g) === 'goal' ? ` / ${baht(g.target_amount)}` : ''}</p>
    <div class="field"><label>จำนวนเงิน</label><input class="input num" id="s-amt" inputmode="decimal" placeholder="0" style="font-size:24px;font-weight:700"></div>
    <div class="field"><span class="field-label">ผู้ชำระ</span><div class="chips" id="s-payers"></div><p class="hint" id="s-split"></p></div>
    <div class="field"><label>วันที่</label><input class="input" id="s-date" type="date" value="${todayISO()}"></div>
    <div class="field"><label>รายละเอียดเพิ่มเติม</label><input class="input" id="s-note" maxlength="500"></div>
    <p class="hint" id="s-prev"></p><p class="err" id="s-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-income" id="s-ok">${icon('check')} ยืนยัน</button></div>`);
  setTimeout(() => $('#s-amt', s.el)?.focus(), 250);
  // ค่าเริ่มต้น: กระปุกใช้ร่วมกัน = ทุกคนออกเท่ากัน, กระปุกส่วนตัว = เจ้าของ
  let payers = g.owner_member_id && members().some(m => m.member_id === g.owner_member_id) ? [g.owner_member_id] : members().map(m => m.member_id);
  const drawPayers = () => {
    $('#s-payers', s.el).innerHTML = members().map(m => memberChip(m, payers.includes(m.member_id))).join('');
    $$('[data-member]', s.el).forEach(b => b.onclick = () => {
      const x = b.dataset.member;
      payers = payers.includes(x) ? payers.filter(y => y !== x) : members().map(m => m.member_id).filter(y => y === x || payers.includes(y));
      drawPayers();
    });
    const v = Number($('#s-amt', s.el).value.replace(/,/g, '')) || 0;
    const shares = v > 0 && payers.length ? splitShares(v, payers.map(id => ({ member_id: id, percent: 100 / payers.length }))) : [];
    $('#s-split', s.el).textContent = !payers.length ? 'เลือกผู้ชำระอย่างน้อย 1 คน'
      : payers.length === 1 ? `${memberName(payers[0])}ออกเงินก้อนนี้คนเดียว${v > 0 ? ` ${money(v)} บาท` : ''}`
      : `ออกคนละเท่ากัน${shares.length ? ': ' + shares.map(x => `${memberName(x.member_id)} ${money(x.share)}`).join(' · ') : ''}`;
  };
  drawPayers();
  $('#s-amt', s.el).oninput = e => {
    const v = Number(e.target.value) || 0;
    const after = Number(g.saved_amount) + v;
    $('#s-prev', s.el).textContent = v > 0 ? `หลังเพิ่ม: ${money(after)}${potKind(g) === 'goal' ? ` / ${money(g.target_amount)} (${Math.round(after / g.target_amount * 100)}%)` : ' บาท'}` : '';
    drawPayers();
  };
  $('#s-ok', s.el).onclick = () => {
    const v = $('#s-amt', s.el).value.replace(/,/g, '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) { $('#s-err', s.el).textContent = 'กรุณากรอกจำนวนเงินให้ถูกต้อง'; return; }
    if (!payers.length) { $('#s-err', s.el).textContent = 'กรุณาเลือกผู้ชำระอย่างน้อย 1 คน'; return; }
    const payload = { history_id: hid, goal_id: g.goal_id, amount: Number(v), payer_member_ids: payers, date: $('#s-date', s.el).value || todayISO(), note: $('#s-note', s.el).value };
    s.close();
    api.background(isWallet ? 'เติมเงิน' : 'ฝากเงิน', async () => {
      const res = await api.call('addSaving', payload);
      const ng = res.data.goals.find(x => x.goal_id === g.goal_id);
      const done = potKind(g) === 'goal' && ng && ng.saved_amount >= ng.target_amount;
      toast(done ? '🎉 บรรลุเป้าหมายแล้ว!' : isWallet ? 'เติมเงินแล้ว' : 'ฝากเงินแล้ว', 'success', 2000);
      return res;
    }).catch(() => {});
  };
}

// ---------------- ถอน ----------------
function openWithdraw(g) {
  const hid = uuid();
  const bal = Number(g.saved_amount);
  const s = openSheet(`
    <h3 class="sheet-title">ถอนเงิน · ${esc(g.icon || '')} ${esc(g.name)}</h3>
    <p class="muted" style="margin-top:0">ยอดในกระปุก ${baht(bal)}</p>
    <div class="field"><label>จำนวนเงิน</label><input class="input num" id="w-amt" inputmode="decimal" placeholder="0" style="font-size:24px;font-weight:700"></div>
    <div class="field"><span class="field-label">ถอนไปทำอะไร</span><div class="seg" id="w-mode">
      <button type="button" data-m="spend" class="on">ใช้จ่ายซื้อของ</button><button type="button" data-m="move">ย้ายไปเก็บที่อื่น</button></div>
      <p class="hint" id="w-hint"></p></div>
    <div id="w-more"><div class="field"><label>วันที่</label><input class="input" id="w-date" type="date" value="${todayISO()}"></div>
      <div class="field"><label>รายละเอียดเพิ่มเติม</label><input class="input" id="w-note" maxlength="500" placeholder="เช่น ย้ายไปฝากประจำ"></div></div>
    <p class="err" id="w-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="w-ok">ต่อไป</button></div>`);
  let mode = 'spend';
  const upd = () => {
    $$('[data-m]', s.el).forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    $('#w-hint', s.el).textContent = mode === 'spend'
      ? 'จะเปิดหน้าบันทึกรายจ่าย (นับเป็นรายจ่ายของเดือนนี้) โดยตั้ง "ใครเป็นคนจ่าย" เป็นกระปุกนี้ให้'
      : 'ถอนออกเฉย ๆ ไม่นับเป็นรายจ่าย เช่น ย้ายไปบัญชีอื่น';
    $('#w-more', s.el).classList.toggle('hidden', mode === 'spend');
    $('#w-ok', s.el).textContent = mode === 'spend' ? 'ต่อไป: บันทึกรายจ่าย' : 'ยืนยันถอน';
  };
  $$('[data-m]', s.el).forEach(b => b.onclick = () => { mode = b.dataset.m; upd(); });
  upd();
  $('#w-ok', s.el).onclick = () => {
    const v = $('#w-amt', s.el).value.replace(/,/g, '').trim();
    const err = $('#w-err', s.el);
    if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) { err.textContent = 'กรุณากรอกจำนวนเงินให้ถูกต้อง'; return; }
    if (toS(v) > toS(bal) && potKind(g) !== 'wallet') { err.textContent = `ถอนได้ไม่เกิน ${money(bal)} บาท`; return; }
    if (mode === 'move' && toS(v) > toS(bal)) { err.textContent = `ถอนได้ไม่เกิน ${money(bal)} บาท`; return; }
    s.close();
    if (mode === 'spend') { startPotSpendForm(g, Number(v)); return; }
    const payload = { history_id: hid, goal_id: g.goal_id, amount: Number(v), date: $('#w-date', s.el).value || todayISO(), note: $('#w-note', s.el).value };
    api.background('ถอนเงิน', () => api.call('withdrawPot', payload), { success: 'ถอนเงินแล้ว' }).catch(() => {});
  };
}

// ---------------- อัปเดตมูลค่าพอร์ต ----------------
function openValuation(g) {
  const vid = uuid();
  const st = potStats(g.goal_id);
  const s = openSheet(`
    <h3 class="sheet-title">อัปเดตมูลค่าพอร์ต · ${esc(g.name)}</h3>
    <p class="muted" style="margin-top:0">ใส่ไปแล้ว (เงินต้นสุทธิ) ${baht(st.net)}${st.valuation ? ` · มูลค่าล่าสุด ${baht(st.valuation.portfolio_value)} (${esc(dmy(st.valuation.date))})` : ''}</p>
    <div class="field"><label>มูลค่าพอร์ตตอนนี้ (บาท)</label><input class="input num" id="v-amt" inputmode="decimal" placeholder="ดูจากแอปโบรกเกอร์/กองทุน" style="font-size:24px;font-weight:700"></div>
    <div class="field"><label>ณ วันที่</label><input class="input" id="v-date" type="date" value="${todayISO()}"></div>
    <div class="field"><label>หมายเหตุ</label><input class="input" id="v-note" maxlength="300"></div>
    <p class="hint" id="v-prev"></p><p class="err" id="v-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="v-ok">บันทึก</button></div>`);
  $('#v-amt', s.el).oninput = e => {
    const v = Number(e.target.value.replace(/,/g, '')) || 0;
    const diff = v - st.net;
    $('#v-prev', s.el).textContent = v > 0 && st.net > 0 ? `${diff >= 0 ? 'กำไร' : 'ขาดทุน'} ${money(Math.abs(diff))} บาท (${(diff / st.net * 100).toFixed(1)}%)` : '';
  };
  $('#v-ok', s.el).onclick = () => {
    const v = $('#v-amt', s.el).value.replace(/,/g, '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(v)) { $('#v-err', s.el).textContent = 'กรุณากรอกมูลค่าให้ถูกต้อง'; return; }
    const payload = { valuation_id: vid, goal_id: g.goal_id, value: Number(v), date: $('#v-date', s.el).value || todayISO(), note: $('#v-note', s.el).value };
    s.close();
    api.background('อัปเดตมูลค่าพอร์ต', () => api.call('valuePot', payload), { success: 'อัปเดตมูลค่าแล้ว' }).catch(() => {});
  };
}

// ---------------- จ่ายเป้าหมาย ----------------
function openPayGoal(g) {
  const c = goalContributions(g.goal_id);
  const e = Object.entries(c.by).filter(([, v]) => v > 0);
  const s = openSheet(`
    <h3 class="sheet-title">จ่ายเป้าหมาย "${esc(g.name)}"</h3>
    <p class="muted">ยอดสะสม ${baht(g.saved_amount)} จากเป้าหมาย ${baht(g.target_amount)}<br>เมื่อจ่ายแล้ว สถานะจะเปลี่ยนเป็น "จ่ายแล้ว" และย้ายไปด้านล่าง ประวัติการสะสมยังอยู่ครบ</p>
    <button class="btn btn-primary btn-block" id="pay-tx">จ่าย และบันทึกเป็นรายจ่ายจริง</button>
    <p class="hint">ผู้จ่ายจะตั้งตามยอดที่แต่ละคนสะสมไว้จริง${e.length ? ' (' + e.map(([m, v]) => `${memberName(m)} ${money(fromS(v))}`).join(' · ') + ')' : ''} เลือกหมวดหมู่และการแบ่งความรับผิดชอบได้</p>
    <button class="btn btn-ghost btn-block" id="pay-only" style="margin-top:8px">จ่ายอย่างเดียว (ไม่บันทึกเป็นรายจ่าย)</button>
    <p class="hint">เหมาะกับกรณีบันทึกรายจ่ายนั้นไว้แล้ว หรือไม่ต้องการนับเป็นรายจ่าย</p>`);
  $('#pay-tx', s.el).onclick = () => { s.close(); startGoalPayForm(g); };
  $('#pay-only', s.el).onclick = () => {
    s.close();
    api.background('จ่ายเป้าหมาย', () => api.call('payGoal', { goal_id: g.goal_id, expected_version: Number(g.version) }), { success: 'เปลี่ยนสถานะเป็น "จ่ายแล้ว"' }).catch(() => {});
  };
}

export { me };
