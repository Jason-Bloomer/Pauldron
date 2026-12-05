import * as THREE from 'three';
import { h, clear } from './dom.js';
import { modal, toast, numInput, checkbox } from './widgets.js';
import { readModelFile, ACCEPT } from '../io/importers.js';
import { pickFiles } from '../io/download.js';
import { BONES, BONE_LABEL } from '../mannequin/Mannequin.js';
import { UNIT_TO_MM } from '../geo/meshUtils.js';
import { fmt } from '../core/units.js';
import { APP_VERSION } from '../App.js';

// ---- import ------------------------------------------------------------------------------
export async function openImport(app, files) {
  if (!files) files = await pickFiles(ACCEPT, true);
  if (!files?.length) return;
  app.status(`Reading ${files.length} file${files.length > 1 ? 's' : ''}…`);
  const loaded = [];
  for (const f of files) {
    try { loaded.push(await readModelFile(f)); }
    catch (e) { toast(`${f.name}: ${e.message}`, 'bad', 5000); }
  }
  app.status('Ready');
  if (!loaded.length) return;

  const tbody = h('tbody');
  const sizeCell = (f) => {
    const k = UNIT_TO_MM[f.unit];
    const s = f.rawSize;
    const dims = f.up === 'z' ? [s.x, s.z, s.y] : [s.x, s.y, s.z];
    return dims.map(v => fmt(v * k, app.units, false)).join(' × ') + ' ' + app.units;
  };
  for (const f of loaded) {
    const size = h('td.r', sizeCell(f));
    const unitSel = h('select.sel', { 'aria-label': `${f.name} units`, onchange: () => { f.unit = unitSel.value; size.textContent = sizeCell(f); } },
      ['mm', 'cm', 'm', 'in'].map(u => h('option', { value: u, selected: f.unit === u }, u)));
    const upSel = h('select.sel', { 'aria-label': `${f.name} up axis`, onchange: () => { f.up = upSel.value; size.textContent = sizeCell(f); } },
      h('option', { value: 'z', selected: f.up === 'z' }, 'Z up'), h('option', { value: 'y', selected: f.up === 'y' }, 'Y up'));
    tbody.append(h('tr', h('td', f.name), h('td.r', Math.round(f.tris).toLocaleString()), h('td', unitSel), h('td', upSel), size));
  }
  let keep = loaded.length > 1;
  const attachSel = h('select.sel', { 'aria-label': 'Attach to' },
    h('option', { value: 'auto' }, 'Nearest body part (auto)'),
    h('option', { value: 'world' }, 'World (stays put when posing)'),
    BONES.map(([b]) => h('option', { value: b }, BONE_LABEL[b])));
  const big = loaded.some(f => f.tris > 400000);
  const ok = await modal({
    title: `Import ${loaded.length} model${loaded.length > 1 ? 's' : ''}`,
    wide: true,
    body: [
      h('p', 'Check the units: the size column should look like real armor. Most armor STLs are millimetres with Z up.'),
      h('div', { style: { overflowX: 'auto' } }, h('table', h('thead', h('tr', h('th', 'File'), h('th.r', 'Triangles'), h('th', 'Units'), h('th', 'Up axis'), h('th.r', 'Size'))), tbody)),
      big ? h('div.warn-box', 'Some files are very dense. They will work, but consider decimating them for a smoother viewport.') : null,
      h('div.grid2', { style: { marginTop: '12px' } },
        h('div', checkbox('Keep original positions (for sets exported already aligned)', keep, (v) => { keep = v; })),
        h('label.stack', 'Attach to', attachSel)),
    ],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Import', value: true, primary: true }],
  });
  if (!ok) return;
  await app.importFiles(loaded, { keepPositions: keep, attach: attachSel.value });
  toast(`Imported ${loaded.length} part${loaded.length > 1 ? 's' : ''}.`, 'ok');
}

// ---- export ------------------------------------------------------------------------------
export async function openExport(app, preset) {
  const all = [...app.pieces.items.values()];
  if (!all.length) { toast('Add or import some parts first.', 'warn'); return; }
  const chosen = new Set(preset ?? all.filter(i => i.data.visible).map(i => i.data.id));
  const rows = all.map(it => {
    const d = it.data, s = app.pieces.size(d.id), f = app.bedFit(d.id);
    const cb = h('input', { type: 'checkbox', checked: chosen.has(d.id), 'aria-label': `Export ${d.name}`, onchange: () => cb.checked ? chosen.add(d.id) : chosen.delete(d.id) });
    return h('tr', h('td', cb), h('td', d.name), h('td.r', [s.x, s.y, s.z].map(v => fmt(v, app.units, false)).join(' × ')),
      h('td', f.fits ? h('span.badge.ok', 'fits') : h('span.badge.bad', `~${f.pieces} pcs`)));
  });
  let combine = false, sheet = true;
  const ok = await modal({
    title: 'Export print-ready STLs',
    wide: true,
    body: [
      h('p', 'Each part is exported at its fitted size in millimetres, Z-up and sitting on the bed, in the rest pose. Linked mirrors export as their own mirrored files.'),
      h('div', { style: { overflowX: 'auto', maxHeight: '45vh' } }, h('table', h('thead', h('tr', h('th', ''), h('th', 'Part'), h('th.r', `Size (${app.units})`), h('th', 'Bed'))), h('tbody', rows))),
      h('div', { style: { marginTop: '10px' } },
        checkbox('Include scale sheet (CSV of every scale % and size)', sheet, (v) => { sheet = v; }),
        checkbox('Combine selected parts into one STL (keeps their positions)', combine, (v) => { combine = v; })),
    ],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Export', value: true, primary: true }],
  });
  if (!ok) return;
  await app.exportPieces(all.map(i => i.data.id).filter(id => chosen.has(id)), { combine, sheet });
}

// ---- settings -----------------------------------------------------------------------------
export async function openSettings(app) {
  const s = structuredClone(app.settings);
  const len = (get, set, opts = {}) => numInput({ value: get(), units: () => app.units, onInput: set, min: opts.min ?? 0 });
  const plain = (get, set, unit) => numInput({ value: get(), unit, onInput: set, min: 0 });
  const bed = [0, 1, 2].map(i => len(() => s.bed[i], (v) => { s.bed[i] = v; }, { min: 10 }));
  const BEDS = { 'Bambu / Prusa Core One (256)': [256, 256, 256], 'Prusa MK4 (250×210×220)': [250, 210, 220], 'Ender 3 (220×220×250)': [220, 220, 250], 'Bambu H2D (325×320×325)': [325, 320, 325], 'Large format (350)': [350, 350, 400] };
  const bedPreset = h('select.sel', { 'aria-label': 'Printer preset', onchange: () => { const b = BEDS[bedPreset.value]; if (b) { s.bed = [...b]; bed.forEach((f, i) => f.set(b[i])); } } },
    h('option', { value: '' }, 'Printer preset…'), Object.keys(BEDS).map(k => h('option', { value: k }, k)));
  const ok = await modal({
    title: 'Settings',
    body: [
      h('h4', 'Print bed'),
      h('div.grid3', ...bed.map((b, i) => h('label.stack', 'XYZ'[i], b))),
      h('div', { style: { marginTop: '6px' } }, bedPreset),
      h('h4', 'Fitting'),
      h('div.grid2',
        h('label.stack', 'Padding allowance (body → armor)', len(() => s.padding, (v) => { s.padding = v; })),
        h('label.stack', 'Wall thickness for blanks & rings', len(() => s.thickness, (v) => { s.thickness = Math.max(0.8, v); }, { min: 0.8 }))),
      h('h4', 'Snapping (toggle with the magnet or Shift+S)'),
      h('div.grid3',
        h('label.stack', 'Move step', len(() => s.snapMove, (v) => { s.snapMove = v; })),
        h('label.stack', 'Rotate step', plain(() => s.snapRot, (v) => { s.snapRot = v; }, 'deg')),
        h('label.stack', 'Scale step', plain(() => s.snapScale, (v) => { s.snapScale = v; }, 'pct'))),
      h('h4', 'View'),
      checkbox('Show floor grid', s.showGrid, (v) => { s.showGrid = v; }),
    ],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }],
  });
  document.activeElement?.blur?.();
  if (ok) { app.updateSettings(s); toast('Settings saved.', 'ok'); }
}

export async function openScaleAll(app) {
  let pct = 100;
  const inp = numInput({ value: 100, unit: 'pct', onInput: (v) => { pct = v; }, min: 1 });
  inp.input.setAttribute('autofocus', '');
  let mode = 'pct';
  const from = numInput({ value: 1880, units: () => app.units, onInput: (v) => { ratio.from = v; } });
  const ratio = { from: 1880 };
  const ok = await modal({
    title: 'Scale every part',
    body: [
      h('p', 'Scales all parts together about the floor origin. Use it when a whole set was modelled for a different body height, then fine-tune each part.'),
      h('div.grid2',
        h('label.stack', 'Scale by', inp),
        h('label.stack', `…or from a model height to yours (${fmt(app.measurements.height, app.units)})`, h('div.row', { style: { flexWrap: 'nowrap' } }, from, h('button.btn.small', { type: 'button', onclick: () => { inp.set(app.measurements.height / ratio.from * 100); pct = app.measurements.height / ratio.from * 100; mode = 'h'; } }, 'Use'))))],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Scale', value: true, primary: true }],
  });
  inp.input.dispatchEvent(new Event('blur'));
  if (ok && pct > 0 && Math.abs(pct - 100) > 1e-6) app.scaleAll(pct / 100);
}

export async function openRename(app) {
  const inp = h('input.txt', { value: app.projectName, autofocus: true, 'aria-label': 'Project name' });
  const ok = await modal({ title: 'Project name', body: inp, buttons: [{ label: 'Cancel', value: false }, { label: 'Rename', value: true, primary: true }] });
  if (ok) app.renameProject(inp.value.trim());
}

export function openShortcuts() {
  const rows = [
    ['Q / W / E / R', 'Select · Move · Rotate · Scale'], ['M', 'Measuring tape'], ['C', 'Clearance check'], ['X', 'X-ray armor'], ['B', 'Show print volume'],
    ['L', 'Toggle local / world gizmo'], ['Shift+S', 'Toggle snapping'], ['F / Shift+F', 'Frame selection / everything'],
    ['1 · 3 · 7', 'Front · Left · Top view (Ctrl for opposite)'], ['5', 'Perspective / orthographic'], ['H', 'Hide / show selected part'],
    ['Ctrl+D', 'Duplicate'], ['Ctrl+M', 'Mirror to other side (linked)'], ['Delete', 'Delete part'], ['Esc', 'Deselect / clear measurements'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'], ['Ctrl+S', 'Save project'], ['Ctrl+O', 'Open project'], ['Ctrl+I', 'Import models'], ['Ctrl+E', 'Export STLs'],
    ['Mouse', 'Left drag orbit · right/middle drag pan · wheel zoom'], ['In number fields', '↑/↓ nudge (Shift ×10) · type maths like 320*0.95'],
  ];
  return modal({ title: 'Keyboard shortcuts', body: h('table', h('tbody', rows.map(([k, v]) => h('tr', h('td', h('kbd', k)), h('td', v))))) });
}

export function openQuickStart(app) {
  return modal({
    title: 'Quick start',
    wide: true,
    body: [
      h('ol',
        h('li', h('b', 'Measure yourself. '), 'Open the Avatar tab and type your measurements. Focus a field to see where it is taken on the mannequin. Start from a preset and "Scale to my height" if you only know your height.'),
        h('li', h('b', 'Bring in armor. '), 'Import STL/OBJ/3MF/PLY/GLB files (or drop them on the viewport). Pre-aligned sets can keep their positions. No files yet? Add a starter blank from the Parts tab.'),
        h('li', h('b', 'Place and attach. '), 'Move (W) and rotate (E) the part onto the body. "Attached to" makes it follow that bone when you pose.'),
        h('li', h('b', 'Scale to fit. '), 'Use the scale gizmo (R) or type X/Y/Z percentages. Unlock proportions to scale axes independently. "Snug fit" calculates the smallest scale that keeps your padding gap.'),
        h('li', h('b', 'Check movement. '), 'Turn on the clearance check (C) and try the poses: sitting, squatting, arms overhead. Red means the armor is inside you; amber means tighter than your padding.'),
        h('li', h('b', 'Mirror. '), 'Ctrl+M creates a linked copy for the other side. Edit either one and both follow.'),
        h('li', h('b', 'Export. '), 'Export STLs (Ctrl+E) gives a zip of print-ready files at the right size, plus a scale sheet. Parts bigger than your bed are flagged.')),
      h('p', 'Tip: print a test ring (ring button next to any circumference) before committing a whole helmet.'),
    ],
  });
}

export function openAbout() {
  return modal({
    title: 'About Pauldron',
    body: [
      h('p', `Pauldron ${APP_VERSION} is a free, open-source (MIT) armor fitter for cosplayers and prop makers. It builds a mannequin from your body measurements, lets you place and non-uniformly scale armor on it, checks clearance and print-bed size, and exports print-ready STLs.`),
      h('p', 'It is an independent project, inspired by the workflow of classic armor scaling tools, and is not affiliated with Armorsmith or any other product.'),
      h('p', 'Built with three.js and fflate. Everything runs in your browser; your files never leave your computer.'),
    ],
  });
}

export async function offerRestore(app, data) {
  const n = data.pieces?.length ?? 0;
  if (!n) return false;
  const ok = await modal({
    title: 'Restore your last session?',
    body: h('p', `"${data.name}" with ${n} part${n > 1 ? 's' : ''} was autosaved ${timeAgo(data.saved)}.`),
    buttons: [{ label: 'Start fresh', value: false }, { label: 'Restore', value: true, primary: true }],
  });
  if (ok) app.loadProjectData(data);
  return ok;
}
function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(s)) return 'earlier';
  if (s < 90) return 'a moment ago';
  if (s < 5400) return `${Math.round(s / 60)} minutes ago`;
  if (s < 129600) return `${Math.round(s / 3600)} hours ago`;
  return `${Math.round(s / 86400)} days ago`;
}
