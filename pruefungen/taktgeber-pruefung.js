const { chromium } = require('playwright');
// Taktgeber TAKTGEBER(EN, T_EIN[, T_AUS]) (LOGO!-Sonderfunktion Asynchroner
// Impulsgeber, Christoph 03.12.2026): solange EN = 1, ist OUT erst T_EIN an,
// dann T_AUS aus, im Wechsel; EN = 0 setzt zurück. Ablauf, Editor, Logikplan,
// FUP wie in TIA gebaut (zwei TON), SCL, LOGO!, Auto-Schaltplan, Steckaufbau,
// Elektroplan.
//
//   node pruefungen/taktgeber-pruefung.js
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
const ok = (n, g, d) => { console.log(`  ${g ? '✓' : '✗'} ${n}${d !== undefined && d !== '' && !g ? '  (' + d + ')' : ''}`); g ? gut++ : schlecht++; };

(async () => {
  const srv = await server();
  const browser = await chromium.launch();
  const url = 'http://localhost:' + srv.address().port + '/index.html';
  const fehler = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', e => fehler.push(String(e).slice(0, 300)));
  page.on('dialog', d => d.accept());
  await page.addInitScript(() => { try { localStorage.setItem('valisTourSeen', '1'); localStorage.setItem('valisLang', 'de'); } catch (e) {} });
  await page.goto(url); await page.waitForTimeout(3500);
  const w = ms => page.waitForTimeout(ms);
  await page.evaluate(() => { try { closeHub(); } catch (e) {} });


  console.log('Ablauf');
  const lauf = await page.evaluate(() => {
    const takt = (code, en) => {
      const p = parseToGraph(code); const f = new Function('state', 'deltaMs', 'timers', p.jsCompiledCode);
      const state = {}, timers = {}; let s = '';
      en.forEach(e => { state.EN = !!e; f(state, 100, timers); s += state.L ? 1 : 0; });
      return { s, p };
    };
    const a = takt('L := TAKTGEBER(EN, 0.3, 0.2)', [1,1,1,1,1,1,1,1,1,1,1,0,0,1,1,1]);
    const b = takt('L := TAKTGEBER(EN, 0.2)', [1,1,1,1,1,1,1,1]);
    const n = a.p.graph.nodes.get('TAKTGEBER_L') || {};
    return { a: a.s, b: b.s, typ: n.type, pt: n.pt, pt2: n.pt2, b2: (b.p.graph.nodes.get('TAKTGEBER_L') || {}).pt2, label: n.label };
  });
  ok('Baustein TAKTGEBER mit T_EIN und T_AUS', lauf.typ === 'TAKTGEBER' && lauf.pt === 0.3 && lauf.pt2 === 0.2, JSON.stringify(lauf));
  ok('Beginnt mit an: 3 Takte an, 2 aus, im Wechsel', lauf.a.slice(0, 11) === '11100111001', lauf.a);
  ok('EN = 0 schaltet aus, danach beginnt der Takt von vorn', lauf.a.slice(11) === '00111', lauf.a);
  ok('Ohne T_AUS gleichmäßig', lauf.b === '11001100' && lauf.b2 === 0.2, lauf.b);

  console.log('Prüfung im Editor');
  const fehlerzeilen = async c => { await page.evaluate(c => { const ta = document.getElementById('code'); ta.value = c; ta.dispatchEvent(new Event('input', { bubbles: true })); }, c); await w(1200); return page.evaluate(() => [...window._collectAllErrors()]); };
  for (const c of ['BLINK := TAKTGEBER(STOERUNG, 0.5)', 'BLINK := TAKTGEBER(STOERUNG, 1.0, 0.5)', 'BLINK := TAKTGEBER(S1 AND NOT S2, 1.0, 0.5; TAKT)\nLAMPE := BLINK'])
    ok('ohne Fehler im Editor: ' + c.replace(/\n/g, ' / '), (await fehlerzeilen(c)).length === 0);
  const ex = await page.evaluate(() => ['L := TAKTGEBER(A)', 'L := TAKTGEBER(A, 1, 2, 3)', 'L := TAKTGEBER(A, 0)', 'L := C && TAKTGEBER(A, 1)'].map(c => { const r = window._explainError(c); return r ? r.title : null; }));
  ok('TAKTGEBER ohne Zeit wird gemeldet', /TAKTGEBER/.test(ex[0] || ''), ex[0]);
  ok('TAKTGEBER mit vier Argumenten wird gemeldet', /TAKTGEBER/.test(ex[1] || ''), ex[1]);
  ok('TAKTGEBER mit Zeit 0 wird gemeldet', /TAKTGEBER/.test(ex[2] || ''), ex[2]);
  ok('TAKTGEBER mitten im Ausdruck wird gemeldet', !!ex[3], ex[3]);
  const hl = await page.evaluate(() => { const ta = document.getElementById('code'); ta.value = 'L := TAKTGEBER(A, 0.5)'; ta.dispatchEvent(new Event('input', { bubbles: true })); return document.getElementById('highlighting-content').innerHTML; });
  ok('Hervorhebung als Baustein', /token func">TAKTGEBER</.test(hl), hl.slice(0, 200));
  const doku = await page.evaluate(() => ({ leg: !!document.querySelector('[data-leg-ext-panel="weitere"] code[data-glossary="TAKTGEBER"]'), en: !!(window.i18n && JSON.stringify(window.i18n).includes('Clock pulse')) }));
  ok('Beschreibung hinter „Weitere“ (DE/EN)', doku.leg && doku.en, JSON.stringify(doku));

  console.log('Logikplan, FUP, LOGO!, SCL');
  const v = await page.evaluate(async () => {
    const warte = ms => new Promise(r => setTimeout(r, ms));
    const fw = document.getElementById('fbs-wrapper'); if (fw && fw.style.display === 'none') { try { toggleWorkspaceView('fbs-wrapper'); } catch (e) {} }
    const ta = document.getElementById('code'); ta.value = 'WARN := TAKTGEBER(STOERUNG, 1.0, 0.5)'; ta.dispatchEvent(new Event('input', { bubbles: true }));
    await warte(900);
    const fbs = (typeof _fbsDoc === 'function' ? _fbsDoc() : document);
    const blk = fbs.querySelector('g[data-node-id="TAKTGEBER_WARN"]');
    const plan = blk ? [...blk.querySelectorAll('text')].map(t => t.textContent) : [];
    window.fbsFupMode = true;
    try { window._fupRender(currentGraph); } catch (e) { return { fehler: String(e) }; }
    const svg = fbs.getElementById('fup-norm-svg');
    const fup = svg ? [...svg.querySelectorAll('text')].map(t => t.textContent) : [];
    window.fbsFupMode = false;
    const m = Logo.aktuell();
    const logo = { typen: m.bausteine.map(b => b.typ), stufe: m.passt.stufe, zeilen: Logo.zeilen(m).map(z => z.text).join(' | '), gruende: JSON.stringify(m.passt) };
    try { window.exportSCL(); } catch (e) {}
    const scl = (window._sclTabContent || {}).scl || '';
    try { document.querySelectorAll('.modal, .scl-modal').forEach(m => m.style.display = 'none'); } catch (e) {}
    // LOGO!-Simulation gleich VALIS
    const p = parseToGraph(ta.value); const f = new Function('state', 'deltaMs', 'timers', p.jsCompiledCode);
    const state = {}, timers = {}, z = Logo.neuerZustand(); let gleich = true, folge = '';
    for (let i = 0; i < 60; i++) { const e = { STOERUNG: !(i >= 35 && i < 40) }; Object.assign(state, e); f(state, 100, timers); const la = Logo.zyklus(m, z, e, 100); folge += state.WARN ? 1 : 0; if (!!la.WARN !== !!state.WARN) gleich = false; }
    return { plan, fup, logo, scl, gleich, folge };
  });
  ok('Logikplan: Kasten Takt (1s/0.5s)', (v.plan || []).some(x => /Takt/.test(x)), JSON.stringify(v.plan || v));
  ok('FUP: wie in TIA gebaut (zwei TON, &, Instanzen _EIN/_AUS)', (v.fup || []).filter(x => x === 'TON').length === 2 && (v.fup || []).includes('&') && (v.fup || []).some(x => /"WARN_EIN"\.Q/.test(x)) && !(v.fup || []).includes('TAKTGEBER'), (v.fup || []).join(' ').slice(0, 300));
  ok('LOGO!: Asynchroner Impulsgeber mit En, Inv, TH, TL', v.logo && /Asynchroner Impulsgeber/.test(v.logo.zeilen) && /En ← /.test(v.logo.zeilen) && /TH/.test(v.logo.zeilen) && /TL/.test(v.logo.zeilen) && v.logo.stufe !== 'nicht', JSON.stringify(v.logo).slice(0, 500));
  ok('LOGO!: taktet gleich wie VALIS', v.gleich, v.folge);
  ok('SCL: zwei TON, die sich gegenseitig zurücksetzen', /"_T_TAKT1_AUS"\.TON\(IN := "_T_TAKT1_EIN"\.Q, PT := T#500ms\)/.test(v.scl) && /"_T_TAKT1_EIN"\.TON\(IN := \(.*STOERUNG.*\) AND NOT "_T_TAKT1_AUS"\.Q, PT := T#1000ms\)/.test(v.scl) && /#WARN := \(.*STOERUNG.*\) AND NOT "_T_TAKT1_EIN"\.Q;/.test(v.scl), v.scl.split('\n').filter(l => /WARN|TAKT/.test(l)).join(' / ').slice(0, 600));

  console.log('Relais-Ansichten (E-Pneu)');
  await page.evaluate(() => { if (!window.epneuMode) toggleEpneuMode(); });
  await w(400);
  await page.evaluate(() => { const ta = document.getElementById('code'); ta.value = 'WARN := TAKTGEBER(STOERUNG, 1.0, 0.5)\nLAMPE := WARN'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
  await w(1500);
  const sp = await page.evaluate(() => {
    const cc = _iecDoc().getElementById('circuit-content');
    const spulen = [...cc.querySelectorAll('[data-iec-role="coil"]')].filter(e => /WARN/.test(e.getAttribute('data-iec-id')));
    const k = cc.querySelector('[data-iec-role="contact"][data-ctype="taktgeber"]');
    return { typen: spulen.map(e => e.getAttribute('data-ctype')), polys: spulen.map(e => e.querySelectorAll('polyline').length), kontakt: !!k, bogen: k ? k.querySelectorAll('path').length : -1 };
  });
  ok('Auto-Schaltplan: Spule mit Takt im Feld', sp.typen.includes('taktgeber') && sp.polys.some(n => n > 0), JSON.stringify(sp));
  ok('Auto-Schaltplan: Kontakt des Taktgebers schaltet die Lampe, ohne Verzögerungsbogen', sp.kontakt && sp.bogen === 0, JSON.stringify(sp));
  await page.evaluate(() => { if (!isSimulationActive) toggleSimulation(); }); await w(300);
  await page.evaluate(() => setTaster('STOERUNG', true));
  const folge = [];
  for (let i = 0; i < 8; i++) { await w(250); folge.push(await page.evaluate(() => spsState.LAMPE ? 1 : 0)); }
  await page.evaluate(() => setTaster('STOERUNG', false)); await w(300);
  const ausNach = await page.evaluate(() => !spsState.LAMPE);
  await page.evaluate(() => { if (isSimulationActive) toggleSimulation(); });
  ok('Simulation: Lampe blinkt, solange STOERUNG ansteht', folge.includes(1) && folge.includes(0) && folge[0] === 1, folge.join(''));
  ok('Simulation: ohne STOERUNG aus', ausNach);
  await page.evaluate(() => toggleWorkspaceView('festo-wrapper'));
  await w(1500);
  const st = await page.evaluate(() => {
    const svg = _festoDoc().getElementById('festo-svg');
    const fn = [...svg.querySelectorAll('[data-festo-zr-funktion]')].map(t => t.textContent);
    const fk = svg.querySelector('[data-festo-fiktiv="taktgeber"]');
    const zt = [...svg.querySelectorAll('[data-festo-zr-zeiten]')].map(t => t.textContent);
    const asg = window._festoLastAssignments || {};
    const slot = Object.keys(asg).find(k => /^Z/.test(k) && asg[k] && /WARN/.test(asg[k]));
    return { asg, slot, fn, zt, fiktiv: !!fk, titel: fk && fk.querySelector('title') ? fk.querySelector('title').textContent : '' };
  });
  ok('Steckaufbau: auf dem Zeitrelais, Funktion Takt', !!st.slot && st.fn.includes('Funktion Takt'), JSON.stringify(st).slice(0, 400));
  ok('Steckaufbau: rot „gibt es so nicht“ mit Erklärung', st.fiktiv && /162243/.test(st.titel) && /Takt/.test(st.titel), st.titel);
  ok('Steckaufbau: beide Zeiten stehen am Relais', st.zt.some(t => /ein 1 s · aus 0,5 s/.test(t)), JSON.stringify(st.zt));
  await page.evaluate(() => toggleWorkspaceView('festo-wrapper'));

  console.log('Elektroplan');
  const ced = await page.evaluate(async () => {
    const warte = ms => new Promise(r => setTimeout(r, ms));
    const ta = document.getElementById('code');
    const out = {};
    for (const c of ['WARN := TAKTGEBER(STOERUNG, 1.0, 0.5)\nLAMPE := WARN', 'WARN := TAKTGEBER(STOERUNG, 0.5)']) {
      ta.value = c; ta.dispatchEvent(new Event('input', { bubbles: true })); await warte(700);
      window.cedGenerateFromCode(); await warte(250);
      const ST = window._cedState;
      const k = ST.components.find(k => k.type === 'timer_taktgeber');
      out[c] = { teile: ST.components.map(k => k.type + ':' + (k.varName || '')).join(', '), code: window.cedGenerateCode(true).trim(), t1: k ? k.timerTime : null, t2: k ? k.timerTime2 : null, kf: k ? k.normPrefix : '' };
    }
    out.palette = !!window._cedDoc().querySelector('.ced-pal-item[data-ctype="timer_taktgeber"]');
    return out;
  });
  const c1 = ced['WARN := TAKTGEBER(STOERUNG, 1.0, 0.5)\nLAMPE := WARN'], c2 = ced['WARN := TAKTGEBER(STOERUNG, 0.5)'];
  ok('Elektroplan: Taktgeber statt Programmbaustein', /timer_taktgeber:WARN/.test(c1.teile) && !/baustein/.test(c1.teile), c1.teile);
  ok('Elektroplan: Zeiten übernommen, -KF', c1.t1 === 1 && c1.t2 === 0.5 && /KF/.test(c1.kf), JSON.stringify(c1));
  ok('Elektroplan: Rundlauf behält TAKTGEBER(EN, T_EIN, T_AUS)', /WARN := TAKTGEBER\(STOERUNG, 1, 0\.5\)/.test(c1.code), c1.code);
  ok('Elektroplan: Rundlauf gleichmäßig mit einer Zeit', /WARN := TAKTGEBER\(STOERUNG, 0\.5\)/.test(c2.code), JSON.stringify(c2));
  ok('Elektroplan: Palette hat den Taktgeber', ced.palette);

  ok('keine Seitenfehler', fehler.length === 0, fehler.join(' | '));
  console.log(`\n${gut} gut, ${schlecht} schlecht`);
  await browser.close(); srv.close();
  process.exit(schlecht ? 1 : 0);
})();
