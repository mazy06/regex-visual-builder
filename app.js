(() => {
  'use strict';
  const R = window.Regex, $ = id => document.getElementById(id), re = $('re'), text = $('text'), marks = $('marks');
  const store = { get(k) { try { return localStorage.getItem('regex-' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('regex-' + k, v); } catch { /* private window */ } } };
  const el = (name, cls, s) => { const e = document.createElement(name); if (cls) e.className = cls; if (s !== undefined) e.textContent = s; return e; };
  const button = (s, click, cls) => { const b = el('button', cls, s); b.onclick = click; return b; };
  const ICON = { up: 'M12 19V5M6 11l6-6 6 6', remove: 'M6 6l12 12M18 6L6 18' };
  const iconButton = (name, label, click) => { const b = el('button', 'sm'); b.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="' + ICON[name] + '"/></svg>'; b.title = label; b.setAttribute('aria-label', label); b.onclick = click; return b; };

  const FLAGS = { g: ['g', 'Tous les résultats'], i: ['i', 'Ignorer majuscules et minuscules'], m: ['m', '^ et $ à chaque ligne'], s: ['s', 'Le point accepte aussi les retours à la ligne'], u: ['u', 'Unicode, nécessaire pour \\p{…}'] };
  let flags = store.get('flags') ?? 'gm', lang = 'java', tree = null, worker = null, timer;
  let blocks = [{ type: 'text', value: 'FA-', min: 1, max: 1 }, { type: 'digit', min: 4, max: 4, capture: 'annee' }, { type: 'oneOf', value: '-/', min: 1, max: 1 }, { type: 'digit', min: 3, max: 5, capture: 'numero' }];

  function toast(s) { const t = $('toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1600); }
  async function copy(s) { try { await navigator.clipboard.writeText(s); } catch { const a = document.createElement('textarea'); a.value = s; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Copié'); }

  // ---- Expression -------------------------------------------------------------------------

  const canvas = document.createElement('canvas').getContext('2d');
  const measure = s => { canvas.font = '13px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace'; return canvas.measureText(s).width; };

  function update() {
    const source = re.value, notes = $('notes');
    store.set('source', source); store.set('flags', flags); store.set('text', text.value);
    notes.replaceChildren(); $('box').classList.remove('bad');
    $('flagText').textContent = flags;
    for (const b of $('flags').children) b.setAttribute('aria-pressed', flags.includes(b.dataset.f));
    try { tree = R.parse(source); new RegExp(source, flags); } catch (e) {
      tree = null; $('take').hidden = true; $('box').classList.add('bad');
      notes.append(el('li', 'bad', e instanceof R.RegexError ? e.message + ' (caractère ' + (e.pos + 1) + ')' : e instanceof SyntaxError ? 'Le navigateur refuse cette expression avec les options ' + flags + '.' : String(e)));
      $('rail').replaceChildren(); $('why').replaceChildren(); $('code').textContent = ''; $('codeNotes').replaceChildren(); $('count').textContent = ''; $('groups').replaceChildren(); marks.textContent = '';
      worker?.terminate(); worker = null; clearTimeout(timer);
      return;
    }
    $('take').hidden = !source || source === built();
    R.warnings(source, tree).forEach(w => notes.append(el('li', '', w.text)));
    // Every text placed in the drawing is escaped by diagram().
    $('rail').innerHTML = R.diagram(tree, measure).svg;
    $('why').replaceChildren(source ? tree2list(R.explain(source, tree)) : el('p', 'hint', 'Écris une expression, ou crée-la avec les blocs, des exemples ou un modèle.'));
    code(); run();
  }

  function tree2list(nodes) {
    const ul = el('ul', 'why');
    for (const n of nodes) {
      const li = el('li'), line = el('div'), c = el('code', '', n.code); c.title = n.code;
      line.append(c, el('span', '', n.text[0].toUpperCase() + n.text.slice(1)));
      line.onmouseenter = () => mark(n.start, n.end); line.onmouseleave = () => mark(-1, -1);
      li.append(line); if (n.children.length) li.append(tree2list(n.children)); ul.append(li);
    }
    return ul;
  }
  function mark(start, end) { for (const g of $('rail').querySelectorAll('[data-start]')) g.classList.toggle('on', +g.dataset.start >= start && +g.dataset.end <= end); }

  // ---- Test -------------------------------------------------------------------------------

  /** In a worker: an expression that never ends is stopped after one second, and the page stays usable. */
  function run() {
    worker?.terminate(); clearTimeout(timer);
    const url = URL.createObjectURL(new Blob(['const f=' + R.matches.toString() + ';onmessage=e=>postMessage(f(...e.data));postMessage(null)'], { type: 'text/javascript' }));
    const w = worker = new Worker(url), end = () => { w.terminate(); URL.revokeObjectURL(url); clearTimeout(timer); if (worker === w) worker = null; };
    w.onerror = () => { end(); $('count').textContent = 'Recherche impossible'; };
    const stop = () => { end(); marks.textContent = ''; $('count').textContent = 'Arrêté'; $('groups').replaceChildren(el('p', 'hint', 'La recherche a été arrêtée après une seconde. Cette expression est trop lente sur ce texte : elle pourrait bloquer ton application.')); };
    // The first message means that the worker is ready: only the search itself is timed.
    w.onmessage = e => { if (e.data) { end(); results(e.data); } else { timer = setTimeout(stop, 1000); w.postMessage([re.value, flags, text.value]); } };
  }

  function results(list) {
    const s = text.value; let at = 0;
    marks.replaceChildren();
    list.forEach((m, k) => { if (!m.text) return; marks.append(s.slice(at, m.index), el('mark', k % 2 ? 'z' : '', m.text)); at = m.index + m.text.length; });
    marks.append(s.slice(at) + '\n'); marks.scrollTop = text.scrollTop;
    $('count').textContent = !list.length ? 'Aucun résultat' : list.length + (list.length === 1000 ? ' premiers résultats' : list.length > 1 ? ' résultats' : ' résultat');
    const box = $('groups'); box.replaceChildren();
    if (!list.length) { box.append(el('p', 'hint', 'L’expression ne trouve rien dans ce texte.')); return; }
    const names = []; R.walk(tree, n => { if (n.t === 'capture') names.push(n.name || 'groupe ' + n.index); });
    const table = el('table'), head = el('tr'); head.append(el('th', '', 'Résultat'), ...names.map(n => el('th', '', n))); table.append(head);
    list.slice(0, 100).forEach(m => { const tr = el('tr'); tr.append(el('td', 'mono', m.text || '(vide)'), ...m.groups.map(g => el('td', 'mono', g ?? '–'))); table.append(tr); });
    box.append(table);
  }

  // ---- Code -------------------------------------------------------------------------------

  function code() {
    if (!tree) return;
    const all = R.snippets(re.value, flags, tree);
    $('langs').replaceChildren(...Object.entries(all).map(([id, s]) => { const b = button(s.name, () => { lang = id; code(); }); b.setAttribute('aria-pressed', id === lang); return b; }));
    $('code').textContent = all[lang].code;
    $('codeNotes').replaceChildren(...all[lang].notes.map(n => el('li', '', n)));
  }

  // ---- Create -----------------------------------------------------------------------------

  function use(source, f) { re.value = source; if (f !== undefined) flags = f; update(); }
  const built = () => R.build(blocks, { start: $('atStart').checked, end: $('atEnd').checked });
  const fromBlocks = () => use(built());
  /** Copies the expression typed above into the blocks. */
  $('take').onclick = () => { const r = R.toBlocks(re.value); blocks = r.blocks; $('atStart').checked = r.start; $('atEnd').checked = r.end; drawBlocks(); fromBlocks(); toast(blocks.length > 1 ? blocks.length + ' blocs créés' : 'Un bloc créé'); };
  const COUNTS = { '1,1': 'une fois', '0,1': 'facultatif', '1,': '1 fois ou plus', '0,': '0 fois ou plus', custom: 'nombre précis…' };

  function drawBlocks() {
    $('blocks').replaceChildren(...blocks.map((b, i) => {
      const box = el('div', 'block'), type = el('select'), count = el('select'), key = b.min + ',' + (b.max ?? '');
      type.setAttribute('aria-label', 'Type de bloc ' + (i + 1)); count.setAttribute('aria-label', 'Nombre de fois, bloc ' + (i + 1));
      for (const [id, d] of Object.entries(R.BLOCKS)) type.append(new Option(d.name, id, false, id === b.type));
      type.onchange = () => { b.type = type.value; b.value = R.BLOCKS[b.type].value || ''; drawBlocks(); fromBlocks(); };
      const custom = b.custom || !(key in COUNTS);
      for (const [id, s] of Object.entries(COUNTS)) count.append(new Option(s, id, false, id === (custom ? 'custom' : key)));
      count.onchange = () => { b.custom = count.value === 'custom'; if (!b.custom) { const [a, z] = count.value.split(','); b.min = +a; b.max = z ? +z : null; } else { b.min = Math.max(1, b.min); b.max ??= b.min; } drawBlocks(); fromBlocks(); };
      const field = (label, value, set, type = 'text') => { const f = el('input'); f.type = type; f.value = value ?? ''; f.placeholder = label; f.setAttribute('aria-label', label + ', bloc ' + (i + 1)); if (type === 'number') { f.min = 0; f.max = 999; f.style.flex = '0 1 72px'; } f.oninput = () => { set(f.value); fromBlocks(); }; return f; };
      box.append(type, iconButton('up', 'Monter', () => { if (i) { [blocks[i - 1], blocks[i]] = [b, blocks[i - 1]]; drawBlocks(); fromBlocks(); } }), iconButton('remove', 'Retirer', () => { blocks.splice(i, 1); drawBlocks(); fromBlocks(); }));
      if (R.BLOCKS[b.type].value) box.append(field(b.type === 'words' ? 'Mots, séparés par des virgules' : b.type === 'raw' ? 'Expression' : 'Texte', b.value, v => { b.value = v; }));
      box.append(count);
      if (custom) box.append(field('Minimum', b.min, v => { b.min = Math.min(999, Math.max(0, +v || 0)); }, 'number'), field('Maximum', b.max, v => { b.max = v === '' ? null : Math.min(999, Math.max(0, +v)); }, 'number'));
      box.append(field(b.capture === true ? 'Groupe sans nom' : 'Nom du groupe', b.capture === true ? '' : b.capture, v => { b.capture = v.replace(/[^A-Za-z0-9]/g, '').replace(/^\d+/, ''); }));
      return box;
    }));
  }

  $('add').onclick = () => { blocks.push({ type: 'digit', min: 1, max: 1 }); drawBlocks(); fromBlocks(); };
  $('atStart').onchange = $('atEnd').onchange = fromBlocks;
  $('guess').onclick = () => {
    const r = R.fromExamples($('samples').value.split('\n'));
    $('found').textContent = !r ? 'Écris au moins un exemple.' : r.shapes > 1 ? r.shapes + ' formes différentes trouvées : l’expression accepte l’une ou l’autre.' : 'Tous les exemples ont la même forme.';
    if (r) { text.value = $('samples').value; use(r.source, 'gm' + r.flags); }
  };
  document.querySelector('.lib').append(...R.LIBRARY.map(p => { const b = button('', () => { text.value = [...p.yes, ...p.no].join('\n'); use(p.source, 'gm'); }); b.append(el('span', '', p.name), el('small', 'mono', p.yes[0])); return b; }));

  // ---- Page -------------------------------------------------------------------------------

  for (const bar of document.querySelectorAll('[data-tabs]')) { const pane = bar.closest('.pane'), show = p => { for (const b of bar.children) b.setAttribute('aria-selected', b.dataset.p === p); for (const d of pane.querySelectorAll('.body[data-p]')) d.hidden = d.dataset.p !== p; }; for (const b of bar.children) b.onclick = () => show(b.dataset.p); show(bar.children[0].dataset.p); }
  for (const [f, [name, title]] of Object.entries(FLAGS)) { const b = button(name, () => { flags = flags.includes(f) ? flags.replace(f, '') : Object.keys(FLAGS).filter(x => x === f || flags.includes(x)).join(''); update(); }, 'mono'); b.dataset.f = f; b.title = title; b.setAttribute('aria-label', title); $('flags').append(b); }
  re.oninput = update; text.oninput = () => { store.set('text', text.value); if (tree) run(); };
  text.onscroll = () => { marks.scrollTop = text.scrollTop; };
  $('copy').onclick = () => copy(re.value); $('copyCode').onclick = () => copy($('code').textContent);
  $('theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* private window */ } };
  text.value = store.get('text') ?? 'FA-2026-00148\nFA/2026/12\nFA-2025/417\nDE-2026-001';
  drawBlocks();
  if (store.get('source') !== null) { re.value = store.get('source'); update(); } else fromBlocks();
})();
