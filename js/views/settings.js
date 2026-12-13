import { $, $$, esc, icon, uuid, dmyTime, openSheet, confirmDialog, toast, busy, money } from '../util.js';
import { state, me, isAdmin, settings, members, memberName, mainCats, subCats, tags, allQuickGroups, quickItems, txTitle, parseArr } from '../store.js';
import * as api from '../api.js';
import { catIcon, syncLabel } from '../components.js';
import { go } from '../app.js';

const COLORS = ['#F97316', '#0EA5E9', '#8B5CF6', '#14B8A6', '#EC4899', '#6366F1', '#EAB308', '#64748B', '#16A34A', '#F43F5E', '#06B6D4', '#84CC16'];

export function renderSettings(page, params) {
  const sec = params[0];
  const map = { members: secMembers, users: secUsers, categories: secCategories, tags: secTags, quick: secQuick, prefs: secPrefs, sync: secSync };
  if (sec && map[sec]) return map[sec](page);
  const m = me();
  page.innerHTML = `
    <div class="card row">
      <div class="tx-ico" style="background:${esc(state.idx.member?.[m.member_id]?.color || 'var(--primary)')}">${esc((memberName(m.member_id) || m.email || '?').slice(0, 1))}</div>
      <div class="grow"><b>${esc(m.member_id ? memberName(m.member_id) : 'ยังไม่ผูกสมาชิก')}</b><div class="small muted ellipsis">${m.link ? 'เข้าใช้งานด้วยลิงก์' : `${esc(m.email)} · ${m.role === 'admin' ? 'ผู้ดูแล' : 'สมาชิก'}`}</div></div>
      ${m.link ? `<button class="btn btn-ghost btn-sm" id="switch-me">เปลี่ยน</button>` : ''}
    </div>
    ${m.link ? `<button class="btn btn-soft btn-block" id="copy-link" style="margin-top:12px">คัดลอกลิงก์ให้สมาชิกในครอบครัว</button>` : ''}
    <div class="list" style="margin-top:14px">
      ${[
        ['members', 'สมาชิกในครอบครัว', members().map(x => x.name).join(', ')],
        ...(api.isLinkMode() ? [] : [['users', 'ผู้ใช้งาน / เชิญเข้าครอบครัว', isAdmin() ? `${(state.data.users || []).filter(u => u.status === 'active').length} บัญชี` : 'ดูรายชื่อ']]),
        ['categories', 'หมวดหมู่รายรับรายจ่าย', ''],
        ['tags', 'Tag', `${tags().length} รายการ`],
        ['quick', 'บันทึกด่วน', 'ปักหมุด / ซ่อน'],
        ['prefs', 'การแสดงผลและสิทธิ์', ''],
        ['sync', 'การซิงก์และสำรองข้อมูล', syncLabel()]
      ].map(([k, l, sub]) => `<button class="tx-row" data-sec="${k}"><div class="tx-main"><div class="tx-title">${esc(l)}</div>${sub ? `<div class="tx-sub">${esc(sub)}</div>` : ''}</div>${icon('right', 'muted')}</button>`).join('')}
      <button class="tx-row" data-sec="debts-link"><div class="tx-main"><div class="tx-title">เคลียร์หนี้ระหว่างสมาชิก</div></div>${icon('right', 'muted')}</button>
    </div>
    <button class="btn btn-ghost btn-block" id="logout" style="margin-top:18px;color:var(--expense)">${api.isLinkMode() ? 'ลบลิงก์ออกจากเครื่องนี้' : 'ออกจากระบบ'}</button>
    <p class="center tiny muted" style="margin-top:14px">Family Expense Tracker v1.0</p>`;
  $$('[data-sec]', page).forEach(b => b.onclick = () => go(b.dataset.sec === 'debts-link' ? '/debts' : '/settings/' + b.dataset.sec));
  $('#logout', page).onclick = async () => {
    const msg = api.isLinkMode() ? 'ลบลิงก์ออกจากเครื่องนี้? ครั้งหน้าต้องเปิดจากลิงก์อีกครั้ง' : 'ออกจากระบบบนเครื่องนี้?';
    if (await confirmDialog(msg, { ok: api.isLinkMode() ? 'ลบลิงก์' : 'ออกจากระบบ' })) api.logout();
  };
  $('#switch-me', page)?.addEventListener('click', () => { api.setMember(''); state.data.me.member_id = ''; go('/home', { replace: true }); });
  $('#copy-link', page)?.addEventListener('click', async () => {
    const link = location.origin + location.pathname + '?k=' + api.getKey();
    try { await navigator.clipboard.writeText(link); toast('คัดลอกลิงก์แล้ว ส่งให้เฉพาะคนในครอบครัวเท่านั้น', 'success', 3500); }
    catch (e) { openSheet(`<h3 class="sheet-title">ลิงก์เข้าใช้งาน</h3><textarea class="input" readonly>${esc(link)}</textarea><p class="hint">กดค้างเพื่อคัดลอก ส่งให้เฉพาะคนในครอบครัว</p>`); }
  });
  return { title: 'ตั้งค่า' };
}

const colorPicker = (cur) => `<div class="chips">${COLORS.map(c => `<button type="button" class="chip ${c === cur ? 'on' : ''}" data-color="${c}" style="padding:8px"><span class="dot" style="width:22px;height:22px;background:${c}"></span></button>`).join('')}</div>`;
function bindColor(el, onPick) {
  $$('[data-color]', el).forEach(b => b.onclick = () => { $$('[data-color]', el).forEach(x => x.classList.toggle('on', x === b)); onPick(b.dataset.color); });
}

// ---------------- สมาชิก ----------------
function secMembers(page) {
  const all = members(true);
  page.innerHTML = `
    <p class="hint">"สมาชิก" คือคนในครอบครัวที่ใช้แบ่งค่าใช้จ่าย แยกจาก "บัญชีผู้ใช้" ที่ใช้เข้าสู่ระบบ</p>
    <div class="list">${all.map(m => `<button class="tx-row" data-edit="${esc(m.member_id)}" ${isAdmin() ? '' : 'disabled'}>
      <span class="tx-ico" style="background:${esc(m.color)}">${esc(m.name.slice(0, 1))}</span>
      <div class="tx-main"><div class="tx-title">${esc(m.name)}</div><div class="tx-sub">${m.status === 'active' ? 'ใช้งาน' : 'ปิดใช้งาน'}</div></div></button>`).join('')}</div>
    ${isAdmin() ? `<button class="btn btn-soft btn-block" id="add" style="margin-top:14px">${icon('plus')} เพิ่มสมาชิก</button>` : '<p class="hint">เฉพาะผู้ดูแลที่แก้ไขสมาชิกได้</p>'}`;
  const edit = m => {
    let color = m?.color || COLORS[all.length % COLORS.length];
    const s = openSheet(`<h3 class="sheet-title">${m ? 'แก้ไขสมาชิก' : 'เพิ่มสมาชิก'}</h3>
      <div class="field"><label>ชื่อ</label><input class="input" id="m-name" maxlength="40" value="${esc(m?.name || '')}"></div>
      <div class="field"><span class="field-label">สี</span>${colorPicker(color)}</div>
      ${m ? `<div class="field"><label><input type="checkbox" id="m-active" ${m.status === 'active' ? 'checked' : ''}> ใช้งานอยู่</label><p class="hint">ปิดใช้งานแล้วจะไม่แสดงในฟอร์มใหม่ แต่ประวัติเดิมยังอยู่ครบ</p></div>` : ''}
      <p class="err" id="m-err"></p>
      <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="m-save">บันทึก</button></div>`);
    bindColor(s.el, c => { color = c; });
    $('#m-save', s.el).onclick = () => {
      if (!$('#m-name', s.el).value.trim()) { $('#m-err', s.el).textContent = 'กรุณาใส่ชื่อ'; return; }
      const payload = { member_id: m?.member_id || uuid(), name: $('#m-name', s.el).value, color, status: m && !$('#m-active', s.el).checked ? 'inactive' : 'active', expected_version: m ? Number(m.version) : undefined };
      s.close();
      api.background('บันทึกสมาชิก', () => api.call('saveMember', payload), { success: 'บันทึกแล้ว' }).catch(() => {});
    };
  };
  $('#add', page)?.addEventListener('click', () => edit(null));
  $$('[data-edit]', page).forEach(b => b.onclick = () => edit(state.idx.member[b.dataset.edit]));
  return { title: 'สมาชิก', back: true };
}

// ---------------- ผู้ใช้ ----------------
function secUsers(page) {
  const users = state.data.users || [];
  page.innerHTML = `
    <p class="hint">เพิ่มอีเมล Google ของคนในครอบครัว แล้วให้เขาเปิดแอปและกด "เข้าสู่ระบบด้วย Google" ด้วยอีเมลนั้น</p>
    <div class="list">${users.map(u => `<button class="tx-row" data-edit="${esc(u.user_id)}" ${isAdmin() ? '' : 'disabled'}>
      <div class="tx-main"><div class="tx-title ellipsis">${esc(u.email)}</div>
      <div class="tx-sub">${u.member_id ? 'สมาชิก: ' + esc(memberName(u.member_id)) : 'ยังไม่ผูกสมาชิก'} · ${u.role === 'admin' ? 'ผู้ดูแล' : 'ผู้ใช้'} · ${u.status === 'active' ? 'ใช้งาน' : 'ปิดใช้งาน'}</div></div></button>`).join('')}</div>
    ${isAdmin() ? `<button class="btn btn-soft btn-block" id="add" style="margin-top:14px">${icon('plus')} เชิญผู้ใช้</button>` : ''}`;
  const edit = u => {
    const s = openSheet(`<h3 class="sheet-title">${u ? 'แก้ไขผู้ใช้' : 'เชิญผู้ใช้ใหม่'}</h3>
      <div class="field"><label>อีเมล Google</label><input class="input" id="u-email" type="email" autocomplete="off" value="${esc(u?.email || '')}"></div>
      <div class="field"><label>ผูกกับสมาชิก</label><select class="input" id="u-member"><option value="">— ไม่ผูก —</option>
        ${members(true).map(m => `<option value="${esc(m.member_id)}" ${u?.member_id === m.member_id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
        <p class="hint">ใช้เป็นค่าเริ่มต้นของ "ใครเป็นคนจ่าย" และแสดงชื่อผู้บันทึก</p></div>
      <div class="field"><label>สิทธิ์</label><select class="input" id="u-role"><option value="member">ผู้ใช้ทั่วไป</option><option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>ผู้ดูแล (จัดการสมาชิก/ผู้ใช้/การตั้งค่า)</option></select></div>
      ${u ? `<div class="field"><label><input type="checkbox" id="u-active" ${u.status === 'active' ? 'checked' : ''}> อนุญาตให้เข้าใช้งาน</label></div>` : ''}
      <p class="err" id="u-err"></p>
      <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="u-save">บันทึก</button></div>`);
    $('#u-save', s.el).onclick = e => busy(e.currentTarget, async () => {
      try {
        await api.call('saveUser', { user_id: u?.user_id || uuid(), email: $('#u-email', s.el).value, member_id: $('#u-member', s.el).value, role: $('#u-role', s.el).value,
          status: u && !$('#u-active', s.el).checked ? 'inactive' : 'active', expected_version: u ? Number(u.version) : undefined });
        s.close(); toast(u ? 'บันทึกแล้ว' : 'เชิญแล้ว ให้ผู้ใช้เข้าสู่ระบบด้วยอีเมลนี้', 'success', 3500);
      } catch (ex) { $('#u-err', s.el).textContent = ex.message; }
    });
  };
  $('#add', page)?.addEventListener('click', () => edit(null));
  $$('[data-edit]', page).forEach(b => b.onclick = () => edit(state.idx.user[b.dataset.edit]));
  return { title: 'ผู้ใช้งาน', back: true };
}

// ---------------- หมวดหมู่ ----------------
let catType = 'expense';
function secCategories(page) {
  const mains = mainCats(catType, true);
  page.innerHTML = `
    <div class="seg"><button data-ct="expense" class="${catType === 'expense' ? 'on' : ''}">รายจ่าย</button><button data-ct="income" class="${catType === 'income' ? 'on' : ''}">รายรับ</button></div>
    <p class="hint">หมวดที่เคยใช้แล้วลบไม่ได้ (เพื่อไม่ให้ประวัติเสียหาย) ให้ใช้ "ปิดใช้งาน" แทน</p>
    ${mains.map(c => `<div class="card" style="padding:10px 14px">
      <div class="row" style="padding:6px 0">
        <button class="icon-btn" style="width:46px;height:46px;border-radius:14px;box-shadow:none;background:none;padding:0" data-icon="${esc(c.category_id)}" aria-label="แก้ไอคอน ${esc(c.name)}">${catIcon(c, true)}</button>
        <button class="tx-row" style="padding:0;border:0;min-height:46px" data-cat="${esc(c.category_id)}">
          <div class="tx-main"><div class="tx-title">${esc(c.name)} ${c.status !== 'active' ? '<span class="status voided">ปิดใช้งาน</span>' : ''}</div></div>${icon('edit', 'muted')}</button>
        <button class="btn btn-ghost btn-sm" data-icon="${esc(c.category_id)}">ไอคอน</button>
      </div>
      <div class="chips" style="margin:6px 0 4px 46px">${subCats(c.category_id, true).map(sc => `<button class="chip" data-cat="${esc(sc.category_id)}" style="${sc.status !== 'active' ? 'opacity:.5;text-decoration:line-through' : ''}">${esc(sc.name)}</button>`).join('')}
        <button class="chip" data-add-sub="${esc(c.category_id)}">+ รายการย่อย</button></div></div>`).join('')}
    <button class="btn btn-soft btn-block" id="add-main" style="margin-top:14px">${icon('plus')} เพิ่มหัวข้อหลัก</button>`;
  $$('[data-ct]', page).forEach(b => b.onclick = () => { catType = b.dataset.ct; secCategories(page); });
  const edit = (c, parentId) => {
    let color = c?.color || state.idx.cat?.[parentId]?.color || COLORS[0];
    const s = openSheet(`<h3 class="sheet-title">${c ? 'แก้ไขหมวดหมู่' : parentId ? `เพิ่มรายการย่อยใน "${esc(state.idx.cat[parentId].name)}"` : 'เพิ่มหัวข้อหลัก'}</h3>
      <div class="field"><label>ชื่อ</label><input class="input" id="c-name" maxlength="60" value="${esc(c?.name || '')}"></div>
      <div class="field"><span class="field-label">ไอคอน (อีโมจิ 1 ตัว)</span>
        <div class="row"><span id="c-icon-prev"></span><input class="input" id="c-icon" style="font-size:24px;text-align:center;width:90px" value="${esc(c?.icon || '')}" placeholder="🙂" autocomplete="off">
        <button type="button" class="btn btn-ghost btn-sm" id="c-icon-clear">ไม่ใช้ไอคอน</button></div>
        ${emojiSuggest()}</div>
      <div class="field"><span class="field-label">สี</span>${colorPicker(color)}</div>
      ${c ? `<div class="field"><label><input type="checkbox" id="c-active" ${c.status === 'active' ? 'checked' : ''}> เปิดใช้งาน</label></div>` : ''}
      <p class="err" id="c-err"></p>
      <div class="btn-row">${c ? `<button class="btn btn-ghost" id="c-del" style="color:var(--expense)">ลบ</button>` : `<button class="btn btn-ghost" data-close>ยกเลิก</button>`}<button class="btn btn-primary" id="c-save">บันทึก</button></div>`);
    const iconIn = $('#c-icon', s.el);
    const prev = () => { $('#c-icon-prev', s.el).innerHTML = `<span class="emoji-preview" style="background:${color}2E">${esc(iconIn.value || ($('#c-name', s.el).value || '?').slice(0, 1))}</span>`; };
    bindEmojiInput(s.el, iconIn, prev);
    $('#c-icon-clear', s.el).onclick = () => { iconIn.value = ''; prev(); };
    $('#c-name', s.el).oninput = prev;
    bindColor(s.el, x => { color = x; prev(); });
    prev();
    $('#c-save', s.el).onclick = () => {
      if (!$('#c-name', s.el).value.trim()) { $('#c-err', s.el).textContent = 'กรุณาใส่ชื่อ'; return; }
      const payload = c ? { category_id: c.category_id, name: $('#c-name', s.el).value, color, icon: iconIn.value, status: $('#c-active', s.el).checked ? 'active' : 'inactive', expected_version: Number(c.version) }
        : { category_id: uuid(), type: catType, parent_id: parentId || '', name: $('#c-name', s.el).value, color, icon: iconIn.value };
      s.close();
      api.background('บันทึกหมวดหมู่', () => api.call('saveCategory', payload), { success: 'บันทึกแล้ว' }).catch(() => {});
    };
    $('#c-del', s.el)?.addEventListener('click', e => busy(e.currentTarget, async () => {
      try { await api.call('deleteCategory', { category_id: c.category_id }); s.close(); toast('ลบแล้ว', 'success'); } catch (ex) { $('#c-err', s.el).textContent = ex.message; }
    }));
  };
  $$('[data-cat]', page).forEach(b => b.onclick = () => edit(state.idx.cat[b.dataset.cat]));
  $$('[data-icon]', page).forEach(b => b.onclick = () => editIcon(state.idx.cat[b.dataset.icon]));
  $$('[data-add-sub]', page).forEach(b => b.onclick = () => edit(null, b.dataset.addSub));
  $('#add-main', page).onclick = () => edit(null, '');
  return { title: 'หมวดหมู่', back: true };
}

// ---------------- ไอคอนอีโมจิ ----------------
const EMOJI_SUGGEST = ['🍜', '🍚', '🥬', '☕', '🧋', '🍱', '🧾', '💡', '💧', '📶', '📱', '🚗', '⛽', '🛣️', '🚌', '🏠', '🧹', '🔧', '💊', '🏥', '📚', '🎓', '🛍️', '👕', '🎁', '🐶', '👶', '✈️', '🎮', '💄', '💼', '💰', '💸', '🏪', '📈', '📦'];
function emojiSuggest() {
  return `<div class="chips" style="margin-top:10px">${EMOJI_SUGGEST.map(e => `<button type="button" class="chip" data-emoji="${e}" style="font-size:20px;padding:6px 10px;min-height:40px">${e}</button>`).join('')}</div>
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
function bindEmojiInput(root, input, onChange) {
  input.addEventListener('input', () => {
    const e = pickEmoji(input.value);
    if (input.value && !e) toast('กรุณาใส่อีโมจิ 1 ตัว', 'error', 1800);
    input.value = e;
    onChange();
  });
  $$('[data-emoji]', root).forEach(b => b.onclick = () => { input.value = b.dataset.emoji; onChange(); });
}
function editIcon(c) {
  const color = /^#[0-9A-Fa-f]{6}$/.test(c.color || '') ? c.color : '#94A3B8';
  const s = openSheet(`<h3 class="sheet-title">ไอคอนของ "${esc(c.name)}"</h3>
    <div class="row" style="margin-top:10px"><span id="i-prev"></span>
      <input class="input" id="i-in" style="font-size:28px;text-align:center;width:100px" value="${esc(c.icon || '')}" placeholder="🙂" autocomplete="off" aria-label="อีโมจิ">
      <button type="button" class="btn btn-ghost btn-sm" id="i-clear">ไม่ใช้ไอคอน</button></div>
    ${emojiSuggest()}
    <p class="err" id="i-err"></p>
    <div class="btn-row"><button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn btn-primary" id="i-save">บันทึก</button></div>`);
  const input = $('#i-in', s.el);
  const prev = () => { $('#i-prev', s.el).innerHTML = `<span class="emoji-preview" style="background:${color}2E">${esc(input.value || c.name.slice(0, 1))}</span>`; };
  bindEmojiInput(s.el, input, prev);
  $('#i-clear', s.el).onclick = () => { input.value = ''; prev(); };
  prev();
  $('#i-save', s.el).onclick = () => {
    const payload = { category_id: c.category_id, name: c.name, color: c.color, icon: input.value, status: c.status, expected_version: Number(c.version) };
    s.close();
    api.background('เปลี่ยนไอคอน', () => api.call('saveCategory', payload), { success: 'เปลี่ยนไอคอนแล้ว' }).catch(() => {});
  };
}

// ---------------- Tag ----------------
function secTags(page) {
  page.innerHTML = `
    <div class="list">${tags().map(t => `<button class="tx-row" data-edit="${esc(t.tag_id)}"><span class="dot" style="width:12px;height:12px;border-radius:50%;background:${esc(t.color)}"></span>
      <div class="tx-main"><div class="tx-title">#${esc(t.name)}</div></div>${icon('edit', 'muted')}</button>`).join('') || '<div class="empty">ยังไม่มี Tag</div>'}</div>
    <button class="btn btn-soft btn-block" id="add" style="margin-top:14px">${icon('plus')} เพิ่ม Tag</button>
    <p class="hint">Tag แยกจากหมวดหมู่และชื่อสมาชิก ใช้ค้นหา/กรองในหน้าประวัติ และดูสรุปรายจ่ายตาม Tag ได้</p>`;
  const edit = t => {
    let color = t?.color || COLORS[2];
    const s = openSheet(`<h3 class="sheet-title">${t ? 'แก้ไข Tag' : 'เพิ่ม Tag'}</h3>
      <div class="field"><label>ชื่อ Tag</label><input class="input" id="t-name" maxlength="40" value="${esc(t?.name || '')}"></div>
      <div class="field"><span class="field-label">สี</span>${colorPicker(color)}</div>
      <p class="err" id="t-err"></p>
      <div class="btn-row">${t ? `<button class="btn btn-ghost" id="t-del" style="color:var(--expense)">ลบ</button>` : `<button class="btn btn-ghost" data-close>ยกเลิก</button>`}<button class="btn btn-primary" id="t-save">บันทึก</button></div>`);
    bindColor(s.el, x => { color = x; });
    $('#t-save', s.el).onclick = () => {
      if (!$('#t-name', s.el).value.trim()) { $('#t-err', s.el).textContent = 'กรุณาใส่ชื่อ Tag'; return; }
      const payload = { tag_id: t?.tag_id || uuid(), name: $('#t-name', s.el).value, color, expected_version: t ? Number(t.version) : undefined };
      s.close();
      api.background('บันทึก Tag', () => api.call('saveTag', payload), { success: 'บันทึกแล้ว' }).catch(() => {});
    };
    $('#t-del', s.el)?.addEventListener('click', async () => {
      if (!(await confirmDialog(`ลบ Tag "${t.name}"? รายการเก่าที่ติด Tag นี้จะยังแสดงชื่อแบบขีดฆ่า`, { danger: true, ok: 'ลบ' }))) return;
      try { await api.call('deleteTag', { tag_id: t.tag_id }); s.close(); toast('ลบแล้ว', 'success'); } catch (ex) { toast(ex.message, 'error'); }
    });
  };
  $('#add', page).onclick = () => edit(null);
  $$('[data-edit]', page).forEach(b => b.onclick = () => edit(state.idx.tag[b.dataset.edit]));
  return { title: 'Tag', back: true };
}

// ---------------- บันทึกด่วน ----------------
function secQuick(page) {
  const s = settings();
  const pins = parseArr(s.quick_pins), hidden = parseArr(s.quick_hidden);
  const groups = allQuickGroups();
  const shown = new Set(quickItems(8).map(q => q.key));
  page.innerHTML = `
    <p class="hint">ระบบเรียงรายการที่บันทึกบ่อยที่สุดให้อัตโนมัติ (นับแยกตามหมวดย่อย + ชื่อรายการ) แสดง 8 อันดับบนหน้าหลัก ปักหมุดเพื่อให้อยู่บนสุดเสมอ หรือซ่อนรายการที่ไม่ต้องการ</p>
    <div class="list">${groups.map(g => `<div class="tx-row">
      <div class="tx-main"><div class="tx-title">${pins.includes(g.key) ? '📌 ' : ''}${esc(txTitle(g.latest))} ${shown.has(g.key) ? '<span class="status paid">แสดงอยู่</span>' : ''}</div>
      <div class="tx-sub">${esc(g.latest.sub?.name || g.latest.main?.name || '')} · ใช้ ${g.count} ครั้ง · ล่าสุด ${money(g.latest.amount)}</div></div>
      <button class="btn btn-sm ${pins.includes(g.key) ? 'btn-primary' : 'btn-ghost'}" data-pin="${esc(g.key)}">${pins.includes(g.key) ? 'เลิกปัก' : 'ปักหมุด'}</button>
      <button class="btn btn-sm btn-ghost" data-hide="${esc(g.key)}">${hidden.includes(g.key) ? 'แสดง' : 'ซ่อน'}</button></div>`).join('') || '<div class="empty">ยังไม่มีประวัติการบันทึก</div>'}</div>`;
  const save = async (np, nh) => { try { await api.call('saveSettings', { values: { quick_pins: np, quick_hidden: nh } }); } catch (e) { toast(e.message, 'error'); } };
  $$('[data-pin]', page).forEach(b => b.onclick = () => {
    const k = b.dataset.pin;
    save(pins.includes(k) ? pins.filter(x => x !== k) : pins.concat(k), hidden.filter(x => x !== k));
  });
  $$('[data-hide]', page).forEach(b => b.onclick = () => {
    const k = b.dataset.hide;
    save(pins.filter(x => x !== k), hidden.includes(k) ? hidden.filter(x => x !== k) : hidden.concat(k));
  });
  return { title: 'บันทึกด่วน', back: true };
}

// ---------------- การแสดงผล / สิทธิ์ ----------------
function secPrefs(page) {
  const s = settings();
  const admin = isAdmin();
  page.innerHTML = `
    <div class="card">
      <div class="field" style="margin-top:0"><label>ชื่อครอบครัว (แสดงบนหน้าหลัก)</label><input class="input" id="p-name" value="${esc(s.family_name)}" ${admin ? '' : 'disabled'} maxlength="60"></div>
      <div class="field"><label>การแสดงปี</label><div class="seg"><button data-era="CE" class="${s.year_era !== 'BE' ? 'on' : ''}">ค.ศ. (2026)</button><button data-era="BE" class="${s.year_era === 'BE' ? 'on' : ''}">พ.ศ. (2569)</button></div></div>
      <div class="field"><label>สิทธิ์การแก้ไข/ลบรายการ</label>
        <select class="input" id="p-policy" ${admin ? '' : 'disabled'}><option value="all">ทุกคนแก้ไข/ลบได้ทุกรายการ</option><option value="own" ${s.edit_policy === 'own' ? 'selected' : ''}>แก้ไข/ลบได้เฉพาะรายการที่ตัวเองบันทึก (ผู้ดูแลแก้ได้ทั้งหมด)</option></select></div>
      ${admin ? `<button class="btn btn-primary btn-block" id="p-save" style="margin-top:16px">บันทึก</button>` : '<p class="hint">ชื่อครอบครัวและสิทธิ์ เปลี่ยนได้เฉพาะผู้ดูแล</p>'}
    </div>`;
  let era = s.year_era === 'BE' ? 'BE' : 'CE';
  $$('[data-era]', page).forEach(b => b.onclick = async () => {
    era = b.dataset.era;
    $$('[data-era]', page).forEach(x => x.classList.toggle('on', x === b));
    if (!admin) { try { await api.call('saveSettings', { values: { year_era: era } }); toast('บันทึกแล้ว', 'success'); } catch (e) { toast(e.message, 'error'); } }
  });
  $('#p-save', page)?.addEventListener('click', e => busy(e.currentTarget, async () => {
    try { await api.call('saveSettings', { values: { family_name: $('#p-name', page).value, edit_policy: $('#p-policy', page).value, year_era: era } }); toast('บันทึกแล้ว', 'success'); }
    catch (ex) { toast(ex.message, 'error'); }
  }));
  return { title: 'การแสดงผลและสิทธิ์', back: true };
}

// ---------------- ซิงก์ / สำรองข้อมูล ----------------
function secSync(page) {
  const sy = state.sync;
  page.innerHTML = `
    <div class="card">
      <div class="kv"><span class="k">สถานะ</span><span class="v">${esc(syncLabel())}</span></div>
      <div class="kv"><span class="k">ซิงก์ล่าสุด</span><span class="v">${sy.lastSync ? esc(dmyTime(new Date(sy.lastSync).toISOString())) : '-'}</span></div>
      <div class="kv"><span class="k">รายการรอส่ง (ออฟไลน์)</span><span class="v">${state.outbox.length}</span></div>
      <div class="kv"><span class="k">เวอร์ชันข้อมูล</span><span class="v">${esc(state.data.data_version)}</span></div>
      <button class="btn btn-soft btn-block" id="sync-now" style="margin-top:12px">${icon('sync')} ซิงก์ตอนนี้</button>
      <p class="hint">แอปตรวจข้อมูลใหม่จากสมาชิกคนอื่นทุก 20 วินาที และทุกครั้งที่เปิดแอปกลับมา</p>
    </div>
    <div class="card">
      <b>สำรองข้อมูล</b>
      <p class="small muted">ระบบสำรองไฟล์ Google Sheets อัตโนมัติทุกวัน (ตี 3) เก็บไว้ 30 ชุดล่าสุดในโฟลเดอร์ "FamilyExpense Backups" ใน Google Drive ของผู้ดูแล</p>
      ${isAdmin() ? `<button class="btn btn-ghost btn-block" id="backup">สำรองข้อมูลตอนนี้</button><p class="small" id="backup-res"></p>` : ''}
    </div>`;
  $('#sync-now', page).onclick = e => busy(e.currentTarget, async () => {
    try { await api.flushOutbox(); await api.refresh(true); toast('ซิงก์แล้ว', 'success'); } catch (ex) { toast(ex.message, 'error'); }
  });
  $('#backup', page)?.addEventListener('click', e => busy(e.currentTarget, async () => {
    try { const r = await api.call('backupNow'); $('#backup-res', page).innerHTML = `สำรองแล้ว: <a href="${esc(r.backup.url)}" target="_blank" rel="noopener">${esc(r.backup.name)}</a>`; }
    catch (ex) { toast(ex.message, 'error'); }
  }));
  return { title: 'ซิงก์และสำรองข้อมูล', back: true };
}
