// Joint angles in degrees. Side joints are stored per side; "symmetric" editing mirrors L <-> R.
export const JOINTS = [
  { id: 'spine', label: 'Torso', axes: [['bend', 'Bend fwd/back', -40, 70], ['side', 'Lean side', -35, 35], ['twist', 'Twist', -45, 45]] },
  { id: 'neck', label: 'Neck', axes: [['bend', 'Nod', -40, 50], ['side', 'Tilt', -35, 35], ['twist', 'Turn', -70, 70]] },
  { id: 'shoulder', side: true, label: 'Shoulder', axes: [['raise', 'Raise sideways', -10, 170], ['forward', 'Swing forward', -60, 170], ['twist', 'Twist', -80, 80]] },
  { id: 'elbow', side: true, label: 'Elbow', axes: [['bend', 'Bend', 0, 150]] },
  { id: 'wrist', side: true, label: 'Wrist', axes: [['bend', 'Flex', -70, 70], ['side', 'Side', -30, 30]] },
  { id: 'hip', side: true, label: 'Hip', axes: [['forward', 'Lift forward', -30, 120], ['raise', 'Spread', -15, 60], ['twist', 'Twist', -45, 45]] },
  { id: 'knee', side: true, label: 'Knee', axes: [['bend', 'Bend', 0, 150]] },
  { id: 'ankle', side: true, label: 'Ankle', axes: [['bend', 'Point / flex', -30, 45]] },
];

export function zeroPose() {
  const p = {};
  for (const j of JOINTS) {
    const keys = j.side ? [`${j.id}.L`, `${j.id}.R`] : [j.id];
    for (const k of keys) p[k] = Object.fromEntries(j.axes.map(a => [a[0], 0]));
  }
  return p;
}

function sym(p, joint, vals) { p[`${joint}.L`] = { ...p[`${joint}.L`], ...vals }; p[`${joint}.R`] = { ...p[`${joint}.R`], ...vals }; }

// Presets: the base set for fitting plus range-of-motion checks (the thing that catches
// armor that locks up at the elbow or bites into the hip when you sit down).
export const POSE_PRESETS = {
  apose: { label: 'A-pose (fitting)', build: p => { sym(p, 'shoulder', { raise: 36 }); } },
  tpose: { label: 'T-pose', build: p => { sym(p, 'shoulder', { raise: 88 }); } },
  relaxed: { label: 'Relaxed stand', build: p => { sym(p, 'shoulder', { raise: 8, forward: 4 }); sym(p, 'elbow', { bend: 12 }); } },
  armsUp: { label: 'Arms overhead', build: p => { sym(p, 'shoulder', { raise: 165 }); sym(p, 'elbow', { bend: 10 }); } },
  hug: { label: 'Arms forward, elbows bent', build: p => { sym(p, 'shoulder', { forward: 85, raise: 10 }); sym(p, 'elbow', { bend: 110 }); } },
  sit: { label: 'Sitting', build: p => { sym(p, 'hip', { forward: 90 }); sym(p, 'knee', { bend: 90 }); sym(p, 'shoulder', { raise: 10 }); sym(p, 'elbow', { bend: 60 }); } },
  squat: { label: 'Deep squat', build: p => { sym(p, 'hip', { forward: 110, raise: 15 }); sym(p, 'knee', { bend: 130 }); sym(p, 'ankle', { bend: -25 }); p.spine.bend = 35; sym(p, 'shoulder', { forward: 70 }); } },
  lunge: { label: 'Lunge', build: p => { p['hip.L'].forward = 80; p['knee.L'].bend = 85; p['hip.R'].forward = -20; p['knee.R'].bend = 70; p['ankle.R'].bend = -20; sym(p, 'shoulder', { raise: 20 }); } },
  aim: { label: 'Aiming', build: p => { p['shoulder.R'] = { raise: 10, forward: 85, twist: 0 }; p['shoulder.L'] = { raise: 5, forward: 75, twist: -30 }; p['elbow.L'].bend = 70; p['elbow.R'].bend = 20; p.neck.twist = 10; p.spine.twist = 15; } },
  zero: { label: 'Arms down (rest)', build: () => {} },
};

export function presetPose(key) {
  const p = zeroPose();
  POSE_PRESETS[key]?.build(p);
  return p;
}
