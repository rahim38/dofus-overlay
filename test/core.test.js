const assert = require('node:assert/strict');
const C = require('../core.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const mk = (id, steps, extra = {}) => C.normalize({ id, name: 'Q ' + id, zone: 'Z', steps, ...extra });

t('normalize : refuse sans nom, accepte chaînes et objets', () => {
  assert.equal(C.normalize({}), null);
  assert.equal(C.normalize(null), null);
  const q = C.normalize({ name: ' A ', steps: ['x', { t: 'y', done: true }, null, 5, { t: '' }] });
  assert.equal(q.name, 'A');
  assert.deepEqual(q.steps.map((s) => [s.t, s.done]), [['x', false], ['y', true]]);
});
t('normalize : id stable si absent (réimport = même id)', () => {
  assert.equal(C.normalize({ name: 'A', zone: 'Z' }).id, C.normalize({ name: 'A', zone: 'Z' }).id);
});
t('normalize : ne tronque plus les notes de 8000 caractères', () => {
  assert.equal(C.normalize({ name: 'A', notes: 'x'.repeat(8000) }).notes.length, 8000);
});
t('coordonnées : découpe et première coordonnée', () => {
  const p = C.splitCoords('Allez en [-6,-37] puis [ 4 , 5 ] fin');
  assert.deepEqual(p.map((x) => x.text ?? x.x + ',' + x.y), ['Allez en ', '-6,-37', ' puis ', '4,5', ' fin']);
  assert.equal(C.firstCoord('a [12,-3] b [1,1]'), '12,-3');
  assert.equal(C.firstCoord('rien'), null);
  assert.equal(C.firstCoord('a [12,-3]'), '12,-3'); // lastIndex bien remis à zéro
});
t('stripNum', () => assert.equal(C.stripNum('087.5 · Suite'), 'Suite'));

t('parcours : démarre à la première étape non faite, ignore les quotidiens', () => {
  const d = mk('d', ['a'], { daily: true });
  const a = mk('a', ['1', '2']); a.steps[0].done = true;
  const b = mk('b', ['3']);
  const idx = C.buildIndex([d, a, b]);
  assert.equal(idx.items.length, 3);
  assert.equal(C.positionOf(idx, null), 1);
});
t('parcours : Fait avance et franchit les blocs, Retour décoche', () => {
  const a = mk('a', ['1', '2']), b = mk('b', ['3']);
  const qs = [a, b], idx = C.buildIndex(qs);
  let pos = 0;
  pos = C.advance(idx, pos); pos = C.advance(idx, pos);
  assert.equal(idx.items[pos].q.id, 'b');
  assert.deepEqual(a.steps.map((s) => s.done), [true, true]);
  pos = C.advance(idx, pos);
  assert.equal(pos, 3); // guide terminé
  assert.deepEqual(C.cursorAt(idx, pos), { id: '', i: 0, end: true });
  assert.equal(C.positionOf(idx, C.cursorAt(idx, pos)), 3);
  assert.equal(C.advance(idx, pos), 3);
  pos = C.retreat(idx, pos);
  assert.equal(b.steps[0].done, false);
  assert.equal(pos, 2);
  pos = C.retreat(idx, 0);
  assert.equal(pos, 0);
});
t('parcours : curseur invalide (quête supprimée) → retombe sur la première étape non faite', () => {
  const a = mk('a', ['1']); a.steps[0].done = true;
  const b = mk('b', ['2']);
  const idx = C.buildIndex([a, b]);
  assert.equal(C.positionOf(idx, { id: 'zzz', i: 0 }), 1);
});
t('parcours : index de curseur hors limites est borné', () => {
  const idx = C.buildIndex([mk('a', ['1', '2'])]);
  assert.equal(C.positionOf(idx, { id: 'a', i: 99 }), 1);
});

t('fusion : met à jour le texte, garde la progression, ajoute le reste', () => {
  const old = [mk('a', ['s1', 's2'], { done: false })];
  old[0].steps[0].done = true;
  const r = C.merge(old, [mk('a', ['s1', 's2 modifiée', 's3']), mk('n', ['x'])]);
  assert.deepEqual(r, { added: 1, updated: 1 });
  assert.deepEqual(old[0].steps.map((s) => [s.t, s.done]), [['s1', true], ['s2 modifiée', false], ['s3', false]]);
  assert.equal(old.length, 2);
});
t('fusion : étape déplacée garde sa progression (par texte)', () => {
  const old = [mk('a', ['x', 'y'])]; old[0].steps[1].done = true;
  C.merge(old, [mk('a', ['n', 'y'])]);
  assert.equal(old[0].steps[1].done, true);
});

t('notes : filtrées par numéro d\'étape, avec remontée aux étapes non numérotées', () => {
  const q = mk('a', ['1. Allez', 'Puis parlez', '2. Combat'], {
    notes: 'GP9·1 — Prévoyez 500 pods.\nGP9·1 — Zaap\nsuite ligne\nGP9·2 — Boss'
  });
  assert.equal(C.stepNumber(q, 1), 1);
  assert.deepEqual(C.notesFor(q, 1).step, ['Prévoyez 500 pods.', 'Zaap\nsuite ligne']);
  assert.deepEqual(C.notesFor(q, 2).step, ['Boss']);
  assert.equal(C.notesFor(mk('b', ['sans numéro'], { notes: 'GP1·3 — x' }), 0).step.length, 0);
});

console.log(n + ' tests réussis');
