import { $, $$, esc, icon, money, baht, monthLabel, addMonths, openSheet } from '../util.js';
import { state, allTx, filterTx, summarize, members, mainCats, subCats, cat, tags, tag, memberName, memberColor } from '../store.js';
import { txListGrouped, monthSwitcher, scopeSeg, barList, donut, legend } from '../components.js';
import { bindMonthScope, bindTxRows } from './home.js';

export function renderHistory(page) {
  const f = state.ui.historyFilters;
  const allMonths = !!f.allMonths;
  page.innerHTML = `
    <div class="card">
      ${allMonths ? `<div class="month-switch"><b>ทุกเดือน</b></div>` : monthSwitcher(state.ui.month)}
      <div class="chips" style="margin-bottom:10px"><button class="chip ${allMonths ? 'on' : ''}" id="all-months">ดูทุกเดือน</button></div>
      ${scopeSeg(state.ui.scope)}
      <div class="row" style="margin-top:12px">
        <div class="grow" style="position:relative">
          <input class="input" id="q" type="search" placeholder="ค้นหาชื่อรายการ, รายละเอียด, Tag" value="${esc(f.q || '')}" style="padding-left:42px">
          <span style="position:absolute;left:13px;top:14px;color:var(--muted)">${icon('search')}</span>
        </div>
        <button class="icon-btn" id="filter-btn" aria-label="ตัวกรอง" style="width:50px;height:50px;border-radius:14px">${icon('filter')}${activeCount(f) ? `<span class="badge">${activeCount(f)}</span>` : ''}</button>
      </div>
      <div class="chips" id="active-filters" style="margin-top:10px"></div>
    </div>
    <div class="seg" style="margin-top:14px"><button data-tab="list" class="${state.ui.historyTab === 'list' ? 'on' : ''}">รายการ</button><button data-tab="summary" class="${state.ui.historyTab === 'summary' ? 'on' : ''}">สรุปประจำเดือน</button></div>
    <div id="hist-body"></div>`;

  const draw = () => {
    const list = filterTx(allTx(), { ...f, month: allMonths ? '' : state.ui.month });
    const scoped = state.ui.scope === 'family' ? list : list.filter(t => t.members.some(m => m.member_id === state.ui.scope));
    const body = $('#hist-body', page);
    if (state.ui.historyTab === 'list') {
      const s = summarize(scoped, state.ui.scope);
      body.innerHTML = `<div class="row between small muted" style="margin:14px 4px 0"><span>${s.count} รายการ</span>
        <span><span class="income num">+${money(s.income)}</span> · <span class="expense num">-${money(s.expense)}</span></span></div>
        ${txListGrouped(scoped, state.ui.scope)}`;
      bindTxRows(body);
    } else {
      body.innerHTML = summaryHtml(scoped, list, allMonths);
    }
    $('#active-filters', page).innerHTML = activeChips(f);
    $$('[data-clear]', page).forEach(b => b.onclick = () => { delete f[b.dataset.clear]; if (b.dataset.clear === 'category') delete f.sub; renderHistory(page); });
  };
  draw();

  bindMonthScope(page, () => renderHistory(page));
  $('#all-months', page).onclick = () => { f.allMonths = !f.allMonths; renderHistory(page); };
  let t;
  $('#q', page).oninput = e => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; draw(); }, 200); };
  $('#filter-btn', page).onclick = () => openFilters(f, () => renderHistory(page));
  $$('[data-tab]', page).forEach(b => b.onclick = () => { state.ui.historyTab = b.dataset.tab; renderHistory(page); });
  return { title: 'ประวัติ' };
}

const activeCount = f => ['type', 'category', 'sub', 'member', 'tag'].filter(k => f[k]).length;

function activeChips(f) {
  const out = [];
  if (f.type) out.push(['type', f.type === 'income' ? 'รายรับ' : 'รายจ่าย']);
  if (f.category) out.push(['category', cat(f.category)?.name]);
  if (f.sub) out.push(['sub', cat(f.sub)?.name]);
  if (f.member) out.push(['member', memberName(f.member)]);
  if (f.tag) out.push(['tag', '#' + (tag(f.tag)?.name || '')]);
  return out.map(([k, l]) => `<button class="chip on" data-clear="${k}">${esc(l)} ${icon('x')}</button>`).join('');
}

function openFilters(f, done) {
  const tmp = { ...f };
  const s = openSheet(`<h3 class="sheet-title">ตัวกรอง</h3><div id="fbody"></div>
    <div class="btn-row"><button class="btn btn-ghost" id="f-reset">ล้างทั้งหมด</button><button class="btn btn-primary" id="f-apply">ใช้ตัวกรอง</button></div>`);
  const draw = () => {
    const cats = tmp.type ? mainCats(tmp.type, true) : mainCats('expense', true).concat(mainCats('income', true));
    $('#fbody', s.el).innerHTML = `
      <div class="field"><label>ประเภท</label><div class="seg">
        ${[['', 'ทั้งหมด'], ['expense', 'รายจ่าย'], ['income', 'รายรับ']].map(([v, l]) => `<button data-type="${v}" class="${(tmp.type || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="field"><label>หมวดหมู่หลัก</label><select class="input" id="f-cat"><option value="">ทั้งหมด</option>
        ${cats.map(c => `<option value="${esc(c.category_id)}" ${tmp.category === c.category_id ? 'selected' : ''}>${esc(c.name)}${c.type === 'income' && !tmp.type ? ' (รายรับ)' : ''}${c.status !== 'active' ? ' (ปิดใช้งาน)' : ''}</option>`).join('')}</select></div>
      <div class="field"><label>หมวดหมู่ย่อย</label><select class="input" id="f-sub" ${tmp.category ? '' : 'disabled'}><option value="">ทั้งหมด</option>
        ${tmp.category ? subCats(tmp.category, true).map(c => `<option value="${esc(c.category_id)}" ${tmp.sub === c.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('') : ''}</select></div>
      <div class="field"><label>สมาชิก</label><select class="input" id="f-member"><option value="">ทุกคน</option>
        ${members(true).map(m => `<option value="${esc(m.member_id)}" ${tmp.member === m.member_id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Tag</label><select class="input" id="f-tag"><option value="">ทั้งหมด</option>
        ${tags().map(t => `<option value="${esc(t.tag_id)}" ${tmp.tag === t.tag_id ? 'selected' : ''}>#${esc(t.name)}</option>`).join('')}</select></div>`;
    $$('[data-type]', s.el).forEach(b => b.onclick = () => { tmp.type = b.dataset.type; delete tmp.category; delete tmp.sub; draw(); });
    $('#f-cat', s.el).onchange = e => { tmp.category = e.target.value; delete tmp.sub; draw(); };
    $('#f-sub', s.el).onchange = e => { tmp.sub = e.target.value; };
    $('#f-member', s.el).onchange = e => { tmp.member = e.target.value; };
    $('#f-tag', s.el).onchange = e => { tmp.tag = e.target.value; };
  };
  draw();
  $('#f-reset', s.el).onclick = () => { ['type', 'category', 'sub', 'member', 'tag'].forEach(k => delete f[k]); s.close(); done(); };
  $('#f-apply', s.el).onclick = () => {
    ['type', 'category', 'sub', 'member', 'tag'].forEach(k => { if (tmp[k]) f[k] = tmp[k]; else delete f[k]; });
    s.close(); done();
  };
}

function summaryHtml(scoped, unscoped, allMonths) {
  const scope = state.ui.scope;
  const s = summarize(scoped, scope);
  const fam = summarize(unscoped, 'family');
  const prev = allMonths ? null : summarize(filterTx(allTx(), { ...state.ui.historyFilters, month: addMonths(state.ui.month, -1) }), scope);

  const mainItems = Object.entries(s.byMain).map(([id, v]) => ({ label: cat(id)?.name || '-', value: v, color: cat(id)?.color })).sort((a, b) => b.value - a.value);
  const subItems = Object.entries(s.bySub).map(([id, v]) => {
    const [mainId, none] = id.split(':');
    const c = none ? cat(mainId) : cat(id);
    const parent = none ? null : cat(c?.parent_id);
    return { label: none ? `${c?.name || '-'} (ไม่ระบุย่อย)` : `${parent?.name || ''} › ${c?.name || '-'}`, value: v, color: c?.color };
  }).sort((a, b) => b.value - a.value);
  const incItems = Object.entries(s.incomeByCat).map(([id, v]) => ({ label: cat(id)?.name || '-', value: v, color: cat(id)?.color || 'var(--income)' })).sort((a, b) => b.value - a.value);
  const tagItems = Object.entries(s.byTag).map(([id, v]) => ({ label: '#' + (tag(id)?.name || '-'), value: v, color: tag(id)?.color })).sort((a, b) => b.value - a.value);
  const memberRows = members(true).map(m => ({ m, v: fam.byMember[m.member_id] || 0 })).filter(x => x.v || x.m.status === 'active');

  const diff = (a, b) => {
    if (!prev || !b) return '';
    const p = Math.round(((a - b) / b) * 100);
    return `<span class="tiny ${p > 0 ? 'expense' : 'income'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% จากเดือนก่อน</span>`;
  };
  const changes = prev ? Object.keys({ ...s.byMain, ...prev.byMain }).map(id => ({ id, now: s.byMain[id] || 0, before: prev.byMain[id] || 0 }))
    .filter(x => x.before > 0 && Math.abs(x.now - x.before) / x.before >= 0.2 && Math.abs(x.now - x.before) >= 100)
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before)).slice(0, 3) : [];

  return `
    <div class="card" style="margin-top:14px">
      <div class="muted small">${allMonths ? 'ทุกเดือน' : esc(monthLabel(state.ui.month))} · ${scope === 'family' ? 'ทั้งครอบครัว' : esc(memberName(scope)) + ' (ตามสัดส่วนที่รับผิดชอบ)'}</div>
      <div class="kv"><span class="k">1. รายรับรวม</span><span class="v num income"><b>${baht(s.income)}</b><br>${diff(s.income, prev?.income)}</span></div>
      <div class="kv"><span class="k">2. รายจ่ายรวม</span><span class="v num expense"><b>${baht(s.expense)}</b><br>${diff(s.expense, prev?.expense)}</span></div>
      <div class="kv"><span class="k">3. รายรับหักรายจ่าย</span><span class="v num ${s.net >= 0 ? 'income' : 'expense'}"><b>${baht(s.net)}</b></span></div>
      <div class="kv"><span class="k">4. จำนวนรายการ</span><span class="v">${s.count} รายการ</span></div>
      ${scope !== 'family' ? `<p class="hint">รายรับที่ติดชื่อหลายคนจะแบ่งเท่ากันเพื่อแสดงในมุมมองรายคนเท่านั้น</p>` : ''}
    </div>
    ${changes.length ? `<div class="card"><b>แนวโน้มที่น่าสังเกต</b>${changes.map(x => `<div class="kv"><span class="k">${esc(cat(x.id)?.name || '-')}</span>
      <span class="v ${x.now > x.before ? 'expense' : 'income'}">${x.now > x.before ? 'เพิ่มขึ้น' : 'ลดลง'} ${money(Math.abs(x.now - x.before))} ฿</span></div>`).join('')}</div>` : ''}
    <div class="section-title"><h2>5. รายจ่ายแยกตามหัวข้อหลัก</h2></div>
    <div class="card">${mainItems.length ? `<div class="row" style="gap:14px"><div>${donut(mainItems.slice(0, 6), { size: 130, thick: 20, center: money(s.expense) })}</div><div class="grow">${legend(mainItems, s.expense)}</div></div>` : '<div class="empty">ไม่มีรายจ่าย</div>'}</div>
    <div class="section-title"><h2>6. รายจ่ายแยกตามรายการย่อย</h2></div>
    <div class="card">${subItems.length ? barList(subItems) : '<div class="empty">ไม่มีรายจ่าย</div>'}</div>
    <div class="section-title"><h2>7. รายรับแยกตามหมวดหมู่</h2></div>
    <div class="card">${incItems.length ? barList(incItems, 'var(--income)') : '<div class="empty">ไม่มีรายรับ</div>'}</div>
    <div class="section-title"><h2>8–10. ค่าใช้จ่ายของแต่ละคน</h2></div>
    <div class="card">
      ${memberRows.map(({ m, v }) => `<div class="kv"><span class="k row" style="gap:8px"><span class="dot" style="width:10px;height:10px;border-radius:50%;background:${esc(m.color)}"></span>ค่าใช้จ่ายของ${esc(m.name)}</span><span class="v num"><b>${baht(v)}</b></span></div>`).join('')}
      <div class="kv"><span class="k">ค่าใช้จ่ายรวมทุกคน</span><span class="v num expense"><b>${baht(fam.expense)}</b></span></div>
      <p class="hint">คำนวณตามสัดส่วนความรับผิดชอบจริงของแต่ละรายการ (ไม่นับยอดเต็มซ้ำ)</p>
    </div>
    ${tagItems.length ? `<div class="section-title"><h2>รายจ่ายตาม Tag</h2></div><div class="card">${barList(tagItems, 'var(--primary)')}</div>` : ''}`;
}
