const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../core.js');

const flat = list => list.flatMap(n => [n.text, ...flat(n.children)]);

test('accepts and refuses the same expressions as JavaScript', () => {
  const samples = ['', 'a', 'a|b', '(a)', '(?:a)', '(?<n>a)\\k<n>', '(a)\\1', '[a-z]', '[^\\d-]', '[]', '[^]', '[\\]]', 'a{2}', 'a{2,}', 'a{2,3}?', '\\b\\d+\\B', '^$', '(?=a)(?!b)(?<=c)(?<!d)', '\\u0041\\x41', '[a-\\d]', '\\/', '[', '(', ')', '*', 'a**', '(?<n>a)(?<n>b)', '(?<1>a)', '[z-a]', 'a{3,2}', '(?', '\\', 'a{1}{2}', '+', '(?<n', 'é+', 'a|*', '^*'];
  for (const s of samples) {
    let native = true, ours = true;
    try { new RegExp(s); } catch { native = false; }
    try { R.parse(s); } catch (e) { assert.ok(e instanceof R.RegexError, s + ' ' + e.stack); ours = false; }
    assert.equal(ours, native, s);
  }
});

test('explains in plain words', () => {
  assert.deepEqual(flat(R.explain('^ab\\d{2,4}(?<x>c|d)?$')), ['le début', 'le texte « ab »', 'un chiffre, 2 à 4 fois', 'groupe 1 « x », facultatif', 'l’un de ces choix', 'le caractère « c »', 'le caractère « d »', 'la fin']);
  assert.deepEqual(flat(R.explain('[^a-z_ ]+?')), ['un caractère, sauf : minuscule de a à z, _ ou espace, 1 fois ou plus (le moins possible)']);
});

test('warns about common traps, and only then', () => {
  for (const s of ['(a+)+$', '(\\w*)*', '(?:a|ab)*c', '[A-z]', '[a|b]', '^a|b$', 'exemple.com', 'a||b']) assert.ok(R.warnings(s).length, s);
  for (const s of ['(?:a+,)+', '[A-Za-z]', '^(?:a|b)$', 'exemple\\.com', '\\d+\\.\\d+', '.*', '[|]', ...R.LIBRARY.map(x => x.source)]) assert.deepEqual(R.warnings(s), [], s);
});

test('library patterns accept and refuse their examples', () => {
  for (const p of R.LIBRARY) {
    const re = new RegExp(p.source);
    p.yes.forEach(s => assert.ok(re.test(s), p.name + ' ' + s));
    p.no.forEach(s => assert.ok(!re.test(s), p.name + ' ' + s));
  }
});

test('builder', () => {
  const s = R.build([{ type: 'text', value: 'FA-' }, { type: 'digit', min: 4, max: 4, capture: 'annee' }, { type: 'oneOf', value: '-/' }, { type: 'alnum', min: 1, max: null }, { type: 'words', value: 'x, y.z', min: 0, max: 1 }], { start: true, end: true });
  assert.equal(s, '^FA-(?<annee>\\d{4})[\\-/][A-Za-z0-9]+(?:x|y\\.z)?$');
  assert.ok(new RegExp(s).test('FA-2026/a9y.z'));
  assert.equal(R.build([{ type: 'text', value: 'ab', min: 1, max: null }]), '(?:ab)+');
  for (const c of ['a]b', '^x', '\\', 'a-z', '[']) for (const ch of c) assert.ok(new RegExp('^' + R.build([{ type: 'oneOf', value: c }]) + '$').test(ch), c);
});

test('expressions found from examples accept every example', () => {
  assert.equal(R.fromExamples(['FA-2026-001', 'FA-2025-417']).source, '^FA-\\d{4}-\\d{3}$');
  assert.equal(R.fromExamples(['AB-123', 'XYZ-4']).source, '^[A-Z]{2,3}-\\d{1,3}$');
  for (const set of [['a@b.fr', 'nom.prenom@exemple.com'], ['12:30', '8h15', 'midi'], ['Été', 'Łódź'], ['(a)', '[b]', '1+1'], ['x']]) {
    const r = R.fromExamples(set), re = new RegExp(r.source, r.flags);
    set.forEach(s => assert.ok(re.test(s), r.source + ' ' + s));
    R.parse(r.source);
  }
  assert.equal(R.fromExamples([' ', '']), null);
});

test('export', () => {
  const s = R.snippets('^(?<an>\\d{4})\\b"$', 'gi');
  assert.match(s.java.code, /Pattern\.compile\("\^\(\?<an>\\\\d\{4\}\)\\\\b\\"\\\\z", Pattern\.CASE_INSENSITIVE\)/);
  assert.match(s.python.code, /r'\^\(\?P<an>\\d\{4\}\)\\b"\\Z', re\.IGNORECASE/);
  assert.match(s.postgres.code, /~\* '\^\(\\d\{4\}\)\\y"\$'/);
  assert.equal(s.postgres.notes.length, 1);
  assert.match(R.snippets('a/b[/]', '').js.code, /\/a\\\/b\[\/\]\/;/);
});

test('the rewritten JavaScript expression matches the same texts', () => {
  for (const p of R.LIBRARY) { const again = new RegExp(R.convert(R.parse(p.source), 'js').source); p.yes.forEach(s => assert.ok(again.test(s), p.name)); p.no.forEach(s => assert.ok(!again.test(s), p.name)); }
});

test('diagram is well formed for every pattern', () => {
  for (const s of [...R.LIBRARY.map(x => x.source), '', 'a*?', '(?!<)&"', '(a|b|)+', '[^]', '(?:(?:a?)*b|c{0})']) {
    const d = R.diagram(R.parse(s));
    assert.ok(d.width > 0 && d.height > 0 && !/NaN|undefined|Infinity/.test(d.svg), s);
    assert.equal((d.svg.match(/<g\b/g) || []).length, (d.svg.match(/<\/g>/g) || []).length);
  }
});

test('matches', () => {
  assert.deepEqual(R.matches('(?<x>a)(b)?', 'g', 'ab a').map(m => [m.index, m.text, m.groups]), [[0, 'ab', ['a', 'b']], [3, 'a', ['a', null]]]);
  assert.equal(R.matches('a', '', 'aaa').length, 1);
  assert.equal(R.matches('x*', 'g', 'ab').length, 3);
});

test('an expression becomes blocks and back without changing its meaning', () => {
  const back = s => { const r = R.toBlocks(s); return R.build(r.blocks, r); };
  const types = s => R.toBlocks(s).blocks.map(b => b.type);
  assert.deepEqual(types('^FA-(?<annee>\\d{4})[\\-/][A-Za-z0-9]+(?:x|y\\.z)?$'), ['text', 'digit', 'oneOf', 'alnum', 'words']);
  assert.deepEqual(types('(\\d+)-(a|b)[^;]*?'), ['digit', 'text', 'words', 'noneOf']);
  assert.deepEqual(types('(?=x)\\bé(?:a\\d)+'), ['raw', 'text', 'raw']);
  // Blocks are rebuilt exactly as written when the syntax is the one that they use.
  for (const s of ['^FA-(?<annee>\\d{4})[\\-/][A-Za-z0-9]+(?:x|y\\.z)?$', '(\\d+)-(?:a|b)[^;]*?', '^(?<pays>FR|BE)-(a|b)$', '(?=x)\\bé(?:a\\d)+', '(a)\\1', '(?<n>(a)b)\\k<n>', '()x', '(?<v>)', '\\n\\t', '.*?', '[]', '[^]', 'a{0}', '(?:ab){2,}?']) assert.equal(back(s), s);
  const sources = [...R.LIBRARY.map(p => p.source), '^a|b$', 'a|b', '(a|b)', '(?:a|)', '(?:(?:a))+', '[0-9]+', '(?:a,b|c)', '(?:a|b)(?:c|\\d)', '(x\\d)+', '((a)|b)+c', '[-a]', '[a^]', '[\\]\\\\]', '\\/a', 'ab+', '(?:^a)', '^^a$$', '$', '^', 'a b', '(?<a_b>x)', '[ ]'];
  const texts = [...R.LIBRARY.flatMap(p => [...p.yes, ...p.no]), '', 'a', 'b', 'ab', 'aab', 'abb', 'bc', 'ac', 'xc', 'a,b', 'c', 'x1x2', 'ba', '-', '^', ']', '\\', '/a', 'a b', 'a5', 'a$', 'xa', ' '];
  for (const s of sources) {
    const one = new RegExp(s), two = new RegExp(back(s));
    for (const t of texts) assert.deepEqual([...(two.exec(t) || ['none'])], [...(one.exec(t) || ['none'])], s + ' became ' + back(s) + ' on ' + t);
  }
});
