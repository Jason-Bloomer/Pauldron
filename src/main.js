import { App } from './App.js';
import { h, $, clear } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { buildMenubar, toast } from './ui/widgets.js';
import { AvatarPanel } from './ui/AvatarPanel.js';
import { PosePanel } from './ui/PosePanel.js';
import { PartsPanel } from './ui/PartsPanel.js';
import { PropertiesPanel } from './ui/PropertiesPanel.js';
import { openImport, openExport, openSettings, openShortcuts, openQuickStart, openAbout, openScaleAll, openRename, offerRestore } from './ui/dialogs.js';
import { BLANKS, RING_SITES } from './armor/blanks.js';
import { MEASUREMENT_BY_KEY, PRESETS } from './core/measurements.js';
import { POSE_PRESETS } from './core/pose.js';
import { BONES, BONE_LABEL } from './mannequin/Mannequin.js';
import { pickFiles, saveFile, desktop } from './io/download.js';
import { IMPORT_EXTENSIONS, extOf } from './io/importers.js';
import { fmt } from './core/units.js';
import { store } from './io/storage.js';

let app;
try {
  app = new App();
} catch (e) {
  $('#loading').textContent = 'Pauldron needs WebGL, which is not available in this browser. ' + e.message;
  throw e;
}
window.pauldron = app; // handy for debugging & scripting from the console
$('#loading').classList.add('hide');

// ---- left panel tabs -----------------------------------------------------------------------
const panels = { avatar: AvatarPanel(app), pose: PosePanel(app), parts: PartsPanel(app) };
const tabDefs = [['avatar', 'Avatar', 'person'], ['pose', 'Pose', 'pose'], ['parts', 'Parts', 'layers']];
let activeTab = store.get('tab', 'avatar');
const tabsEl = $('#leftTabs'), leftBody = $('#leftBody');
function showTab(id) {
  activeTab = id; store.set('tab', id);
  clear(tabsEl);
  for (const [k, label, ic] of tabDefs) {
    tabsEl.append(h(`button.tab${k === id ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': k === id ? 'true' : 'false', onclick: () => showTab(k), html: icon(ic, 15) + `<span>${label}</span>` }));
  }
  clear(leftBody).append(panels[id].el);
}
showTab(activeTab);
$('#rightBody').append(PropertiesPanel(app).el);

// ---- toolbar -------------------------------------------------------------------------------
const tb = $('#toolbar');
const tbtn = (ic, title, onClick, opts = {}) => {
  const b = h('button.tb', { type: 'button', title, 'aria-label': title, onclick: onClick, html: icon(ic) + (opts.label ? `<span class="lbl">${opts.label}</span>` : '') });
  if (opts.isOn) b._isOn = opts.isOn;
  if (opts.enabled) b._enabled = opts.enabled;
  return b;
};
const sep = () => h('span.tb-sep');
const hasSel = () => !!app.pieces.selected;
const toolButtons = [
  tbtn('undo', 'Undo (Ctrl+Z)', () => app.undo(), { enabled: () => app.history.canUndo }),
  tbtn('redo', 'Redo (Ctrl+Y)', () => app.redo(), { enabled: () => app.history.canRedo }),
  sep(),
  tbtn('import', 'Import models (Ctrl+I)', () => openImport(app), { label: 'Import' }),
  tbtn('export', 'Export STLs (Ctrl+E)', () => openExport(app), { label: 'Export', enabled: () => app.pieces.items.size > 0 }),
  sep(),
  tbtn('select', 'Select (Q)', () => app.setTool('select'), { isOn: () => app.tool === 'select' }),
  tbtn('move', 'Move (W)', () => app.setTool('move'), { isOn: () => app.tool === 'move' }),
  tbtn('rotate', 'Rotate (E)', () => app.setTool('rotate'), { isOn: () => app.tool === 'rotate' }),
  tbtn('scale', 'Scale (R)', () => app.setTool('scale'), { isOn: () => app.tool === 'scale' }),
  tbtn('local', 'Gizmo space: local / world (L)', () => app.toggleSpace(), { isOn: () => app.space === 'world', label: '' }),
  tbtn('magnet', 'Snapping (Shift+S)', () => app.toggleSnap(), { isOn: () => app.snap }),
  sep(),
  tbtn('mirror', 'Mirror to other side, linked (Ctrl+M)', () => app.mirrorSelected(), { enabled: hasSel, label: 'Mirror' }),
  tbtn('duplicate', 'Duplicate (Ctrl+D)', () => app.duplicateSelected(), { enabled: hasSel }),
  tbtn('trash', 'Delete (Del)', () => app.deleteSelected(), { enabled: hasSel }),
  sep(),
  tbtn('ruler', 'Measuring tape (M)', () => app.setTool(app.tool === 'measure' ? 'move' : 'measure'), { isOn: () => app.tool === 'measure', label: 'Measure' }),
  tbtn('clearance', 'Clearance check (C)', () => app.toggleClearance(), { isOn: () => app.clearanceOn, label: 'Clearance' }),
  tbtn('xray', 'X-ray armor (X)', () => toggleXray(), { isOn: () => app.xray }),
  tbtn('bed', 'Show print volume around the selected part (B)', () => app.toggleBed(), { isOn: () => app.showBed }),
  sep(),
  tbtn('front', 'Front view (1)', () => view('front')),
  tbtn('side', 'Side view (3)', () => view('left')),
  tbtn('top', 'Top view (7)', () => view('top')),
  tbtn('cube', 'Perspective / orthographic (5)', () => { app.vp.setOrtho(!app.vp.isOrtho); refreshToolbar(); }, { isOn: () => app.vp.isOrtho, label: '' }),
  tbtn('frame', 'Frame selection (F)', () => app.frameSelection()),
  h('span.spacer'),
  tbtn('help', 'Quick start', () => openQuickStart(app), { label: 'Help' }),
];
tb.append(...toolButtons);
function refreshToolbar() {
  for (const b of toolButtons) {
    if (b._isOn) b.classList.toggle('on', !!b._isOn());
    if (b._enabled) b.disabled = !b._enabled();
  }
  const spaceBtn = toolButtons[10];
  spaceBtn.innerHTML = icon(app.space === 'local' ? 'local' : 'world') + `<span class="lbl">${app.space === 'local' ? 'Local' : 'World'}</span>`;
  const vpBtn = toolButtons.find(b => b.title.startsWith('Perspective'));
  vpBtn.innerHTML = icon('cube') + `<span class="lbl">${app.vp.isOrtho ? 'Ortho' : 'Persp'}</span>`;
  $('#vpLabel').textContent = `${app.vp.isOrtho ? 'Orthographic' : 'Perspective'}${app.tool === 'measure' ? ' · measuring' : ''}${app.clearanceOn ? ' · clearance check' : ''}`;
}
for (const e of ['tool', 'selection', 'history', 'pieces', 'camera']) app.on(e, refreshToolbar);
refreshToolbar();

function view(name, opposite) {
  const map = { front: 'back', left: 'right', top: 'top' };
  app.vp.setView(opposite ? map[name] : name);
}
function toggleXray() { app.xray = !app.xray; app.pieces.setXray(app.xray); refreshToolbar(); }

// ---- menus ---------------------------------------------------------------------------------
buildMenubar($('#menus'), [
  { label: 'File', items: () => [
    { label: 'New project', action: async () => { app.newProject(); toast('New project. Your avatar measurements are kept.', 'ok'); } },
    { label: 'Open project…', kbd: 'Ctrl+O', action: openProject },
    { label: 'Save project', kbd: 'Ctrl+S', action: () => app.saveProject() },
    { label: 'Rename project…', action: () => openRename(app) },
    '-',
    { label: 'Import models…', kbd: 'Ctrl+I', action: () => openImport(app) },
    { label: 'Export STLs…', kbd: 'Ctrl+E', action: () => openExport(app), enabled: () => app.pieces.items.size > 0 },
    { label: 'Export selected part as STL', action: () => app.exportPieces([app.pieces.selectedId], { sheet: false }), enabled: hasSel },
    { label: 'Export scale sheet (CSV)', action: () => saveFile('scale_sheet.csv', app.scaleSheetCSV()), enabled: () => app.pieces.items.size > 0 },
    { label: 'Export mannequin', sub: [
      { label: 'Current pose (STL)', action: () => app.exportMannequin(false) },
      { label: 'Rest pose (STL)', action: () => app.exportMannequin(true) },
    ] },
    { label: 'Save viewport image (PNG)', action: () => saveFile('pauldron.png', dataUrlBytes(app.vp.screenshot())) },
    '-',
    { label: 'Settings…', action: () => openSettings(app) },
  ] },
  { label: 'Edit', items: () => [
    { label: 'Undo', kbd: 'Ctrl+Z', action: () => app.undo(), enabled: () => app.history.canUndo },
    { label: 'Redo', kbd: 'Ctrl+Y', action: () => app.redo(), enabled: () => app.history.canRedo },
    '-',
    { label: 'Duplicate', kbd: 'Ctrl+D', action: () => app.duplicateSelected(), enabled: hasSel },
    { label: 'Mirror to other side (linked)', kbd: 'Ctrl+M', action: () => app.mirrorSelected(), enabled: hasSel },
    { label: 'Unlink mirror', action: () => app.unlinkSelected(), enabled: () => !!app.pieces.selected?.data.twin },
    { label: 'Delete', kbd: 'Del', action: () => app.deleteSelected(), enabled: hasSel },
    '-',
    { label: 'Reset scale', action: () => app.resetScale(), enabled: hasSel },
    { label: 'Scale all parts…', action: () => openScaleAll(app), enabled: () => app.pieces.items.size > 0 },
    { label: 'Select none', kbd: 'Esc', action: () => app.select(null), enabled: hasSel },
  ] },
  { label: 'View', items: () => [
    { label: 'Front', kbd: '1', action: () => view('front') }, { label: 'Back', kbd: 'Ctrl+1', action: () => view('front', true) },
    { label: 'Left', kbd: '3', action: () => view('left') }, { label: 'Right', kbd: 'Ctrl+3', action: () => view('left', true) },
    { label: 'Top', kbd: '7', action: () => view('top') },
    { label: 'Orthographic', kbd: '5', checked: () => app.vp.isOrtho, action: () => { app.vp.setOrtho(!app.vp.isOrtho); refreshToolbar(); } },
    '-',
    { label: 'Frame selection', kbd: 'F', action: () => app.frameSelection() },
    { label: 'Frame everything', kbd: 'Shift+F', action: () => app.frameAll() },
    '-',
    { label: 'X-ray armor', kbd: 'X', checked: () => app.xray, action: toggleXray },
    { label: 'Clearance check', kbd: 'C', checked: () => app.clearanceOn, action: () => app.toggleClearance() },
    { label: 'Print volume', kbd: 'B', checked: () => app.showBed, action: () => app.toggleBed() },
    { label: 'Mannequin', checked: () => app.settings.mannequinVisible, action: () => app.updateSettings({ mannequinVisible: !app.settings.mannequinVisible }) },
    { label: 'Floor grid', checked: () => app.settings.showGrid, action: () => app.updateSettings({ showGrid: !app.settings.showGrid }) },
  ] },
  { label: 'Avatar', items: () => [
    { label: 'Presets', sub: Object.entries(PRESETS).map(([k, p]) => ({ label: p.label, action: () => app.applyPreset(k) })) },
    { label: 'Poses', sub: Object.entries(POSE_PRESETS).map(([k, p]) => ({ label: p.label, action: () => app.applyPosePreset(k) })) },
    '-',
    { label: 'Edit measurements', action: () => showTab('avatar') },
    { label: 'Edit pose', action: () => showTab('pose') },
  ] },
  { label: 'Parts', items: () => [
    { label: 'Import models…', kbd: 'Ctrl+I', action: () => openImport(app) },
    { label: 'Add starter blank', sub: BLANKS.map(b => ({ label: b.label + (b.mirror ? ' (L + R)' : ''), action: () => app.addBlank(b.key) })) },
    { label: 'Add test ring', sub: Object.keys(RING_SITES).map(k => ({ label: MEASUREMENT_BY_KEY[k].label, action: () => app.addTestRing(k) })) },
    '-',
    { label: 'Attach to', enabled: hasSel, sub: [{ label: 'Nearest body part', action: () => app.attachSelected('auto') }, { label: 'World', action: () => app.attachSelected('world') }, ...BONES.map(([b]) => ({ label: BONE_LABEL[b], action: () => app.attachSelected(b) }))] },
    { label: 'Snug fit', enabled: hasSel, sub: [
      { label: 'Uniform', action: () => app.snugFitSelected([true, true, true]) },
      { label: 'Girth only (X+Z)', action: () => app.snugFitSelected([true, false, true]) },
    ] },
  ] },
  { label: 'Help', items: () => [
    { label: 'Quick start', action: () => openQuickStart(app) },
    { label: 'Keyboard shortcuts', kbd: '?', action: openShortcuts },
    { label: 'About Pauldron', action: openAbout },
  ] },
]);

function dataUrlBytes(url) {
  const bin = atob(url.split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function openProject() {
  const [file] = await pickFiles('.pauldron,.json', false);
  if (!file) return;
  try { app.loadProjectData(JSON.parse(await file.text())); app.frameAll(); }
  catch (e) { toast(e.message, 'bad', 5000); }
}

// ---- status bar & title ----------------------------------------------------------------------
const unitSel = $('#unitSelect');
unitSel.value = app.units;
unitSel.addEventListener('change', () => app.setUnits(unitSel.value));
app.on('units', () => { unitSel.value = app.units; });
function refreshStatus() {
  const it = app.pieces.selected;
  const sel = $('#statusSel'), bed = $('#statusBed');
  if (it) {
    const s = app.pieces.size(it.data.id);
    sel.textContent = `${it.data.name}: ${fmt(s.x, app.units, false)} × ${fmt(s.y, app.units, false)} × ${fmt(s.z, app.units, false)} ${app.units}`;
    const f = app.bedFit(it.data.id);
    bed.innerHTML = '';
    bed.append(f.fits ? h('span.badge.ok', 'fits bed') : h('span.badge.bad', `~${f.pieces} pieces`));
  } else { sel.textContent = `Height ${fmt(app.measurements.height, app.units)}`; bed.textContent = ''; }
}
for (const e of ['status', 'selection', 'units', 'piece-live', 'measurements']) app.on(e, refreshStatus);
refreshStatus();
const refreshTitle = () => { $('#projectName').textContent = app.projectName; document.title = `${app.projectName} — Pauldron`; };
app.on('project', refreshTitle);
$('#projectName').addEventListener('dblclick', () => openRename(app));
refreshTitle();

// ---- empty-state card ----------------------------------------------------------------------
const overlay = $('#vpOverlay');
const emptyCard = h('div.empty-card',
  h('h3', 'Fit armor to your body'),
  h('p', 'Enter your measurements in the Avatar tab, then bring in armor to place and scale.'),
  h('div.row',
    h('button.btn.small.primary', { type: 'button', onclick: () => openImport(app), html: icon('import', 14) + ' Import models' }),
    h('button.btn.small', { type: 'button', onclick: () => { app.addBlank('bracer'); showTab('parts'); } }, 'Try a bracer blank'),
    h('button.btn.small', { type: 'button', onclick: () => openQuickStart(app) }, 'Quick start')));
overlay.append(emptyCard);
const refreshEmpty = () => { emptyCard.style.display = app.pieces.items.size ? 'none' : 'block'; };
app.on('pieces', refreshEmpty); app.on('history', refreshEmpty);
refreshEmpty();

// ---- drag & drop ---------------------------------------------------------------------------
const dz = $('#dropZone');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { dragDepth++; dz.classList.add('show'); } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dz.classList.remove('show'); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; dz.classList.remove('show');
  const files = [...(e.dataTransfer?.files ?? [])];
  const project = files.find(f => /\.(pauldron|json)$/i.test(f.name));
  if (project) {
    try {
      const data = JSON.parse(await project.text());
      if (data.format === 'pauldron-project') { app.loadProjectData(data); app.frameAll(); return; }
      if (data.format === 'pauldron-avatar') { app.setAllMeasurements(data.measurements, 'Load avatar'); toast('Avatar loaded.', 'ok'); return; }
    } catch (err) { toast(err.message, 'bad'); return; }
  }
  const models = files.filter(f => IMPORT_EXTENSIONS.includes(extOf(f.name)));
  if (models.length) { showTab('parts'); openImport(app, models); }
  else if (files.length) toast('Drop STL, OBJ, 3MF, PLY or GLB files (or a .pauldron project).', 'warn');
});

// ---- keyboard ------------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
  if (document.querySelector('.modal-back')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const run = (fn) => { e.preventDefault(); fn(); };
  if (ctrl) {
    if (k === 'z' && !e.shiftKey) return run(() => app.undo());
    if (k === 'y' || (k === 'z' && e.shiftKey)) return run(() => app.redo());
    if (k === 's') return run(() => app.saveProject());
    if (k === 'o') return run(openProject);
    if (k === 'i') return run(() => openImport(app));
    if (k === 'e') return run(() => openExport(app));
    if (k === 'd') return run(() => app.duplicateSelected());
    if (k === 'm') return run(() => app.mirrorSelected());
    if (k === '1') return run(() => view('front', true));
    if (k === '3') return run(() => view('left', true));
    return;
  }
  if (e.altKey) return;
  switch (k) {
    case 'q': return run(() => app.setTool('select'));
    case 'w': return run(() => app.setTool('move'));
    case 'e': return run(() => app.setTool('rotate'));
    case 'r': return run(() => app.setTool('scale'));
    case 'm': return run(() => app.setTool(app.tool === 'measure' ? 'move' : 'measure'));
    case 'c': return run(() => app.toggleClearance());
    case 'x': return run(toggleXray);
    case 'b': return run(() => app.toggleBed());
    case 'l': return run(() => app.toggleSpace());
    case 's': if (e.shiftKey) return run(() => app.toggleSnap()); return;
    case 'f': return run(() => (e.shiftKey ? app.frameAll() : app.frameSelection()));
    case '1': return run(() => view('front'));
    case '3': return run(() => view('left'));
    case '7': return run(() => view('top'));
    case '5': return run(() => { app.vp.setOrtho(!app.vp.isOrtho); refreshToolbar(); });
    case 'h': { const it = app.pieces.selected; if (it) run(() => app.updatePiece(it.data.id, { visible: !it.data.visible }, 'Hide')); return; }
    case 'delete': case 'backspace': return run(() => app.deleteSelected());
    case '?': return run(openShortcuts);
    case 'escape':
      if (app.tool === 'measure') { app.measure.clear(); app.status('Measurements cleared'); }
      else app.select(null);
      return;
  }
});

// ---- desktop app: files opened from the OS (double-click, Open with…) --------------------------
let openedFromOS = false;
if (desktop) {
  document.documentElement.classList.add('desktop');
  desktop.onOpenFile(({ name, text }) => {
    openedFromOS = true;
    document.querySelector('.modal-back')?.remove(); // drop a pending "restore last session?" prompt
    try {
      const data = JSON.parse(text);
      if (data.format === 'pauldron-project') { app.loadProjectData(data); app.frameAll(); }
      else if (data.format === 'pauldron-avatar') { app.setAllMeasurements(data.measurements, 'Load avatar'); toast('Avatar loaded.', 'ok'); }
      else toast(`${name} is not a Pauldron file.`, 'bad');
    } catch (e) { toast(`${name}: ${e.message}`, 'bad', 5000); }
  });
}

// ---- first run / restore -------------------------------------------------------------------
(async () => {
  if (desktop) await new Promise(r => setTimeout(r, 700)); // let an OS "open file" arrive first
  if (openedFromOS) return;
  const data = await app.readAutosave();
  if (data?.pieces?.length && !openedFromOS) await offerRestore(app, data);
  else if (!store.get('seenIntro', false)) {
    store.set('seenIntro', true);
    app.status('Welcome! Start in the Avatar tab with your measurements, then import armor or try a starter blank.');
  }
})();
