import * as THREE from 'three';
import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { numInput, iconButton, section, checkbox } from './widgets.js';
import { BONES, BONE_LABEL } from '../mannequin/Mannequin.js';
import { fmt } from '../core/units.js';

const D2R = Math.PI / 180;

export function PropertiesPanel(app) {
  const el = h('div');
  let builtFor = undefined;
  let live = []; // functions that refresh values without rebuilding
  let uniform = true;

  const vec = (label, unit, get, set, opts = {}) => {
    const fields = [0, 1, 2].map(i => numInput({
      value: get()[i], unit, units: () => app.units, axis: 'xyz'[i], step: opts.step, min: opts.min,
      onChange: (v) => { const cur = [...get()]; if (Math.abs(cur[i] - v) < 1e-6) return; set(i, v, cur); },
    }));
    live.push(() => { const v = get(); fields.forEach((f, i) => f.set(v[i])); });
    const unitTxt = unit === 'len' ? app.units : unit === 'deg' ? '°' : unit === 'pct' ? '%' : '';
    return h('div.vec', h('label', { title: `${label} (${unitTxt})` }, label, ' ', h('small', unitTxt)), ...fields, opts.after ?? h('span'));
  };

  function buildPiece(it) {
    const id = it.data.id;
    const d = () => app.pieces.get(id)?.data ?? it.data;
    const name = h('input.txt', { value: d().name, 'aria-label': 'Part name', onchange: () => app.updatePiece(id, { name: name.value.trim() || 'Part' }, 'Rename') });
    live.push(() => { if (document.activeElement !== name) name.value = d().name; });

    const boneSel = h('select.sel', { 'aria-label': 'Attached to', onchange: () => app.attachSelected(boneSel.value) },
      h('option', { value: 'world' }, 'World (does not follow pose)'),
      BONES.map(([b]) => h('option', { value: b }, BONE_LABEL[b])));
    live.push(() => { boneSel.value = d().bone; });

    const euler = () => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...d().quat), 'XYZ'); return [e.x / D2R, e.y / D2R, e.z / D2R]; };
    const geoSize = () => app.pieces.get(id).mesh.geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
    const lockBtn = iconButton('link', 'Lock proportions (uniform scale)', () => { uniform = !uniform; lockBtn.classList.toggle('on', uniform); }, uniform ? 'on' : '');

    const fit = h('div');
    const renderFit = () => {
      clear(fit);
      const f = app.bedFit(id);
      const bed = [...app.settings.bed].sort((a, b) => b - a);
      fit.append(
        h('div.row', f.fits ? h('span.badge.ok', 'Fits your print bed') : h('span.badge.bad', `Too big: split into ~${f.pieces} pieces`)),
        h('dl.kv', { style: { marginTop: '6px' } },
          h('dt', 'Part (largest → smallest)'), h('dd', f.size.map(v => fmt(v, app.units, false)).join(' × ') + ' ' + app.units),
          h('dt', 'Bed'), h('dd', bed.map(v => fmt(v, app.units, false)).join(' × ') + ' ' + app.units)));
      const an = app.pieces.get(id)?.analysis;
      if (an) fit.append(h('div', { style: { marginTop: '6px' } },
        an.inside ? h('span.badge.bad', `${an.inside} points inside the body`) : an.tight ? h('span.badge.warn', `${an.tight} points closer than ${fmt(app.settings.padding, app.units)}`) : h('span.badge.ok', 'Clears the body'),
        h('span.lbl-sm', ` closest gap ${fmt(Math.max(0, an.minD), app.units)}${an.minD < 0 ? ` (${fmt(-an.minD, app.units)} inside)` : ''}`)));
    };
    live.push(renderFit);

    const twinRow = h('div.row');
    const renderTwin = () => {
      clear(twinRow);
      const t = d().twin && app.pieces.get(d().twin);
      if (t) twinRow.append(h('span.badge.info', { html: icon('link', 11) + ' Mirrored with ' }), h('span.lbl-sm', t.data.name), h('span.grow'), h('button.btn.small', { type: 'button', onclick: () => app.unlinkSelected() }, 'Unlink'));
      else twinRow.append(h('button.btn.small', { type: 'button', onclick: () => app.mirrorSelected(), html: icon('mirror', 14) + ' Mirror to other side' }));
    };
    live.push(renderTwin);

    const color = h('input', { type: 'color', value: d().color, 'aria-label': 'Colour', onchange: () => app.updatePiece(id, { color: color.value }, 'Colour') });
    const opacity = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: d().opacity, 'aria-label': 'Opacity', oninput: () => app.updatePiece(id, { opacity: +opacity.value }, false), onchange: () => app.commit('Opacity') });

    const g = app.pieces.geoms.get(d().geom);
    const tris = (it.mesh.geometry.index ? it.mesh.geometry.index.count : it.mesh.geometry.attributes.position.count) / 3;
    const orig = geoSize();

    el.append(
      h('div.section', h('div.sec-plain', 'Part'), name,
        h('div', { style: { marginTop: '8px' } }, h('div.lbl-sm', 'Attached to (follows this bone when posing)'),
          h('div.row', { style: { flexWrap: 'nowrap' } }, boneSel, h('button.btn.small', { type: 'button', title: 'Attach to the nearest body part', onclick: () => app.attachSelected('auto'), html: icon('magnet', 14) + ' Auto' }))),
        h('div', { style: { marginTop: '8px' } }, twinRow)),
      section('Transform', { open: true },
        vec('Position', 'len', () => d().pos, (i, v, cur) => { cur[i] = v; app.updatePiece(id, { pos: cur }, 'Move'); }),
        vec('Rotation', 'deg', euler, (i, v, cur) => { cur[i] = v; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(cur[0] * D2R, cur[1] * D2R, cur[2] * D2R, 'XYZ')); app.updatePiece(id, { quat: q.toArray() }, 'Rotate'); }, { step: 1 }),
        vec('Scale', 'pct', () => d().scale.map(v => v * 100), (i, v, cur) => {
          const s = [...d().scale];
          if (uniform) { const k = (v / 100) / s[i]; for (let a = 0; a < 3; a++) s[a] *= k; } else s[i] = v / 100;
          app.updatePiece(id, { scale: s }, 'Scale');
        }, { after: lockBtn, step: 0.5, min: 0.1 }),
        vec('Size', 'len', () => { const gs = geoSize(); return d().scale.map((s, i) => Math.abs(s) * gs[i]); }, (i, v) => {
          const gs = geoSize(); const s = [...d().scale];
          const target = v / gs[i];
          if (uniform) { const k = target / s[i]; for (let a = 0; a < 3; a++) s[a] *= k; } else s[i] = target;
          app.updatePiece(id, { scale: s }, 'Resize');
        }, { after: h('span'), min: 0.1 }),
        h('div.row', { style: { marginTop: '6px' } },
          h('button.btn.small', { type: 'button', onclick: () => app.resetScale() }, 'Reset scale'),
          h('button.btn.small', { type: 'button', onclick: () => app.updatePiece(id, { quat: [0, 0, 0, 1] }, 'Reset rotation') }, 'Reset rotation')),
        h('p.lbl-sm', { style: { margin: '6px 0 0' } }, 'Scale is per local axis, so a chest plate can be wider without getting deeper. Type maths too: 320*0.95')),
      section('Fit to body', { open: true },
        h('p.lbl-sm', { style: { margin: '0 0 6px' } }, `Snug fit finds the smallest scale that keeps ${fmt(app.settings.padding, app.units)} of padding everywhere (change it in Settings). Place the part roughly first.`),
        h('div.row',
          h('button.btn.small', { type: 'button', title: 'Scale all three axes together', onclick: () => app.snugFitSelected([true, true, true]) }, 'Uniform'),
          h('button.btn.small', { type: 'button', title: 'Scale local X and Z (girth) but keep the length', onclick: () => app.snugFitSelected([true, false, true]) }, 'Girth (X+Z)'),
          h('button.btn.small', { type: 'button', onclick: () => app.snugFitSelected([true, false, false]) }, 'X'),
          h('button.btn.small', { type: 'button', onclick: () => app.snugFitSelected([false, false, true]) }, 'Z')),
        h('div', { style: { marginTop: '8px' } }, checkbox('Colour clearance problems', app.clearanceOn, (v) => app.toggleClearance(v)))),
      section('Print', { open: true }, fit,
        h('div.row', { style: { marginTop: '8px' } },
          h('button.btn.small', { type: 'button', onclick: () => app.toggleBed(), html: icon('bed', 14) + (app.showBed ? ' Hide print volume' : ' Show print volume') }),
          h('button.btn.small', { type: 'button', onclick: () => app.exportPieces([id], { sheet: false }), html: icon('export', 14) + ' Export STL' }))),
      section('Appearance', { open: false }, h('div.row', color, h('span.lbl-sm', 'Opacity'), h('div.grow', opacity))),
      section('Info', { open: false }, h('dl.kv',
        h('dt', 'Triangles'), h('dd', Math.round(tris).toLocaleString()),
        h('dt', 'Source'), h('dd', g?.source === 'blank' ? 'Starter blank' : g?.source === 'ring' ? 'Test ring' : (g?.source ?? '').toUpperCase()),
        h('dt', 'Original size'), h('dd', orig.map(v => fmt(v, app.units, false)).join(' × ') + ' ' + app.units),
        h('dt', 'Mirrored geometry'), h('dd', d().mirrored ? 'yes' : 'no'))),
      h('div.row', { style: { padding: '10px 0' } },
        h('button.btn.small', { type: 'button', onclick: () => app.duplicateSelected(), html: icon('duplicate', 14) + ' Duplicate' }),
        h('button.btn.small.danger', { type: 'button', onclick: () => app.deleteSelected(), html: icon('trash', 14) + ' Delete' })),
    );
  }

  function buildScene() {
    const s = app.settings;
    const opa = h('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: s.mannequinOpacity, 'aria-label': 'Mannequin opacity', oninput: () => app.updateSettings({ mannequinOpacity: +opa.value }) });
    const col = h('input', { type: 'color', value: s.mannequinColor, 'aria-label': 'Mannequin colour', onchange: () => app.updateSettings({ mannequinColor: col.value }) });
    const aop = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: s.armorOpacity, 'aria-label': 'Armor opacity', oninput: () => app.updateSettings({ armorOpacity: +aop.value }) });
    const pad = numInput({ value: s.padding, units: () => app.units, min: 0, onChange: (v) => app.updateSettings({ padding: v }) });
    const bed = [0, 1, 2].map(i => numInput({ value: s.bed[i], units: () => app.units, axis: 'xyz'[i], min: 10, onChange: (v) => { const b = [...app.settings.bed]; b[i] = v; app.updateSettings({ bed: b }); } }));
    live.push(() => { pad.set(app.settings.padding); bed.forEach((b, i) => b.set(app.settings.bed[i])); });
    el.append(
      h('div.section', h('div.sec-plain', 'Nothing selected'),
        h('p.lbl-sm', { style: { margin: 0 } }, 'Click a part in the viewport or the Parts list. Double-click to zoom to it.')),
      section('Mannequin', { open: true },
        checkbox('Show mannequin', s.mannequinVisible, (v) => app.updateSettings({ mannequinVisible: v })),
        h('div.slider', h('label', 'Opacity'), opa, h('span')),
        h('div.row', col, h('span.lbl-sm', 'Colour'))),
      section('Armor', { open: true },
        h('div.slider', h('label', 'Opacity'), aop, h('span')),
        h('div.field', h('label', 'Padding allowance'), pad, h('span')),
        h('p.lbl-sm', { style: { margin: '2px 0 0' } }, 'The gap you want between body and armor for foam, straps and movement. Used by blanks, test rings, snug fit and the clearance check.')),
      section('Print bed', { open: true },
        h('div.vec', h('label', 'Size'), ...bed, h('span')),
        h('p.lbl-sm', { style: { margin: '4px 0 0' } }, 'Parts larger than this are flagged so you know what has to be split before slicing.')),
    );
  }

  function rebuild() {
    clear(el); live = [];
    const it = app.pieces.selected;
    builtFor = it?.data.id ?? null;
    if (it) buildPiece(it); else buildScene();
    live.forEach(f => f());
  }
  const refresh = () => {
    const cur = app.pieces.selected?.data.id ?? null;
    if (cur !== builtFor) rebuild(); else live.forEach(f => f());
  };
  app.on('selection', rebuild);
  app.on('units', rebuild);
  app.on('tool', rebuild);
  for (const e of ['piece-live', 'pieces', 'history', 'analysis', 'settings']) app.on(e, refresh);
  rebuild();
  return { el };
}
