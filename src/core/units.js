export const UNITS = {
  mm: { label: 'mm', perMM: 1, decimals: 0, step: 1 },
  cm: { label: 'cm', perMM: 0.1, decimals: 1, step: 0.1 },
  in: { label: 'in', perMM: 1 / 25.4, decimals: 2, step: 0.05 },
};

export const toUnit = (mm, u) => mm * UNITS[u].perMM;
export const fromUnit = (v, u) => v / UNITS[u].perMM;
export function fmt(mm, u, withUnit = true) {
  const U = UNITS[u];
  const v = toUnit(mm, u);
  const s = v.toFixed(Math.abs(v) < 10 && u === 'mm' ? 1 : U.decimals);
  return withUnit ? `${s} ${U.label}` : s;
}
export function roundForInput(mm, u) {
  const U = UNITS[u];
  return +toUnit(mm, u).toFixed(U.decimals + (u === 'mm' ? 1 : 0));
}
