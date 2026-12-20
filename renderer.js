const api = window.overlay;
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('fr-FR');

const DEFAULTS = { quests: [], opacity: 92, fs: 13, view: 'guide', cursor: null, seedVersion: '' };
let state = { ...DEFAULTS };
const ui = { filter: 'all', q: '', openGroups: new Set(), openQuests: new Set(), scrollCurrent: false };

// ---------- Outils ----------
// Création d'éléments DOM (pas d'innerHTML : le contenu importé est affiché comme du texte)
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

let msgTimer;
function say(text) {
  $('msg').textContent = text;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { $('msg').textContent = ''; }, 3500);
}

// Bouton à double clic (remplace confirm(), peu adapté à une fenêtre overlay)
function confirmClick(btn, action) {
  if (btn.dataset.armed) { action(); return; }
  const label = btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = 'Confirmer ?';
  btn.classList.add('confirm');
  setTimeout(() => {
    if (!btn.isConnected) return;
    delete btn.dataset.armed;
    btn.textContent = label;
    btn.classList.remove('confirm');
  }, 3000);
}

function copyText(text, chip) {
  api.copy(text);
  say('Copié : ' + text);
  if (chip) {
    chip.classList.add('copied');
    setTimeout(() => chip.classList.remove('copied'), 700);
  }
}

// Texte avec coordonnées [x,y] cliquables (clic = copie « x,y »)
function rich(text, interactive = true) {
  return Core.splitCoords(text).map((p) => {
    if (p.text !== undefined) return p.text;
    const label = '[' + p.x + ',' + p.y + ']';
    if (!interactive) return h('span', { class: 'coord-lite' }, label);
    const xy = p.x + ',' + p.y;
    return h('button', { class: 'coord', title: 'Copier ' + xy, onclick: (e) => { e.preventDefault(); copyText(xy, e.currentTarget); } }, label);
  });
}

// ---------- Sauvegarde ----------
let saveTimer;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 500);
}
async function flush() {
  clearTimeout(saveTimer);
  try { await api.save(state); } catch (err) { say('Sauvegarde impossible : ' + err.message); }
}

// ---------- Parcours du guide ----------
let idx = null;
const getIdx = () => idx || (idx = Core.buildIndex(state.quests));
const structureChanged = () => { idx = null; };
const curPos = () => Core.positionOf(getIdx(), state.cursor);
const setPos = (pos) => { state.cursor = Core.cursorAt(getIdx(), pos); };

function stepNext() {
  const i = getIdx();
  setPos(Core.advance(i, curPos()));
  persist(); renderAll();
}
function stepPrev() {
  const i = getIdx();
  setPos(Core.retreat(i, curPos()));
  persist(); renderAll();
}
function copyCurrentCoord() {
  const i = getIdx(), pos = curPos();
  if (pos >= i.items.length) return;
  const { q, i: k } = i.items[pos];
  const xy = Core.firstCoord(q.steps[k].t);
  if (xy) copyText(xy); else say('Pas de coordonnées dans cette étape.');
}

// ---------- Rendu : en-tête ----------
function renderHeader() {
  const i = getIdx(), n = i.items.length, pos = Math.min(curPos(), n);
  $('count').textContent = n ? 'étape ' + fmt(Math.min(pos + 1, n)) + ' / ' + fmt(n) : '';
  $('fill').style.width = (n ? (pos / n) * 100 : 0) + '%';
}

// ---------- Rendu : vue Guide ----------
function renderGuide() {
  const i = getIdx(), n = i.items.length, pos = curPos();
  const body = $('gBody');
  $('gPrev').disabled = pos <= 0;
  $('gNext').disabled = pos >= n;
  if (!n) {
    body.replaceChildren(h('p', { class: 'empty' }, 'Aucune étape de guide. Ouvre les outils (⚙) pour importer un fichier.'));
    return;
  }
  if (pos >= n) {
    body.replaceChildren(h('div', { class: 'stepcard finished' },
      h('div', { class: 'stepmeta' }, fmt(n) + ' / ' + fmt(n)),
      h('div', { class: 'steptext' }, 'Guide terminé, bravo ! 🎉')));
    return;
  }
  const { q, i: k } = i.items[pos];
  const notes = Core.notesFor(q, k);

  const parts = [
    h('div', { class: 'ctx' },
      h('div', { class: 'zone', title: q.zone }, q.zone),
      h('div', { class: 'btitle' }, rich(Core.stripNum(q.name), false))),
    h('div', { class: 'stepcard' },
      h('div', { class: 'stepmeta' }, 'Étape ' + (k + 1) + ' / ' + q.steps.length + ' de ce bloc'),
      h('div', { class: 'steptext' }, rich(q.steps[k].t)))
  ];
  if (notes.step.length) parts.push(h('div', { class: 'infos' }, h('b', {}, 'Infos pour cette étape'), notes.step.map((t) => h('p', {}, rich(t)))));

  const ups = [];
  let prevQ = q;
  for (let p = pos + 1; p <= pos + 4 && p < n; p++) {
    const it = i.items[p];
    const nb = it.q !== prevQ;
    ups.push(h('div', { class: 'up' + (nb ? ' newblock' : '') },
      nb ? h('span', { class: 'bn' }, Core.stripNum(it.q.name)) : null,
      h('span', {}, rich(it.q.steps[it.i].t, false))));
    prevQ = it.q;
  }
  if (ups.length) parts.push(h('div', { class: 'upnext' }, h('h4', {}, 'À suivre'), ups));
  if (notes.general.length) parts.push(h('div', { class: 'infos' }, h('b', {}, 'Infos du bloc'), notes.general.map((t) => h('p', {}, rich(t)))));

  body.replaceChildren(...parts);
  body.scrollTop = 0;
}

// ---------- Rendu : vue Liste ----------
function renderList() {
  const i = getIdx(), pos = curPos();
  const cur = pos < i.items.length ? i.items[pos] : null;
  const q = ui.q.trim().toLowerCase();
  const searching = q.length > 0;

  const shown = state.quests.filter((x) => {
    if (x.daily) return false;
    if (ui.filter !== 'all' && (ui.filter === 'done') !== Core.isDone(x)) return false;
    if (!searching) return true;
    return x.name.toLowerCase().includes(q) || x.zone.toLowerCase().includes(q) || x.steps.some((s) => s.t.toLowerCase().includes(q));
  });

  const list = $('list');
  if (!shown.length) {
    list.replaceChildren(h('p', { class: 'empty' }, state.quests.length ? 'Aucune quête ne correspond.' : 'Aucune quête. Ouvre les outils (⚙) pour en ajouter ou importer.'));
    return;
  }

  const MAX = 80;
  const rows = searching ? shown.slice(0, MAX) : shown;
  const groups = new Map();
  for (const x of rows) {
    if (!groups.has(x.zone)) groups.set(x.zone, []);
    groups.get(x.zone).push(x);
  }

  const nodes = [];
  if (searching && shown.length > MAX) nodes.push(h('p', { class: 'empty' }, fmt(shown.length) + ' résultats, les ' + MAX + ' premiers sont affichés. Affine la recherche.'));
  for (const [zone, qs] of groups) {
    const open = searching || ui.openGroups.has(zone);
    const isCur = cur && qs.includes(cur.q);
    const doneN = qs.filter(Core.isDone).length;
    const g = h('div', { class: 'group' + (isCur ? ' current' : '') },
      h('button', { class: 'ghead', 'aria-expanded': String(open), onclick: () => { ui.openGroups.has(zone) ? ui.openGroups.delete(zone) : ui.openGroups.add(zone); renderList(); } },
        h('span', { class: 'arrow' }, open ? '▾' : '▸'),
        h('span', { class: 'gname', title: zone }, zone),
        h('span', { class: 'gcount' }, doneN + '/' + qs.length)));
    if (open) qs.forEach((x) => g.append(questRow(x, cur)));
    nodes.push(g);
  }
  list.replaceChildren(...nodes);

  if (ui.scrollCurrent) {
    ui.scrollCurrent = false;
    const el = list.querySelector('.step.cur') || list.querySelector('.quest.current');
    if (el) el.scrollIntoView({ block: 'center' });
  }
}

function questRow(x, cur) {
  const isCurrent = cur && cur.q === x;
  const open = ui.openQuests.has(x.id) || (ui.q.trim() && x.steps.length <= 40);
  const meta = Core.hasSteps(x) ? Core.doneSteps(x) + '/' + x.steps.length : '';
  const head = h('div', { class: 'qhead' },
    h('input', {
      type: 'checkbox', checked: Core.isDone(x), 'aria-label': 'Terminer ' + Core.stripNum(x.name),
      onchange: (e) => {
        if (Core.hasSteps(x)) x.steps.forEach((s) => (s.done = e.target.checked)); else x.done = e.target.checked;
        if (e.target.checked && isCurrent) { // le curseur passe au bloc suivant
          const k = getIdx().start.get(x.id) + x.steps.length;
          setPos(k);
        }
        persist(); renderAll();
      }
    }),
    h('button', { class: 'qname', onclick: () => { ui.openQuests.has(x.id) ? ui.openQuests.delete(x.id) : ui.openQuests.add(x.id); renderList(); } }, Core.stripNum(x.name)),
    h('span', { class: 'qmeta' }, meta));

  let body = null;
  if (open) {
    const delBtn = h('button', { class: 'del' }, 'Supprimer');
    delBtn.addEventListener('click', () => confirmClick(delBtn, () => {
      state.quests = state.quests.filter((y) => y !== x);
      structureChanged(); persist(); renderAll();
    }));
    body = h('div', { class: 'qbody' },
      x.steps.map((s, k) => h('label', { class: 'step' + (s.done ? ' done' : '') + (isCurrent && cur.i === k ? ' cur' : '') },
        h('input', { type: 'checkbox', checked: s.done, onchange: (e) => { s.done = e.target.checked; persist(); renderAll(); } }),
        h('span', {}, rich(s.t)),
        Core.hasSteps(x) && !x.daily ? h('button', {
          class: 'go', title: 'Reprendre le guide ici',
          onclick: (e) => { e.preventDefault(); state.cursor = { id: x.id, i: k }; persist(); setView('guide'); }
        }, '▶') : null)),
      x.notes ? h('p', { class: 'notes' }, rich(x.notes)) : null,
      delBtn);
  }
  return h('article', { class: 'quest' + (Core.isDone(x) ? ' done' : '') + (isCurrent ? ' current' : '') }, head, body);
}

// ---------- Rendu : vue Quotidien ----------
function renderDaily() {
  const ds = state.quests.filter((x) => x.daily);
  if (!ds.length) { $('daily').replaceChildren(h('p', { class: 'empty' }, 'Aucune quête quotidienne.')); return; }
  $('daily').replaceChildren(...ds.map((x) => {
    const tick = (s, label, onchange) => h('label', { class: 'dstep' + (s.done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: s.done, onchange }), h('span', {}, label));
    const body = Core.hasSteps(x)
      ? [h('div', { class: 'dname' }, Core.stripNum(x.name)), ...x.steps.map((s) => tick(s, rich(s.t), (e) => { s.done = e.target.checked; persist(); renderDaily(); }))]
      : [tick(x, h('b', {}, Core.stripNum(x.name)), (e) => { x.done = e.target.checked; persist(); renderDaily(); })];
    return h('div', { class: 'dquest' }, body, x.notes ? h('div', { class: 'dnotes' }, x.notes) : null);
  }));
}

function renderAll() {
  renderHeader();
  if (state.view === 'guide') renderGuide();
  else if (state.view === 'list') renderList();
  else renderDaily();
}

function setView(v) {
  state.view = v;
  for (const [id, name] of [['vGuide', 'guide'], ['vList', 'list'], ['vDaily', 'daily']]) $(id).hidden = name !== v;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'list') {
    const i = getIdx(), pos = curPos();
    if (pos < i.items.length) {
      const { q } = i.items[pos];
      ui.openGroups.add(q.zone);
      ui.openQuests.add(q.id);
      ui.scrollCurrent = !ui.q.trim();
    }
  }
  persist(); renderAll();
}

// ---------- Événements ----------
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });
$('gNext').addEventListener('click', stepNext);
$('gPrev').addEventListener('click', stepPrev);

let searchTimer;
$('search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { ui.q = e.target.value; renderList(); }, 150);
});
$('filter').addEventListener('change', (e) => { ui.filter = e.target.value; renderList(); });

$('gear').addEventListener('click', () => {
  const show = $('tools').hidden;
  $('tools').hidden = !show;
  $('gear').setAttribute('aria-expanded', String(show));
});

$('add').addEventListener('click', () => { $('addForm').hidden = false; $('tools').hidden = true; $('gear').setAttribute('aria-expanded', 'false'); $('aName').focus(); });
$('aCancel').addEventListener('click', () => { $('addForm').hidden = true; });
$('aSave').addEventListener('click', () => {
  const quest = Core.normalize({
    id: 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    name: $('aName').value,
    zone: $('aZone').value,
    level: $('aLevel').value,
    custom: true,
    steps: $('aSteps').value.split('\n').map((s) => s.trim()).filter(Boolean)
  });
  if (!quest) { say('Donne un nom à la quête.'); return; }
  state.quests.push(quest);
  structureChanged();
  ['aName', 'aZone', 'aLevel', 'aSteps'].forEach((id) => ($(id).value = ''));
  $('addForm').hidden = true;
  ui.q = ''; $('search').value = '';
  ui.openGroups.add(quest.zone); ui.openQuests.add(quest.id);
  setView('list');
  say('Quête ajoutée à la fin de la liste.');
});

$('imp').addEventListener('click', async () => {
  const r = await api.importFile();
  if (r.canceled) return;
  if (r.error) { say(r.error); return; }
  const raw = Array.isArray(r.data) ? r.data : r.data && Array.isArray(r.data.quests) ? r.data.quests : [];
  const incoming = raw.map(Core.normalize).filter(Boolean);
  if (!incoming.length) { say('Aucune quête valide dans ce fichier.'); return; }
  const { added, updated } = Core.merge(state.quests, incoming);
  structureChanged(); persist(); renderAll();
  say(added + ' ajoutée(s), ' + updated + ' mise(s) à jour.');
});

$('exp').addEventListener('click', async () => {
  const r = await api.exportFile(state.quests);
  if (r.ok) say('Export enregistré.');
  else if (r.error) say(r.error);
});

$('clear').addEventListener('click', (e) => confirmClick(e.currentTarget, () => {
  state.quests = []; state.cursor = null; ui.openGroups.clear(); ui.openQuests.clear();
  structureChanged(); persist(); renderAll(); say('Liste vidée.');
  e.currentTarget.textContent = 'Vider'; e.currentTarget.classList.remove('confirm'); delete e.currentTarget.dataset.armed;
}));

$('newDay').addEventListener('click', (e) => confirmClick(e.currentTarget, () => {
  state.quests.filter((x) => x.daily).forEach((x) => { x.done = false; x.steps.forEach((s) => (s.done = false)); });
  persist(); renderDaily();
  e.currentTarget.textContent = 'Nouveau jour (tout décocher)'; e.currentTarget.classList.remove('confirm'); delete e.currentTarget.dataset.armed;
}));

$('opacity').addEventListener('input', (e) => {
  state.opacity = Number(e.target.value);
  api.setOpacity(state.opacity / 100);
  persist();
});
function applyFontSize() { document.documentElement.style.setProperty('--fs', state.fs + 'px'); }
$('fontsize').addEventListener('input', (e) => { state.fs = Number(e.target.value); applyFontSize(); persist(); });

$('min').addEventListener('click', () => api.minimize());
$('close').addEventListener('click', async () => { await flush(); api.close(); });
api.onClickThrough((on) => { $('ct').hidden = !on; });
api.onShortcut((name) => {
  if (name === 'next') stepNext();
  else if (name === 'prev') stepPrev();
  else if (name === 'copy') copyCurrentCoord();
});
api.onBeforeClose(async () => { await flush(); api.flushed(); });

// ---------- Démarrage ----------
const OLD_EXAMPLES = new Set(['exemple-quete-1', 'exemple-import-1']);

(async function init() {
  const [saved, info] = await Promise.all([api.load(), api.info()]);
  const seedList = async () => (await api.seed()).map(Core.normalize).filter(Boolean);

  if (saved && Array.isArray(saved.quests)) {
    state = {
      ...DEFAULTS,
      opacity: Number(saved.opacity) || DEFAULTS.opacity,
      fs: Math.min(20, Math.max(11, Number(saved.fs) || DEFAULTS.fs)),
      view: ['guide', 'list', 'daily'].includes(saved.view) ? saved.view : 'guide',
      cursor: saved.cursor && typeof saved.cursor === 'object' ? saved.cursor : null,
      seedVersion: String(saved.seedVersion || ''),
      quests: saved.quests.map(Core.normalize).filter(Boolean)
    };
    if (state.seedVersion !== info.version) { // nouvelle version : on fusionne le guide intégré, la progression est conservée
      state.quests = state.quests.filter((x) => !OLD_EXAMPLES.has(x.id));
      const r = Core.merge(state.quests, await seedList());
      state.seedVersion = info.version;
      persist();
      say('Guide mis à jour (' + r.added + ' nouveau(x) bloc(s)).');
    }
  } else {
    state.quests = await seedList();
    state.seedVersion = info.version;
    persist();
  }

  $('opacity').value = state.opacity;
  $('fontsize').value = state.fs;
  api.setOpacity(state.opacity / 100);
  applyFontSize();
  setView(state.view);
})();
