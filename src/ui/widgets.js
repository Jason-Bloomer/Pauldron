import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { UNITS, toUnit, fromUnit } from '../core/units.js';

/**
 * A numeric input that edits a value stored in canonical units (mm, degrees, percent).
 * `unit` is 'len' (follows the app units), 'deg', 'pct' or a fixed string.
 * Supports arrow keys (Shift = ×10), mouse wheel while focused, and simple maths ("=320*0.95").
 */
export function numInput({ value, unit = 'len', units, onInput, onChange, onFocus, onBlur, axis, step, min, max, title }) {
  const isLen = unit === 'len';
  const U = () => (isLen ? UNITS[units()] : null);
  const disp = (v) => (isLen ? +toUnit(v, units()).toFixed(U().decimals + (units() === 'mm' ? 1 : 0)) : +(+v).toFixed(unit === 'pct' ? 2 : 1));
  const parse = (s) => {
    s = String(s).trim().replace(',', '.').replace(/^=/, '');
    let n;
    n = /^[0-9+\-*/(). ]+$/.test(s) ? evalArith(s) : parseFloat(s);
    if (!isFinite(n)) return null;
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return isLen ? fromUnit(n, units()) : n;
  };
  const input = h('input', { type: 'text', inputmode: 'decimal', spellcheck: false, title: title ?? '' });
  const uLabel = h('span.u');
  const wrap = h('div.num', axis ? h(`span.ax.${axis}`, axis.toUpperCase()) : null, input, uLabel);
  let current = value;
  const refresh = () => {
    if (document.activeElement !== input) input.value = disp(current);
    uLabel.textContent = isLen ? U().label : unit === 'deg' ? '°' : unit === 'pct' ? '%' : unit;
  };
  const commit = (fire) => {
    const v = parse(input.value);
    if (v === null) { input.value = disp(current); return; }
    current = v;
    onInput?.(v);
    if (fire) onChange?.(v);
  };
  input.addEventListener('focus', () => { input.select(); onFocus?.(); });
  input.addEventListener('blur', () => { commit(true); refresh(); onBlur?.(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { commit(true); input.select(); e.preventDefault(); }
    else if (e.key === 'Escape') { input.value = disp(current); input.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const st = (step ?? (isLen ? U().step * (units() === 'mm' ? 1 : 1) : unit === 'pct' ? 0.5 : 1)) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      const shown = parseFloat(input.value) || 0;
      input.value = +(shown + (e.key === 'ArrowUp' ? st : -st)).toFixed(4);
      commit(true);
    }
  });
  input.addEventListener('wheel', (e) => {
    if (document.activeElement !== input) return;
    e.preventDefault();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: e.deltaY < 0 ? 'ArrowUp' : 'ArrowDown', shiftKey: e.shiftKey }));
  }, { passive: false });
  wrap.set = (v) => { current = v; refresh(); };
  wrap.refresh = refresh;
  wrap.input = input;
  refresh();
  return wrap;
}

/** Safe arithmetic: + - * / and parentheses. Returns NaN on bad input. */
export function evalArith(src) {
  const t = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[-+*/()]/gi) ?? [];
  let i = 0;
  const peek = () => t[i], next = () => t[i++];
  const factor = () => {
    const k = next();
    if (k === '-') return -factor();
    if (k === '+') return factor();
    if (k === '(') { const v = expr(); if (next() !== ')') throw 0; return v; }
    const v = parseFloat(k); if (!isFinite(v)) throw 0; return v;
  };
  const term = () => { let v = factor(); while (peek() === '*' || peek() === '/') v = next() === '*' ? v * factor() : v / factor(); return v; };
  const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') v = next() === '+' ? v + term() : v - term(); return v; };
  try { const v = expr(); return i === t.length ? v : NaN; } catch { return NaN; }
}

export function iconButton(name, title, onClick, cls = '') {
  return h(`button.icon-btn${cls ? '.' + cls : ''}`, { title, 'aria-label': title, html: icon(name, 16), onclick: onClick, type: 'button' });
}

export function section(title, { open = true, id } = {}, ...body) {
  const sec = h('div.section' + (open ? '.open' : ''));
  const head = h('button.sec-head', { type: 'button', html: icon('chevron', 14), onclick: () => sec.classList.toggle('open') });
  head.append(title);
  sec.append(head, h('div.sec-body', ...body));
  if (id) sec.dataset.id = id;
  return sec;
}

export function checkbox(label, checked, onChange) {
  const inp = h('input', { type: 'checkbox', checked, onchange: () => onChange(inp.checked) });
  return h('label.check', inp, label);
}

// ---- modal ---------------------------------------------------------------------------
export function modal({ title, body, buttons = [{ label: 'Close', value: null }], wide = false, onOpen }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modalRoot');
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const p = buttons.find(b => b.primary); if (p) { e.preventDefault(); e.stopPropagation(); close(typeof p.value === 'function' ? p.value() : p.value); }
      }
    };
    const foot = h('footer', buttons.map(b => h(`button.btn${b.primary ? '.primary' : ''}${b.danger ? '.danger' : ''}`, {
      type: 'button', onclick: () => close(typeof b.value === 'function' ? b.value() : b.value),
    }, b.label)));
    const dlg = h(`div.modal${wide ? '.wide' : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', title, iconButton('close', 'Close', () => close(null))),
      h('div.body', body),
      foot);
    const back = h('div.modal-back', { onmousedown: (e) => { if (e.target === back) close(null); } }, dlg);
    root.appendChild(back);
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { (dlg.querySelector('[autofocus]') || foot.querySelector('.primary') || foot.lastChild)?.focus(); onOpen?.(dlg); }, 0);
  });
}

export function toast(msg, kind = '', ms = 3200) {
  const t = h(`div.toast${kind ? '.' + kind : ''}`, msg);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// ---- menus ---------------------------------------------------------------------------
/** items: { label, kbd, action, enabled(), checked(), sub: [...] } or '-' */
export function buildMenubar(container, menus) {
  clear(container);
  let openMenu = null;
  const closeAll = () => { openMenu?.classList.remove('open'); openMenu = null; };
  document.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeAll(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  const renderItems = (list, items) => {
    clear(list);
    for (const it of items) {
      if (it === '-') { list.append(h('div.mi-sep')); continue; }
      if (it.sub) {
        const subList = h('div.menu-list');
        const wrap = h('div.mi-sub', h('button.mi', { type: 'button' }, h('span.check'), it.label, h('span.kbd', '▸')), subList);
        renderItems(subList, typeof it.sub === 'function' ? it.sub() : it.sub);
        list.append(wrap);
        continue;
      }
      const enabled = it.enabled ? it.enabled() : true;
      const checked = it.checked ? it.checked() : null;
      list.append(h('button.mi', {
        type: 'button', disabled: !enabled,
        onclick: () => { closeAll(); it.action?.(); },
      }, h('span.check', checked === null ? '' : checked ? '✓' : ''), it.label, it.kbd ? h('span.kbd', it.kbd) : null));
    }
  };
  for (const m of menus) {
    const list = h('div.menu-list', { role: 'menu' });
    const btn = h('button', { type: 'button' }, m.label);
    const menu = h('div.menu', btn, list);
    const open = () => { closeAll(); renderItems(list, m.items()); menu.classList.add('open'); openMenu = menu; };
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); if (openMenu === menu) closeAll(); else open(); });
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); open(); list.querySelector('.mi:not(:disabled)')?.focus(); } });
    btn.addEventListener('mouseenter', () => { if (openMenu && openMenu !== menu) open(); });
    container.append(menu);
  }
}
