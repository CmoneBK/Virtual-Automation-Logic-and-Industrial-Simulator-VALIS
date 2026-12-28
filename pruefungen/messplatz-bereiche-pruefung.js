const { chromium } = require('playwright');
// Prüfung der weiteren Bereiche des Grundlagen-Messplatzes
// (grundlagen-elektro-bereiche.js): Messwerte gegen von Hand gerechnete Werte,
// Aufgaben am Brett nachgemessen, Bedienung per Klick, englische Fassung.
//
//   node pruefungen/messplatz-bereiche-pruefung.js   (MB_BILD=ordner für Bilder)
const http = require('http'), fs = require('fs'), path = require('path');
const WURZEL = path.join(__dirname, '..');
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
const ok = (n, g, d) => { console.log(`  ${g ? '✓' : '✗'} ${n}${d !== undefined && d !== '' ? '  (' + d + ')' : ''}`); g ? gut++ : schlecht++; };
const nahe = (n, ist, soll, tol) => ok(`${n} = ${+soll.toFixed(4)}`, ist != null && Math.abs(ist - soll) <= (tol || Math.abs(soll) * 0.01 + 1e-4), typeof ist === 'number' ? +ist.toFixed(4) : ist);

(async () => {
  const srv = await server();
  const browser = await chromium.launch();
  const url = 'http://localhost:' + srv.address().port + '/index.html';
  const fehler = [];
  const seite = async lang => {
    const p = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    p.on('pageerror', e => fehler.push(String(e).slice(0, 300)));
    p.on('dialog', d => d.accept());
    await p.addInitScript(l => { try { localStorage.setItem('valisTourSeen', '1'); localStorage.setItem('valisLang', l); } catch (e) {} }, lang);
    await p.goto(url); await p.waitForTimeout(3500);
    await p.evaluate(() => { try { closeHub(); } catch (e) {} });
    return p;
  };
  const page = await seite('de');
  const w = ms => page.waitForTimeout(ms);
  const bild = async (p, n) => { if (process.env.MB_BILD) { await p.waitForTimeout(200); await p.locator('#ge-fenster').screenshot({ path: path.join(process.env.MB_BILD, n + '.png') }); } };
  // Richtige Werte einer Aufgabe über die Oberfläche eintragen und prüfen
  const aufgabeAmBrett = async (bereich, nr, werte) => {
    const r = await page.evaluate(([b, i, ww]) => GrundlagenE.brett(b).aufgabePruefen(i, ww), [bereich, nr, werte]);
    ok(`Aufgabe ${nr + 1}: am Brett gemessene Werte stimmen`, r.every(x => x.ok), r.map(x => `${x.n} ${(+x.ist).toFixed(3)}/${x.soll.toFixed(3)}`).join('; '));
  };

  console.log('Gleichstrom: Spannungsmesser mit Innenwiderstand');
  const g = await page.evaluate(() => {
    GrundlagenE.oeffnen(); GrundlagenE.setzen({ kabel: [], u: 12, an: true });
    return [GrundlagenE.messen('V', 'Q+', 'R1a').wert, GrundlagenE.messen('V', 'Q+', 'Q-').wert];
  });
  nahe('Offene Buchse gegen Q+', g[0], 0, 1e-6); nahe('Netzteil', g[1], 12);

  console.log('Wechselstrom');
  await page.click('#ge-fenster [data-bereich="wechsel"]'); await w(200);
  ok('Bereich öffnet über den Reiter', await page.evaluate(() => GrundlagenE.aktiverBereich() === 'wechsel' && !!document.querySelector('#ge-fenster [data-bild="zeiger"]')));
  const a = await page.evaluate(() => {
    const B = GrundlagenE.brett('wechsel'), r = {};
    B.aufgabeLaden(0); B.vorlage('rl'); B.setzen({ an: true });
    r.ur = B.messen('V', 'R1a', 'R1b').wert; r.ul = B.messen('V', 'L1a', 'L1b').wert; r.u = B.messen('V', 'Q1', 'Q2').wert;
    r.i = B.messen('Z', 1).wert; r.erg = B.ergebnis();
    B.setzen({ kabel: [['R1b', 'L1a'], ['L1b', 'Q2']] }); r.iA = B.messen('A', 'Q1', 'R1a').wert;
    r.offen = B.messen('V', 'Q1', 'R2a').wert;
    // Resonanz: größten Strom suchen
    B.aufgabeLaden(1); B.vorlage('rlc');
    let best = [0, 0];
    for (let f = 100; f <= 220; f++) { B.setzen({ werte: { f } }); const i = B.messen('Z', 0).wert; if (i > best[1]) best = [f, i]; }
    B.setzen({ werte: { f: best[0] } }); r.f0 = best[0]; r.i0 = best[1]; r.uc = B.messen('V', 'C1a', 'C1b').wert;
    // Kompensation
    B.aufgabeLaden(2); B.vorlage('kompensation'); r.k1 = [B.messen('Z', 0).wert, B.ergebnis().cosphi];
    B.setzen({ schalter: { S1: true } }); r.k2 = [B.messen('Z', 0).wert, B.ergebnis().cosphi];
    // R-C: Strom eilt vor; Widerstand der Spule und des Kondensators mit Gleichstrom
    B.setzen({ werte: { R1: 100, C1: 1e-5, f: 50 } }); B.vorlage('rc'); r.phi = B.ergebnis().phi;
    r.err = B.messen('O', 'R1a', 'R1b').text;
    B.setzen({ an: false, werte: { RW: 10, L1: 0.47 } }); r.rw = B.messen('O', 'L1a', 'L1b').wert; r.oc = B.messen('O', 'C1a', 'C1b').text; r.r1 = B.messen('O', 'R1a', 'R1b').wert;
    B.setzen({ kabel: [['Q1', 'Q2']], an: true }); r.kurz = B.zustand().ausgeloest;
    // Parallelschaltung: Summe der Teilströme als Zeiger
    B.setzen({ werte: { R1: 100, L1: 0.22, RW: 0, C1: 1e-5, u: 24 } }); B.vorlage('parallel'); r.ip = B.messen('Z', 0).wert; r.iz = [1, 2, 3].map(k => B.messen('Z', k).wert);
    return r;
  });
  const xl = 2 * Math.PI * 50 * 0.47, z = Math.hypot(100, xl);
  nahe('R-L Reihe: Strom mit der Zange', a.i, 24 / z); nahe('… mit dem Strommesser im Stromweg', a.iA, 24 / z);
  nahe('… UR² + UL² = U²', Math.hypot(a.ur, a.ul), a.u, 0.02);
  nahe('… Wirkleistung nur im Widerstand', a.erg.P, a.i * a.i * 100, 0.02);
  nahe('Offene Buchse gegen Generator: 0 V', a.offen, 0, 0.001);
  await aufgabeAmBrett('wechsel', 0, { I: a.i * 1000, UR: a.ur, UL: a.ul, 'φ': a.erg.phi });
  await aufgabeAmBrett('wechsel', 1, { f0: a.f0, I: a.i0 * 1000, UC: a.uc });
  ok('Resonanz: Kondensatorspannung über der Generatorspannung', a.uc > 40, a.uc.toFixed(1));
  await aufgabeAmBrett('wechsel', 2, { 'I ohne C1': a.k1[0] * 1000, 'cos φ ohne C1': a.k1[1], 'I mit C1': a.k2[0] * 1000, 'cos φ mit C1': a.k2[1] });
  nahe('R-C Reihe: Strom eilt vor', a.phi, -Math.atan(1 / (2 * Math.PI * 50 * 1e-5) / 100) * 180 / Math.PI, 0.1);
  ok('Ω bei eingeschalteter Quelle: Err', a.err === 'Err'); nahe('Ω an der Spule: Wicklung', a.rw, 10); ok('Ω am Kondensator: OL', a.oc === 'OL'); nahe('Ω an R1', a.r1, 100);
  ok('Kurzschluss löst die Sicherung aus', a.kurz);
  nahe('R-L-C parallel: I² = IR² + (IL − IC)²', a.ip, Math.hypot(a.iz[0], a.iz[1] - a.iz[2]), 0.001);

  console.log('Bedienung');
  await page.evaluate(() => { const B = GrundlagenE.brett('wechsel'); B.vorlage(null); B.setzen({ an: false }); B.messen('V', null, null); });
  await page.click('#ge-fenster .ge-haupt:not([style*="none"]) [data-w="kabel"]');
  const sicht = '#ge-fenster .ge-haupt:not([style*="none"]) ';
  await page.click(sicht + '[data-b="Q1"]', { force: true }); await page.click(sicht + '[data-b="R1a"]', { force: true });
  ok('Kabel per Klick', await page.evaluate(() => GrundlagenE.brett('wechsel').zustand().kabel.join() === 'Q1,R1a'));
  await page.evaluate(() => GrundlagenE.brett('wechsel').vorlage('rl'));
  await page.click(sicht + '[data-a="netz"]'); await page.click(sicht + '[data-modus="Z"]');
  await page.locator(sicht + '.ge-kabel').first().dispatchEvent('click');
  ok('Stromzange per Klick auf ein Kabel', /mA$/.test(await page.textContent(sicht + '[data-anzeige]')), await page.textContent(sicht + '[data-anzeige]'));
  // Regler ziehen: Element bleibt erhalten, Anzeige läuft mit
  const zug = await page.evaluate(s => {
    const r = document.querySelector(s + 'input[type=range][data-wert="f"]'), vor = document.querySelector(s + '[data-anzeige]').textContent;
    r.value = 100; r.dispatchEvent(new Event('input', { bubbles: true }));
    return [r.isConnected, vor, document.querySelector(s + '[data-anzeige]').textContent, document.querySelector(s + 'input[type=number][data-wert="f"]').value];
  }, sicht);
  ok('Frequenz ziehen: Regler bleibt, Strom sinkt', zug[0] && parseFloat(zug[2]) < parseFloat(zug[1]) && zug[3] === '100', zug.join(' '));
  ok('Zeigerbild und Linienbild gezeichnet', await page.evaluate(s => document.querySelectorAll(s + '[data-bild="zeiger"] path').length >= 8 && document.querySelectorAll(s + '[data-kurve]').length === 2, sicht));
  await page.evaluate(() => { const B = GrundlagenE.brett('wechsel'); B.aufgabeLaden(0); B.vorlage('rlc'); B.setzen({ an: true, werte: { C1: 2.2e-5 } }); B.messen('V', 'L1a', 'L1b'); });
  await bild(page, 'wechsel');

  console.log('Drehstrom');
  await page.click('#ge-fenster [data-bereich="dreh"]'); await w(200);
  const d = await page.evaluate(() => {
    const B = GrundlagenE.brett('dreh'), r = {};
    B.aufgabeLaden(0); B.vorlage('stern'); r.stromlos = B.zustand().an; B.setzen({ an: true });
    r.uL = B.messen('V', 'L1', 'L2').wert; r.uS = B.messen('V', 'Z1a', 'Z1b').wert; r.i = B.messen('Z', 0).wert; r.iN = B.messen('Z', 6).wert; r.e = B.ergebnis();
    B.setzen({ schalter: { S1: false } }); r.ohneN = B.ergebnis();
    B.aufgabeLaden(1); B.vorlage('dreieck'); B.setzen({ an: true }); r.dL = B.messen('Z', 0).wert; r.dE = B.ergebnis();
    // Strangstrom: Messgerät zwischen Strangende und nächstem Strang
    B.setzen({ kabel: [['L1', 'Z1a'], ['L2', 'Z2a'], ['L3', 'Z3a'], ['Z2b', 'Z3a'], ['Z3b', 'Z1a']] }); r.dS = B.messen('A', 'Z1b', 'Z2a').wert;
    B.messen('V', 'L1', 'L2'); r.offenDreieck = B.ergebnis().iLeiter;
    B.aufgabeLaden(2); B.vorlage('stern'); B.setzen({ an: true }); r.uN = B.messen('Z', 6).wert;
    B.setzen({ schalter: { S1: false } }); r.u1 = B.messen('V', 'Z1a', 'Z1b').wert; r.u2 = B.messen('V', 'Z2a', 'Z2b').wert;
    // Motor cos φ 0,8, ein Strang unterbrochen, Kurzschluss, Ω
    B.setzen({ werte: { Z1: 100, Z2: 100, Z3: 100, cos: 0.8 }, schalter: { S1: true } }); r.m = B.ergebnis();
    B.setzen({ werte: { Z3: 0 } }); r.unter = B.ergebnis();
    B.setzen({ an: false }); r.ohm = B.messen('O', 'Z1a', 'Z1b').wert; r.ohmAb = B.messen('O', 'Z3a', 'Z3b').text;
    B.setzen({ kabel: [['L1', 'L2']], an: true }); r.kurz = B.zustand().ausgeloest;
    return r;
  });
  ok('Vorlage schaltet das Netz aus', d.stromlos === false);
  await aufgabeAmBrett('dreh', 0, { 'U Außenleiter': d.uL, 'U Strang': d.uS, 'I Außenleiter': d.i, P: d.e.P });
  nahe('Stern symmetrisch: Neutralleiter stromlos', d.iN, 0, 0.001); nahe('… ohne N ändert sich nichts', d.ohneN.uStrang[1], d.e.uStrang[1], 0.01);
  await aufgabeAmBrett('dreh', 1, { 'I Strang': d.dS, 'I Außenleiter': d.dL, P: d.dE.P });
  nahe('Dreieck: dreifache Leistung', d.dE.P / d.e.P, 3, 0.03);
  nahe('Offenes Dreieck: L3 führt weiter √3 · Strangstrom', d.offenDreieck[2], 6.9, 0.05); nahe('… L1 nur noch einen Strangstrom', d.offenDreieck[0], 3.984, 0.03);
  await aufgabeAmBrett('dreh', 2, { IN: d.uN, 'UZ1 ohne N': d.u1, 'UZ2 ohne N': d.u2 });
  nahe('Motor cos φ 0,8: P = √3 · U · I · cos φ', d.m.P, Math.sqrt(3) * d.m.uLeiter[0] * d.m.iLeiter[0] * 0.8, 1); ok('… Blindleistung induktiv', d.m.Q > 0);
  nahe('Strang unterbrochen: kein Strom in L3', d.unter.iLeiter[2], 0, 0.001); nahe('… dafür im Neutralleiter', d.unter.iN, 2.3, 0.02);
  nahe('Ω am Motorstrang: Wirkanteil', d.ohm, 80); ok('Ω am unterbrochenen Strang: OL', d.ohmAb === 'OL'); ok('Kurzschluss L1-L2 löst aus', d.kurz);
  await page.evaluate(() => { const B = GrundlagenE.brett('dreh'); B.aufgabeLaden(2); B.vorlage('stern'); B.setzen({ an: true, schalter: { S1: false }, ansicht: { werte: true } }); });
  await page.click(sicht + '[data-w="kabel"]'); await page.locator(sicht + '.ge-kabel').first().dispatchEvent('click');
  ok('Umstecken unter Spannung wird verweigert', await page.evaluate(() => GrundlagenE.brett('dreh').zustand().kabel.length === 8) && /ausschalten/.test(await page.textContent(sicht + '.ge-hinw')));
  await bild(page, 'dreh');
  await page.evaluate(() => { const B = GrundlagenE.brett('dreh'); B.aufgabeLaden(1); B.vorlage('dreieck'); B.setzen({ an: true, ansicht: { linien: 'strom' } }); B.messen('Z', 0); });
  await bild(page, 'dreh-dreieck');

  console.log('Halbleiter');
  await page.click('#ge-fenster [data-bereich="halb"]'); await w(200);
  const x = await page.evaluate(() => {
    const B = GrundlagenE.brett('halb'), r = {}, punkt = () => { const p = document.querySelector('[data-punkt]'); return p && p.getAttribute('data-punkt').split(';').map(Number); };
    // LED
    B.aufgabeLaden(0); B.vorlage('led'); B.setzen({ werte: { R1: 560 }, an: true, ansicht: { kenn: 'H1' } });
    r.uf = B.messen('V', 'H1a', 'H1b').wert; r.punkt = punkt(); r.gerade = !!document.querySelector('[data-gerade]');
    B.setzen({ kabel: [['R1b', 'H1a'], ['H1b', 'Q-']] }); r.i = B.messen('A', 'Q+', 'R1a').wert;
    B.setzen({ kabel: [['Q+', 'H1a'], ['H1b', 'Q-']] }); r.defekt = B.zustand().defekt; r.tot = B.messen('A', 'Q+', 'R1a').wert;
    B.setzen({ an: false, ersetzen: true }); r.ersetzt = B.zustand().defekt.length;
    r.test = B.messen('D', 'H1a', 'H1b').wert; r.sperr = B.messen('D', 'H1b', 'H1a').text; r.si = B.messen('D', 'D1a', 'D1b').wert;
    B.setzen({ an: true, kabel: [['Q+', 'H1b'], ['H1a', 'R1a'], ['R1b', 'Q-']] }); r.falschrum = B.ergebnis().H1.i;
    // Z-Diode stabilisiert
    B.vorlage('z'); B.setzen({ werte: { R1: 220, R2: 1000, UZ: 5.1 }, ansicht: { kenn: 'DZ' } });
    r.z = [12, 18, 24].map(u => { B.setzen({ werte: { u }, an: true }); return B.messen('V', 'DZa', 'DZb').wert; }); r.zp = punkt();
    // Transistor
    B.aufgabeLaden(1); B.vorlage('transistor'); B.setzen({ an: true, ansicht: { kenn: 'T1' } }); r.uce = B.messen('V', 'T1c', 'T1e').wert; r.tp = punkt(); r.feld = [...document.querySelectorAll('[data-bild="kennlinie"] path')].filter(p => /^#(90caf9|1565c0)$/.test(p.getAttribute('stroke')) && p.getAttribute('d').length > 20).length;
    const k = B.zustand().kabel;
    B.setzen({ kabel: k.filter(q => q[0] !== 'R2b') }); r.ib = B.messen('A', 'R2b', 'T1b').wert;
    B.setzen({ kabel: k.filter(q => q[0] !== 'R1b') }); r.ic = B.messen('A', 'R1b', 'T1c').wert;
    B.setzen({ kabel: k, schalter: { S1: false } }); r.uoff = B.messen('V', 'T1c', 'T1e').wert;
    // Verstärkerbetrieb: Arbeitspunkt auf Kennlinie und Gerade
    B.setzen({ schalter: { S1: true }, werte: { R1: 1000, R2: 10000 } }); r.vb = B.ergebnis();
    // Gleichrichter
    B.aufgabeLaden(2); B.vorlage('einweg'); B.setzen({ an: true, ansicht: { teil: 'R1', kenn: 'D1' } }); r.e1 = B.messen('V', 'R1a', 'R1b').wert; r.welle = B.messen('W', 'Q+', 'Q-').wert;
    B.vorlage('bruecke'); const t0 = performance.now(); r.b1 = B.messen('V', 'R1a', 'R1b').wert; r.ms = performance.now() - t0;
    const kb = B.zustand().kabel; B.setzen({ kabel: kb.filter(q => q[0] !== 'A1') }); r.bi = B.messen('A', 'A1', 'R1a').wert;
    B.setzen({ kabel: kb }); r.bereich = !!document.querySelector('[data-bereichslinie]');
    // Eine Diode der Brücke fehlt: nur noch eine Halbwelle
    B.setzen({ kabel: kb.filter(q => q[0] !== 'D1b') }); r.fehlt = B.messen('V', 'R1a', 'R1b').wert;
    // Eine Diode verpolt: Kurzschluss
    B.setzen({ kabel: [['Q+', 'D1a'], ['D1b', 'Q-']], an: true }); r.kurz = B.zustand().ausgeloest;
    return r;
  });
  await aufgabeAmBrett('halb', 0, { R1: 560, UF: x.uf, I: x.i * 1000 });
  ok('Arbeitspunkt der LED auf der Kennlinie eingezeichnet, mit Gerade', x.gerade && x.punkt && Math.abs(x.punkt[0] - x.uf) < 0.002 && Math.abs(x.punkt[1] - x.i) < 1e-4, x.punkt && x.punkt.join(' V / ') + ' A');
  ok('LED ohne Vorwiderstand: defekt, kein Strom mehr', x.defekt.join() === 'H1' && Math.abs(x.tot) < 1e-6); ok('… lässt sich ersetzen', x.ersetzt === 0);
  ok('Diodentest: LED 1,6 bis 1,9 V, Diode 0,45 bis 0,65 V, Sperrrichtung OL', x.test > 1.6 && x.test < 1.9 && x.si > 0.4 && x.si < 0.65 && x.sperr === 'OL', [x.test, x.si, x.sperr].join(' '));
  nahe('LED falsch herum: kein Strom', x.falschrum, 0, 1e-6);
  ok('Z-Diode hält 5,1 V von 12 bis 24 V', x.z.every(u => Math.abs(u - 5.1) < 0.2), x.z.map(u => u.toFixed(3)).join(' ')); ok('… Arbeitspunkt mit positivem IZ', x.zp && x.zp[1] > 0.05, x.zp && x.zp.join(' / '));
  ok('Transistor durchgeschaltet: UCE unter 0,3 V', x.uce > 0 && x.uce < 0.3, x.uce.toFixed(3));
  ok('… Kennlinienfeld mit eigener Kennlinie gezeichnet', x.feld >= 5, x.feld);
  ok('… Arbeitspunkt auf der Kennlinie', x.tp && Math.abs(x.tp[1] - x.ic) < 0.0005, x.tp && x.tp.join(' / '));
  await aufgabeAmBrett('halb', 1, { IB: x.ib * 1000, IC: x.ic * 1000, 'UCE bei S1 offen': x.uoff });
  await aufgabeAmBrett('halb', 2, { 'Ud Einweg': x.e1, 'Ud Brücke': x.b1, 'Id Brücke': x.bi * 1000 });
  nahe('Wechselspannung der Quelle', x.welle, 24, 0.15); nahe('Diode der Brücke fehlt: halbe Spannung', x.fehlt / x.b1, 0.5, 0.01); ok('Durchlaufener Teil der Kennlinie markiert', x.bereich);
  ok('Diode als Kurzschluss: Sicherung löst aus', x.kurz); ok('Brücke rechnen und zeichnen unter 500 ms', x.ms < 500, x.ms.toFixed(0) + ' ms');
  await page.evaluate(() => { const B = GrundlagenE.brett('halb'); B.vorlage('bruecke'); B.setzen({ an: true }); B.messen('V', 'R1a', 'R1b'); }); await bild(page, 'halb-bruecke');
  await page.evaluate(() => { const B = GrundlagenE.brett('halb'); B.aufgabeLaden(0); B.vorlage('led'); B.setzen({ an: true, werte: { R1: 560 }, ansicht: { kenn: 'H1', teil: 'H1' } }); B.messen('V', 'H1a', 'H1b'); }); await bild(page, 'halb-led');
  await page.evaluate(() => { const B = GrundlagenE.brett('halb'); B.vorlage('transistor'); B.setzen({ an: true, werte: { R1: 1000, R2: 10000 }, ansicht: { kenn: 'T1', teil: 'T1' } }); B.messen('V', 'T1c', 'T1e'); }); await bild(page, 'halb-transistor');

  console.log('Englisch');
  const en = await seite('en');
  await en.evaluate(() => GrundlagenE.oeffnen('wechsel')); await en.waitForTimeout(500);
  const DE = /[äöüÄÖÜß]|\b(der|die|das|und|oder|nicht|ist|mit|für|auf|ein|eine|dem|den|zum|aus|wenn|kein|nur|ohne|Kabel|Spannung|Strom|Widerstand|Leistung|Wicklung|Aufgabe|Vorlage|Reihe|Miss|Schalte|Spitze|Werkzeug|Leiter|Strang|Stern|Dreieck|Quelle|Bauteile|offen|zu|leer|ab)\b/;
  for (const id of await en.evaluate(() => [...document.querySelectorAll('#ge-fenster [data-bereich]')].map(b => b.dataset.bereich).filter(b => b !== 'gleich'))) {
    const reste = new Set();
    await en.evaluate(b => GrundlagenE.oeffnen(b), id);
    const sammeln = async () => { await en.waitForTimeout(60); (await en.evaluate(([re, s]) => {
      const R = new RegExp(re), o = [], wz = document.querySelector(s), t = document.createTreeWalker(wz, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      for (let n = t.nextNode(); n; n = t.nextNode()) { const v = n.nodeType === 3 ? n.nodeValue : n.getAttribute('title'); if (v && R.test(v)) o.push(v.trim().replace(/\s+/g, ' ').slice(0, 160)); }
      return o;
    }, [DE.source, '#ge-fenster .ge-haupt:not([style*="none"])'])).forEach(x => reste.add(x)); };
    const s = '#ge-fenster .ge-haupt:not([style*="none"]) ';
    await sammeln();
    for (const sel of ['[data-auf]', '[data-modus]', '[data-v]']) for (let i = 0; i < await en.locator(s + sel).count(); i++) { await en.locator(s + sel).nth(i).click(); await sammeln(); }
    await en.click(s + '[data-a="netz"]'); await sammeln();
    for (const m of await en.evaluate(s => [...document.querySelectorAll(s + '[data-modus]')].map(b => b.dataset.modus), s)) {
      await en.evaluate(([b, m]) => { const B = GrundlagenE.brett(b); B.setzen({ ansicht: { werte: true } }); B.messen(m, m === 'Z' ? 0 : 'A1', 'B1'); }, [id, m]); await sammeln();
      if (id === 'halb') { await en.evaluate(() => GrundlagenE.brett('halb').setzen({ an: true, werte: { art: 'gleich', u: 12 }, kabel: [['Q+', 'H1a'], ['H1b', 'Q-']] })); await sammeln(); }
      if (m !== 'O') { await en.click(s + '[data-a="pruefen"]'); await sammeln(); }
    }
    ok(id + ': keine deutschen Reste', reste.size === 0, [...reste].join(' | '));
    await bild(en, id + '-en');
  }

  ok('Keine Seitenfehler', fehler.length === 0, fehler.join(' | '));
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  await browser.close(); srv.close();
  process.exit(schlecht ? 1 : 0);
})();
