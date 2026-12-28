// Prüfung des Hauptstromkreises (hauptstromkreis.js): Rechenmodell gegen von
// Hand gerechnete Werte, dann Dialog, Schaltplan, Schutz, 2D-Anlage, Druck und
// Speichern im Browser.
//
//   node pruefungen/hauptstromkreis-pruefung.js
//   node pruefungen/hauptstromkreis-pruefung.js --modell     (nur Modell, ohne Browser)
const http = require('http'), fs = require('fs'), path = require('path');
const H = require('../hauptstromkreis.js');
const WURZEL = path.join(__dirname, '..');
let gut = 0, schlecht = 0;
const ok = (n, g, d) => { console.log(`  ${g ? '✓' : '✗'} ${n}${d !== undefined && d !== '' ? '  (' + d + ')' : ''}`); g ? gut++ : schlecht++; };
const nah = (x, soll, tol) => Math.abs(x - soll) <= tol;

function modell() {
  const S = { netz: 'A', links: 'B', stern: 'B', dreieck: 'C' };
  const neu = o => { const a = H.pruefeAntrieb(Object.assign({ schuetz: S, motor: H.MOTOREN[1] }, o), 1); return { a, z: H.neuerZustand() }; };
  const lauf = (x, an, t) => { let max = 0; for (let k = 0; k < Math.round(t * 50); k++) { H.schritt(x.a, x.z, v => an.includes(v), 0.02, true); max = Math.max(max, ...x.z.i); } return max; };
  console.log('Modell: Direkteinschaltung 1,5 kW, 3,2 A');
  let x = neu({ last: 1 }), m = lauf(x, 'A', 3);
  ok('Rechtslauf mit Bemessungsdrehzahl bei voller Belastung', nah(x.z.n, 1445, 10), x.z.n.toFixed(0));
  ok('Bemessungsstrom in allen drei Außenleitern', x.z.i.every(i => nah(i, 3.2, 0.15)), x.z.i.map(i => i.toFixed(2)).join(' '));
  ok('Anlaufstrom rund 6 · In', nah(m / 3.2, 6, 0.4), (m / 3.2).toFixed(2));
  lauf(x, '', 4); ok('Schütz ab: Motor läuft aus und steht stromlos', x.z.n === 0 && Math.max(...x.z.i) === 0);
  H.schritt(x.a, x.z, () => true, 1, false); ok('Anlage aus: kein Strom', Math.max(...x.z.i) === 0 && x.z.n === 0);
  x = neu({ last: 1.5 }); let t = 0; while (!x.z.ausgeloest && t < 60) { lauf(x, 'A', 0.1); t += 0.1; }
  // 1,66 · In: 30 s · ln(1,66² / (1,66² − 1,3)) = 19 s, der Anlauf heizt etwas vor
  ok('150 % Belastung: thermische Auslösung nach rund 17 s', nah(t, 17, 2.5), t.toFixed(1) + ' s');
  ok('Motorschutzschalter hat dabei abgeschaltet', x.z.ausgeloest && x.z.grund === 'thermisch' && !x.z.schutzEin);
  ok('Hilfskontakt meldet die Auslösung', H.hilfskontakt(x.a, x.z) === false);
  x = neu({ last: 1 }); lauf(x, 'A', 90); ok('Volle Belastung im Dauerbetrieb löst nicht aus', !x.z.ausgeloest, x.z.waerme.toFixed(2));
  lauf(x, '', 1.5); lauf(x, 'A', 3); ok('… auch nicht bei einem warmen Wiederanlauf', !x.z.ausgeloest, x.z.waerme.toFixed(2));
  x = neu({}); x.z.sicherung[1] = false; lauf(x, 'A', 0.5);
  ok('Außenleiter fehlt: kein Anlauf, L1 und L3 mit √3/2 · 6 · In', x.z.n === 0 && x.z.i[1] === 0 && nah(x.z.i[0], 16.6, 0.4), x.z.i.map(i => i.toFixed(1)).join(' '));
  x = neu({}); lauf(x, 'A', 2); x.z.sicherung[1] = false; lauf(x, 'A', 1);
  ok('Außenleiter fällt im Lauf aus: Motor läuft weiter, Strom über In', x.z.n > 1300 && x.z.i[0] > 1.5 * 3.2, x.z.i[0].toFixed(1));
  for (let k = 0; k < 200 && !x.z.ausgeloest; k++) lauf(x, 'A', 0.1);
  ok('… und der Motorschutz löst aus', x.z.ausgeloest);
  ok('Rückstellen erst nach dem Abkühlen', H.schutzBedienen(x.a, x.z) === 'heiss' && (lauf(x, '', 15), H.schutzBedienen(x.a, x.z) === true) && !x.z.ausgeloest);
  console.log('Modell: Wendeschaltung');
  x = neu({ schaltung: 'wende' }); lauf(x, 'B', 2); ok('L1 und L3 getauscht: Linkslauf', x.z.n < -1400 && x.z.richtung === -1, x.z.n.toFixed(0));
  lauf(x, 'A', 3); ok('Umschalten: bremst ab und läuft rechts hoch', x.z.n > 1400);
  lauf(x, 'AB', 0.1); ok('Beide Schütze: Kurzschluss, Motorschutzschalter löst aus', x.z.grund === 'kurz' && !x.z.schutzEin);
  x = neu({ schaltung: 'wende', schutz: { art: 'relais' } }); lauf(x, 'AB', 0.1);
  ok('Mit Motorschutzrelais schmelzen die Sicherungen L1 und L3', x.z.sicherung.join() === 'false,true,false', x.z.sicherung.join());
  console.log('Modell: Stern-Dreieck 7,5 kW, 14,3 A');
  x = neu({ schaltung: 'sterndreieck', motor: H.MOTOREN[4], schutz: { art: 'relais' }, last: 0.5 });
  ok('Einstellwert im Strang 0,58 · In', nah(x.a.schutz.ir, 8.3, 0.05), x.a.schutz.ir);
  const iS = lauf(x, 'AB', 3); lauf(x, 'AC', 3);
  const y = neu({ schaltung: 'sterndreieck', motor: H.MOTOREN[4], last: 0.5 }), iD = lauf(y, 'AC', 3);
  ok('Anlaufstrom im Stern ein Drittel', nah(iD / iS, 3, 0.05), `${iS.toFixed(1)} A gegen ${iD.toFixed(1)} A`);
  ok('Dreieck: rechts, nahe Leerlaufdrehzahl', x.z.n > 1470 && x.z.richtung === 1, x.z.n.toFixed(0));
  lauf(x, 'ABC', 0.1); ok('Stern und Dreieck zugleich: Kurzschluss', x.z.grund === 'kurz');
  x = neu({ schaltung: 'sterndreieck', motor: H.MOTOREN[4] }); lauf(x, 'A', 1); ok('Nur Netzschütz: Motor bleibt stehen', x.z.n === 0);
  const r = H.pruefeAntrieb({ schaltung: 'x', motor: { P: -1, I: 'a' }, last: 9 }, 2);
  ok('Fehlerhafte gespeicherte Daten werden ersetzt', r.schaltung === 'direkt' && r.motor.I === 3.2 && r.last === 2 && r.name === '-MA2');
}

function server() {
  const typen = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(WURZEL, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(WURZEL) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': typen[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(rsp);
    }).listen(0, () => res(srv));
  });
}
async function browserteil() {
  const { chromium } = require('playwright');
  const srv = await server(), browser = await chromium.launch(), fehler = [];
  const page = await browser.newPage({ locale: 'de-DE', viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', e => fehler.push(String(e).slice(0, 300)));
  page.on('console', m => { if (/Hauptstromkreis/.test(m.text())) fehler.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('valisTourSeen', '1'); } catch (e) {} });
  await page.goto('http://localhost:' + srv.address().port + '/index.html'); await page.waitForTimeout(3500);
  const w = ms => page.waitForTimeout(ms);
  await page.evaluate(async () => {
    try { closeHub(); } catch (e) {}
    if (!window.epneuMode) toggleEpneuMode();
    await new Promise(r => setTimeout(r, 300));
    const ta = document.getElementById('code');
    ta.value = 'RECHTS := (S2 OR RECHTS) AND NOT S1 AND F1 AND NOT LINKS\nLINKS := (S3 OR LINKS) AND NOT S1 AND F1 AND NOT RECHTS'; ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await w(900);
  console.log('Browser: Dialog und Schaltplan');
  const vorher = await page.evaluate(() => ({ sym: iecSymMap.RECHTS, svg: _iecDoc().querySelectorAll('.circ-haupt').length, st: getFactoryStateObj().hauptstrom }));
  ok('Ohne Antrieb bleibt der Plan wie bisher', /^-KF/.test(vorher.sym) && !vorher.svg && vorher.st === null, vorher.sym);
  await page.evaluate(() => Hauptstromkreis.umschalten());
  const box = page.locator('.hs-dialog');
  ok('Erstes Einschalten öffnet den Dialog', await box.count() === 1);
  await box.locator('[data-f="schaltung"]').selectOption('wende');
  await box.locator('[data-a="ok"]').click();
  ok('Fehlende Schütze werden gemeldet', /Ausgang/.test(await box.locator('[data-hs-fehler]').textContent()));
  await box.locator('[data-f="s_netz"]').selectOption('RECHTS'); await box.locator('[data-f="s_links"]').selectOption('RECHTS');
  await box.locator('[data-a="ok"]').click(); ok('Zweimal derselbe Ausgang wird abgelehnt', await box.count() === 1);
  await box.locator('[data-f="s_links"]').selectOption('LINKS'); await box.locator('[data-f="variable"]').selectOption('F1');
  await box.locator('[data-a="ok"]').click(); await w(400);
  let r = await page.evaluate(() => { const c = _iecDoc().getElementById('circuit-content'); return { n: c.querySelectorAll('.circ-haupt').length, r: iecSymMap.RECHTS, l: iecSymMap.LINKS, k: [...c.querySelectorAll('.circ-haupt [data-hs-kontakt]')].map(e => e.getAttribute('data-hs-kontakt')).join(), sp: [...c.querySelectorAll('.circ-hs-spiegel')].map(e => e.firstChild.nodeValue), ct: componentTypes.F1 }; });
  ok('Hauptstromkreis gezeichnet, Schütze heißen -QA', r.n === 1 && /^-QA/.test(r.r) && /^-QA/.test(r.l), r.k);
  ok('Spulen verweisen auf die Hauptkontakte', r.sp.length === 2 && /1–6: -MA/.test(r.sp[0]), r.sp.join(' | '));
  ok('Hilfskontakt ist ein rastender Kontakt', r.ct === 'schalter', r.ct);
  console.log('Browser: Simulation');
  // Taster halten, bis die Simulation zwei Schritte gerechnet hat (auch auf einem langsamen Rechner)
  await page.evaluate(() => { const alt = Hauptstromkreis.nachLogik; window._schritte = 0; Hauptstromkreis.nachLogik = (...a) => { window._schritte++; return alt(...a); }; });
  const schritte = async n => { const z = await page.evaluate(() => window._schritte); await page.waitForFunction(x => window._schritte >= x, z + n); };
  const druecken = async k => { await page.evaluate(v => { spsState[v] = true; }, k); await schritte(2); await page.evaluate(v => { spsState[v] = false; }, k); await schritte(2); };
  await page.evaluate(() => { if (!isSimulationActive) toggleSimulation(); }); await w(200);
  await druecken('S2'); await w(1500);
  r = await page.evaluate(() => { const c = _iecDoc().getElementById('circuit-content'); return { n: Hauptstromkreis.zustand('a1').n, f: spsState.F1, t: c.querySelector('.circ-haupt').textContent, heiss: c.querySelectorAll('[data-hs-an="1"]').length }; });
  ok('Rechtslauf im Plan', r.n > 1400 && r.f === true && /läuft rechts/.test(r.t) && r.heiss > 5, r.n.toFixed(0));
  r = await page.evaluate(() => { const s = t => Hauptstromkreis.fuer2D(t, spsState); return [s('rolltor').RECHTS, s('rolltor').LINKS, s('stacklight') === spsState]; });
  ok('2D-Anlage folgt der Drehrichtung des Motors', r[0] === true && r[1] === false && r[2] === true, r.join());
  await druecken('S1'); await w(200); await druecken('S3'); await w(2200);
  r = await page.evaluate(() => [Hauptstromkreis.zustand('a1').n, Hauptstromkreis.fuer2D('rolltor', spsState).LINKS]);
  ok('Linkslauf', r[0] < -1400 && r[1] === true, r[0].toFixed(0));
  await page.evaluate(() => { const g = [..._iecDoc().querySelectorAll('.circ-haupt [data-hs-kontakt^="-FC"]')][0]; g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await w(400);
  r = await page.evaluate(() => [spsState.F1, spsState.LINKS, Hauptstromkreis.zustand('a1').schutzEin]);
  ok('Motorschutzschalter aus: Hilfskontakt schaltet das Schütz ab', r[0] === false && r[1] === false && r[2] === false, r.join());
  await page.evaluate(() => { const g = _iecDoc().querySelector('.circ-haupt [data-hp-pol="1"]'); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await w(200);
  ok('Sicherung lässt sich unterbrechen', await page.evaluate(() => Hauptstromkreis.zustand('a1').sicherung[1] === false));
  console.log('Browser: Speichern, Drucken, Umbenennen, Englisch');
  r = await page.evaluate(() => { const st = JSON.parse(JSON.stringify(getFactoryStateObj().hauptstrom)); Hauptstromkreis.importieren(null); const leer = [Hauptstromkreis.antriebe().length, _iecDoc().querySelectorAll('.circ-haupt').length, iecSymMap.RECHTS]; Hauptstromkreis.importieren(st); return { leer, wieder: JSON.stringify(Hauptstromkreis.exportieren()) === JSON.stringify(st), n: _iecDoc().querySelectorAll('.circ-haupt').length }; });
  ok('Projekt ohne Antriebe räumt auf', r.leer[0] === 0 && r.leer[1] === 0 && /^-KF/.test(r.leer[2]), r.leer.join());
  ok('Speichern und Laden sind gleich', r.wieder && r.n === 1);
  r = await page.evaluate(() => { const l = SchaltplanBlatt.blaetter({}); const h = l.filter(b => b.titel === 'Hauptstromkreis'); return { h: h.length, svg: h[0] && /circ-haupt/.test(h[0].inhalt) && !/data-hs-an="1"[^>]*circuit-active/.test(h[0].inhalt), rest: l.filter(b => b.titel === 'Stromlaufplan').some(b => /circ-haupt/.test(b.inhalt)) }; });
  ok('Druck: Hauptstromkreis auf eigenem Blatt, nicht im Steuerstromkreis', r.h === 1 && r.svg && !r.rest, JSON.stringify(r));
  await page.evaluate(() => Hauptstromkreis.umbenennen('RECHTS', 'AUF'));
  ok('Umbenennen zieht mit', await page.evaluate(() => { const g = Hauptstromkreis.antriebe()[0].schuetz.netz === 'AUF'; Hauptstromkreis.umbenennen('AUF', 'RECHTS'); return g; }));
  const de = await page.evaluate(() => fetch('sprache/en-woerter.js').then(x => x.text()));
  const quelle = fs.readFileSync(path.join(WURZEL, 'hauptstromkreis.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
  const texte = [...quelle.matchAll(/'([^'\n]{4,}?)'/g)].map(m => m[1]).filter(s => /[äöüß]|\b(der|die|das|ist|nicht|läuft)\b/i.test(s) && !/[<=;{]/.test(s) && /[A-ZÄÖÜa-z] ?/.test(s) && !/^(ausgeloest|waerme)/.test(s));
  const fehlt = texte.filter(s => !de.includes('"' + s + '"'));
  ok('Alle Texte haben eine englische Fassung', texte.length > 10 && !fehlt.length, texte.length + (fehlt.length ? ' fehlt: ' + fehlt.join(' | ') : ''));
  ok('Keine Fehler im Browser', !fehler.length, fehler.join(' | '));
  await browser.close(); srv.close();
}
(async () => {
  modell();
  if (!process.argv.includes('--modell')) await browserteil();
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  process.exit(schlecht ? 1 : 0);
})();
