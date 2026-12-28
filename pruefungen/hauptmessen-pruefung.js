/* Prüfung: Messen und Fehlersuche im Hauptstromkreis (hauptmessen.js)
 * node pruefungen/hauptmessen-pruefung.js             Modell und Bedienung im Browser
 * node pruefungen/hauptmessen-pruefung.js --modell    nur das Rechenmodell */
const http = require('http'), fs = require('fs'), path = require('path');
const WURZEL = path.join(__dirname, '..'), H = require('../hauptstromkreis.js'), C = require('../elektro-netz.js').C;
let gut = 0, schlecht = 0;
const ok = (t, b, w) => { b ? gut++ : schlecht++; console.log(`  ${b ? '✓' : '✗'} ${t}${w !== undefined && w !== '' ? '  (' + w + ')' : ''}`); };
const nah = (x, soll, tol) => Math.abs(x - soll) <= tol;

function modell() {
  const bau = o => { const a = H.pruefeAntrieb(Object.assign({ id: 'a1', schuetz: { netz: 'A', links: 'B', stern: 'B', dreieck: 'C' }, motor: H.MOTOREN[1] }, o), 1), n = H.netzliste(a, 160, ''); return { a, n, Z: {} }; };
  const lauf = (x, an, s, f) => { let e; for (let k = 0; k < s * 50; k++) e = H.simuliere(x.n, x.Z, v => an.includes(v), 0.02, true, f); return e; };
  const u = (x, p, q) => { const a = x.Z._.wert(p), b = x.Z._.wert(q); return a && b ? C.betrag(C.minus(a, b)) : null; };
  const i = (x, von, nach) => H.leiterstrom(x.Z._.e, x.n.draehte.findIndex(d => d.a === von && d.b === nach));
  console.log('Modell: Spannung und Zange');
  let x = bau({ last: 1 }); lauf(x, 'A', 3);
  ok('Zwischen den Außenleitern 400 V, gegen N und PE 231 V', nah(u(x, 'M:U1', 'M:V1'), 400, 1) && nah(u(x, 'M:W1', 'N'), 231, 1) && nah(u(x, 'M:U1', 'PE'), 231, 1), u(x, 'M:U1', 'M:V1').toFixed(1));
  ok('Zange vor der Sicherung und am Motor: Bemessungsstrom', nah(i(x, 'L1', 'F:1'), 3.2, 0.15) && nah(i(x, 'K:2', 'M:U1'), 3.2, 0.15), i(x, 'K:2', 'M:U1').toFixed(2));
  ok('Schutzleiter führt keinen Strom', nah(i(x, 'PE', 'M:PE') || 0, 0, 0.01));
  lauf(x, '', 3); ok('Schütz ab: hinter dem Schütz spannungsfrei', u(x, 'K:2', 'N') === null || u(x, 'K:2', 'N') < 1); ok('… davor weiter 231 V', nah(u(x, 'K:1', 'N'), 231, 1));
  x = bau({ schaltung: 'sterndreieck', motor: H.MOTOREN[4], schutz: { art: 'relais' } }); lauf(x, 'AC', 4);
  // Dreieck: in der Zuleitung fließt das 1,73-Fache des Strangstroms
  ok('Stern-Dreieck: Zuleitung zu Strang wie 1,73 zu 1', nah(i(x, 'F:2', 'T0:k') / i(x, 'S:2', 'M:U1'), Math.sqrt(3), 0.02), (i(x, 'F:2', 'T0:k') / i(x, 'S:2', 'M:U1')).toFixed(3));
  ok('Knotenregel am Abzweig zum Dreieckschütz', i(x, 'T0:k', 'D:1') > 0 && nah(i(x, 'T0:k', 'K:1'), i(x, 'S:2', 'M:U1'), 1e-6));
  x = bau({ schaltung: 'wende' }); lauf(x, 'B', 3); ok('Wendeschaltung: Strom läuft über das Linksschütz', i(x, 'T0:k', 'K:1') < 0.01 && i(x, 'T0:k', 'L:1') > 2, i(x, 'T0:k', 'L:1').toFixed(2));
  console.log('Modell: Widerstand');
  x = bau({}); const w = (y, a, b, f) => H.widerstand(y.n, y.Z, f, a, b);
  // Wicklung 1,6 · sN · U/I = 1,6 · 0,0367 · 72,2 Ω = 4,23 Ω, im Stern liegen zwei in Reihe
  ok('Sternschaltung: zwei Wicklungen in Reihe', nah(w(x, 'M:U1', 'M:V1'), 8.47, 0.05), w(x, 'M:U1', 'M:V1').toFixed(2));
  const y = bau({ motor: H.MOTOREN[4] }); ok('Dreieckschaltung: eine Wicklung parallel zu zwei', nah(w(y, 'M:U1', 'M:V1'), 1.206, 0.01), w(y, 'M:U1', 'M:V1').toFixed(3));
  ok('Sicherung und Motorschutzschalter haben Durchgang, Schütz und Isolation nicht', w(x, 'L1', 'S:2') === 0 && w(x, 'K:1', 'K:2') === Infinity && w(x, 'M:U1', 'PE') === Infinity);
  console.log('Modell: Fehler');
  x = bau({}); lauf(x, 'A', 1, { L2: 'offen' }); ok('Außenleiter L2 fehlt: kein Anlauf', x.Z.M.phaseFehlt && x.Z.M.n === 0 && x.Z._.wert('L2') !== undefined);
  x = bau({}); lauf(x, 'A', 1, { 'F:1': 'offen' }); ok('Sicherung 2 durchgebrannt: kein Strom in L2, sieht heil aus', i(x, 'L2', 'F:3') < 0.01 && x.Z.F.ganz[1] && x.Z.M.phaseFehlt); ok('… und kein Durchgang', w(x, 'F:3', 'F:4', { 'F:1': 'offen' }) === Infinity);
  x = bau({}); lauf(x, 'A', 1, { 'K:2': 'offen' }); ok('Hauptkontakt 5/6 abgebrannt: davor Spannung, dahinter keine von L3', nah(u(x, 'K:5', 'N'), 231, 1) && x.Z.M.phaseFehlt);
  x = bau({}); lauf(x, '', 1, { 'K:0': 'verschweisst' }); ok('Kontakt 1/2 verschweißt: Spannung am Motor bei abgefallenem Schütz', nah(u(x, 'M:U1', 'N'), 231, 1) && x.Z.M.n === 0); ok('… und Durchgang', w(x, 'K:1', 'K:2', { 'K:0': 'verschweisst' }) === 0);
  x = bau({ schaltung: 'sterndreieck', motor: H.MOTOREN[4], schutz: { art: 'relais' } }); lauf(x, 'AC', 3, { 'M:1': 'offen' });
  ok('Strang V unterbrochen: Ströme ungleich', x.Z.M.strang[1] < 0.01 && x.Z.M.strang[0] > 1, x.Z.M.strang.map(v => v.toFixed(1)).join(' ')); ok('… Wicklung ohne Durchgang', w(x, 'M:V1', 'M:V2', { 'M:1': 'offen' }) === Infinity && nah(w(x, 'M:U1', 'M:U2', { 'M:1': 'offen' }), 1.81, 0.01));
  x = bau({}); lauf(x, 'A', 60, { 'S:ir': 'niedrig' }); ok('Motorschutz zu niedrig eingestellt: löst im Normalbetrieb aus', x.Z.S.ausgeloest && H.irWirksam(x.n.teile.find(t => t.id === 'S'), { 'S:ir': 'niedrig' }) === 1.9);
  x = bau({ last: 1.5 }); lauf(x, 'A', 60, { 'S:ir': 'hoch' }); ok('Zu hoch eingestellt: Überlast löst nicht aus', !x.Z.S.ausgeloest);
}

async function browserteil() {
  const typen = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
  const srv = http.createServer((req, rsp) => {
    const p = path.join(WURZEL, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(WURZEL) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
    rsp.writeHead(200, { 'Content-Type': typen[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(rsp);
  });
  await new Promise(r => srv.listen(0, r));
  const { chromium } = require('playwright'), browser = await chromium.launch(), fehler = [];
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 1800, height: 1050 } }), w = ms => page.waitForTimeout(ms);
  page.on('pageerror', e => fehler.push(String(e).slice(0, 300)));
  page.on('console', m => { if (/Hauptstromkreis/.test(m.text())) fehler.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('valisTourSeen', '1'); } catch (e) {} });
  await page.goto('http://localhost:' + srv.address().port + '/index.html'); await w(3500);
  await page.evaluate(async () => {
    try { closeHub(); } catch (e) {}
    if (!window.epneuMode) toggleEpneuMode();
    await new Promise(r => setTimeout(r, 300));
    const ta = document.getElementById('code');
    ta.value = 'Q1 := (S2 OR Q1) AND NOT S1 AND F1'; ta.dispatchEvent(new Event('input', { bubbles: true }));
    ['fbs-wrapper', 'circuit-editor-wrapper'].forEach(id => { if ((document.getElementById(id).style.display !== 'none') !== (id !== 'fbs-wrapper')) toggleWorkspaceView(id); });
  });
  await w(900);
  const knopf = page.locator('#btn-haupt-messen'), sichtbar = () => page.evaluate(() => document.getElementById('btn-haupt-messen').style.display !== 'none');
  const vorher = await sichtbar();
  await page.evaluate(() => { const H = Hauptstromkreis; H.setzen({ id: 'a1', name: '-MA1', schaltung: 'direkt', schuetz: { netz: 'Q1' }, schutz: { art: 'schalter', variable: 'F1' }, motor: H.MOTOREN[1] }); });
  ok('Knopf erscheint mit dem Hauptstromkreis', !vorher && await sichtbar());
  await page.locator('#ced-btn-haupt').click(); await page.locator('#hp-editor [data-hp="antriebe"]').click(); await w(200);
  console.log('Browser: Messen im Elektroplan-Editor');
  await page.locator('#hp-editor [data-hp="messen"]').click();
  ok('Messgerät im Editor', await page.locator('#hp-editor #hm-box').isVisible());
  const klemme = async e => { const k = page.locator(`#hp-editor [data-hp-klemme="${e}"]`); await k.scrollIntoViewIfNeeded(); await k.dispatchEvent('click'); };
  const lcd = () => page.locator('#hm-box .elm-lcd').textContent(), modus = m => page.locator(`#hm-box [data-m="${m}"]`).click();
  await modus('ohm'); await klemme('a1.M:U1'); await klemme('a1.M:V1');
  ok('Ohm zwischen U1 und V1', await lcd() === '8,5 Ω', await lcd());
  const bis = async (f, a) => { try { await page.waitForFunction(f, a, { timeout: 8000 }); return true; } catch (e) { return false; } };
  await page.evaluate(() => { if (!isSimulationActive) toggleSimulation(); });
  ok('Ohm bei laufender Anlage: Warnung', await bis(() => document.querySelector('#hm-box .elm-lcd').classList.contains('warn')));
  await page.evaluate(() => { spsState.S2 = true; }); await bis(() => spsState.Q1); await page.evaluate(() => { spsState.S2 = false; });
  await bis(() => Hauptstromkreis.zustand('a1').n > 1400);
  await modus('volt'); await klemme('a1.M:U1'); await klemme('a1.M:V1');
  ok('Spannung zwischen U1 und V1', await lcd() === '400 V~', await lcd());
  const rahmen = await page.evaluate(() => { const l = document.querySelector('#hp-editor [data-hp-schiene="N"]').getBoundingClientRect(); return [l.x + 60, l.y + l.height / 2]; });
  await page.evaluate(() => { document.querySelector('.hp-flaeche').scrollTop = 0; });
  await klemme('a1.M:U1'); await page.locator('#hp-editor [data-hp-schiene="N"]').dispatchEvent('click', { clientX: rahmen[0], clientY: rahmen[1] });
  ok('Spannung gegen die N-Schiene', await lcd() === '231 V~', await lcd());
  await modus('ampere'); await page.evaluate(() => { const n = Hauptstromkreis.netz(), i = n.draehte.findIndex(d => d.b === 'a1.M:U1'); document.querySelector(`#hp-editor [data-hp-draht="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  ok('Zange um die Leitung zu U1', nah(parseFloat((await lcd()).replace(',', '.')), await page.evaluate(() => Hauptstromkreis.zustand('a1').i[0]), 0.06), await lcd());
  await modus('feld'); for (const k of ['U1', 'V1', 'W1']) await klemme('a1.M:' + k);
  ok('Drehfeld rechts', /rechts/.test(await lcd()), await lcd()); for (const k of ['V1', 'U1', 'W1']) await klemme('a1.M:' + k);
  ok('Zwei Spitzen vertauscht: links', /links/.test(await lcd()));
  ok('Messen verändert den Plan nicht', await page.evaluate(() => Hauptplan.plan().draehte.length === Hauptstromkreis.netz().draehte.length));
  if (process.env.BILD) await page.screenshot({ path: process.env.BILD });
  console.log('Browser: Messen im Auto-Schaltplan');
  await page.evaluate(() => { if (document.getElementById('circuit-wrapper').style.display === 'none') toggleWorkspaceView('circuit-wrapper'); }); await w(500);
  await page.evaluate(() => hauptMessenUmschalten()); await modus('volt');
  await page.evaluate(() => { const n = Hauptstromkreis.netz(); ['a1.M:U1', 'a1.M:W1'].forEach(k => { const i = n.draehte.findIndex(d => d.b === k); _iecDoc().querySelector(`.circ-haupt [data-hp-draht="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true })); }); });
  ok('Fenster im Schaltplan, Punkte auf den Leitungen', await page.locator('#circuit-wrapper #hm-box').isVisible() && await lcd() === '400 V~' && await page.evaluate(() => _iecDoc().querySelectorAll('.circ-haupt .hm-spitzen circle').length) === 2, await lcd());
  await page.evaluate(() => { const e = _iecDoc().querySelector('.circ-haupt [data-hp-teil="a1.S"]'); e.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  ok('Motorschutzschalter bleibt dabei bedienbar', await bis(() => !Hauptstromkreis.zustand('a1').schutzEin && !spsState.Q1));
  await page.evaluate(() => { const e = _iecDoc().querySelector('.circ-haupt [data-hp-teil="a1.S"]'); e.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await bis(() => spsState.F1);
  console.log('Browser: Fehlersuche');
  await page.locator('#hm-box [data-r="suche"]').click();
  await page.locator('#hm-box [data-hm="stelle"]').selectOption('a1.K:1'); await page.locator('#hm-box [data-hm="art"]').selectOption('offen');
  await page.locator('#hm-box [data-hm="starten"]').click();
  ok('Nach dem Start sind die Fehler nicht zu sehen', !/abgebrannt/.test(await page.locator('#hm-box').textContent()) && /Versteckte Fehler: 1/.test(await page.locator('#hm-box').textContent()));
  await page.evaluate(() => { spsState.S2 = true; }); await bis(() => spsState.Q1); await page.evaluate(() => { spsState.S2 = false; });
  ok('Motor läuft nicht an, der Plan verrät die Ursache nicht', await bis(() => { const t = _iecDoc().querySelector('.circ-haupt').textContent; return /Störung: Der Motor steht/.test(t) && !/Außenleiter fehlt/.test(t) && !_iecDoc().querySelector('.circ-haupt [data-hs-an="1"]'); }));
  await page.locator('#hm-box [data-r="messen"]').click(); await page.locator('#hp-editor').count();
  const mv = async (a, b) => page.evaluate(([a, b]) => Hauptmessen.messen('volt', a, b).wert, [a, b]);
  ok('Messen führt zum Fehler: 400 V vor dem Kontakt, dahinter nicht', nah(await mv('a1.K:3', 'a1.K:1'), 400, 1) && !nah(await mv('a1.K:4', 'a1.K:2'), 400, 100), (await mv('a1.K:4', 'a1.K:2')).toFixed(0));
  await page.locator('#hm-box [data-r="suche"]').click();
  const melde = async k => { await page.locator('#hm-box [data-hm="stelle"]').selectOption(k); await page.locator('#hm-box [data-hm="melden"]').click(); await page.locator('#hm-box [data-hm="pruefen"]').click(); };
  await melde('a1.K:0'); let t = await page.locator('#hm-box').textContent(); ok('Falsche Stelle wird abgelehnt', /Kein Fehler/.test(t) && !await page.evaluate(() => Hauptmessen.gefunden()));
  const st = await page.evaluate(() => JSON.parse(JSON.stringify(getFactoryStateObj().hauptstrom)));
  const wieder = await page.evaluate(s => { Hauptstromkreis.importieren(null); const leer = Hauptmessen.exportieren(); Hauptstromkreis.importieren(s); return leer === null && JSON.stringify(Hauptstromkreis.exportieren()) === JSON.stringify(s) && Hauptmessen.laeuft(); }, st);
  ok('Fehler und Stand der Suche werden mit der Anlage gespeichert', wieder && st.suche.fehler['a1.K:1'] === 'offen' && st.suche.fehlversuche === 1);
  ok('Neue Anlage legt das Messgerät weg', await page.locator('#hm-box').count() === 0); await page.evaluate(() => hauptMessenUmschalten());
  await melde('a1.K:1'); t = await page.locator('#hm-box').textContent();
  ok('Richtige Stelle: instand gesetzt, alle gefunden', /Alle Fehler gefunden/.test(t) && await page.evaluate(() => Hauptmessen.gefunden() && Hauptmessen.wirksam() === null));
  await page.evaluate(() => { spsState.S2 = true; }); await bis(() => spsState.Q1); await page.evaluate(() => { spsState.S2 = false; });
  ok('Danach läuft der Motor wieder', await bis(() => Hauptstromkreis.zustand('a1').n > 1400));
  await page.evaluate(() => hauptMessenUmschalten()); ok('Weglegen räumt Fenster und Spitzen auf', await page.locator('#hm-box').count() === 0 && await page.evaluate(() => !_iecDoc().querySelector('.hm-spitzen')));
  const de = fs.readFileSync(path.join(WURZEL, 'sprache/en-woerter.js'), 'utf8'), q = fs.readFileSync(path.join(WURZEL, 'hauptmessen.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const texte = [...new Set([...q.matchAll(/(?:hinweis|text|title): '([^']{3,})'/g), ...q.matchAll(/uebersetzt\('([^']+)'\)/g), ...q.matchAll(/\btext\('([^']+)'/g), ...q.matchAll(/\['(?:offen|verschweisst|niedrig|hoch|volt|ampere|feld|ohm)', '([^']+)'/g), ...q.matchAll(/confirm\('([^']+)'/g), ...q.matchAll(/pol\('([^']+)'/g), ...q.matchAll(/'((?:Wechsel|Strom mit|Drehfeld p|Widerstand und)[^']+)'\]/g)].map(m => m[1]))].filter(x => !['verschweisst', '– – –'].includes(x));
  const fehlt = texte.filter(x => !de.includes('"' + x + '"'));
  ok('Alle Texte haben eine englische Fassung', texte.length > 45 && !fehlt.length, texte.length + (fehlt.length ? ' fehlt: ' + fehlt.join(' | ') : ''));
  ok('Keine Fehler im Browser', !fehler.length, fehler.join(' | '));
  await browser.close(); srv.close();
}
(async () => {
  modell();
  if (!process.argv.includes('--modell')) await browserteil();
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  process.exit(schlecht ? 1 : 0);
})();
