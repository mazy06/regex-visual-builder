/* Parsing, explaining, drawing, generating and exporting regular expressions, without any dependency. */
(function (root) {
  'use strict';

  class RegexError extends Error { constructor(message, pos) { super(message); this.pos = pos; } }

  // ---- Parser (JavaScript syntax) -----------------------------------------------------------

  const ESCAPES = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', 0: '\0' };

  function parse(source) {
    let i = 0, groups = 0;
    const names = new Set(), refs = [], fail = (m, p = i) => { throw new RegexError(m, p); };
    const eat = s => source.startsWith(s, i) && (i += s.length, true);

    function alternatives() {
      const start = i, options = [sequence()];
      while (eat('|')) options.push(sequence());
      return options.length === 1 ? options[0] : { t: 'alt', items: options, start, end: i };
    }

    function sequence() {
      const start = i, items = [];
      while (i < source.length && source[i] !== '|' && source[i] !== ')') {
        const from = i;
        let node = atom();
        const q = quantifier();
        if (q) {
          if (node.t === 'anchor' || node.t === 'look') fail('Une répétition ne peut pas suivre ' + source.slice(from, node.end), node.end);
          node = { t: 'rep', ...q, item: node, start: from, end: i };
          const again = i; if (quantifier()) fail('Deux répétitions à la suite', again);
        }
        items.push(node);
      }
      return items.length === 1 ? items[0] : { t: 'seq', items, start, end: i };
    }

    function quantifier() {
      let min, max;
      const m = /^(?:[*+?]|\{(\d+)(?:(,)(\d*))?\})/.exec(source.slice(i));
      if (!m) return null;
      if (m[0] === '*') [min, max] = [0, Infinity]; else if (m[0] === '+') [min, max] = [1, Infinity]; else if (m[0] === '?') [min, max] = [0, 1];
      else { min = +m[1]; max = m[2] ? m[3] ? +m[3] : Infinity : min; if (max < min) fail('Répétition impossible : le maximum est plus petit que le minimum'); }
      i += m[0].length;
      return { min, max, lazy: eat('?') };
    }

    function atom() {
      const start = i, c = source[i], done = n => ({ ...n, start, end: i });
      if (c === '^' || c === '$') { i++; return done({ t: 'anchor', kind: c }); }
      if (c === '.') { i++; return done({ t: 'any' }); }
      if (c === '[') return set();
      if (c === '*' || c === '+' || c === '?' || c === '{' && /^\{\d+(,\d*)?\}/.test(source.slice(i))) fail('Rien à répéter avant ' + c);
      if (c === '(') {
        i++;
        let n;
        if (eat('?:')) n = { t: 'group' };
        else if (eat('?=')) n = { t: 'look', ahead: true, not: false }; else if (eat('?!')) n = { t: 'look', ahead: true, not: true };
        else if (eat('?<=')) n = { t: 'look', ahead: false, not: false }; else if (eat('?<!')) n = { t: 'look', ahead: false, not: true };
        else if (eat('?<')) {
          const m = /^([\p{L}_$][\p{L}\p{N}_$]*)>/u.exec(source.slice(i));
          if (!m) fail('Nom de groupe invalide');
          if (names.has(m[1])) fail('Deux groupes portent le nom ' + m[1]);
          names.add(m[1]); i += m[0].length; n = { t: 'capture', name: m[1], index: ++groups };
        } else if (source[i] === '?') fail('Groupe inconnu : ' + source.slice(start, i + 2), start);
        else n = { t: 'capture', index: ++groups };
        n.item = alternatives();
        if (!eat(')')) fail('Parenthèse jamais fermée', start);
        return done(n);
      }
      if (c === '\\') return escape(false);
      i += String.fromCodePoint(source.codePointAt(i)).length;
      return done({ t: 'char', value: source.slice(start, i) });
    }

    function escape(inSet) {
      const start = i++, c = source[i++], done = n => ({ ...n, start, end: i });
      if (c === undefined) fail('Barre oblique inverse seule à la fin', start);
      if ('dDwWsS'.includes(c)) return done({ t: 'class', kind: c });
      if (!inSet && (c === 'b' || c === 'B')) return done({ t: 'anchor', kind: '\\' + c });
      if (inSet && c === 'b') return done({ t: 'char', value: '\b' });
      const rest = source.slice(i);
      let m;
      if ((c === 'p' || c === 'P') && (m = /^\{([^}]+)\}/.exec(rest))) { i += m[0].length; return done({ t: 'prop', not: c === 'P', name: m[1] }); }
      if (!inSet && c === 'k' && (m = /^<([^>]+)>/.exec(rest))) { i += m[0].length; const n = done({ t: 'ref', name: m[1] }); refs.push(n); return n; }
      if (!inSet && /[1-9]/.test(c)) { m = /^\d*/.exec(rest); i += m[0].length; const n = done({ t: 'ref', index: +(c + m[0]) }); refs.push(n); return n; }
      if (c === 'x' && (m = /^[0-9a-fA-F]{2}/.exec(rest)) || c === 'u' && (m = /^[0-9a-fA-F]{4}/.exec(rest))) { i += m[0].length; return done({ t: 'char', value: String.fromCharCode(parseInt(m[0], 16)) }); }
      if (c === 'u' && (m = /^\{([0-9a-fA-F]{1,6})\}/.exec(rest)) && parseInt(m[1], 16) <= 0x10FFFF) { i += m[0].length; return done({ t: 'char', value: String.fromCodePoint(parseInt(m[1], 16)) }); }
      if (c === 'c' && /^[A-Za-z]/.test(rest)) { i++; return done({ t: 'char', value: String.fromCharCode(rest.charCodeAt(0) % 32) }); }
      return done({ t: 'char', value: c in ESCAPES ? ESCAPES[c] : c });
    }

    function set() {
      const start = i++, not = eat('^'), items = [];
      const one = () => {
        if (source[i] === '\\') return escape(true);
        const from = i; i += String.fromCodePoint(source.codePointAt(i)).length;
        return { t: 'char', value: source.slice(from, i), start: from, end: i };
      };
      for (;;) {
        if (i >= source.length) fail('Crochet jamais fermé', start);
        if (eat(']')) return { t: 'set', not, items, start, end: i };
        const a = one();
        if (source[i] === '-' && source[i + 1] !== ']' && i + 1 < source.length && a.t === 'char') {
          const dash = i++, b = one();
          if (b.t === 'char') {
            if (a.value.codePointAt(0) > b.value.codePointAt(0)) fail('Intervalle à l’envers : ' + a.value + '-' + b.value, a.start);
            items.push({ t: 'range', from: a.value, to: b.value, start: a.start, end: i });
          } else items.push(a, { t: 'char', value: '-', start: dash, end: dash + 1 }, b);
        } else items.push(a);
      }
    }

    const tree = alternatives();
    if (i < source.length) fail('Parenthèse fermante en trop');
    for (const r of refs) if (r.name ? !names.has(r.name) : r.index > groups) fail('Le groupe ' + (r.name || r.index) + ' n’existe pas', r.start);
    return tree;
  }

  // ---- Explanation ---------------------------------------------------------------------------

  const CLASS = { d: 'un chiffre', D: 'tout sauf un chiffre', w: 'une lettre sans accent, un chiffre ou _', W: 'tout sauf une lettre sans accent, un chiffre ou _', s: 'un espace (ou tabulation, retour à la ligne)', S: 'tout sauf un espace' };
  const SHORT = { d: 'chiffre', D: 'pas un chiffre', w: 'lettre, chiffre ou _', W: 'ni lettre, ni chiffre, ni _', s: 'espace', S: 'pas un espace' };
  const ANCHOR = { '^': 'le début', $: 'la fin', '\\b': 'une limite de mot', '\\B': 'pas une limite de mot' };
  const VISIBLE = { ' ': 'espace', '\n': 'retour à la ligne', '\r': 'retour chariot', '\t': 'tabulation', '\u00a0': 'espace insécable', '\0': 'caractère nul', '\f': 'saut de page', '\v': 'tabulation verticale', '\b': 'retour arrière' };
  const visible = c => VISIBLE[c] || c;
  const RANGES = { 'a-z': 'minuscule de a à z', 'A-Z': 'majuscule de A à Z', '0-9': 'chiffre' };

  function times(n) {
    const { min, max } = n;
    return min === 0 && max === 1 ? 'facultatif' : min === 0 && max === Infinity ? '0 fois ou plus' : min === 1 && max === Infinity ? '1 fois ou plus' : max === Infinity ? min + ' fois ou plus' : min === max ? min + ' fois' : min + ' à ' + max + ' fois';
  }

  const setPart = n => n.t === 'range' ? RANGES[n.from + '-' + n.to] || 'de ' + visible(n.from) + ' à ' + visible(n.to) : n.t === 'char' ? visible(n.value) : n.t === 'class' ? SHORT[n.kind] : property(n);
  const property = n => (n.not ? 'pas ' : '') + ({ L: 'une lettre, accents compris', Letter: 'une lettre, accents compris', Lu: 'une majuscule, accents compris', Ll: 'une minuscule, accents compris', N: 'un chiffre de toute écriture', Nd: 'un chiffre de toute écriture', P: 'une ponctuation' }[n.name] || 'un caractère Unicode ' + n.name);
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ou ' + a[a.length - 1];

  /** Consecutive plain characters read better as one word. */
  function merged(n) {
    if (n.t !== 'seq') return [n];
    const out = [];
    for (const c of n.items) { const last = out[out.length - 1]; if (c.t === 'char' && last && last.t === 'char' && !VISIBLE[c.value] && !VISIBLE[last.value]) out[out.length - 1] = { t: 'char', value: last.value + c.value, start: last.start, end: c.end }; else out.push(c); }
    return out;
  }

  function label(n) {
    switch (n.t) {
      case 'char': return VISIBLE[n.value] ? 'un caractère : ' + VISIBLE[n.value] : (n.value.length > 1 ? 'le texte « ' : 'le caractère « ') + n.value + ' »';
      case 'any': return 'n’importe quel caractère, sauf un retour à la ligne';
      case 'class': return CLASS[n.kind];
      case 'prop': return property(n);
      case 'anchor': return ANCHOR[n.kind];
      case 'set': return !n.items.length ? (n.not ? 'n’importe quel caractère' : 'aucun caractère possible') : (n.not ? 'un caractère, sauf : ' : 'un caractère parmi : ') + list(n.items.map(setPart));
      case 'ref': return 'le même texte que le groupe ' + (n.name || n.index);
      case 'capture': return 'groupe ' + n.index + (n.name ? ' « ' + n.name + ' »' : '');
      case 'group': return 'ensemble (non capturé)';
      case 'look': return (n.ahead ? 'doit être ' + (n.not ? 'non suivi' : 'suivi') : 'doit être ' + (n.not ? 'non précédé' : 'précédé')) + ' de (sans le prendre)';
      case 'alt': return 'l’un de ces choix';
      case 'seq': return n.items.length ? 'dans cet ordre' : 'rien';
      default: return '';
    }
  }

  /** Tree of sentences: {text, code, start, end, children}. */
  function explain(source, tree = parse(source)) {
    const node = n => {
      if (n.t === 'rep') { const inner = node(n.item); return { ...inner, text: inner.text + ', ' + times(n) + (n.lazy ? ' (le moins possible)' : ''), code: source.slice(n.start, n.end), start: n.start, end: n.end }; }
      let children = [];
      if (n.t === 'alt') children = n.items.map(x => { const parts = merged(x); return parts.length === 1 ? node(parts[0]) : node(x); });
      else if (n.t === 'seq') children = merged(n).map(node);
      else if (n.item) children = merged(n.item).map(node);
      return { text: label(n), code: source.slice(n.start, n.end), start: n.start, end: n.end, children };
    };
    return merged(tree).map(node);
  }

  // ---- Warnings ------------------------------------------------------------------------------

  const walk = (n, f, parents = []) => { f(n, parents); const next = [...parents, n]; if (n.item) walk(n.item, f, next); if (n.items) n.items.forEach(c => walk(c, f, next)); };

  function warnings(source, tree = parse(source)) {
    const out = [], add = (n, text) => { if (!out.some(w => w.text === text)) out.push({ text, start: n.start, end: n.end }); };
    walk(tree, (n, parents) => {
      if (n.t === 'rep' && n.max > 10) {
        // (a+)+ : the only thing repeated is itself a repetition, so there are countless ways to split the text.
        let inner = n.item; while (inner.t === 'capture' || inner.t === 'group') inner = inner.item;
        const loops = x => x.t === 'rep' && x.max > 10;
        if (loops(inner) || inner.t === 'seq' && inner.items.some(loops) && inner.items.every(x => x.t === 'rep' && (x.min === 0 || loops(x)))) add(n, 'Répétition dans une répétition : sur certains textes, la recherche peut bloquer le programme.');
        else if (inner.t === 'alt' && new Set(inner.items.map(x => source.slice(x.start, x.start + 1))).size < inner.items.length) add(n, 'Des choix répétés commencent pareil : la recherche peut devenir très lente.');
      }
      if (n.t === 'range' && n.from === 'A' && n.to === 'z') add(n, '[A-z] accepte aussi [ \\ ] ^ _ et `. Écris plutôt [A-Za-z].');
      if (n.t === 'set' && n.items.some(x => x.t === 'char' && x.value === '|') && n.items.length > 2) add(n, 'Entre crochets, | est un caractère ordinaire, pas un « ou ».');
      if (n.t === 'alt' && n.items.some(x => x.t === 'seq' && !x.items.length)) add(n, 'Un des choix est vide : il accepte l’absence de texte.');
      if (n.t === 'alt' && !parents.length) { const a = n.items.map(x => x.t === 'seq' ? x.items : [x]); if (a[0][0] && a[0][0].kind === '^' && !a.some((x, k) => k && x[0] && x[0].kind === '^')) add(n, '^ ne porte que sur le premier choix. Mets les choix entre parenthèses : ^(?:a|b)$'); }
      if (n.t === 'seq') n.items.forEach((c, k) => { if (c.t === 'any' && /[a-z0-9]/i.test(n.items[k - 1]?.value || '') && /[a-z0-9]/i.test(n.items[k + 1]?.value || '')) add(c, 'Le point accepte n’importe quel caractère. Pour un vrai point, écris \\.'); });
    });
    return out;
  }

  // ---- Export --------------------------------------------------------------------------------

  const hex = (c, width) => c.codePointAt(0).toString(16).padStart(width, '0');

  /** Writes the same expression for another language; differences that cannot be translated go to notes. */
  function convert(tree, target, flags = '') {
    const notes = new Set(), multi = flags.includes('m'), order = [];
    walk(tree, n => { if (n.t === 'capture') order.push(n); });
    const char = (c, inSet) => {
      if (c === '\n') return '\\n'; if (c === '\r') return '\\r'; if (c === '\t') return '\\t'; if (c === '\f') return '\\f';
      if (c < ' ' || c === '\u007f' || c === '\u00a0') return (target === 'java' || target === 'js' || target === 'postgres' ? '\\u' : '\\x') + hex(c, target === 'python' ? 2 : 4);
      return (inSet ? /[\\\]\[^\-&~]/ : /[\\^$.*+?()[\]{}|]/).test(c) || target === 'js' && c === '/' ? '\\' + (target === 'js' && inSet && /[[&~]/.test(c) ? '' : '') + c : c;
    };
    const prop = n => {
      if (target === 'python') notes.add('Le module re de Python ne connaît pas \\p{…} : installe le module regex.');
      if (target === 'postgres') { if (/^(L|Letter)$/.test(n.name)) return n.not ? '[^[:alpha:]]' : '[[:alpha:]]'; notes.add('PostgreSQL ne connaît pas \\p{…} : remplace-le à la main.'); }
      return '\\' + (n.not ? 'P' : 'p') + '{' + (target === 'java' ? n.name.replace(/^Script=/, 'Is').replace(/^Letter$/, 'L') : n.name) + '}';
    };
    const w = n => {
      switch (n.t) {
        case 'char': return char(n.value, false);
        case 'any': if (target === 'postgres' && !flags.includes('s')) return '[^\\n]'; return '.';
        case 'class': if (target === 'python' && /[dw]/i.test(n.kind)) notes.add('En Python, \\d et \\w acceptent aussi les chiffres et lettres des autres écritures. re.ASCII l’évite.'); if (target === 'postgres' && /w/i.test(n.kind)) notes.add('Dans PostgreSQL, \\w accepte aussi les lettres accentuées, selon la langue de la base.'); return '\\' + n.kind;
        case 'prop': return prop(n);
        case 'anchor':
          if (n.kind === '$' && !multi) return target === 'java' ? '\\z' : target === 'python' ? '\\Z' : '$';
          if (target === 'postgres' && n.kind.startsWith('\\')) return n.kind === '\\b' ? '\\y' : '\\Y';
          return n.kind;
        case 'set':
          if (!n.items.length) return n.not ? (target === 'js' ? '[^]' : '[\\s\\S]') : '(?!)';
          return '[' + (n.not ? '^' : '') + n.items.map(x => x.t === 'range' ? char(x.from, true) + '-' + char(x.to, true) : x.t === 'char' ? char(x.value, true) : x.t === 'prop' && target === 'postgres' && /^(L|Letter)$/.test(x.name) && !x.not ? '[:alpha:]' : w(x)).join('') + ']';
        case 'ref': {
          const name = n.name || null;
          if (name && target === 'python') return '(?P=' + name + ')';
          if (name && target === 'postgres') return '\\' + order.find(g => g.name === name).index;
          return name ? '\\k<' + name + '>' : '(?:\\' + n.index + ')';
        }
        case 'capture':
          if (n.name && target === 'postgres') notes.add('PostgreSQL n’a pas de groupes nommés : utilise leur numéro.');
          if (n.name && target === 'java' && !/^[A-Za-z][A-Za-z0-9]*$/.test(n.name)) notes.add('En Java, un nom de groupe ne contient que des lettres et des chiffres : renomme ' + n.name + '.');
          return '(' + (n.name && target !== 'postgres' ? (target === 'python' ? '?P<' : '?<') + n.name + '>' : '') + w(n.item) + ')';
        case 'group': return '(?:' + w(n.item) + ')';
        case 'look':
          if (!n.ahead && target !== 'js') { let variable = false; walk(n.item, x => { if (x.t === 'rep' && x.min !== x.max) variable = true; }); if (variable && target === 'python') notes.add('Python refuse une condition « précédé de » dont la longueur varie.'); if (variable && target === 'java') notes.add('Java refuse parfois une condition « précédé de » sans longueur maximale.'); }
          return '(?' + (n.ahead ? '' : '<') + (n.not ? '!' : '=') + w(n.item) + ')';
        case 'rep': {
          if (n.lazy && target === 'postgres') notes.add('Dans PostgreSQL, une répétition courte (+?) rend souvent courte toute l’expression.');
          const { min, max } = n, q = min === 0 && max === Infinity ? '*' : min === 1 && max === Infinity ? '+' : min === 0 && max === 1 ? '?' : '{' + min + (max === min ? '' : ',' + (max === Infinity ? '' : max)) + '}';
          return w(n.item) + q + (n.lazy ? '?' : '');
        }
        case 'alt': return n.items.map(w).join('|');
        case 'seq': return n.items.map(w).join('');
        default: return '';
      }
    };
    return { source: w(tree), notes: [...notes] };
  }

  function snippets(source, flags = '', tree = parse(source)) {
    const has = f => flags.includes(f), out = {};
    const make = (id, name, code) => { const c = convert(tree, id, flags); out[id] = { name, code: code(c.source), source: c.source, notes: c.notes }; };
    make('js', 'JavaScript', () => {
      const body = source.replace(/\\[^]|\[(?:\\[^]|[^\]\\])*\]|\//g, m => m === '/' ? '\\/' : m).replace(/\n/g, '\\n') || '(?:)';
      return 'const regex = /' + body + '/' + flags + ';\n' + (has('g') ? 'const resultats = [...texte.matchAll(regex)];' : 'const resultat = texte.match(regex);');
    });
    make('java', 'Java', s => {
      const f = [has('i') && 'Pattern.CASE_INSENSITIVE', has('i') && has('u') && 'Pattern.UNICODE_CASE', has('m') && 'Pattern.MULTILINE', has('s') && 'Pattern.DOTALL'].filter(Boolean).join(' | ');
      return 'Pattern pattern = Pattern.compile("' + s.replace(/[\\"]/g, '\\$&') + '"' + (f && ', ' + f) + ');\nMatcher matcher = pattern.matcher(texte);\nwhile (matcher.find()) {\n    System.out.println(matcher.group());\n}';
    });
    make('python', 'Python', s => {
      const f = [has('i') && 're.IGNORECASE', has('m') && 're.MULTILINE', has('s') && 're.DOTALL'].filter(Boolean).join(' | ');
      const text = s.includes('"') ? s.includes("'") ? 'r"""' + s.replace(/"$/, '\\"').replace(/"""/g, '\\"\\"\\"') + '"""' : "r'" + s + "'" : 'r"' + s + '"';
      return 'import re\n\npattern = re.compile(' + text + (f && ', ' + f) + ')\nfor m in pattern.finditer(texte):\n    print(m.group())';
    });
    make('postgres', 'PostgreSQL', s => "select *\nfrom ma_table\nwhere colonne ~" + (has('i') ? '*' : '') + " '" + (has('m') ? '(?w)' : '') + s.replace(/'/g, "''") + "';");
    return out;
  }

  // ---- Generation ----------------------------------------------------------------------------

  const escapeText = s => s.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&');
  const escapeSet = s => [...s].map(c => /[\\\]^\-[]/.test(c) ? '\\' + c : c).join('');

  const BLOCKS = {
    text: { name: 'Texte exact', value: 'texte' }, words: { name: 'Un mot parmi', value: 'oui, non' },
    digit: { name: 'Chiffre', re: '\\d' }, letter: { name: 'Lettre', re: '[A-Za-z]' }, accent: { name: 'Lettre, accents compris', re: '[A-Za-zÀ-ÖØ-öø-ÿ]' }, upper: { name: 'Majuscule', re: '[A-Z]' }, lower: { name: 'Minuscule', re: '[a-z]' },
    alnum: { name: 'Lettre ou chiffre', re: '[A-Za-z0-9]' }, space: { name: 'Espace', re: '\\s' }, any: { name: 'N’importe quoi', re: '.' },
    oneOf: { name: 'Un caractère parmi', value: '-_.' }, noneOf: { name: 'Tout sauf', value: ';,' }, raw: { name: 'Expression libre', value: '(?:a|b)' },
  };

  /** @param blocks [{type, value, min, max, lazy, capture}], where max null means no limit and capture true means an unnamed group */
  function build(blocks, { start = false, end = false } = {}) {
    const body = blocks.map(b => {
      const d = BLOCKS[b.type], v = b.value || '';
      if (d.value && !v) return '';
      let re = d.re || (b.type === 'raw' ? v : b.type === 'text' ? escapeText(v) : b.type === 'words' ? '(?:' + v.split(',').map(x => escapeText(x.trim())).filter(Boolean).join('|') + ')' : '[' + (b.type === 'noneOf' ? '^' : '') + escapeSet(v) + ']');
      const min = b.min ?? 1, max = b.max === undefined ? 1 : b.max === null ? Infinity : Math.max(b.max, min);
      const q = min === 1 && max === 1 ? '' : min === 0 && max === 1 ? '?' : max === Infinity ? min === 0 ? '*' : min === 1 ? '+' : '{' + min + ',}' : min === max ? '{' + min + '}' : '{' + min + ',' + max + '}';
      if (q && b.type === 'text' && [...v].length > 1 || b.type === 'raw' && !single(v, q)) re = '(?:' + re + ')';
      if (b.type === 'words' && !q && b.capture) re = re.slice(3, -1);
      if (b.capture === true) return '(' + re + q + (q && b.lazy ? '?' : '') + ')';
      const name = (b.capture || '').trim(), all = re + q + (q && b.lazy ? '?' : '');
      return name ? '(?<' + name + '>' + all + ')' : all;
    }).join('');
    return (start ? '^' : '') + body + (end ? '$' : '');
  }

  /** False when a free expression must be grouped to keep its meaning next to other blocks or before a repetition. */
  function single(source, repeated) {
    let n;
    try { n = parse(source); } catch (e) { return !repeated; }
    return n.t !== 'alt' && !(repeated && (n.t === 'seq' || n.t === 'rep'));
  }

  /** The reverse of build(): what no block can express is kept as it is in a free block. */
  function toBlocks(source) {
    const tree = parse(source), items = merged(tree).slice();
    const anchor = (n, kind) => n && n.t === 'anchor' && n.kind === kind;
    const start = anchor(items[0], '^'); if (start) items.shift();
    const end = anchor(items[items.length - 1], '$'); if (end) items.pop();
    const cut = n => source.slice(n.start, n.end), plain = n => n.t === 'char' && ![...n.value].some(c => c < ' ' || c === '\x7f' || c === '\u2028' || c === '\u2029');
    const bySource = {}; for (const [type, d] of Object.entries(BLOCKS)) if (d.re) bySource[d.re] = type;
    bySource['[0-9]'] = 'digit'; bySource['[a-zA-Z]'] = 'letter';

    function simple(n) {
      if (bySource[cut(n)]) return { type: bySource[cut(n)] };
      if (plain(n)) return { type: 'text', value: n.value };
      if (n.t === 'set' && n.items.length && n.items.every(plain)) return { type: n.not ? 'noneOf' : 'oneOf', value: n.items.map(c => c.value).join('') };
      if (n.t === 'group') {
        if (n.item.t === 'alt') return words(n.item);
        const inner = merged(n.item);
        if (inner.length === 1 && plain(inner[0])) return { type: 'text', value: inner[0].value };
      }
      return null;
    }
    function words(alt) {
      const all = alt.items.map(o => { const m = merged(o); return m.length === 1 && plain(m[0]) ? m[0].value : null; });
      return all.every(w => w && w === w.trim() && !w.includes(',')) ? { type: 'words', value: all.join(', ') } : null;
    }
    function block(n) {
      if (n.t === 'capture') {
        const capture = n.name || true, inner = n.item.t === 'alt' ? words(n.item) : merged(n.item).length === 1 && merged(n.item)[0].t !== 'capture' ? block(merged(n.item)[0]) : null;
        if (inner && !inner.capture) return { min: 1, max: 1, ...inner, capture };
        return n.item.start === n.item.end ? { type: 'raw', value: cut(n), min: 1, max: 1 } : { type: 'raw', value: cut(n.item), min: 1, max: 1, capture };
      }
      if (n.t === 'rep') {
        const inner = simple(n.item) || { type: 'raw', value: cut(n.item) };
        return { ...inner, min: n.min, max: n.max === Infinity ? null : n.max, ...(n.lazy ? { lazy: true } : {}) };
      }
      return { ...(simple(n) || { type: 'raw', value: cut(n) }), min: 1, max: 1 };
    }
    // Neighbouring parts that no block can express read better as one.
    const blocks = [];
    for (const n of items) {
      const b = block(n), last = blocks[blocks.length - 1], joined = x => x && x.type === 'raw' && !x.capture && x.min === 1 && x.max === 1;
      if (joined(b) && joined(last)) last.value += b.value; else blocks.push(b);
    }
    return { blocks, start, end };
  }

  /** Finds an expression that accepts every example, from runs of digits, letters and fixed characters. */
  function fromExamples(examples) {
    const lines = [...new Set(examples.map(s => s.trim()).filter(Boolean))];
    if (!lines.length) return null;
    const kinds = [['d', /^\d+/, '\\d'], ['a', /^[\p{L}]+/u, null], ['s', /^\s+/, '\\s'], ['o', /^[^\d\p{L}\s]/u, null]];
    const cut = s => { const out = []; while (s) for (const [k, re] of kinds) { const m = re.exec(s); if (m) { out.push({ k, text: m[0] }); s = s.slice(m[0].length); break; } } return out; };
    const shapes = new Map();
    for (const l of lines) { const t = cut(l), key = t.map(x => x.k === 'o' ? x.text : x.k).join('\u0000'); if (!shapes.has(key)) shapes.set(key, []); shapes.get(key).push(t); }
    const letters = all => {
      const s = all.join('');
      if (/^[a-z]+$/.test(s)) return '[a-z]'; if (/^[A-Z]+$/.test(s)) return '[A-Z]'; if (/^[A-Za-z]+$/.test(s)) return '[A-Za-z]'; return '[A-Za-zÀ-ÖØ-öø-ÿ]' ;
    };
    const one = rows => rows[0].map((first, c) => {
      const all = rows.map(r => r[c].text);
      if (first.k === 'o' || first.k === 'a' && rows.length > 1 && new Set(all).size === 1) return escapeText(first.text);
      if (first.k === 'a' && /[^A-Za-zÀ-ÖØ-öø-ÿ]/.test(all.join(''))) return '\\p{L}+';
      const n = all.map(x => x.length), min = Math.min(...n), max = Math.max(...n);
      return (first.k === 'd' ? '\\d' : first.k === 's' ? '\\s' : letters(all)) + (max === 1 ? '' : min === max ? '{' + min + '}' : max - min > 3 ? '+' : '{' + min + ',' + max + '}');
    }).join('');
    const parts = [...shapes.values()].map(one);
    const source = '^' + (parts.length > 1 ? '(?:' + parts.join('|') + ')' : parts[0]) + '$';
    return { source, flags: source.includes('\\p{') ? 'u' : '', shapes: parts.length };
  }

  const LIBRARY = [
    { name: 'E-mail', source: '^[\\w.+\\-]+@[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*\\.[A-Za-z]{2,}$', yes: ['nadia.martin+test@exemple.fr'], no: ['nadia@', 'a b@c.fr'] },
    { name: 'URL', source: '^https?:\\/\\/[^\\s\\/?#]+(?:\\/[^\\s?#]*)?(?:\\?[^\\s#]*)?(?:#\\S*)?$', yes: ['https://exemple.fr/page?x=1#haut', 'http://localhost:8080'], no: ['ftp://exemple.fr', 'https://'] },
    { name: 'Téléphone français', source: '^(?:\\+33\\s?|0)[1-9](?:[\\s.\\-]?\\d{2}){4}$', yes: ['06 12 34 56 78', '+33 6 12 34 56 78', '0612345678'], no: ['06 12 34 56', '00 12 34 56 78'] },
    { name: 'Code postal français', source: '^(?:0[1-9]|[1-8]\\d|9[0-8])\\d{3}$', yes: ['75011', '97400'], no: ['00123', '7501'] },
    { name: 'Date AAAA-MM-JJ', source: '^(?<annee>\\d{4})-(?<mois>0[1-9]|1[0-2])-(?<jour>0[1-9]|[12]\\d|3[01])$', yes: ['2026-12-20'], no: ['2026-13-01', '20-12-2026'] },
    { name: 'Date JJ/MM/AAAA', source: '^(?<jour>0[1-9]|[12]\\d|3[01])\\/(?<mois>0[1-9]|1[0-2])\\/(?<annee>\\d{4})$', yes: ['20/12/2026'], no: ['32/12/2026', '20/13/2026'] },
    { name: 'Heure', source: '^(?<heure>[01]\\d|2[0-3]):(?<minute>[0-5]\\d)(?::(?<seconde>[0-5]\\d))?$', yes: ['08:30', '23:59:59'], no: ['24:00', '8:30'] },
    { name: 'Montant', source: '^\\d{1,3}(?:[ \\u00a0]?\\d{3})*(?:[.,]\\d{1,2})?\\s?€?$', yes: ['1 299,90 €', '1299.9', '15'], no: ['12,345', 'abc'] },
    { name: 'UUID', source: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$', yes: ['3f2504e0-4f89-41d3-9a0c-0305e82c3301'], no: ['3f2504e0-4f89-41d3-9a0c'] },
    { name: 'Adresse IPv4', source: '^(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?:\\.(?!$)|$)){4}$', yes: ['192.168.1.10', '8.8.8.8'], no: ['256.1.1.1', '1.2.3'] },
    { name: 'Couleur hexadécimale', source: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$', yes: ['#fca311', '#FFF'], no: ['#ab', 'fca311'] },
    { name: 'Version (semver)', source: '^(?<majeure>0|[1-9]\\d*)\\.(?<mineure>0|[1-9]\\d*)\\.(?<correctif>0|[1-9]\\d*)(?:-[0-9A-Za-z.\\-]+)?$', yes: ['1.12.0', '2.0.0-beta.1'], no: ['1.2', '01.0.0'] },
    { name: 'Slug d’URL', source: '^[a-z0-9]+(?:-[a-z0-9]+)*$', yes: ['mon-article-2'], no: ['Mon Article', '-a'] },
  ];

  // ---- Railroad diagram ----------------------------------------------------------------------

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const H = 34, GAP = 22, ROW = 14;

  /** Each part gives its width, its height above and below the line, and how to draw itself at (x, y). */
  function diagram(tree, measure = s => [...s].length * 7.9) {
    const line = (x1, y1, x2) => '<path d="M' + x1 + ' ' + y1 + 'H' + x2 + '"/>';
    const box = (text, cls, n) => {
      const shown = [...text].length > 44 ? [...text].slice(0, 43).join('') + '…' : text, w = Math.max(34, measure(shown) + 24);
      return { w, up: H / 2, down: H / 2, draw: (x, y) => '<g class="' + cls + '" data-start="' + n.start + '" data-end="' + n.end + '"><title>' + esc(text) + '</title><rect x="' + x + '" y="' + (y - H / 2) + '" width="' + w + '" height="' + H + '" rx="' + (cls === 'anchor' ? 17 : 9) + '"/><text x="' + (x + w / 2) + '" y="' + (y + 5) + '">' + esc(shown) + '</text></g>' };
    };
    const row = parts => {
      if (!parts.length) return { w: 30, up: 10, down: 10, draw: (x, y) => line(x, y, x + 30) };
      const w = parts.reduce((s, p) => s + p.w, 0) + GAP * (parts.length - 1);
      return { w, up: Math.max(...parts.map(p => p.up)), down: Math.max(...parts.map(p => p.down)), draw: (x, y) => parts.map((p, k) => { const s = (k ? line(x - GAP, y, x) : '') + p.draw(x, y); x += p.w + GAP; return s; }).join('') };
    };
    const stack = parts => {
      const inner = Math.max(...parts.map(p => p.w)), w = inner + 56, ys = [0];
      for (let k = 1; k < parts.length; k++) ys[k] = ys[k - 1] + parts[k - 1].down + ROW + parts[k].up;
      return { w, up: parts[0].up, down: ys[ys.length - 1] + parts[parts.length - 1].down, draw: (x, y) => parts.map((p, k) => {
        const d = ys[k], px = x + 28 + (inner - p.w) / 2, r = 10;
        return (d ? '<path d="M' + x + ' ' + y + 'h4q' + r + ' 0 ' + r + ' ' + r + 'V' + (y + d - r) + 'q0 ' + r + ' ' + r + ' ' + r + 'H' + px + '"/><path d="M' + (px + p.w) + ' ' + (y + d) + 'H' + (x + w - 24) + 'q' + r + ' 0 ' + r + ' -' + r + 'V' + (y + r) + 'q0 -' + r + ' ' + r + ' -' + r + 'H' + (x + w) + '"/>' : line(x, y, px) + line(px + p.w, y, x + w)) + p.draw(px, y + d);
      }).join('') };
    };
    const frame = (p, title, cls) => {
      const w = Math.max(p.w + 32, measure(title) * .9 + 28), up = p.up + 30, down = p.down + 12;
      return { w, up, down, draw: (x, y) => '<g class="' + cls + '"><rect x="' + x + '" y="' + (y - up) + '" width="' + w + '" height="' + (up + down) + '" rx="12"/><text x="' + (x + 12) + '" y="' + (y - up + 18) + '">' + esc(title) + '</text></g>' + line(x, y, x + (w - p.w) / 2) + p.draw(x + (w - p.w) / 2, y) + line(x + (w + p.w) / 2, y, x + w) };
    };
    const repeat = (p, n) => {
      const skip = n.min === 0, loop = n.max > 1, text = skip && !loop ? '' : skip ? (n.max === Infinity ? 'en boucle' : 'jusqu’à ' + n.max + ' fois') : times(n), w = Math.max(p.w + 48, measure(text) * .9 + 40), up = p.up + (skip ? 20 : 0), down = p.down + (loop ? 36 : 0);
      return { w, up, down, draw: (x, y) => {
        const a = x + (w - p.w) / 2, b = a + p.w, r = 10, top = y - p.up - 12, low = y + p.down + 14;
        return line(x, y, a) + p.draw(a, y) + line(b, y, x + w)
          + (skip ? '<path d="M' + x + ' ' + y + 'q' + r + ' 0 ' + r + ' -' + r + 'V' + (top + r) + 'q0 -' + r + ' ' + r + ' -' + r + 'H' + (x + w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + (y - r) + 'q0 ' + r + ' ' + r + ' ' + r + '"/>' : '')
          + (loop ? '<path class="loop" d="M' + b + ' ' + y + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + (low - r) + 'q0 ' + r + ' -' + r + ' ' + r + 'H' + a + 'q-' + r + ' 0 -' + r + ' -' + r + 'V' + (y + r) + 'q0 -' + r + ' ' + r + ' -' + r + '"/><path class="tip" d="M' + (x + w / 2 + 4) + ' ' + (low - 5) + 'l-8 5 8 5z"/><text class="times" x="' + (x + w / 2) + '" y="' + (low + 19) + '">' + esc(text + (n.lazy ? ' (le moins possible)' : '')) + '</text>' : '');
      } };
    };
    const part = n => {
      switch (n.t) {
        case 'char': return box(visible(n.value), VISIBLE[n.value] ? 'class' : 'char', n);
        case 'any': return box('n’importe quoi', 'class', n);
        case 'class': return box(SHORT[n.kind], 'class', n);
        case 'prop': return box(property(n), 'class', n);
        case 'anchor': return box(ANCHOR[n.kind].replace(/^(le|la|une) /, ''), 'anchor', n);
        case 'set': return box((n.not ? 'tout sauf ' : '') + (n.items.length ? n.items.map(setPart).join('  ') : n.not ? 'rien' : 'impossible'), 'class', n);
        case 'ref': return box('même texte que ' + (n.name || 'groupe ' + n.index), 'class', n);
        case 'capture': return frame(part(n.item), n.name || 'groupe ' + n.index, 'capture');
        case 'look': return frame(part(n.item), (n.not ? 'non ' : '') + (n.ahead ? 'suivi de' : 'précédé de'), 'look');
        case 'group': return part(n.item);
        case 'rep': return n.max === 0 ? row([]) : n.min === 1 && n.max === 1 ? part(n.item) : repeat(part(n.item), n);
        case 'alt': return stack(n.items.map(part));
        default: return row(merged(n).map(part));
      }
    };
    const p = part(tree), w = p.w + 88, h = p.up + p.down + 32, y = p.up + 16;
    return { width: Math.ceil(w), height: Math.ceil(h), svg: '<svg xmlns="http://www.w3.org/2000/svg" class="rail" width="' + Math.ceil(w) + '" height="' + Math.ceil(h) + '" viewBox="0 0 ' + Math.ceil(w) + ' ' + Math.ceil(h) + '" role="img" aria-label="Schéma de l’expression"><circle class="end" cx="16" cy="' + y + '" r="6"/>' + line(22, y, 44) + p.draw(44, y) + line(44 + p.w, y, 44 + p.w + 22) + '<circle class="end" cx="' + (p.w + 72) + '" cy="' + y + '" r="6"/></svg>' };
  }

  /** Every match with its groups. Runs in a worker, so that a slow expression can be stopped. */
  function matches(source, flags, text, limit = 1000) {
    const re = new RegExp(source, flags.replace(/[gy]/g, '') + 'g'), out = [];
    for (const m of text.matchAll(re)) { out.push({ index: m.index, text: m[0], groups: m.slice(1).map(g => g === undefined ? null : g), names: m.groups ? Object.keys(m.groups) : [] }); if (out.length >= limit || !flags.includes('g')) break; }
    return out;
  }

  const api = { RegexError, parse, explain, warnings, convert, snippets, build, toBlocks, fromExamples, escapeText, diagram, matches, walk, BLOCKS, LIBRARY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Regex = api;
})(typeof self !== 'undefined' ? self : this);
