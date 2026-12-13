const { chromium } = require('playwright');
// Code-/Logik-Erklärmodus gegen die Syntax des Parsers (Christoph 13.12.2026:
// „Der Erklärmodus scheint viel neue Syntax nicht zu verstehen“).
//
// Die Prüfung liest die Sprachmittel aus dem Parser selbst (index.html):
// Bausteine (Hervorhebung, „; NAME“-Bausteine, reservierte Wörter),
// Zuweisungs- und Verknüpfungszeichen, Zeitformate, Aktions-Qualifier und
// CONTROL-Schlüssel der Schrittkette. Kommt dort etwas Neues dazu, schlägt
// sie fehl, bis der Erklärmodus (index.html: _renderFunc, _explainLine,
// _CODE_GLOSSARY) und die englischen Regeln (sprache/erklaer-en.js) es kennen.
// Dazu: jede Code-Zeile aus Beispielen, Lektionen, Aufgaben und Übungsanlagen
// bekommt einen Satz ohne Lücken („?“, „(…)“, Schlüsselwort als Variable).
//
//   node pruefungen/erklaermodus-pruefung.js
const http = require('http'), fs = require('fs'), path = require('path');
const WURZEL = path.join(__dirname, '..');
const QUELLE = fs.readFileSync(path.join(WURZEL, 'index.html'), 'utf8');
function server() {
  const typen = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(WURZEL, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(WURZEL) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': typen[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(rsp);
    }).listen(0, () => res(srv));
  });
}
let gut = 0, schlecht = 0;
const ok = (n, g, d) => { console.log(`  ${g ? '✓' : '✗'} ${n}${d !== undefined && d !== '' && !g ? '  (' + d + ')' : ''}`); g ? gut++ : schlecht++; };

// ── Sprachmittel aus dem Parser lesen ──
const liste = (re, name) => { const m = QUELLE.match(re); if (!m) throw new Error('Parser-Stelle nicht gefunden: ' + name); return m[1].split('|'); };
// Bausteine mit „; NAME“ (Benannter Merker, _BM_RE)
const MIT_MERKER = liste(/const _BM_RE = new RegExp\([^\n]*?\\\\s\*:=\\\\s\*\(([A-Z_|]+)\)/, '_BM_RE');
// Hervorgehobene Bausteine im Editor
const HERVOR = liste(/t = t\.replace\(\/\\b\(([A-Z_|]+)\)\\b\/gi, '<span class="token func">\$1<\/span>'\)/, 'Hervorhebung');
// Reservierte Wörter der Fehlerprüfung
const RESERVIERT = liste(/const reservedRe = \/\^\(([A-Z_|]+)\)\$\/i;/, 'reservedRe');
const KEINE_BAUSTEINE = new Set(['INPUT', 'SCHRITTKETTE', 'STEP', 'TRANS', 'END', 'HEIZEN', 'KUEHLEN', 'TRUE', 'FALSE', 'AND', 'OR', 'UND', 'ODER', 'NOT', 'NICHT', 'IST', 'IS', 'GLEICH']);
const BAUSTEINE = [...new Set([...MIT_MERKER, ...HERVOR, ...RESERVIERT, 'SR', 'RS'])].filter(b => !KEINE_BAUSTEINE.has(b));
// Zuweisungszeichen in parseToGraph
const ZUWEISUNG = liste(/cleanLine = cleanLine\.replace\(\/\(([^/]+)\)\/i, ':='\);/, 'Zuweisung').map(z => z.replace(/\\b/g, '').replace('(?!=)', ''));
// Verknüpfungen in parseToGraph (Wörter und Zeichen, die zu ¬ / && / || werden)
const VERKN = { '¬': [], '&&': [], '||': [] };
{
  const block = (QUELLE.match(/expressionStr = expressionStr\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n([\s\S]*?);\n/) || [])[1] || '';
  for (const m of block.matchAll(/\.replace\(\/([^/]+)\/g?i?, '(¬|&&|\|\|)'\)/g)) VERKN[m[2]].push(m[1].replace(/\\b/g, '').replace(/\\/g, '').replace('(?!=)', ''));
}
// Aktions-Qualifier und CONTROL-Schlüssel der Schrittkette
const QUAL = (() => { const m = QUELLE.match(/const RE_ASSIGN_Q\s*=\s*\/\^\(\?:\(\[([A-Z]+)\]\)[^\n]*?\(\[([A-Z]+)\]\)/); if (!m) throw new Error('RE_ASSIGN_Q nicht gefunden'); return { ohneZeit: m[1].split(''), mitZeit: m[2].split('') }; })();
const CTRL = (() => {
  const m = QUELLE.match(/const isKnown =([\s\S]*?);\n/); if (!m) throw new Error('CONTROL-Whitelist nicht gefunden');
  const out = new Set();
  for (const g of m[1].matchAll(/\/\^\(?([A-Z_|\[\]\-0-9*]+?)\)?\$\//g)) g[1].split('|').forEach(k => out.add(k.replace(/\[A-Z\]\[A-Z0-9_\]\*$/, 'S2')));
  return [...out];
})();

function korpusAusIndex() {
  const re = /\b(code|refCode|loesung|solution|startCode|musterCode|solutionCode)\s*:\s*(`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g;
  const out = new Set(); let m;
  while ((m = re.exec(QUELLE))) {
    if (/\$\{/.test(m[2])) continue;
    let v; try { v = eval(m[2]); } catch (e) { continue; }
    if (typeof v === 'string' && /:=/.test(v)) out.add(v);
  }
  return [...out];
}

(async () => {
  console.log('Sprachmittel aus dem Parser');
  ok('Bausteine gelesen: ' + BAUSTEINE.join(', '), BAUSTEINE.length >= 15 && BAUSTEINE.includes('TAKTGEBER') && BAUSTEINE.includes('CTUD'));
  ok('Zuweisungszeichen gelesen: ' + ZUWEISUNG.join(' '), ZUWEISUNG.includes(':=') && ZUWEISUNG.includes('IS'));
  ok('Verknüpfungen gelesen: ' + JSON.stringify(VERKN), VERKN['&&'].includes('^') && VERKN['||'].includes('v') && VERKN['¬'].length >= 2);
  ok('Qualifier gelesen: ' + QUAL.ohneZeit.join('') + ' / ' + QUAL.mitZeit.join(''), QUAL.ohneZeit.length >= 5 && QUAL.mitZeit.length >= 2);
  ok('CONTROL-Schlüssel gelesen: ' + CTRL.length, CTRL.includes('INIT_SQ') && CTRL.includes('S_SEL_S2') && CTRL.includes('OUT_S_NO_S2'));

  const srv = await server();
  const browser = await chromium.launch();
  const url = 'http://localhost:' + srv.address().port + '/index.html';
  const fehler = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', e => fehler.push(String(e).slice(0, 300)));
  page.on('dialog', d => d.accept());
  // Englisch geladen, damit auch die Übersetzung (VALIS_EN.satz) geprüft wird;
  // _explainLine selbst liefert immer den deutschen Satz.
  await page.addInitScript(() => { try { localStorage.setItem('valisTourSeen', '1'); localStorage.setItem('valisLang', 'en'); } catch (e) {} });
  await page.goto(url); await page.waitForTimeout(4000);
  await page.evaluate(() => { try { closeHub(); } catch (e) {} });

  // Erklärt ein ganzes Programm Zeile für Zeile (mit Zusammenhang) und liefert
  // je Zeile [Zeile, Satz, englischer Satz, Lücke oder null].
  await page.evaluate(({ BAUSTEINE }) => {
    const WORT = new RegExp('\\b(' + BAUSTEINE.concat(['INPUT', 'END', 'STEP', 'TRANS', 'AFTER', 'SCHRITTKETTE', 'CONTROL', 'INTERLOCK', 'SUPERVISION', 'IS', 'IST', 'GLEICH']).join('|') + ') (nicht )?aktiv ist');
    const DEUTSCH = /[äöüÄÖÜß]|\b(der|die|das|und|oder|nicht|ist|sind|wird|wenn|sonst|bekommt|aktiv|beim|nach|mit|von|des|eines|seit|mindestens|gerade|Merker|Speicher|Zähler|Baustein)\b/;
    window.__luecke = (satz) => {
      if (satz == null) return 'kein Satz';
      const s = String(satz).split('💬')[0];
      if (/Keine Zuweisung erkannt/.test(s)) return 'keine Zuweisung erkannt';
      if (/\(\.\.\.\)|\(…\)/.test(s)) return 'Baustein nicht erklärt';
      if (/(^|[\s(])\?(?=[\s,.);]|$)|\?[A-Za-z]/.test(s)) return '„?“ im Satz';
      const w = s.match(WORT); if (w) return 'Schlüsselwort als Variable: ' + w[1];
      return null;
    };
    window.__rest = (en) => { const s = String(en || '').split('💬')[0].replace(/„[^“]*“/g, ''); const m = s.match(DEUTSCH); return m ? m[0] : null; };
    window.__erkl = (text) => {
      const z = String(text).split('\n');
      return z.map((l, i) => {
        if (!l.replace(/\/\/.*$/, '').trim()) return null;
        const s = window._explainLine(l, { text, lineIdx: i });
        const en = s && window.VALIS_EN && window.VALIS_EN.satz ? window.VALIS_EN.satz(s) : s;
        return [l.trim(), s, en, window.__luecke(s)];
      }).filter(Boolean);
    };
  }, { BAUSTEINE });
  const erkl = (text) => page.evaluate(t => window.__erkl(t), text);
  const eins = async (text, zeile) => { const r = await erkl(text); return zeile == null ? r[r.length - 1] : r.find(x => x[0] === zeile); };
  const enRest = (en) => page.evaluate(e => window.__rest(e), en);

  console.log('Jeder Baustein: Glossar, Beispiel, Satz, Englisch, Konstrukt-Chip');
  const G = await page.evaluate(() => { const g = window._CODE_GLOSSARY; const o = {}; Object.keys(g).forEach(k => { o[k] = { example: g[k].example, syntax: g[k].syntax, title: g[k].title }; }); return o; });
  for (const b of BAUSTEINE) {
    const e = G[b];
    if (!e || !e.example || !e.syntax) { ok(b + ': Glossar-Eintrag mit Syntax und Beispiel', false, 'fehlt in _CODE_GLOSSARY'); continue; }
    const r = await erkl(e.example);
    const zeile = r.find(x => new RegExp('\\b' + b + '\\s*\\(', 'i').test(x[0])) || r[r.length - 1];
    ok(b + ': Beispiel erklärt  „' + zeile[0] + '“', !zeile[3], zeile[3] + ' → ' + zeile[1]);
    const rest = await enRest(zeile[2]);
    ok(b + ': englischer Satz ohne deutsche Reste', !rest, rest + ' → ' + zeile[2]);
    const chips = await page.evaluate(c => window._explainChips(c), zeile[0]);
    ok(b + ': Konstrukt-Chip im Erklärpanel', chips.includes(b), JSON.stringify(chips));
  }

  console.log('Benannter Merker „; NAME“ an jedem Baustein, der ihn kann');
  for (const b of MIT_MERKER) {
    const bsp = (G[b] && G[b].example || '').split('\n').find(z => new RegExp(':=\\s*' + b + '\\s*\\(', 'i').test(z));
    if (!bsp) { ok(b + ' mit „; NAME“', false, 'kein Beispiel im Glossar'); continue; }
    const zeile = bsp.replace(/\/\/.*$/, '').trim().replace(/\)\s*$/, '; HILF)');
    const r = await eins(zeile);
    const erwartet = /TRIG$/.test(b) ? /HILF ist der Flankenmerker/ : /im Merker HILF/;
    ok(b + ' mit „; NAME“: ' + zeile, !r[3] && erwartet.test(r[1]), (r[3] || '') + ' → ' + r[1]);
    ok(b + ' mit „; NAME“ englisch', !(await enRest(r[2])), r[2]);
  }
  for (const [zeile, re] of [
    ['G := SR(A, B)', /G ist ein Speicher \(SR-Glied, rücksetzdominant\): G wird eingeschaltet, wenn A aktiv ist, und ausgeschaltet, wenn B aktiv ist\..*kein eigener Merker/],
    ['G := RS(A, B && ¬C)', /RS-Glied, setzdominant.*ausgeschaltet, wenn B aktiv ist und C nicht aktiv ist.*gewinnt das Einschalten/],
    ['G := SR(START, STOP; ANLAGE_EIN)', /Gespeichert wird im Merker ANLAGE_EIN, G folgt ihm/],
    ['S1 := (A; SPEICHER)', /SET-Eingang S des SR-Gliedes Nr\. 1.*wenn A aktiv ist\. Der Speicher dieses Glieds heißt SPEICHER \(statt Q1\)/],
    ['R2_RS := B (; SPEICHER)', /RESET-Eingang R des RS-Gliedes Nr\. 2.*heißt SPEICHER \(statt Q2_RS\)/],
    ['Z := (Q1; SPEICHER)', /Q des SR-Gliedes Nr\. 1 aktiv ist\. Der Speicher Q1 heißt ab hier SPEICHER/]
  ]) {
    const r = await eins(zeile);
    ok('Speicher: ' + zeile, !r[3] && re.test(r[1]), r[1]);
    ok('Speicher englisch: ' + zeile, !(await enRest(r[2])), r[2]);
  }

  console.log('Zuweisung und Verknüpfung wie im Parser');
  for (const z of ZUWEISUNG) {
    const r = await eins('LAMPE ' + z + ' A && B');
    ok('Zuweisung „' + z + '“', !r[3] && /^Der Ausgang LAMPE ist aktiv, wenn A aktiv ist und B aktiv ist\.$/.test(r[1]), r[1]);
  }
  for (const [op, woerter] of Object.entries(VERKN)) for (const w of woerter) {
    const code = op === '¬' ? 'L := A && ' + w + (/^[A-Za-z]/.test(w) ? ' ' : '') + 'B' : 'L := A ' + w + ' B';
    const r = await eins(code);
    const erwartet = op === '¬' ? 'B nicht aktiv ist' : op === '&&' ? 'A aktiv ist und B aktiv ist' : 'A aktiv ist oder B aktiv ist';
    ok('„' + w + '“ wird ' + op + ': ' + code, !r[3] && r[1].includes(erwartet), r[1]);
  }

  console.log('Zeitangaben wie parseTimerSeconds');
  for (const [t, sek] of [['2', '2'], ['2.5', '2.5'], ['2s', '2'], ['500ms', '0.5'], ['T#2s', '2'], ['T#500ms', '0.5'], ['T#1.5s', '1.5']]) {
    const r = await eins('L := TON(A, ' + t + ')');
    ok('TON(A, ' + t + ') = ' + sek + ' s', !r[3] && r[1].includes('mindestens ' + sek + 's '), r[1]);
  }
  {
    const r = await eins('L := TONOF(A, 500ms, T#2s)');
    ok('TONOF mit ms und T#', r[1].includes('mindestens 0.5s') && r[1].includes('länger als 2s'), r[1]);
  }

  console.log('GRAFCET * und +');
  for (const [code, zeile, re] of [
    ['L := A * B && ¬C', null, /wenn A aktiv ist und B aktiv ist und C nicht aktiv ist\. \(\* heißt hier UND/],
    ['L := (A + B) && C', null, /A aktiv ist oder B aktiv ist.*GRAFCET/],
    ['L := A * B + C', null, /^L bekommt in jedem Zyklus den Wert: \(A mal B\) plus C\.$/],
    ['SCHRITTKETTE K:\n  STEP S1:\n  TRANS:\n    START * REED -> S2\n  STEP S2:\n    INTERLOCK: A + B\n    SUPERVISION: X * Y\n  TRANS:\n    UNTEN -> S1\nEND', 'START * REED -> S2', /START aktiv ist und REED aktiv ist, wechselt die Kette von S1 nach S2\. \(\* heißt hier UND/],
    ['SCHRITTKETTE K:\n  STEP S1:\n  TRANS:\n    START -> S2\n  STEP S2:\n    INTERLOCK: A + B\n  TRANS:\n    UNTEN -> S1\nEND', 'INTERLOCK: A + B', /solange A aktiv ist oder B aktiv ist\..*GRAFCET/],
    ['SCHRITTKETTE K:\n  STEP S1:\n  TRANS:\n    START -> S2\n  STEP S2:\n    SUPERVISION: X * Y\n  TRANS:\n    UNTEN -> S1\nEND', 'SUPERVISION: X * Y', /Wenn X aktiv ist und Y aktiv ist, gilt das als Fehler.*GRAFCET/]
  ]) {
    const r = await eins(code, zeile);
    ok('GRAFCET: ' + (zeile || code), r && !r[3] && re.test(r[1]), r && r[1]);
    if (r && /GRAFCET/.test(r[1])) {
      ok('GRAFCET englisch: ' + (zeile || code), !(await enRest(r[2])), r[2]);
      const chips = await page.evaluate(c => window._explainChips(c), r[0]);
      ok('GRAFCET-Chip statt „Rechnen“: ' + r[0], chips.includes('GRAFCET') && !chips.includes('Rechnen'), JSON.stringify(chips));
    }
  }

  console.log('Schrittkette: Verzweigung, END NAME, Qualifier, CONTROL');
  {
    const k = 'SCHRITTKETTE P:\n  STEP S1 (BEREIT):\n  TRANS:\n    START -> [S2, S3]\n  STEP S2:\n  TRANS:\n    A -> S1\n  STEP S3:\n  TRANS:\n    B -> S1\nEND P\nL := Q1';
    const r = await erkl(k);
    const par = r.find(x => x[0].startsWith('START'));
    ok('-> [S2, S3]: parallele Verzweigung', !par[3] && /verzweigt die Kette von S1 gleichzeitig nach S2 und S3 \(parallele Verzweigung/.test(par[1]), par[1]);
    ok('-> [S2, S3] englisch', !(await enRest(par[2])), par[2]);
    const end = r.find(x => x[0] === 'END P');
    ok('END P beendet die Kette', !end[3] && /^Ende der Schrittkette P\.$/.test(end[1]), end[1]);
    const nach = r.find(x => x[0] === 'L := Q1');
    ok('Zeile nach END P gehört nicht mehr zur Kette', /^Der Ausgang L ist aktiv, wenn/.test(nach[1]), nach[1]);
  }
  const STEP = (aktion) => 'SCHRITTKETTE K:\n  STEP S1:\n    ' + aktion + '\n    INTERLOCK: T\n  TRANS:\n    A -> S1\nEND';
  for (const q of QUAL.ohneZeit.concat(QUAL.mitZeit)) {
    const aktion = (QUAL.mitZeit.includes(q) ? q + ' 2' : q) + ': ZYL := TRUE';
    const r = await eins(STEP(aktion), aktion);
    ok('Qualifier ' + q + ': ' + aktion, !r[3] && new RegExp('\\(' + q + ' = ').test(r[1]), r[1]);
    ok('Qualifier ' + q + ' englisch', !(await enRest(r[2])), r[2]);
  }
  for (const key of CTRL) {
    const zeile = key + ': VAR_X';
    const r = await eins('SCHRITTKETTE K:\n  CONTROL:\n    ' + zeile + '\n  STEP S1:\n  TRANS:\n    A -> S1\n  STEP S2:\n  TRANS:\n    A -> S1\nEND', zeile);
    const eigen = /^S_SEL_S2$/.test(key) ? /Handanwahl von Schritt S2/ : /^OUT_S_NO_S2$/.test(key) ? /Schritt S2 ist aktiv/ : /: .+\.$/;
    ok('CONTROL ' + key, r && !r[3] && eigen.test(r[1]) && !/^\S+ ← VAR_X\.$/.test(r[1]), r && r[1]);
    ok('CONTROL ' + key + ' englisch', r && !(await enRest(r[2])), r && r[2]);
  }

  console.log('INPUT, CTUD-Ausgänge, .q');
  for (const [code, zeile, re] of [
    ['INPUT NOTAUS', null, /^NOTAUS wird als Eingang angelegt \(INPUT\)/],
    ['Z := CTUD(EIN, AUS, RESET, LADEN, 20)\nLEER := Z_QD', 'LEER := Z_QD', /der Zähler Z auf 0 oder darunter steht/],
    ['Z := CTUD(EIN, AUS, RESET, LADEN, 20)\nANZEIGE := Z_CV * 2', 'ANZEIGE := Z_CV * 2', /der Zählerstand von Z mal 2/],
    ['Z := CTUD(EIN, AUS, RESET, LADEN, 20)', null, /RESET setzt auf 0, LADEN lädt 20/],
    ['Z := CTUD(EIN, AUS, RESET, LADEN, 20; ZM)\nLEER := ZM_QD', 'LEER := ZM_QD', /der Zähler ZM auf 0 oder darunter steht/],
    ['T := TON(A, 2)\nX := T.q && B', 'X := T.q && B', /der Ausgang Q des Bausteins T 1 liefert und B aktiv ist/]
  ]) {
    const r = await eins(code, zeile);
    ok((zeile || code).replace(/\n/g, ' / '), r && !r[3] && re.test(r[1]), r && r[1]);
    ok((zeile || code).replace(/\n/g, ' / ') + ' englisch', r && !(await enRest(r[2])), r && r[2]);
  }

  console.log('Alle Code-Zeilen aus Beispielen, Lektionen, Aufgaben und Übungsanlagen');
  const korpus = korpusAusIndex();
  const anlagen = await page.evaluate(() => {
    const out = [];
    try { (Uebungsanlagen.liste() || []).forEach((a, i) => { for (let s = 0; s < 3; s++) { try { const t = Uebungsanlagen.aufgabe(a.id || i, s); if (t && t.solution && t.solution.code) out.push(t.solution.code); } catch (e) {} } }); } catch (e) {}
    return out;
  });
  // Glossar-Beispiele nur ganz (keine Schrittketten-Bruchstücke ohne SCHRITTKETTE … END)
  const glossar = Object.values(G).map(e => e.example).filter(e => e && (/^\s*SCHRITTKETTE\b/m.test(e) || !/->|^\s*(STEP|TRANS)\b/m.test(e)));
  const alle = [...new Set(korpus.concat(anlagen).concat(glossar))];
  // Nur Programme, die der Parser ohne Fehler annimmt (Lektionen zeigen auch absichtlich falschen Code)
  const r = await page.evaluate((alle) => {
    const fehlerfrei = (code) => { try { const p = parseToGraph(code); return !(p.errorLines && p.errorLines.size); } catch (e) { return false; } };
    let zeilen = 0, progs = 0; const luecken = [];
    alle.forEach(code => {
      if (!fehlerfrei(code)) return;
      progs++;
      window.__erkl(code).forEach(([l, s, en, lk]) => { zeilen++; if (lk) luecken.push(lk + ': ' + l + ' → ' + s); });
    });
    return { zeilen, progs, luecken };
  }, alle);
  console.log(`  ${alle.length} Programme gefunden, ${r.progs} fehlerfrei, ${r.zeilen} Zeilen erklärt`);
  ok('mindestens 80 Programme geprüft', r.progs >= 80, r.progs);
  ok('jede Zeile hat einen Satz ohne Lücke', r.luecken.length === 0, r.luecken.length + ': ' + r.luecken.slice(0, 15).join(' | '));

  console.log('Erklärpanel im Editor');
  const panel = await page.evaluate(async () => {
    const warte = ms => new Promise(r => setTimeout(r, ms));
    if (!window._explainMode) window.toggleExplainMode();
    const ta = document.getElementById('code');
    ta.value = 'MERKER := SR(START, STOP; ANLAGE)\nBLINK := TAKTGEBER(MERKER, 0.5)';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus(); ta.selectionStart = ta.selectionEnd = 5;
    window._updateCodeInspector(); await warte(100);
    const ci = document.getElementById('code-inspector');
    const satz = (ci.querySelector('.ci-sentence') || {}).textContent || '';
    const chips = [...ci.querySelectorAll('.ci-token')].map(t => t.getAttribute('data-glossary'));
    window.toggleExplainMode();
    return { satz, chips };
  });
  ok('Panel zeigt den Satz zur Speicher-Kurzform (englisch)', /MERKER is a memory \(SR element, reset-dominant\)/.test(panel.satz), panel.satz);
  ok('Panel zeigt die Chips SR und Merker', panel.chips.includes('SR') && panel.chips.includes('Merker'), JSON.stringify(panel.chips));

  ok('keine Skriptfehler', fehler.length === 0, fehler.join(' | '));
  await browser.close(); srv.close();
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  process.exit(schlecht ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
