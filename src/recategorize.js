// "Recategorize": move a course to another requirement of the curriculum.
//
// Every requirement is a "slot", identified by the id of its box in the unfilled plan (for example "scgp" or "ent201").
// A course box says which slot it fills with `slotId`; without it, a box that is not a free elective fills its own slot.
// When a course takes a slot, the course that held it becomes a free elective. A requirement left without a course
// shows again as an empty requirement box, in place of an empty free elective where possible.

export const slotOf = (card) => (card.slotId !== undefined ? card.slotId : card.type !== "elective" ? card.id : null);

// A box that still waits for a course ("SCGP", "ENT Elective", "Free Elective 3"), as opposed to a named course
const isEmptyBox = (card) => !card.taken && !card.recordCode && !card.manual && !/\d{3}/.test(card.name);

const asFree = (card) => ({ ...card, type: "elective", programs: [], rank: undefined, dual: undefined, slotId: null, catLabel: undefined, replaced: undefined });
const freeBox = (card) => ({ ...asFree(card), name: "Free Elective", fullName: "Any approved course", orig: undefined });
const requirementBox = (def, id) => ({
  id, name: def.name, fullName: def.fullName, credits: def.credits, type: def.type, programs: def.programs, rank: def.rank,
  dual: def.dual, slotId: def.id, taken: false, transferred: false,
});

// plan: {year1: {fall, spring, summer}, ...}; defs: {slot id: unfilled box}; slotIds: the slots of the chosen category
// (several for "major elective"), or null for free elective. Returns {plan, freed: ids of boxes that gave up a slot}.
export function recategorize(plan, defs, cardId, slotIds, locks = {}) {
  const next = JSON.parse(JSON.stringify(plan));
  const terms = Object.keys(next).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .flatMap(y => ["fall", "spring", "summer"].filter(s => next[y][s]).map(s => ({ y, s, list: next[y][s] })));
  const find = (pred) => {
    for (const t of terms) {
      const i = t.list.findIndex(pred);
      if (i >= 0) return { ...t, i, card: t.list[i] };
    }
    return null;
  };

  const x = find(c => c.id === cardId);
  if (!x) return { plan, freed: [] };
  const from = slotOf(x.card);
  if (slotIds ? slotIds.includes(from) : from === null) return { plan, freed: [] };
  const freed = [];

  // a requirement that lost its course shows again as an empty box
  const reopen = (slot) => {
    const def = defs[slot];
    if (!def) return;
    const open = terms.filter(t => !locks[`${t.y}.${t.s}`]);
    // preferably an empty free elective with the same credits, so the total does not change
    for (const sameSize of [true, false]) {
      for (const t of open) {
        const i = t.list.findIndex(c => c.id !== cardId && c.type === "elective" && isEmptyBox(c) && (!sameSize || c.credits === def.credits));
        if (i >= 0) { t.list[i] = requirementBox(def, t.list[i].id); return; }
      }
    }
    const last = [...open].reverse().find(t => t.s !== "summer") || terms[terms.length - 1];
    last.list.push(requirementBox(def, `slot-${slot}-${Date.now()}`));
  };

  if (!slotIds) {
    x.list[x.i] = isEmptyBox(x.card) ? freeBox(x.card) : asFree(x.card);
    if (from) reopen(from);
    return { plan: next, freed };
  }

  // choose the slot: one nobody holds, else one that is still empty, else the first
  const holders = slotIds.map(slot => ({ slot, at: find(c => c.id !== cardId && slotOf(c) === slot) }));
  const pick = holders.find(h => !h.at) || holders.find(h => isEmptyBox(h.at.card)) || holders[0];
  const def = defs[pick.slot];
  if (!def) return { plan, freed: [] };

  if (isEmptyBox(x.card)) {
    x.list[x.i] = requirementBox(def, x.card.id);
  } else {
    const orig = x.card.orig ? { name: x.card.orig.name, fullName: x.card.orig.fullName, credits: x.card.orig.credits } : undefined;
    const named = (def.type === "gened" || def.type === "core") && def.name !== x.card.name;
    x.list[x.i] = { ...x.card, type: def.type, programs: def.programs, rank: def.rank, dual: undefined, slotId: pick.slot, catLabel: named ? `Meets ${def.name}` : undefined, orig };
  }

  if (pick.at) {
    const h = pick.at.card;
    freed.push(h.id);
    if (!isEmptyBox(h)) {
      pick.at.list[pick.at.i] = asFree(h);
      if (from) reopen(from);
    } else if (from && defs[from]) {
      pick.at.list[pick.at.i] = requirementBox(defs[from], h.id); // the two simply trade places
    } else {
      pick.at.list[pick.at.i] = freeBox(h);
    }
  } else if (from) {
    reopen(from);
  }
  return { plan: next, freed };
}
