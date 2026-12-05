import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { BLANKS } from '../armor/blanks.js';
import { BONE_LABEL } from '../mannequin/Mannequin.js';
import { fmt } from '../core/units.js';
import { openImport, openExport } from './dialogs.js';

export function PartsPanel(app) {
  const el = h('div');
  const list = h('ul.plist', { role: 'listbox', 'aria-label': 'Parts' });
  const summary = h('div.lbl-sm', { style: { padding: '8px 2px' } });
  const blankSel = h('select.sel', { 'aria-label': 'Add a starter blank', onchange: () => { if (blankSel.value) app.addBlank(blankSel.value); blankSel.value = ''; } },
    h('option', { value: '' }, 'Add starter blank…'),
    BLANKS.map(b => h('option', { value: b.key }, b.label + (b.mirror ? ' (L + R)' : ''))));

  el.append(
    h('div.section',
      h('div.sec-plain', h('span', { html: icon('layers', 15) }), 'Parts'),
      h('div.parts-tools',
        h('button.btn.small.primary', { type: 'button', onclick: () => openImport(app), html: icon('import', 14) + ' Import models' }),
        h('button.btn.small', { type: 'button', onclick: () => openExport(app), html: icon('export', 14) + ' Export STLs' })),
      blankSel),
    list, summary);

  const render = () => {
    clear(list);
    const items = [...app.pieces.items.values()];
    if (!items.length) {
      list.append(h('li.empty', 'No parts yet. Import your armor files (STL, OBJ, 3MF, PLY, GLB), drop them on the viewport, or add a starter blank to test-fit.'));
    }
    let tooBig = 0;
    for (const it of items) {
      const d = it.data;
      const fit = app.bedFit(d.id);
      if (!fit.fits) tooBig++;
      const an = it.analysis;
      const badges = [];
      if (an?.inside) badges.push(h('span.badge.bad', { title: 'Part of this piece is inside the body' }, 'clips'));
      else if (an?.tight) badges.push(h('span.badge.warn', { title: 'Closer to the body than the padding allowance' }, 'tight'));
      badges.push(fit.fits ? h('span.badge.ok', { title: 'Fits the print bed' }, 'fits') : h('span.badge.bad', { title: `Larger than the print bed: about ${fit.pieces} pieces` }, `×${fit.pieces}`));
      const eye = h('button.icon-btn', { type: 'button', title: d.visible ? 'Hide' : 'Show', html: icon(d.visible ? 'eye' : 'eyeOff', 15), onclick: (e) => { e.stopPropagation(); app.updatePiece(d.id, { visible: !d.visible }, d.visible ? 'Hide' : 'Show'); } });
      const lock = h(`button.icon-btn${d.locked ? '.on' : ''}`, { type: 'button', title: d.locked ? 'Unlock' : 'Lock (prevents accidental moves)', html: icon(d.locked ? 'lock' : 'unlock', 15), onclick: (e) => { e.stopPropagation(); app.updatePiece(d.id, { locked: !d.locked }, 'Lock'); app.select(app.pieces.selectedId); } });
      const li = h(`li.pitem${app.pieces.selectedId === d.id ? '.sel' : ''}${d.visible ? '' : '.hidden'}`, {
        role: 'option', tabindex: 0, 'aria-selected': app.pieces.selectedId === d.id ? 'true' : 'false',
        onclick: () => app.select(d.id),
        ondblclick: () => { app.select(d.id); app.frameSelection(); },
        onkeydown: (e) => { if (e.key === 'Enter') app.select(d.id); },
      },
        h('span.swatch', { style: { background: d.color } }),
        h('div', h('div.pname', d.twin ? h('span', { title: 'Linked mirror', html: icon('link', 11) + ' ' }) : null, d.name),
          h('div.pmeta', `${BONE_LABEL[d.bone] ?? 'World'} · ${Math.round(d.scale[0] * 100)}/${Math.round(d.scale[1] * 100)}/${Math.round(d.scale[2] * 100)}%`)),
        h('div.row.tight', badges), eye, lock);
      list.append(li);
    }
    summary.textContent = items.length
      ? `${items.length} part${items.length > 1 ? 's' : ''} · bed ${app.settings.bed.map(v => fmt(v, app.units, false)).join(' × ')} ${app.units}${tooBig ? ` · ${tooBig} need splitting` : ''}`
      : '';
  };
  for (const e of ['pieces', 'selection', 'units', 'analysis', 'settings']) app.on(e, render);
  render();
  return { el };
}
