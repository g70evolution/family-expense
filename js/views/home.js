import { $, $$, esc, icon, money, baht, addMonths, monthLabel, TH_MONTHS_SHORT, toast } from '../util.js';
import { state, allTx, filterTx, summarize, quickItems, goalsSorted, debtPairs, txTitle, cat, mainCats, settings } from '../store.js';
import { txRow, monthSwitcher, scopeSeg, donut, legend, incomeExpenseBars, debtSentence, catIcon } from '../components.js';
import { go } from '../app.js';
import { openTx } from './detail.js';

export function renderHome(page) {
  const ym = state.ui.month;
  const scope = state.ui.scope;
  const all = allTx();
  const monthList = filterTx(all, { month: ym });
  const s = summarize(monthList, scope);

  // 6 เดือนล่าสุด
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(ym, -i);
    const ss = summarize(filterTx(all, { month: m }), scope);
    months.push({ label: TH_MONTHS_SHORT[Number(m.slice(5)) - 1], income: ss.income, expense: ss.expense, current: i === 0 });
  }
  const catItems = Object.entries(s.byMain).map(([id, v]) => ({ label: cat(id)?.name || '-', value: v, color: cat(id)?.color || '#94A3B8' }))
    .sort((a, b) => b.value - a.value);
  const top = catItems.slice(0, 5);
  if (catItems.length > 5) top.push({ label: 'อื่น ๆ (รวม)', value: catItems.slice(5).reduce((x, y) => x + y.value, 0), color: '#CBD5E1' });

  const pairs = debtPairs().filter(p => p.outstanding > 0);
  const quick = quickItems(8);
  const goals = goalsSorted().filter(g => g.status === 'saving').slice(0, 3);
  const recent = (scope === 'family' ? all : all.filter(t => t.members.some(m => m.member_id === scope))).slice(0, 6);

  page.innerHTML = `
    <div class="home-grid"><div>
    <div class="card summary-card">
      ${monthSwitcher(ym)}
      ${scopeSeg(scope)}
      <div class="center" style="margin-top:14px">
        <div class="muted small">คงเหลือสุทธิ${scope === 'family' ? '' : 'ของ' + esc(memberNameFromScope(scope))}</div>
        <div class="big-net num ${s.net >= 0 ? 'income' : 'expense'}">${s.net > 0 ? '+' : ''}${money(s.net)} ฿</div>
      </div>
      <div class="stat-grid">
        <div class="stat inc"><div class="k">รายรับ</div><div class="v num">${money(s.income)}</div></div>
        <div class="stat exp"><div class="k">รายจ่าย</div><div class="v num">${money(s.expense)}</div></div>
      </div>
    </div>
    <button class="debt-banner ${pairs.length ? '' : 'clear'}" id="go-debts">
      ${icon('debt')}<div class="grow"><div style="font-weight:700">${pairs.length ? esc(pairs.map(debtSentence).join(' · ')) : 'ไม่มีหนี้ค้างระหว่างสมาชิก'}</div>
      <div class="small muted">แตะเพื่อเปิดหน้าเคลียร์หนี้</div></div>${icon('right')}
    </button>

    <div class="section-title"><h2>${icon('bolt', '')} บันทึกด่วน</h2><button class="link-btn" data-go="/settings/quick">จัดการ</button></div>
    ${quick.length ? `<div class="chips scroll">${quick.map((q, i) => `<button class="chip quick" data-quick="${i}">
        <span class="t">${q.pinned ? '📌 ' : ''}${esc(txTitle(q.latest))}</span>
        <span class="s">${esc(q.latest.sub?.name || q.latest.main?.name || '')} · ${money(q.latest.amount)}</span></button>`).join('')}</div>`
      : `<div class="card small muted">รายการที่บันทึกบ่อยจะแสดงที่นี่อัตโนมัติ</div>`}

    <div class="section-title"><h2>รายจ่ายตามหมวด</h2><span class="muted small">${esc(monthLabel(ym, true))}</span></div>
    <div class="card">
      ${catItems.length ? `<div class="row" style="align-items:center;gap:16px">
        <div>${donut(top, { center: money(s.expense) })}</div>
        <div class="grow">${legend(top, s.expense)}</div></div>` : '<div class="empty">ยังไม่มีรายจ่ายเดือนนี้</div>'}
    </div>

    <div class="section-title"><h2>รายรับ–รายจ่าย 6 เดือน</h2></div>
    <div class="card chart-wrap">${incomeExpenseBars(months)}</div>
    </div><div>

    <div class="section-title"><h2>รายการล่าสุด</h2><button class="link-btn" data-go="/history">ดูทั้งหมด</button></div>
    ${recent.length ? `<div class="list">${recent.map(t => txRow(t, scope)).join('')}</div>` : `<div class="card empty">ยังไม่มีรายการ กดปุ่ม + เพื่อเริ่มบันทึก</div>`}

    <div class="section-title"><h2>เป้าหมายที่กำลังเก็บ</h2><button class="link-btn" data-go="/goals">ทั้งหมด</button></div>
    ${goals.length ? goals.map(g => goalMini(g)).join('') : `<div class="card small muted">ยังไม่มีเป้าหมาย <button class="link-btn" data-go="/goals">สร้างเป้าหมาย</button></div>`}
    </div></div>`;

  bindMonthScope(page, () => renderHome(page));
  $('#go-debts', page).onclick = () => go('/debts');
  $$('[data-go]', page).forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-quick]', page).forEach(b => b.onclick = () => {
    state.formPrefill = { fromQuick: quick[Number(b.dataset.quick)].latest };
    state.formReset = true;
    go('/add');
  });
  $$('[data-goal]', page).forEach(b => b.onclick = () => go('/goal/' + b.dataset.goal));
  bindTxRows(page);
  return { title: settings().family_name || 'หน้าหลัก' };
}

function memberNameFromScope(id) { return state.idx.member?.[id]?.name || ''; }

function goalMini(g) {
  const pct = Math.min(100, Math.round((g.saved_amount / g.target_amount) * 100) || 0);
  return `<button class="card card-tap" data-goal="${esc(g.goal_id)}">
    <div class="row between"><b class="ellipsis">${esc(g.name)}</b><span class="small num">${money(g.saved_amount)} / ${money(g.target_amount)}</span></div>
    <div class="progress ${pct >= 100 ? 'done' : ''}" style="margin-top:8px"><div style="width:${pct}%"></div></div>
    <div class="tiny muted" style="margin-top:4px">${pct}%</div></button>`;
}

export function bindMonthScope(page, rerender) {
  $$('[data-month]', page).forEach(b => b.onclick = () => { state.ui.month = addMonths(state.ui.month, Number(b.dataset.month)); rerender(); });
  const pick = $('[data-month-pick]', page);
  if (pick) pick.onchange = () => { if (pick.value) { state.ui.month = pick.value; rerender(); } };
  $$('[data-scope]', page).forEach(b => b.onclick = () => { state.ui.scope = b.dataset.scope; rerender(); });
}

export function bindTxRows(page) {
  $$('[data-tx]', page).forEach(b => b.onclick = () => openTx(b.dataset.tx, b.dataset.pending === '1'));
}
