/* Prüfung: Hauptstromkreis im Elektroplan-Editor frei verdrahten (hauptplan.js)
 * node pruefungen/hauptplan-pruefung.js   Modell und Bedienung mit der Maus im Browser */
const http = require('http'), fs = require('fs'), path = require('path');
const WURZEL = path.join(__dirname, '..'), H = require('../hauptstromkreis.js');
let gut = 0, schlecht = 0;
const ok = (t, b, w) => { b ? gut++ : schlecht++; console.log(`  ${b ? '✓' : '✗'} ${t}${w !== undefined && w !== '' ? '  (' + w + ')' : ''}`); };
const lauf = (netz, an, s = 3, Z = {}) => { for (let i = 0; i < s * 20; i++) H.simuliere(netz, Z, v => an.includes(v), 0.05, true); return Z; };

function modell() {
  console.log('Modell: freier Plan');
  const m = H.MOTOREN[1], basis = () => ({ teile: [{ id: 'F1', art: 'sicherung', x: 160, y: 150 }, { id: 'K1', art: 'schuetz', x: 160, y: 340, variable: 'Q1' }, { id: 'M1', art: 'motor', x: 160, y: 540, name: '-MA1', motor: m, last: 0.8, bruecke: 'stern' }],
    draehte: [['L1', 'F1:1'], ['L2', 'F1:3'], ['L3', 'F1:5'], ['F1:2', 'K1:1'], ['F1:4', 'K1:3'], ['F1:6', 'K1:5'], ['K1:2', 'M1:U1'], ['K1:4', 'M1:V1'], ['K1:6', 'M1:W1'], ['M1:PE', 'PE']].map(([a, b]) => ({ a, b })) });
  let n = H.pruefeNetz(basis()), Z = lauf(n, ['Q1']);
  ok('Richtig verdrahtet: Rechtslauf', Z.M1.n > 1400 && H.motorMeldung(n, Z, n.teile[2], true)[1] === 'läuft rechts', Z.M1.n.toFixed(0));
  let b = basis(); b.draehte[0].b = 'F1:3'; b.draehte[1].b = 'F1:1'; n = H.pruefeNetz(b); Z = lauf(n, ['Q1']);
  ok('Zwei Außenleiter vertauscht: Linkslauf', Z.M1.n < -1400, Z.M1.n.toFixed(0));
  b = basis(); b.draehte.splice(0, 3, { a: 'L2', b: 'F1:1' }, { a: 'L3', b: 'F1:3' }, { a: 'L1', b: 'F1:5' }); n = H.pruefeNetz(b); Z = lauf(n, ['Q1']);
  ok('Alle drei zyklisch getauscht: weiter Rechtslauf', Z.M1.n > 1400);
  b = basis(); b.draehte.splice(1, 1); n = H.pruefeNetz(b); Z = lauf(n, ['Q1'], 1);
  ok('Außenleiter nicht angeschlossen: läuft nicht an', Math.abs(Z.M1.n) < 1 && Z.M1.phaseFehlt);
  b = basis(); b.draehte.pop(); n = H.pruefeNetz(b); Z = lauf(n, ['Q1']);
  ok('Schutzleiter fehlt: Meldung, Motor läuft', Z.M1.n > 1400 && /Schutzleiter/.test(H.motorMeldung(n, Z, n.teile[2], true)[1]));
  b = basis(); b.draehte.push({ a: 'K1:2', b: 'K1:4' }); n = H.pruefeNetz(b); Z = lauf(n, ['Q1'], 0.5);
  ok('Brücke hinter dem Schütz: Kurzschluss, Sicherung löst aus', Z.F1.grund === 'kurz' && Z.F1.ganz.includes(false));
  b = basis(); b.draehte.push({ a: 'L1', b: 'F1:3' }); n = H.pruefeNetz(b); Z = lauf(n, [], 0.2);
  ok('Kurzschluss vor den Sicherungen wird gemeldet', /vor den Sicherungen/.test(H.motorMeldung(n, Z, n.teile[2], true)[1]));
  console.log('Modell: Auto-Schaltplan und Editor rechnen dieselbe Schaltung');
  for (const [art, schuetz, an] of [['direkt', { netz: 'A' }, ['A']], ['wende', { netz: 'A', links: 'B' }, ['B']], ['wende', { netz: 'A', links: 'B' }, ['A', 'B']], ['sterndreieck', { netz: 'A', stern: 'B', dreieck: 'C' }, ['A', 'B']], ['sterndreieck', { netz: 'A', stern: 'B', dreieck: 'C' }, ['A', 'C']]]) {
    const a = H.pruefeAntrieb({ id: 'a1', schaltung: art, schuetz, schutz: { art: 'schalter' }, motor: H.MOTOREN[4] }, 1), z = H.neuerZustand(a);
    for (let i = 0; i < 40; i++) H.schritt(a, z, v => an.includes(v), 0.05, true);
    const f = H.pruefeNetz(H.netzliste(a, 160, 'a1.')), Zf = lauf(f, an, 2), mo = f.teile.find(t => t.art === 'motor').id;
    ok(`${art} mit ${an.join(' und ')}`, Math.abs(z.n - Zf[mo].n) < 1e-6 && Math.abs(Math.max(...[].concat(z.i)) - Zf[mo].i) < 1e-3, z.n.toFixed(0) + ' 1/min');
  }
  console.log('Modell: gespeicherten Plan prüfen');
  n = H.pruefeNetz({ teile: [{ id: 'F1', art: 'sicherung', x: 'x', y: 1e9 }, { id: 'F1', art: 'motor' }, { id: '<b>', art: 'motor' }, { id: 'Z', art: 'gibtsnicht' }], draehte: [{ a: 'L1', b: 'F1:1' }, { a: 'L1', b: 'F1:9' }, { a: 'X', b: 'L2' }, null] });
  ok('Unbekannte Teile, Klemmen und doppelte Namen fallen weg', n.teile.length === 1 && n.draehte.length === 1 && n.teile[0].x === 100);
  ok('Leerer oder kaputter Plan ergibt keinen Plan', H.pruefeNetz(null) === null && H.pruefeNetz({}) === null && H.pruefeNetz({ teile: [] }) === null);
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
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('valisTourSeen', '1'); } catch (e) {} });
  await page.goto('http://localhost:' + srv.address().port + '/index.html'); await w(3500);
  await page.evaluate(async () => {
    try { closeHub(); } catch (e) {}
    if (!window.epneuMode) toggleEpneuMode();
    await new Promise(r => setTimeout(r, 300));
    const ta = document.getElementById('code');
    ta.value = 'RECHTS := (S2 OR RECHTS) AND NOT S1 AND F1'; ta.dispatchEvent(new Event('input', { bubbles: true }));
    ['fbs-wrapper', 'circuit-editor-wrapper'].forEach(id => { if ((document.getElementById(id).style.display !== 'none') !== (id !== 'fbs-wrapper')) toggleWorkspaceView(id); });
  });
  await w(900);
  console.log('Browser: zeichnen mit der Maus');
  await page.locator('#ced-btn-haupt').click();
  ok('Knopf wechselt zum Hauptstromkreis', await page.locator('#hp-editor').isVisible() && !await page.locator('#ced-canvas-area').isVisible());
  const flaeche = () => page.locator('svg.hp-svg').boundingBox();
  const ziehen = async (x1, y1, x2, y2) => { await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 }); await page.mouse.move(x2, y2, { steps: 3 }); await page.mouse.up(); };
  const setze = async (art, x, y) => { const p = await page.locator(`[data-hp-neu="${art}"]`).boundingBox(), f = await flaeche(); await ziehen(p.x + 20, p.y + 8, f.x + x, f.y + y); };
  await setze('sicherung', 200, 175); await setze('schuetz', 200, 270);
  await page.locator('#hp-editor [data-e="variable"]').selectOption('RECHTS');
  await setze('motor', 200, 445);
  let r = await page.evaluate(() => Hauptplan.plan().teile.map(t => [t.id, t.art, t.x, t.y, t.variable || ''].join()));
  ok('Drei Bauteile liegen auf dem Raster', r.join(' ') === 'F1,sicherung,160,150, K1,schuetz,160,240,RECHTS M1,motor,160,400,', r.join(' '));
  // Mitte einer Klemme oder Punkt auf einer Schiene in Bildschirmkoordinaten
  const punkt = async (e, x) => { const f = await flaeche(); return page.evaluate(([e, x, f]) => { const k = document.querySelector(`[data-hp-klemme="${e}"]`); if (k) { const b = k.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; } return [f.x + x, f.y + Hauptstromkreis.PLAN_Y[e]]; }, [e, x, f]); };
  const draht = async (a, b, x) => { const p = await punkt(a, x), q = await punkt(b, x); await ziehen(p[0], p[1], q[0], q[1]); };
  for (const [a, b, x] of [['F1:1', 'L1', 160], ['F1:3', 'L2', 200], ['L3', 'F1:5', 240], ['F1:2', 'K1:1'], ['F1:4', 'K1:3'], ['F1:6', 'K1:5'], ['K1:2', 'M1:U1'], ['K1:4', 'M1:V1'], ['K1:6', 'M1:W1'], ['M1:PE', 'PE', 340]]) await draht(a, b, x);
  r = await page.evaluate(() => ({ n: Hauptplan.plan().draehte.length, frei: !!Hauptstromkreis.frei(), sym: iecSymMap.RECHTS, auto: _iecDoc().querySelectorAll('.circ-haupt [data-hp-linie]').length }));
  ok('Zehn Leitungen, Plan auch im Auto-Schaltplan, Schütz heißt -QA', r.n === 10 && r.frei && r.auto === 10 && /^-QA/.test(r.sym), JSON.stringify(r));
  console.log('Browser: Simulation');
  await page.evaluate(() => { spsState.F1 = true; if (!isSimulationActive) toggleSimulation(); }); await w(300);
  // Taster halten, bis die Simulation zwei Schritte gerechnet hat (auch auf einem langsamen Rechner)
  await page.evaluate(() => { const alt = Hauptstromkreis.nachLogik; window._schritte = 0; Hauptstromkreis.nachLogik = (...a) => { window._schritte++; return alt(...a); }; });
  const schritte = async n => { const z = await page.evaluate(() => window._schritte); await page.waitForFunction(x => window._schritte >= x, z + n); };
  const druecken = async k => { await page.evaluate(v => { spsState[v] = true; }, k); await schritte(2); await page.evaluate(v => { spsState[v] = false; }, k); await schritte(2); };
  const bis = async (f, ms = 6000) => { try { await page.waitForFunction(f, null, { timeout: ms }); return true; } catch (e) { return false; } };
  await druecken('S2');
  ok('Motor läuft rechts, Anzeige im Editor', await bis(() => Hauptstromkreis.zustaende().M1.n > 1400 && /läuft rechts/.test(document.querySelector('svg.hp-svg').textContent)));
  await druecken('S1'); await w(300);
  // zwei Leitungen am Motor löschen und vertauscht neu ziehen
  const waehle = async e => page.evaluate(e => { const p = Hauptplan.plan(), i = p.draehte.findIndex(d => d.a === e || d.b === e), l = Hauptplan.weg(p, p.draehte[i]), s = document.querySelector('svg.hp-svg').getBoundingClientRect(); return [s.x + l[0][0], s.y + (l[0][1] + l[1][1]) / 2]; }, e);
  for (const e of ['M1:U1', 'M1:V1']) { const p = await waehle(e); await page.mouse.click(p[0], p[1]); await page.keyboard.press('Delete'); }
  ok('Löschen mit Entf', await page.evaluate(() => Hauptplan.plan().draehte.length) === 8);
  await draht('K1:2', 'M1:V1'); await draht('K1:4', 'M1:U1');
  r = await page.evaluate(() => { const p = Hauptplan.plan(); return p.draehte.slice(-2).map(d => Hauptplan.weg(p, d)).map(l => l[1][1]); });
  ok('Gekreuzte Leitungen liegen nicht aufeinander', r[0] !== r[1], r.join());
  await druecken('S2');
  ok('Falsch verdrahtet: Motor läuft links', await bis(() => Hauptstromkreis.zustaende().M1.n < -1400));
  const fb = await page.evaluate(() => { const b = document.querySelector('svg.hp-svg [data-hp-pol="1"]').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.click(fb[0], fb[1]);
  ok('Klick auf eine Sicherung unterbricht sie, Meldung am Motor', await bis(() => !Hauptstromkreis.zustaende().F1.ganz[1] && /Außenleiter fehlt/.test(document.querySelector('svg.hp-svg').textContent)));
  await page.mouse.click(fb[0], fb[1]); await w(200);
  console.log('Browser: Abzweig, Verschieben, Rückgängig');
  await setze('schuetz', 340, 270); const vor = await page.evaluate(() => Hauptplan.plan().draehte.length);
  { const p = await punkt('K2:1'), q = await waehle('K1:1'); await ziehen(p[0], p[1], q[0], q[1]); }
  r = await page.evaluate(() => { const p = Hauptplan.plan(), k = p.teile.filter(t => t.art === 'knoten'); return { k: k.length, d: p.draehte.length, x: k[0] && k[0].x, an: k[0] && p.draehte.filter(d => [d.a, d.b].includes(k[0].id + ':k')).length }; });
  ok('Leitung auf Leitung ergibt einen Abzweig', r.k === 1 && r.d === vor + 2 && r.x === 160 && r.an === 3, JSON.stringify(r));
  { const b = await page.evaluate(() => { const s = document.querySelector('svg.hp-svg').getBoundingClientRect(), t = Hauptplan.plan().teile.find(t => t.id === 'K2'); return [s.x + t.x + 20, s.y + t.y + 14, t.x]; }); await ziehen(b[0], b[1], b[0] + 30, b[1]); ok('Bauteil verschieben, Leitung zieht mit', await page.evaluate(x => { const p = Hauptplan.plan(), t = p.teile.find(t => t.id === 'K2'), d = p.draehte[p.draehte.length - 1]; return t.x === x + 30 && Hauptplan.weg(p, d).some(q => q[0] === t.x); }, b[2])); }
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  ok('Rückgängig nimmt Verschieben, Leitung und Bauteil zurück', await page.evaluate(v => Hauptplan.plan().draehte.length === v && Hauptplan.plan().teile.length === 3, vor));
  console.log('Browser: Speichern, Drucken, Umbenennen, Antriebe übernehmen');
  r = await page.evaluate(() => { const st = JSON.parse(JSON.stringify(getFactoryStateObj().hauptstrom)); Hauptstromkreis.importieren(null); const leer = [Hauptstromkreis.frei(), Hauptplan.plan().teile.length, _iecDoc().querySelectorAll('.circ-haupt').length]; Hauptstromkreis.importieren(st); return { leer, gleich: JSON.stringify(Hauptstromkreis.exportieren()) === JSON.stringify(st), n: Hauptplan.plan().teile.length }; });
  ok('Speichern und Laden sind gleich', r.leer[0] === null && r.leer[1] === 0 && r.leer[2] === 0 && r.gleich && r.n === 3, JSON.stringify(r.leer));
  r = await page.evaluate(() => { const alt = Blatt.drucken; let h = ''; Blatt.drucken = x => { h = x; return true; }; ElektroplanBlatt.drucken(true); Blatt.drucken = alt; return { hs: /data-hp-linie/.test(h), klemmen: /data-hp-klemme/.test(h) }; });
  ok('Druck aus dem Editor enthält den Hauptstromkreis ohne Griffe', r.hs && !r.klemmen, JSON.stringify(r));
  r = await page.evaluate(() => { Hauptstromkreis.umbenennen('RECHTS', 'AUF'); const a = Hauptplan.plan().teile.find(t => t.id === 'K1').variable; Hauptstromkreis.umbenennen('AUF', 'RECHTS'); return a; });
  ok('Umbenennen zieht mit', r === 'AUF');
  await page.evaluate(() => Hauptstromkreis.setzen({ id: 'a1', name: '-MA1', schaltung: 'direkt', schuetz: { netz: 'RECHTS' }, schutz: { art: 'schalter', variable: 'F1' }, motor: Hauptstromkreis.MOTOREN[1] }));
  await page.locator('#hp-editor [data-hp="antriebe"]').click(); await w(200);
  r = await page.evaluate(() => ({ t: Hauptplan.plan().teile.map(t => t.art).join(), q: Hauptplan.plan().teile.find(t => t.art === 'motor').rechts }));
  ok('„Aus Antrieben“ übernimmt Schutz, Schütz und Motor', r.t === 'sicherung,schalter,schuetz,motor' && r.q === 'RECHTS', JSON.stringify(r));
  await page.evaluate(() => { spsState.S1 = false; }); await druecken('S2'); await bis(() => spsState.F1 && spsState.RECHTS, 2000);
  r = await bis(() => { const id = Hauptplan.plan().teile.find(t => t.art === 'motor').id; return Hauptstromkreis.zustaende()[id].n > 1400 && Hauptstromkreis.fuer2D('conveyor', spsState).RECHTS === true; });
  ok('Hilfskontakt des Motorschutzes und 2D-Anlage hängen am freien Plan', r);
  { const id = await page.evaluate(() => Hauptplan.plan().teile.find(t => t.art === 'schalter').id), k = page.locator(`#hp-editor [data-hp-teil="${id}"]`), b = await k.boundingBox();
    await page.mouse.click(b.x + b.width / 2 + 12, b.y + b.height / 2);
    ok('Motorschutzschalter im Editor mit einem Klick aus, Schütz fällt ab', await bis(() => !Hauptstromkreis.zustaende()[Hauptplan.plan().teile.find(t => t.art === 'schalter').id].ein && !spsState.RECHTS)); }
  console.log('Browser: Editor im eigenen Fenster');
  { const pop = page.waitForEvent('popup', { timeout: 5000 }); await page.click('.panel-abk-btn[data-panel="circuit-editor-wrapper"]'); const ex = await pop; await w(1200);
    const n0 = await page.evaluate(() => Hauptplan.plan().teile.length), q = await ex.locator('[data-hp-neu="relais"]').boundingBox();
    await ex.mouse.move(q.x + 20, q.y + 8); await ex.mouse.down(); await ex.mouse.move(q.x + 200, q.y + 60, { steps: 4 }); await ex.mouse.move(q.x + 330, q.y + 120, { steps: 4 }); await ex.mouse.up();
    ok('Bauteil lässt sich im eigenen Fenster setzen', await page.evaluate(n => Hauptplan.plan().teile.length === n + 1, n0));
    await ex.locator('#ced-btn-haupt').click(); const st = await ex.locator('#ced-canvas-area').isVisible(); await ex.locator('#ced-btn-haupt').click();
    ok('Umschalten im eigenen Fenster', st && await ex.locator('#hp-editor').isVisible());
    await ex.close({ runBeforeUnload: true }); await w(1500);
    ok('Zurück im Hauptfenster', await page.locator('#hp-editor').isVisible()); }
  await page.locator('#hp-editor [data-hp="leeren"]').click();
  ok('Nach dem Leeren gelten wieder die Antriebe', await page.evaluate(() => Hauptstromkreis.frei() === null && _iecDoc().querySelectorAll('.circ-haupt').length === 1 && _iecDoc().querySelectorAll('.circ-haupt [data-hp-teil]').length === 4 && Hauptstromkreis.zustaende().F1 === undefined));
  await page.locator('#ced-btn-haupt').click();
  ok('Zurück zum Steuerstromkreis', await page.locator('#ced-canvas-area').isVisible() && await page.locator('#ced-tool-wire').isVisible());
  const de = fs.readFileSync(path.join(WURZEL, 'sprache/en-woerter.js'), 'utf8'), q = fs.readFileSync(path.join(WURZEL, 'hauptplan.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
  const texte = [...q.matchAll(/f\('([^']+)'/g), ...q.matchAll(/title="([^"$]+)"/g), ...q.matchAll(/confirm\('([^']+)'/g), ...q.matchAll(/titel\('([^']+)'/g), ...q.matchAll(/<p>([^<]+)<\/p>/g), ...q.matchAll(/, '([a-zA-ZäöüÄÖÜ][^'<>=;:]{5,}[a-zäöü.…)])'\]/g)].map(m => m[1]).filter(s => !/^(230|400)/.test(s) && s !== 'Motor');
  const fehlt = texte.filter(s => !de.includes('"' + s + '"'));
  ok('Alle Texte haben eine englische Fassung', texte.length > 25 && !fehlt.length, texte.length + (fehlt.length ? ' fehlt: ' + fehlt.join(' | ') : ''));
  ok('Keine Fehler im Browser', !fehler.length, fehler.join(' | '));
  await browser.close(); srv.close();
}
(async () => {
  modell();
  if (!process.argv.includes('--modell')) await browserteil();
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  process.exit(schlecht ? 1 : 0);
})();
