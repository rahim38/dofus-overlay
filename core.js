// Logique pure (sans DOM, sans Electron) : testable avec `npm test`.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const LIMITS = { name: 300, zone: 200, notes: 40000, step: 1500 };
  const COORD = /\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\]/g;

  // ---------- Texte ----------
  const stripNum = (name) => String(name).replace(/^\d+(?:\.\d+)?\s*·\s*/, '');

  // Découpe un texte en morceaux { text } et { x, y } (coordonnées [x,y] cliquables).
  function splitCoords(text) {
    const out = [];
    let last = 0;
    for (const m of String(text).matchAll(COORD)) {
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      out.push({ x: Number(m[1]), y: Number(m[2]), raw: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  }

  function firstCoord(text) {
    COORD.lastIndex = 0;
    const m = COORD.exec(String(text));
    COORD.lastIndex = 0;
    return m ? Number(m[1]) + ',' + Number(m[2]) : null;
  }

  // ---------- Données ----------
  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name.trim()) return null;
    const name = raw.name.trim().slice(0, LIMITS.name);
    const zone = String(raw.zone || 'Autres').trim().slice(0, LIMITS.zone) || 'Autres';
    const steps = (Array.isArray(raw.steps) ? raw.steps : [])
      .map((s) => (typeof s === 'string' ? { t: s, done: false } : s && typeof s === 'object' ? { t: String(s.t || ''), done: !!s.done } : null))
      .filter((s) => s && s.t.trim())
      .map((s) => ({ t: s.t.trim().slice(0, LIMITS.step), done: s.done }));
    return {
      id: String(raw.id || 'i-' + hash(zone + '|' + name)),
      name,
      zone,
      level: Number(raw.level) || 0,
      notes: String(raw.notes || '').slice(0, LIMITS.notes),
      done: !!raw.done,
      steps,
      daily: !!raw.daily || zone === 'Quotidien',
      custom: !!raw.custom
    };
  }

  const hasSteps = (q) => q.steps.length > 0;
  const isDone = (q) => (hasSteps(q) ? q.steps.every((s) => s.done) : !!q.done);
  const doneSteps = (q) => q.steps.reduce((n, s) => n + (s.done ? 1 : 0), 0);

  // Fusionne des quêtes importées : met à jour le texte, conserve la progression.
  function merge(quests, incoming) {
    const byId = new Map(quests.map((q) => [q.id, q]));
    let added = 0, updated = 0;
    for (const n of incoming) {
      const old = byId.get(n.id);
      if (old) {
        const byText = new Map(old.steps.map((s) => [s.t, s.done]));
        n.steps.forEach((s, i) => {
          if (old.steps[i] && old.steps[i].t === s.t) s.done = old.steps[i].done;
          else if (byText.has(s.t)) s.done = byText.get(s.t);
        });
        n.done = old.done;
        n.custom = old.custom;
        Object.assign(old, n);
        updated++;
      } else {
        quests.push(n);
        byId.set(n.id, n);
        added++;
      }
    }
    return { added, updated };
  }

  // ---------- Parcours du guide (étape par étape) ----------
  // Le guide = toutes les étapes des quêtes non quotidiennes, dans l'ordre du fichier.
  function buildIndex(quests) {
    const items = [];
    const start = new Map();
    for (const q of quests) {
      if (q.daily || !hasSteps(q)) continue;
      start.set(q.id, items.length);
      for (let i = 0; i < q.steps.length; i++) items.push({ q, i });
    }
    return { items, start };
  }

  function firstUndone(idx) {
    for (let p = 0; p < idx.items.length; p++) {
      const { q, i } = idx.items[p];
      if (!q.steps[i].done) return p;
    }
    return idx.items.length;
  }

  // Position (0..items.length) d'un curseur ; items.length = guide terminé.
  function positionOf(idx, cursor) {
    if (cursor && cursor.end) return idx.items.length;
    if (cursor && idx.start.has(cursor.id)) {
      const s = idx.start.get(cursor.id);
      const len = idx.items[s].q.steps.length;
      return s + Math.min(Math.max(cursor.i | 0, 0), len - 1);
    }
    return firstUndone(idx);
  }

  function cursorAt(idx, pos) {
    if (pos >= idx.items.length) return { id: '', i: 0, end: true };
    const { q, i } = idx.items[pos];
    return { id: q.id, i };
  }

  // « Fait » : coche l'étape courante et avance.
  function advance(idx, pos) {
    if (pos >= idx.items.length) return pos;
    const { q, i } = idx.items[pos];
    q.steps[i].done = true;
    return pos + 1;
  }

  // « Retour » : recule d'une étape et la décoche.
  function retreat(idx, pos) {
    if (pos <= 0) return 0;
    const { q, i } = idx.items[pos - 1];
    q.steps[i].done = false;
    return pos - 1;
  }

  // Numéro d'étape du guide (« 30. … ») en remontant jusqu'à la dernière étape numérotée du bloc.
  function stepNumber(q, i) {
    for (let k = i; k >= 0; k--) {
      const m = /^(\d+)\.\s/.exec(q.steps[k].t);
      if (m) return Number(m[1]);
    }
    return null;
  }

  // Les notes d'un bloc sont des lignes « GP9·21 — texte » : on ne garde que celles de l'étape voulue.
  function parseNotes(notes) {
    const entries = [];
    for (const line of String(notes || '').split('\n')) {
      const m = /^GP(\d+)·(\d+)\s—\s?(.*)$/.exec(line);
      if (m) entries.push({ gp: Number(m[1]), step: Number(m[2]), text: m[3] });
      else if (line.trim()) {
        if (entries.length) entries[entries.length - 1].text += '\n' + line;
        else entries.push({ gp: null, step: null, text: line });
      }
    }
    return entries;
  }

  function notesFor(q, i) {
    const entries = parseNotes(q.notes);
    const general = entries.filter((e) => e.step === null).map((e) => e.text);
    const no = stepNumber(q, i);
    const mine = no === null ? [] : entries.filter((e) => e.step === no).map((e) => e.text);
    return { step: mine, general, other: entries.length - mine.length - general.length };
  }

  return { LIMITS, stripNum, splitCoords, firstCoord, normalize, hasSteps, isDone, doneSteps, merge, buildIndex, firstUndone, positionOf, cursorAt, advance, retreat, stepNumber, parseNotes, notesFor };
});
