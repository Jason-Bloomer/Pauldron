import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { numInput, iconButton, section, modal, toast } from './widgets.js';
import { MEASUREMENT_GROUPS, PRESETS, validate, scaleToHeight, ALL_MEASUREMENTS } from '../core/measurements.js';
import { RING_SITES } from '../armor/blanks.js';
import { saveFile, pickFiles } from '../io/download.js';
import { fmt } from '../core/units.js';

export function AvatarPanel(app) {
  const el = h('div');
  const inputs = {};
  let guideTimer;

  const warnBox = h('div');
  const renderWarnings = () => {
    clear(warnBox);
    for (const w of validate(app.measurements)) warnBox.append(h('div.warn-box', w));
  };

  const presetSel = h('select.sel', { 'aria-label': 'Body preset' },
    Object.entries(PRESETS).map(([k, p]) => h('option', { value: k }, p.label)));

  el.append(
    h('div.section',
      h('div.sec-plain', h('span', { html: icon('person', 15) }), 'Avatar'),
      h('p.lbl-sm', { style: { margin: '0 0 8px' } }, 'Type your measurements; the mannequin rebuilds as you go. Focus a field to see where it is measured on the body.'),
      h('div.row', presetSel,
        h('button.btn.small', { type: 'button', onclick: () => app.applyPreset(presetSel.value) }, 'Load preset')),
      h('div.row', { style: { marginTop: '6px' } },
        h('button.btn.small', { type: 'button', onclick: () => scaleDialog(app) }, 'Scale to my height…'),
        h('button.btn.small', { type: 'button', onclick: () => exportAvatar(app) }, 'Save avatar'),
        h('button.btn.small', { type: 'button', onclick: () => importAvatar(app) }, 'Load avatar')),
      warnBox),
  );

  for (const g of MEASUREMENT_GROUPS) {
    const rows = [];
    for (const m of g.items) {
      const help = h('div.help-text', { style: { display: 'none' } }, m.help);
      const field = h('div.field');
      const inp = numInput({
        value: app.measurements[m.key], units: () => app.units, min: 1,
        onChange: (v) => { if (Math.abs(v - app.measurements[m.key]) > 0.04) app.setMeasurement(m.key, v); },
        onFocus: () => { clearTimeout(guideTimer); field.classList.add('focus'); help.style.display = 'block'; app.showGuide(m.key); },
        onBlur: () => { field.classList.remove('focus'); help.style.display = 'none'; guideTimer = setTimeout(() => app.hideGuide(), 150); },
        title: m.help,
      });
      inp.input.setAttribute('aria-label', m.label);
      inputs[m.key] = inp;
      const ringBtn = RING_SITES[m.key]
        ? iconButton('ring', `Make a printable test ring for ${m.label.toLowerCase()}`, () => app.addTestRing(m.key))
        : h('span');
      field.append(h('label', { title: m.help }, m.label), inp, ringBtn);
      rows.push(field, help);
    }
    el.append(section(g.label, { open: g.id === 'overall' || g.id === 'torso' }, rows));
  }

  el.append(h('div.section',
    h('div.sec-plain', 'Tips'),
    h('p.lbl-sm', { style: { margin: 0 } }, 'Measure over the clothes you will wear under the armor. Ask a friend for shoulder width and chest depth. The ring button next to a circumference makes a thin band you can print in minutes to check the fit before printing the full part.')));

  const refresh = () => {
    for (const m of ALL_MEASUREMENTS) inputs[m.key].set(app.measurements[m.key]);
    renderWarnings();
  };
  app.on('measurements', refresh);
  app.on('units', refresh);
  refresh();
  return { el };
}

async function scaleDialog(app) {
  const cur = app.measurements.height;
  let val = cur;
  const inp = numInput({ value: cur, units: () => app.units, onInput: (v) => { val = v; } });
  inp.input.setAttribute('autofocus', '');
  const ok = await modal({
    title: 'Scale avatar to a height',
    body: [h('p', `Scales every measurement in proportion, from ${fmt(cur, app.units)} to the height you enter. A quick start before you fine-tune individual measurements.`), h('div', { style: { maxWidth: '180px' } }, inp)],
    buttons: [{ label: 'Cancel', value: false }, { label: 'Scale', value: true, primary: true }],
  });
  inp.input.dispatchEvent(new Event('blur'));
  if (ok && val > 300) app.setAllMeasurements(scaleToHeight(app.measurements, val), 'Scale avatar');
}

async function exportAvatar(app) {
  const data = JSON.stringify({ format: 'pauldron-avatar', version: 1, measurements: app.measurements }, null, 2);
  const r = await saveFile('avatar.pauldron-avatar.json', data);
  if (r.ok) toast('Avatar saved.', 'ok');
}
async function importAvatar(app) {
  const [file] = await pickFiles('.json', false);
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    const m = d.measurements ?? (d.format === 'pauldron-project' ? d.measurements : null);
    if (!m) throw new Error('No measurements in that file');
    app.setAllMeasurements(m, 'Load avatar');
    toast('Avatar loaded.', 'ok');
  } catch (e) { toast(e.message, 'bad'); }
}
