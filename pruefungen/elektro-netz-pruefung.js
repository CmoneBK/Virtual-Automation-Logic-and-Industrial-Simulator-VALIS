// Prüfung des Rechenkerns für elektrische Netze (elektro-netz.js) gegen von
// Hand gerechnete Werte: Gleichstrom, Wechselstrom, Drehstrom, Halbleiter.
//
//   node pruefungen/elektro-netz-pruefung.js        (ohne Browser)
const N = require('../elektro-netz.js'), { C } = N;
let gut = 0, schlecht = 0;
const ok = (n, g, d) => { console.log(`  ${g ? '✓' : '✗'} ${n}${d !== undefined ? '  (' + d + ')' : ''}`); g ? gut++ : schlecht++; };
const nahe = (n, ist, soll, tol) => ok(`${n} = ${soll}`, Math.abs(ist - soll) <= (tol || Math.abs(soll) * 0.001 + 1e-6), typeof ist === 'number' ? +ist.toFixed(5) : ist);
const R = (a, b, r) => ({ a, b, g: 1 / r });

console.log('Gleichstrom');
{
  const U = N.gleich({ fest: [['P', 24], ['M', 0]], zweige: [R('P', 'x', 100), R('x', 'M', 220), R('x', 'M', 330), R('frei1', 'frei2', 10)] });
  nahe('Gemischte Schaltung, U23 (24 V, 100 Ω + 220 ∥ 330 Ω)', U.get('x'), 24 * 132 / 232);
  ok('Freier Knoten fehlt im Ergebnis', !U.has('frei1'));
  const Q = N.gleich({ fest: [['-', 0]], quellen: [{ p: '+', m: '-', u: 12, ri: 0.5 }], zweige: [R('+', '-', 5.5)] });
  nahe('Klemmenspannung bei Ri = 0,5 Ω und 5,5 Ω Last', Q.get('+'), 11);
  nahe('Ersatzwiderstand 100 Ω + 220 ∥ 330 Ω', N.widerstand([R('a', 'x', 100), R('x', 'b', 220), R('x', 'b', 330)], 'a', 'b'), 232);
  ok('Keine Verbindung: unendlich', N.widerstand([R('a', 'x', 100)], 'a', 'b') === Infinity);
  ok('Gleicher Punkt: 0 Ω', N.widerstand([], 'a', 'a') === 0);
}
console.log('Wechselstrom');
{
  const f = 50, r = 100, l = 0.5, c = 10e-6;
  const xl = 2 * Math.PI * f * l, xc = 1 / (2 * Math.PI * f * c), z = Math.hypot(r, xl - xc);
  const zw = [{ a: 'L', b: 'x', g: N.leitwert.r(r) }, { a: 'x', b: 'y', g: N.leitwert.l(l, f) }, { a: 'y', b: 'N', g: N.leitwert.c(c, f) }];
  const U = N.wechsel({ fest: [['L', 230], ['N', 0]], zweige: zw });
  const i = N.zweigstrom(zw[0], U);
  nahe('R-L-C in Reihe: Strom', C.betrag(i), +(230 / z).toFixed(5));
  nahe('Phasenlage (kapazitiv, Strom eilt vor)', C.winkel(i), +(Math.atan((xc - xl) / r) * 180 / Math.PI).toFixed(3), 0.01);
  nahe('Spannung an der Spule', C.betrag(C.minus(U.get('x'), U.get('y'))), +(230 / z * xl).toFixed(3), 0.01);
  const fr = 1 / (2 * Math.PI * Math.sqrt(l * c));
  const zr = [{ a: 'L', b: 'x', g: N.leitwert.r(r) }, { a: 'x', b: 'y', g: N.leitwert.l(l, fr) }, { a: 'y', b: 'N', g: N.leitwert.c(c, fr) }];
  const Ur = N.wechsel({ fest: [['L', 230], ['N', 0]], zweige: zr });
  nahe('Resonanz: nur R begrenzt den Strom', C.betrag(N.zweigstrom(zr[0], Ur)), 2.3, 1e-4);
  const p = N.leistung(C.neu(230), C.polar(2, -60));
  nahe('Wirkleistung 230 V, 2 A, 60°', p.P, 230); nahe('Blindleistung (induktiv positiv)', p.Q, 398.372, 0.01); nahe('cos φ', p.cosphi, 0.5);
  const q = N.wechsel({ fest: [['N', 0]], quellen: [{ p: 'L', m: 'N', u: C.polar(230, 30), ri: 10 }], zweige: [{ a: 'L', b: 'N', g: 1 / 13 }] });
  nahe('Quelle mit Innenwiderstand: Betrag', C.betrag(q.get('L')), 130); nahe('… und Winkel', C.winkel(q.get('L')), 30);
}
console.log('Drehstrom');
{
  const D = N.drehstrom(230), fest = Object.entries(D);
  nahe('Außenleiterspannung', C.betrag(C.minus(D.L1, D.L2)), 398.372, 0.01);
  const stern = (r1, r2, r3) => [R('L1', 'S', r1), R('L2', 'S', r2), R('L3', 'S', r3)];
  let U = N.wechsel({ fest, zweige: stern(100, 100, 100) });
  nahe('Stern symmetrisch: Sternpunkt spannungsfrei', C.betrag(U.get('S')), 0, 1e-6);
  // Neutralleiter fehlt, 23 Ω / 230 Ω / Strang 3 offen: Reihenschaltung an 398,4 V
  U = N.wechsel({ fest, zweige: stern(23, 230, 1e12) });
  nahe('Neutralleiter fehlt: kleine Last bekommt zu viel', C.betrag(C.minus(D.L2, U.get('S'))), 398.372 * 230 / 253, 0.05);
  nahe('… große Last zu wenig', C.betrag(C.minus(D.L1, U.get('S'))), 398.372 * 23 / 253, 0.05);
  // Neutralleiterstrom bei 10 A / 5 A / 5 A ohmsch: 5 A
  const mitN = [R('L1', 'N', 23), R('L2', 'N', 46), R('L3', 'N', 46)];
  U = N.wechsel({ fest, zweige: mitN });
  nahe('Neutralleiterstrom 10/5/5 A', C.betrag(mitN.reduce((s, z) => C.plus(s, N.zweigstrom(z, U)), 0)), 5, 1e-6);
  const dr = [R('L1', 'L2', 100), R('L2', 'L3', 100), R('L3', 'L1', 100)];
  U = N.wechsel({ fest, zweige: dr });
  nahe('Dreieck: Leiterstrom = √3 · Strangstrom', C.betrag(C.minus(N.zweigstrom(dr[0], U), N.zweigstrom(dr[2], U))), 6.9, 1e-4);
  ok('Drehfeld L1 L2 L3 rechts', N.drehfeld(D.L1, D.L2, D.L3) === 'rechts');
  ok('Drehfeld L2 L3 L1 rechts', N.drehfeld(D.L2, D.L3, D.L1) === 'rechts');
  ok('Zwei Außenleiter getauscht: links', N.drehfeld(D.L3, D.L2, D.L1) === 'links');
  ok('Ein Außenleiter fehlt: kein Drehfeld', N.drehfeld(D.L1, D.L2, 0) === null || N.drehfeld(D.L1, D.L2, C.mal(0.5, C.plus(D.L1, D.L2))) === null);
  ok('Spannungslos: kein Drehfeld', N.drehfeld(0, 0, 0) === null);
}
console.log('Halbleiter');
{
  const led = { typ: 'led_rot', a: 'x', b: 'M' };
  let U = N.gleich({ fest: [['P', 12], ['M', 0]], zweige: [R('P', 'x', 505)], halbleiter: [led] });
  nahe('Rote LED an 12 V mit 505 Ω: Flussspannung', U.get('x'), 1.9, 0.01);
  nahe('… Strom 20 mA', N.halbleiterStrom(led, U), 0.02, 0.0001);
  U = N.gleich({ fest: [['P', 12], ['M', 0]], zweige: [R('P', 'x', 505)], halbleiter: [{ typ: 'led_rot', a: 'M', b: 'x' }] });
  nahe('LED falsch herum: volle Spannung in Sperrrichtung', U.get('x'), 12, 0.001);
  for (const [u, r] of [[230, 1], [1000, 0.1], [0.3, 100], [-50, 10]]) {
    const V = N.gleich({ fest: [['P', u], ['M', 0]], zweige: [R('P', 'x', r)], halbleiter: [{ typ: 'diode', a: 'x', b: 'M' }] });
    ok(`Diode an ${u} V über ${r} Ω: Kirchhoff stimmt`, V && Math.abs((u - V.get('x')) / r - N.halbleiterStrom({ typ: 'diode', a: 'x', b: 'M' }, V)) < 1e-3 * Math.max(0.01, Math.abs(u / r)), V && V.get('x').toFixed(3) + ' V');
  }
  const z = { typ: 'z', uz: 5.1, a: 'M', b: 'x' };
  for (const uq of [9, 12, 24]) {
    U = N.gleich({ fest: [['P', uq], ['M', 0]], zweige: [R('P', 'x', 470)], halbleiter: [z] });
    nahe(`Z-Diode 5,1 V an ${uq} V stabilisiert`, U ? U.get('x') : NaN, 5.1, 0.12);
  }
  U = N.gleich({ fest: [['P', 3], ['M', 0]], zweige: [R('P', 'x', 470)], halbleiter: [z] });
  nahe('Z-Diode unterhalb der Durchbruchspannung sperrt', U.get('x'), 3, 0.02);
  const T = { typ: 'npn', c: 'c', b: 'b', e: 'M' };
  const schalter = ub => N.gleich({ fest: [['P', 12], ['S', ub], ['M', 0]], zweige: [R('P', 'c', 120), R('S', 'b', 1000)], halbleiter: [T] });
  U = schalter(5);
  ok('Transistor durchgeschaltet: U_CE unter 0,3 V', U && U.get('c') < 0.3 && U.get('c') > 0, U && U.get('c').toFixed(3));
  ok('… U_BE 0,6 bis 0,9 V', U && U.get('b') > 0.6 && U.get('b') < 0.9, U && U.get('b').toFixed(3));
  U = schalter(0);
  nahe('Transistor gesperrt: U_CE', U.get('c'), 12, 0.001);
  U = N.gleich({ fest: [['P', 12], ['S', 5], ['M', 0]], zweige: [R('P', 'c', 120), R('S', 'b', 430000)], halbleiter: [T] });
  const i = N.halbleiterStrom(T, U);
  nahe('Verstärkerbereich: Ic = 200 · Ib', i.c / i.b, 200, 0.5);
  nahe('… Kirchhoff am Kollektor', i.c, (12 - U.get('c')) / 120, 1e-6);

  const us = 24 * Math.SQRT2, sin = g => us * Math.sin(g * Math.PI / 180);
  const bruecke = g => ({ fest: [['A', sin(g)], ['B', 0]], zweige: [R('+', '-', 100)], halbleiter: [
    { typ: 'diode', a: 'A', b: '+' }, { typ: 'diode', a: 'B', b: '+' }, { typ: 'diode', a: '-', b: 'A' }, { typ: 'diode', a: '-', b: 'B' }] });
  const t0 = Date.now(), P = N.periode(bruecke, 180);
  ok('Brückengleichrichter: alle Zeitpunkte gerechnet', P.every(x => x.U));
  const ud = P.map(x => x.U ? x.U.get('+') - x.U.get('-') : NaN);
  ok('… Mittelwert knapp unter 0,9 · 24 V = 21,6 V', N.mittelwert(ud) > 19.8 && N.mittelwert(ud) < 21, N.mittelwert(ud).toFixed(2));
  ok('… nie negativ', Math.min(...ud) > -0.001);
  ok('… eine Periode unter 1 s gerechnet', Date.now() - t0 < 1000, Date.now() - t0 + ' ms');
  nahe('Effektivwert der Sinusspannung', N.effektivwert(P.map(x => sin(x.grad))), 24, 1e-6);
  const D3 = g => { const h = k => us * Math.sin((g - 120 * k) * Math.PI / 180); return { fest: [['1', h(0)], ['2', h(1)], ['3', h(2)], ['N', 0]], zweige: [R('+', '-', 100), R('-', 'N', 1e6)],
    halbleiter: ['1', '2', '3'].flatMap(k => [{ typ: 'diode', a: k, b: '+' }, { typ: 'diode', a: '-', b: k }]) }; };
  const d3 = N.periode(D3, 180).map(x => x.U ? x.U.get('+') - x.U.get('-') : NaN);
  ok('Sechspulsbrücke: Mittelwert knapp unter 2,34 · 24 V = 56,2 V', N.mittelwert(d3) > 53.9 && N.mittelwert(d3) < 55.8, N.mittelwert(d3).toFixed(2));
}
console.log(`\n${gut} gut, ${schlecht} schlecht`);
process.exit(schlecht ? 1 : 0);
