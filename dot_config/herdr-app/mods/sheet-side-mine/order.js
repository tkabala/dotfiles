// Pure logic of the machine order in the Spaces list (tested by .github/tests).
// A machine is its name, or null for this computer; saved orders store "" for it.
const key = (m) => m ?? "";

// The machines in the saved order; ones not saved yet keep their given order, after it.
export function orderMachines(names, saved) {
  const at = new Map((saved ?? []).map((k, i) => [k, i]));
  const known = names.filter((m) => at.has(key(m))).sort((a, b) => at.get(key(a)) - at.get(key(b)));
  return [...known, ...names.filter((m) => !at.has(key(m)))];
}

// The order to save after dragging machine `from` onto machine `to`'s place.
export function moveMachine(shown, from, to) {
  const order = shown.map(key);
  const i = order.indexOf(key(from)), j = order.indexOf(key(to));
  if (i < 0 || j < 0 || i === j) return order;
  order.splice(j, 0, order.splice(i, 1)[0]);
  return order;
}
