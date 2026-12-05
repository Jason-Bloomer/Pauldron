// Body measurements, all stored in millimetres.
// kind: 'len' (straight length) | 'circ' (tape around) | 'height' (floor to landmark)
export const MEASUREMENT_GROUPS = [
  {
    id: 'overall', label: 'Overall heights', items: [
      { key: 'height', label: 'Height', kind: 'height', male: 1778, female: 1630, help: 'Floor to the top of your head. Stand straight against a wall, barefoot.' },
      { key: 'shoulderHeight', label: 'Shoulder height', kind: 'height', male: 1455, female: 1335, help: 'Floor to the bony point on top of your shoulder (acromion).' },
      { key: 'waistHeight', label: 'Waist height', kind: 'height', male: 1080, female: 1010, help: 'Floor to your natural waist, roughly at the navel.' },
      { key: 'inseam', label: 'Inseam (crotch height)', kind: 'height', male: 820, female: 760, help: 'Floor to crotch. Easiest with a book pressed up between the legs.' },
      { key: 'kneeHeight', label: 'Knee height', kind: 'height', male: 500, female: 460, help: 'Floor to the middle of your kneecap.' },
      { key: 'ankleHeight', label: 'Ankle height', kind: 'height', male: 80, female: 72, help: 'Floor to the centre of the ankle bone.' },
    ],
  },
  {
    id: 'head', label: 'Head & neck', items: [
      { key: 'headCirc', label: 'Head circumference', kind: 'circ', male: 575, female: 550, help: 'Around the forehead, just above the eyebrows and ears.' },
      { key: 'headLength', label: 'Head height', kind: 'len', male: 230, female: 215, help: 'Chin to crown, measured vertically (a ruler resting on the head helps).' },
      { key: 'neckCirc', label: 'Neck circumference', kind: 'circ', male: 385, female: 330, help: 'Around the middle of the neck.' },
    ],
  },
  {
    id: 'torso', label: 'Torso', items: [
      { key: 'shoulderWidth', label: 'Shoulder width', kind: 'len', male: 460, female: 400, help: 'Widest point across the shoulders, outside of one deltoid to the other.' },
      { key: 'chestCirc', label: 'Chest / bust', kind: 'circ', male: 1000, female: 920, help: 'Around the fullest part of the chest, under the arms.' },
      { key: 'chestDepth', label: 'Chest depth', kind: 'len', male: 250, female: 245, help: 'Front to back through the chest. Stand side-on to a wall and measure from the wall to your chest.' },
      { key: 'waistCirc', label: 'Waist', kind: 'circ', male: 850, female: 740, help: 'Around the natural waist.' },
      { key: 'hipCirc', label: 'Hips', kind: 'circ', male: 990, female: 1010, help: 'Around the widest point of the hips and seat.' },
    ],
  },
  {
    id: 'arms', label: 'Arms & hands', items: [
      { key: 'upperArmLength', label: 'Shoulder to elbow', kind: 'len', male: 340, female: 310, help: 'Top of shoulder bone to the tip of the bent elbow.' },
      { key: 'forearmLength', label: 'Elbow to wrist', kind: 'len', male: 265, female: 240, help: 'Elbow tip to the wrist bone.' },
      { key: 'bicepCirc', label: 'Bicep', kind: 'circ', male: 320, female: 290, help: 'Around the fullest part of the upper arm, relaxed.' },
      { key: 'forearmCirc', label: 'Forearm', kind: 'circ', male: 290, female: 250, help: 'Around the widest part of the forearm, just below the elbow.' },
      { key: 'wristCirc', label: 'Wrist', kind: 'circ', male: 175, female: 155, help: 'Around the wrist, just above the wrist bone.' },
      { key: 'handLength', label: 'Hand length', kind: 'len', male: 190, female: 175, help: 'Wrist crease to the tip of the middle finger.' },
      { key: 'handWidth', label: 'Hand width', kind: 'len', male: 88, female: 78, help: 'Across the knuckles, thumb excluded.' },
    ],
  },
  {
    id: 'legs', label: 'Legs & feet', items: [
      { key: 'thighCirc', label: 'Thigh', kind: 'circ', male: 570, female: 580, help: 'Around the top of the thigh, just below the crotch.' },
      { key: 'kneeCirc', label: 'Knee', kind: 'circ', male: 385, female: 370, help: 'Around the middle of the kneecap, leg straight.' },
      { key: 'calfCirc', label: 'Calf', kind: 'circ', male: 375, female: 360, help: 'Around the fullest part of the calf.' },
      { key: 'ankleCirc', label: 'Ankle', kind: 'circ', male: 235, female: 215, help: 'Around the narrowest part above the ankle bone.' },
      { key: 'footLength', label: 'Foot length', kind: 'len', male: 270, female: 240, help: 'Heel to the tip of the longest toe. Measure with the shoes you will wear under the armor.' },
      { key: 'footWidth', label: 'Foot width', kind: 'len', male: 102, female: 92, help: 'Across the widest part of the foot.' },
    ],
  },
];

export const ALL_MEASUREMENTS = MEASUREMENT_GROUPS.flatMap(g => g.items);
export const MEASUREMENT_BY_KEY = Object.fromEntries(ALL_MEASUREMENTS.map(m => [m.key, m]));

export const PRESETS = {
  male: { label: 'Average adult (masc.)', values: Object.fromEntries(ALL_MEASUREMENTS.map(m => [m.key, m.male])) },
  female: { label: 'Average adult (fem.)', values: Object.fromEntries(ALL_MEASUREMENTS.map(m => [m.key, m.female])) },
};

export function defaultMeasurements() { return { ...PRESETS.male.values }; }

/** Scale every measurement proportionally to a new height (handy starting point). */
export function scaleToHeight(values, newHeight) {
  const k = newHeight / values.height;
  return Object.fromEntries(Object.entries(values).map(([key, v]) => [key, Math.round(v * k)]));
}

/** Sanity checks that would make the mannequin impossible; returns human-readable warnings. */
export function validate(m) {
  const w = [];
  const neck = m.height - m.headLength - m.shoulderHeight;
  if (neck < 30) w.push('Shoulder height + head height is taller than your overall height; the neck has been shortened to fit.');
  if (m.waistHeight >= m.shoulderHeight - 150) w.push('Waist height looks too close to shoulder height.');
  if (m.inseam >= m.waistHeight - 60) w.push('Inseam should be well below waist height.');
  if (m.kneeHeight >= m.inseam - 100) w.push('Knee height should be well below the inseam.');
  if (m.ankleHeight >= m.kneeHeight - 150) w.push('Ankle height should be well below knee height.');
  if (m.chestDepth * 2.2 > m.chestCirc) w.push('Chest depth is very large for that chest circumference.');
  if (m.forearmCirc < m.wristCirc) w.push('Forearm circumference is smaller than the wrist.');
  return w;
}
