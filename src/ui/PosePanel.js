import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { checkbox } from './widgets.js';
import { JOINTS, POSE_PRESETS } from '../core/pose.js';

export function PosePanel(app) {
  const el = h('div');
  const body = h('div');
  const presetSel = h('select.sel', { 'aria-label': 'Pose preset' },
    Object.entries(POSE_PRESETS).map(([k, p]) => h('option', { value: k }, p.label)));
  el.append(h('div.section',
    h('div.sec-plain', h('span', { html: icon('pose', 15) }), 'Pose'),
    h('p.lbl-sm', { style: { margin: '0 0 8px' } }, 'Parts attached to a bone follow it. Run the range-of-motion poses with the clearance check on to find armor that would pinch or lock up.'),
    h('div.row', presetSel, h('button.btn.small', { type: 'button', onclick: () => app.applyPosePreset(presetSel.value) }, 'Apply')),
    h('div.row', { style: { marginTop: '6px' } },
      checkbox('Mirror left and right', app.poseSymmetric, (v) => { app.poseSymmetric = v; render(); }),
      h('span.grow'),
      h('button.btn.small', { type: 'button', onclick: () => app.applyPosePreset('apose') }, 'Reset'))),
    body);

  const sliders = [];
  function render() {
    clear(body); sliders.length = 0;
    for (const j of JOINTS) {
      const sides = j.side ? (app.poseSymmetric ? [['L', 'both sides']] : [['L', 'left'], ['R', 'right']]) : [[null, '']];
      for (const [side, tag] of sides) {
        const key = side ? `${j.id}.${side}` : j.id;
        const box = h('div.joint', h('h4', j.label, tag ? h('span.side-tag', tag) : null));
        for (const [axis, label, min, max] of j.axes) {
          const out = h('output');
          const r = h('input', { type: 'range', min, max, step: 1, 'aria-label': `${j.label} ${tag} ${label}` });
          const val = () => app.pose[key]?.[axis] ?? 0;
          r.value = val(); out.textContent = `${Math.round(val())}°`;
          r.addEventListener('input', () => { out.textContent = `${r.value}°`; app.setPoseValue(key, axis, +r.value, false); });
          r.addEventListener('change', () => app.setPoseValue(key, axis, +r.value, true));
          r.addEventListener('dblclick', () => { r.value = 0; out.textContent = '0°'; app.setPoseValue(key, axis, 0, true); });
          sliders.push(() => { r.value = val(); out.textContent = `${Math.round(val())}°`; });
          box.append(h('div.slider', h('label', label), r, out));
        }
        body.append(box);
      }
    }
  }
  render();
  app.on('pose', () => sliders.forEach(f => f()));
  return { el };
}
