/* =====================================================================
 * VALIS – Hauptstromkreis mit Drehstrommotoren
 * ---------------------------------------------------------------------
 * Zeichnet zum Auto-Schaltplan den Hauptstromkreis der Antriebe: L1, L2, L3
 * und PE, Sicherungen, Motorschutz, Hauptkontakte der Schütze, Motor. Die
 * Spulen der Schütze bleiben im Steuerstromkreis des Programms.
 *
 * Ein Antrieb wird im Dialog angelegt, nie aus Variablennamen geraten:
 *   { id, name, schaltung: 'direkt' | 'wende' | 'sterndreieck',
 *     schuetz: { netz, links, stern, dreieck },        Ausgangsvariablen
 *     schutz: { art: 'schalter' | 'relais', ir, variable, meldung },
 *     motor: { P, U: '230/400' | '400/690', I, cosphi, n }, last }
 * Gerechnet wird an den wirklichen Klemmen: Geschlossene Kontakte fassen
 * Knoten zusammen, elektro-netz.js rechnet die Zeiger, und die Drehrichtung
 * folgt der Phasenfolge an U1, V1, W1.
 *
 * Vereinfacht, damit man es im Unterricht sieht: Der Hochlauf dauert unter
 * einer Sekunde, und der thermische Auslöser arbeitet mit einer verkürzten
 * Zeitkonstante. Der Dialog sagt das. Das Modell läuft auch in Node
 * (Prüfung: pruefungen/hauptstromkreis-pruefung.js).
 * ===================================================================== */
(function (wurzel) {
    'use strict';
    if (wurzel.Hauptstromkreis) return;
    const N = wurzel.ElNetz || (typeof require === 'function' ? require('./elektro-netz.js') : null);
    const C = N.C;
    const U_STERN = 230.94;                 // Strangspannung im 400-V-Netz
    const LX = ['L1', 'L2', 'L3'];
    const TAU = 30;                         // s, Zeitkonstante des thermischen Auslösers (verkürzt)
    const AUSLOESE = 1.3;                   // rund (1,14 · Ir)²
    const WIEDER = 0.9;                     // darunter lässt sich der Motorschutz zurückstellen
    const HOCHLAUF = 0.6;                   // s, Anlaufzeitkonstante des Läufers (verkürzt)
    const MOTOREN = [
        { P: 0.75, U: '230/400', I: 1.7, cosphi: 0.78, n: 1440 },
        { P: 1.5, U: '230/400', I: 3.2, cosphi: 0.80, n: 1445 },
        { P: 3, U: '230/400', I: 6.1, cosphi: 0.82, n: 1455 },
        { P: 5.5, U: '400/690', I: 10.6, cosphi: 0.83, n: 1465 },
        { P: 7.5, U: '400/690', I: 14.3, cosphi: 0.84, n: 1465 },
        { P: 11, U: '400/690', I: 20.5, cosphi: 0.85, n: 1470 }
    ];

    // ---------- Modell ----------
    const drehfeldzahl = n => [3000, 1500, 1000, 750, 600, 500].reduce((b, s) => (s > n && s < b ? s : b), 3000);
    // Einstellwert des Motorschutzes: in der Zuleitung In, im Strang (Stern-Dreieck) 0,58 · In
    const einstellwert = a => Math.round((a.schaltung === 'sterndreieck' && a.schutz.art === 'relais' ? 0.58 : 1) * a.motor.I * 10) / 10;

    // Drehmoment (bezogen auf MN) und Strangstrom (bezogen auf In) über dem Schlupf
    function moment(s, sN) {
        if (s <= 0) return Math.max(-2, s / sN);
        if (s <= sN) return s / sN;
        if (s <= 0.2) return 1 + 1.6 * Math.pow((s - sN) / (0.2 - sN), 0.7);
        return s <= 1 ? 2.6 - 0.75 * (s - 0.2) : 2 - 0.4 * (s - 1);
    }
    function stromfaktor(s, sN) {
        s = Math.max(0, s);
        if (s <= sN) return 0.4 + 0.6 * s / sN;
        if (s <= 0.2) return 1 + 3.5 * Math.pow((s - sN) / (0.2 - sN), 0.8);
        return s <= 1 ? 4.5 + 1.5 * (s - 0.2) / 0.8 : 6;
    }

    /* Schaltung als Netzliste, für den Auto-Schaltplan und den freien Plan gleich:
     *   teile:   [{ id, art, x, y, … }]   art: sicherung | schalter | relais | schuetz |
     *            motor | knoten; schuetz mit variable, schalter und relais mit ir,
     *            motor mit motor, last und bruecke ('stern' | 'dreieck' | '')
     *   draehte: [{ a, b, y }]            Enden 'L1' … 'PE' oder 'teil:klemme'
     * Klemmen: 1 3 5 oben, 2 4 6 unten; Motor U1 V1 W1 oben, W2 U2 V2 unten, PE;
     * Knoten 'k'. y ist nur die Lage der waagerechten Strecke in der Zeichnung. */
    const POLE = [['1', '2'], ['3', '4'], ['5', '6']];
    const OBEN = ['U1', 'V1', 'W1'], UNTEN = ['W2', 'U2', 'V2'], STRAENGE = [['U1', 'U2'], ['V1', 'V2'], ['W1', 'W2']];
    const SCHIENEN = ['L1', 'L2', 'L3', 'N', 'PE'], G_POL = 1000;      // Schutzorgan: 1 mΩ je Pol
    const ANFANG = {
        sicherung: () => ({ ganz: [true, true, true], i: [0, 0, 0] }),
        schalter: () => ({ ein: true, ausgeloest: false, waerme: 0, grund: '', i: [0, 0, 0] }),
        relais: () => ({ ein: true, ausgeloest: false, waerme: 0, grund: '', i: [0, 0, 0] }),
        schuetz: () => ({}), knoten: () => ({}),
        motor: () => ({ n: 0, u: 0, i: 0, richtung: 0, phaseFehlt: false, schief: false, verbunden: false, peFehlt: false, strang: [0, 0, 0] })
    };
    /* Knoten zusammenfassen und das Zeigernetz rechnen. fehler: { 'teil:pol': 'offen' |
     * 'verschweisst' } mit Pol 0 … 2 (beim Motor der Strang). */
    function loesen(netz, Z, an, fehler) {
        const eltern = new Map(); let vorn = false;
        const w = k => { while (eltern.has(k)) k = eltern.get(k); return k; };
        const rang = k => SCHIENEN.indexOf(k);
        const zu = (x, y) => {
            x = w(x); y = w(y); if (x === y) return;
            const rx = rang(x), ry = rang(y);
            if (rx >= 0 && ry >= 0 && Math.min(rx, ry) < 3) { vorn = true; return; }
            if (ry >= 0 && (rx < 0 || ry < rx)) eltern.set(x, y); else eltern.set(y, x);
        };
        const f = (t, p) => fehler && fehler[t.id + ':' + p];
        netz.draehte.forEach(d => zu(d.a, d.b));
        const pole = [], straenge = [];
        netz.teile.forEach(t => {
            const z = Z[t.id], k = p => t.id + ':' + p;
            if (t.art === 'schuetz') POLE.forEach(([o, u], p) => { const e = f(t, p); if (e === 'verschweisst' || (e !== 'offen' && t.variable && an(t.variable))) zu(k(o), k(u)); });
            if (t.art === 'motor') {
                if (t.bruecke === 'stern') { zu(k('W2'), k('U2')); zu(k('U2'), k('V2')); }
                if (t.bruecke === 'dreieck') OBEN.forEach((o, p) => zu(k(o), k(UNTEN[p])));
            }
            if (z.i && POLE.length === z.i.length) POLE.forEach(([o, u], p) => { if (f(t, p) !== 'offen' && (z.ganz ? z.ganz[p] : z.ein)) pole.push({ t, p, a: k(o), b: k(u) }); });
        });
        if (vorn) return { w, vorn, U: new Map(), pole: [], motoren: [] };
        const zweige = pole.map(x => ({ a: w(x.a), b: w(x.b), g: G_POL }));
        const motoren = netz.teile.filter(t => t.art === 'motor').map(t => {
            const m = t.motor, stern = m.U !== '400/690', Us = stern ? U_STERN : 400, Is = stern ? m.I : m.I / Math.sqrt(3);
            const sync = drehfeldzahl(m.n), sN = Math.max(0.005, 1 - m.n / sync), e = { t, Us, Is, sync, sN, z: Z[t.id] };
            e.y = (n, dir, unsym) => {
                const s = 1 - (dir || 1) * n / sync, y = stromfaktor(s, sN);
                return unsym && s < 0.4 ? Math.max(0.9, 2.08 * y) : y;
            };
            // Zustand aus dem letzten Schritt bestimmt den Scheinleitwert
            const y = e.y(e.z.n, e.z.dir || Math.sign(e.z.n) || 1, e.z.unsym), phi = Math.acos(Math.min(1, m.cosphi)) * 180 / Math.PI;
            e.y0 = y;
            const g = C.polar(y * Is / Us, -(y > 2 ? 65 : phi));
            STRAENGE.forEach(([p, q], j) => {
                const x = { e, j, a: w(t.id + ':' + p), b: w(t.id + ':' + q), g };
                if (x.a !== x.b && f(t, j) !== 'offen') { straenge.push(x); zweige.push(x); }
            });
            return e;
        });
        const U = N.wechsel({ zweige, fest: NETZ.concat([['N', C.neu(0)], ['PE', C.neu(0)]]).filter(([k]) => w(k) === k) });
        const wert = k => U.get(w(k)) || null;
        const i = z => { const x = U.get(z.a), y = U.get(z.b); return x && y ? C.mal(z.g, C.minus(x, y)) : C.neu(0); };
        pole.forEach((x, k) => { x.i = C.betrag(i(zweige[k])); });
        const a1 = C.polar(1, 120), a2 = C.polar(1, -120);
        motoren.forEach(e => {
            const uS = [C.neu(0), C.neu(0), C.neu(0)], iS = [C.neu(0), C.neu(0), C.neu(0)], summe = new Map();
            straenge.filter(x => x.e === e).forEach(x => {
                const p = U.get(x.a), q = U.get(x.b); if (!p || !q) return;
                uS[x.j] = C.minus(p, q); iS[x.j] = i(x);
                summe.set(x.a, C.plus(summe.get(x.a) || 0, iS[x.j])); summe.set(x.b, C.minus(summe.get(x.b) || 0, iS[x.j]));
            });
            e.u1 = C.betrag(C.plus(uS[0], C.plus(C.mal(a1, uS[1]), C.mal(a2, uS[2])))) / 3 / e.Us;
            e.u2 = C.betrag(C.plus(uS[0], C.plus(C.mal(a2, uS[1]), C.mal(a1, uS[2])))) / 3 / e.Us;
            const gr = Math.max(e.u1, e.u2), kl = Math.min(e.u1, e.u2);
            e.da = gr > 0.02; e.unsym = e.da && kl > 0.6 * gr; e.schief = e.da && !e.unsym && kl > 0.1 * gr;
            e.dir = e.unsym ? Math.sign(e.z.n) || 1 : (e.u1 >= e.u2 ? 1 : -1);
            e.i = Math.max(0, ...[...summe.values()].map(C.betrag)); e.strang = iS.map(C.betrag);
        });
        return { w, U, wert, pole, motoren, straenge };
    }
    const NETZ = LX.map(l => [l, N.drehstrom(U_STERN)[l]]);
    /* Das Netz um dt Sekunden weiterrechnen. Ändert Z (Zustand je Teil) und gibt das
     * letzte Ergebnis zurück; Z._ hält, welche Knoten Spannung haben. */
    function simuliere(netz, Z, an, dt, netzDa, fehler) {
        netz.teile.forEach(t => { if (!Z[t.id]) Z[t.id] = ANFANG[t.art](); });
        const motoren = netz.teile.filter(t => t.art === 'motor');
        let e = null, rest = Math.min(5, Math.max(0, dt)), kurz = false;
        const rechnen = () => {
            e = netzDa ? loesen(netz, Z, an, fehler) : null;
            // Der Leitwert eines Motors hängt von seinem Drehfeld ab: bei einem Wechsel noch einmal rechnen
            let neu = false;
            if (e) e.motoren.forEach(m => { if (m.z.dir !== m.dir || !!m.z.unsym !== m.unsym) { m.z.dir = m.dir; m.z.unsym = m.unsym; neu = true; } });
            if (neu) e = loesen(netz, Z, an, fehler);
            if (e) e.motoren.forEach(m => { m.z.dir = m.dir; m.z.unsym = m.unsym; });
        };
        const kurzschluss = () => {
            // zuerst löst der Schalter magnetisch aus, sonst schmelzen die Sicherungen
            for (let n = 0; e && n < 4; n++) {
                const heiss = e.pole.filter(p => p.i > (p.t.art === 'schalter' ? Math.max(100, 13 * p.t.ir) : 500));
                if (!heiss.length) return;
                const sch = heiss.filter(p => p.t.art === 'schalter'), si = heiss.filter(p => p.t.art === 'sicherung');
                if (!sch.length && !si.length) { e.vorn = true; return; }
                kurz = true;
                if (sch.length) sch.forEach(p => { const z = Z[p.t.id]; z.ein = false; z.ausgeloest = true; z.grund = 'kurz'; });
                else si.forEach(p => { Z[p.t.id].ganz[p.p] = false; Z[p.t.id].grund = 'kurz'; });
                rechnen();
            }
        };
        rechnen(); kurzschluss();
        while (rest > 1e-9) {
            const h = Math.min(0.02, rest); rest -= h;
            if (!e || e.vorn) motoren.forEach(t => laeufer(null, t, Z[t.id], h)); else e.motoren.forEach(m => laeufer(m, m.t, m.z, h));
            netz.teile.forEach(t => {
                if (t.art !== 'schalter' && t.art !== 'relais') return;
                const z = Z[t.id], iR = e ? Math.max(0, ...e.pole.filter(p => p.t === t).map(p => p.i)) / t.ir : 0;
                z.waerme += (Math.min(5, iR) ** 2 - z.waerme) * h / TAU;
                if (iR > 0 && z.waerme > AUSLOESE && !z.ausgeloest) { z.ausgeloest = true; z.grund = 'thermisch'; if (t.art === 'schalter') z.ein = false; }
            });
            rechnen(); kurzschluss();
        }
        const spannung = new Set(), strom = new Set();
        netz.teile.forEach(t => { const z = Z[t.id]; if (z.ganz || 'ein' in z) z.i = [0, 0, 0]; });
        if (e && !e.vorn) {
            e.pole.forEach(p => { Z[p.t.id].i[p.p] = p.i; });
            e.U.forEach((u, k) => { if (C.betrag(u) > 5) spannung.add(k); });
            e.straenge.forEach(x => { if (x.e.strang[x.j] > 0.02) { strom.add(x.a); strom.add(x.b); } });
        }
        motoren.forEach(t => {
            const z = Z[t.id], m = e && !e.vorn && e.motoren.find(x => x.t === t), da = !!(m && m.da);
            z.verbunden = da; z.u = da ? Math.max(m.u1, m.u2) : 0; z.i = da ? m.i : 0; z.strang = da ? m.strang : [0, 0, 0];
            z.richtung = da && !m.unsym ? m.dir : 0; z.phaseFehlt = da && m.unsym; z.schief = da && m.schief;
            z.peFehlt = !!(e && e.w(t.id + ':PE') !== e.w('PE'));
        });
        Z._ = { w: e ? e.w : (k => k), wert: e && !e.vorn ? e.wert : () => null, spannung, strom, vorn: !!(e && e.vorn), kurz };
        return e;
    }
    // Läufer eines Motors um h Sekunden weiterdrehen
    function laeufer(m, t, z, h) {
        const last = Math.max(0, t.last == null ? 0.8 : t.last), sync = drehfeldzahl(t.motor.n);
        const gegen = n => last * (0.2 + 0.8 * (n / sync) * (n / sync)), da = !!(m && m.da);
        for (let rest = h; rest > 1e-9;) {
            const d = Math.min(0.005, rest), nr = z.n / sync; rest -= d;
            let M = 0;
            if (da) {
                // Ein Außenleiter fehlt: kein Anlauf, ein laufender Motor zieht mit weniger Moment weiter
                if (m.unsym) M = Math.abs(nr) < 0.4 ? 0 : 0.65 * m.dir * moment(1 - m.dir * nr, m.sN);
                else M = m.u1 * m.u1 * moment(1 - nr, m.sN) - m.u2 * m.u2 * moment(1 + nr, m.sN);
            }
            const v = Math.sign(z.n), faktor = d / HOCHLAUF * sync;
            let dn = M * faktor;
            if (z.n === 0) dn = Math.abs(M) > gegen(0) ? dn - Math.sign(M) * gegen(0) * faktor : 0;
            else { const b = v * (gegen(z.n) + (da ? 0 : 0.15)) * faktor; dn = Math.abs(b) > Math.abs(z.n + dn) && Math.sign(z.n + dn) === v && !M ? -z.n : dn - b; }
            z.n += dn;
            if (Math.abs(z.n) < 2 && !da) z.n = 0;
        }
    }

    /* Netzliste eines Antriebs, mit Lage für den freien Plan (x0 = linke Spalte).
     * F Sicherungen, S Motorschutz, K Netz- oder Rechtsschütz, L Linksschütz,
     * D Dreieck-, Y Sternschütz, M Motor. */
    const PLAN_Y = { L1: 40, L2: 60, L3: 80, N: 100, PE: 120 };
    function netzliste(a, x0, vor) {
        const p = vor || '', x = x0 || 0, sd = a.schaltung === 'sterndreieck', schalter = a.schutz.art === 'schalter';
        const teile = [], draehte = [];
        const teil = (id, art, tx, ty, o) => { teile.push(Object.assign({ id: p + id, art, x: tx, y: ty }, o)); return p + id; };
        const draht = (von, nach, y, sx) => draehte.push(Object.assign({ a: von, b: nach }, y != null ? { y } : {}, sx != null ? { x: sx } : {}));
        const F = teil('F', 'sicherung', x, 150), S = teil('S', schalter ? 'schalter' : 'relais', x, schalter ? 220 : 440, { ir: a.schutz.ir, variable: a.schutz.variable, meldung: a.schutz.meldung });
        const K = teil('K', 'schuetz', x, 340, { variable: a.schuetz.netz });
        const M = teil('M', 'motor', x, 540, { name: a.name, motor: a.motor, last: a.last, bruecke: sd ? '' : (a.motor.U === '400/690' ? 'dreieck' : 'stern') });
        const zweit = a.schaltung === 'direkt' ? null : teil(sd ? 'D' : 'L', 'schuetz', x + (sd ? 360 : 180), 340, { variable: sd ? a.schuetz.dreieck : a.schuetz.links });
        const Y3 = sd ? teil('Y', 'schuetz', x + 200, 690, { variable: a.schuetz.stern }) : null;
        const vorher = schalter ? S : F;
        POLE.forEach(([o, u], i) => {
            draht(LX[i], F + ':' + o, null, x + 40 * i); if (schalter) draht(F + ':' + u, S + ':' + o);
            if (zweit) {
                const t = teil('T' + i, 'knoten', x + 40 * i, 295 + 10 * i);
                draht(vorher + ':' + u, t + ':k'); draht(t + ':k', K + ':' + o); draht(t + ':k', zweit + ':' + o, 295 + 10 * i);
            } else draht(vorher + ':' + u, K + ':' + o);
            const hinter = schalter ? M + ':' + OBEN[i] : S + ':' + o;
            if (a.schaltung === 'wende') {
                const v = teil('V' + i, 'knoten', x + 40 * i, 430 - 10 * i);
                draht(K + ':' + u, v + ':k'); draht(v + ':k', hinter);
                draht(zweit + ':' + POLE[2 - i][1], v + ':k', 430 - 10 * i);      // unten L1 und L3 getauscht
            } else draht(K + ':' + u, hinter);
            if (!schalter) draht(S + ':' + u, M + ':' + OBEN[i]);
            if (sd) {
                const v = teil('V' + i, 'knoten', x + 200 + 40 * i, 650 + 10 * i);
                draht(M + ':' + UNTEN[i], v + ':k', 650 + 10 * i); draht(v + ':k', zweit + ':' + u, 650 + 10 * i); draht(v + ':k', Y3 + ':' + o);
            }
        });
        if (sd) { draht(Y3 + ':2', Y3 + ':4', 765); draht(Y3 + ':4', Y3 + ':6', 765); }
        draht('PE', M + ':PE', null, x + (sd ? 490 : (zweit ? 310 : 130)));
        return { teile, draehte };
    }

    /* Zustand eines Antriebs mit einfachen Namen; Z hält ihn je Teil der Netzliste. */
    function neuerZustand() {
        const Z = { F: ANFANG.sicherung(), S: ANFANG.schalter(), M: ANFANG.motor() }, z = { Z, kurz: false };
        const durch = (n, teil, k) => Object.defineProperty(z, n, { get: () => Z[teil][k], set: v => { Z[teil][k] = v; }, enumerable: true });
        durch('n', 'M', 'n'); durch('richtung', 'M', 'richtung'); durch('verbunden', 'M', 'verbunden'); durch('phasenFehlen', 'M', 'phaseFehlt'); durch('schief', 'M', 'schief'); durch('iStrang', 'M', 'strang');
        durch('waerme', 'S', 'waerme'); durch('schutzEin', 'S', 'ein'); durch('ausgeloest', 'S', 'ausgeloest'); durch('sicherung', 'F', 'ganz'); durch('i', 'F', 'i');
        Object.defineProperty(z, 'grund', { get: () => Z.S.grund || Z.F.grund || '', set: v => { Z.S.grund = v; Z.F.grund = v; }, enumerable: true });
        return z;
    }
    const NETZE = new WeakMap();
    const netzVon = a => { let n = NETZE.get(a); if (!n) NETZE.set(a, n = netzliste(a)); return n; };
    // Einen Antrieb einen Simulationsschritt rechnen. an(variable) = Schütz angezogen, dt in s.
    function schritt(a, z, an, dt, netzDa, fehler) {
        simuliere(netzVon(a), z.Z, an, dt, netzDa, fehler);
        z.kurz = z.Z._.kurz;
        return z;
    }
    // Motorschutz von Hand schalten bzw. zurückstellen. Ergebnis: true oder 'heiss'
    function schutzBedienen(a, z) {
        if (z.ausgeloest) {
            if (z.waerme > WIEDER) return 'heiss';
            z.ausgeloest = false; z.grund = ''; z.schutzEin = true; return true;
        }
        if (a.schutz.art === 'schalter') z.schutzEin = !z.schutzEin;
        return true;
    }
    // Signal des Hilfskontakts für das Programm
    function hilfskontakt(a, z) {
        const bereit = !z.ausgeloest && z.schutzEin;
        return a.schutz.meldung === 'ausgeloest' ? !bereit : bereit;
    }
    function meldung(a, z, an, netzDa) {
        if (!netzDa) return ['', 'Anlage ist aus'];
        if (z.grund === 'kurz' && (z.ausgeloest || z.sicherung.includes(false))) return ['fehler', 'Kurzschluss: Die Schütze waren gleichzeitig angezogen. Der Schutz hat ausgelöst.'];
        if (z.ausgeloest && z.verbunden) return ['fehler', 'Das Motorschutzrelais hat ausgelöst, aber sein Hilfskontakt schaltet das Schütz nicht ab.'];
        if (z.ausgeloest) return ['fehler', 'Der Motorschutz hat ausgelöst. Zum Rückstellen anklicken.'];
        if (!z.schutzEin) return ['', 'Der Motorschutzschalter ist aus.'];
        if (z.schief && z.verbunden) return ['fehler', 'Die Stränge werden ungleich belastet: Ein Strang oder eine Verbindung ist unterbrochen.'];
        if (z.phasenFehlen) return ['fehler', Math.abs(z.n) > 60 ? 'Ein Außenleiter fehlt: Der Motor läuft weiter und nimmt zu viel Strom auf.' : 'Ein Außenleiter fehlt: Der Motor läuft nicht an.'];
        if (z.sicherung.includes(false)) return ['fehler', 'Eine Sicherung ist unterbrochen. Zum Ersetzen anklicken.'];
        if (z.richtung > 0) return ['an', 'läuft rechts'];
        if (z.richtung < 0) return ['an', 'läuft links'];
        if (Math.abs(z.n) > 0) return ['', 'läuft aus'];
        return ['', 'steht'];
    }

    // Antrieb aus gespeicherten Daten prüfen und ergänzen
    const ROLLEN = { direkt: ['netz'], wende: ['netz', 'links'], sterndreieck: ['netz', 'stern', 'dreieck'] };
    function pruefeAntrieb(o, nr) {
        o = o || {}; const m = o.motor || {}, s = o.schutz || {}, zahl = (x, d) => (isFinite(+x) && +x > 0 ? +x : d);
        const schaltung = ROLLEN[o.schaltung] ? o.schaltung : 'direkt', schuetz = {};
        ROLLEN[schaltung].forEach(k => { schuetz[k] = String((o.schuetz || {})[k] || ''); });
        const a = {
            id: String(o.id || 'a' + nr), name: String(o.name || '-MA' + nr).slice(0, 12), schaltung, schuetz,
            schutz: { art: s.art === 'relais' ? 'relais' : 'schalter', ir: 0, variable: String(s.variable || ''), meldung: s.meldung === 'ausgeloest' ? 'ausgeloest' : 'bereit' },
            motor: { P: zahl(m.P, 1.5), U: m.U === '400/690' ? '400/690' : '230/400', I: zahl(m.I, 3.2), cosphi: Math.min(1, zahl(m.cosphi, 0.8)), n: Math.min(2990, zahl(m.n, 1445)) },
            last: isFinite(+o.last) && o.last !== null && o.last !== '' && o.last !== undefined ? Math.min(2, Math.max(0, +o.last)) : 0.8
        };
        a.schutz.ir = zahl(s.ir, einstellwert(a));
        return a;
    }

    // Gespeicherten freien Plan prüfen: nur bekannte Teile, Klemmen und Zahlen
    const KLEMMEN = t => t.art === 'knoten' ? ['k'] : t.art === 'motor' ? OBEN.concat(UNTEN, 'PE') : [].concat(...POLE);
    function pruefeNetz(o) {
        if (!o || !Array.isArray(o.teile)) return null;
        const teile = [], enden = new Set(SCHIENEN), lage = (v, d) => (isFinite(+v) ? Math.max(0, Math.min(20000, Math.round(+v))) : d);
        o.teile.slice(0, 200).forEach(t => {
            if (!t || !ANFANG[t.art] || !/^[\w.-]{1,24}$/.test(t.id || '') || teile.some(x => x.id === t.id)) return;
            const x = { id: t.id, art: t.art, x: lage(t.x, 100), y: lage(t.y, 200) };
            if (t.art === 'schuetz') x.variable = String(t.variable || '');
            if (t.art === 'schalter' || t.art === 'relais') { x.ir = +t.ir > 0 ? +t.ir : 3.2; x.variable = String(t.variable || ''); x.meldung = t.meldung === 'ausgeloest' ? 'ausgeloest' : 'bereit'; }
            if (t.art === 'motor') {
                const a = pruefeAntrieb({ name: t.name, motor: t.motor, last: t.last }, 1);
                Object.assign(x, { name: a.name, motor: a.motor, last: a.last, bruecke: ['stern', 'dreieck'].includes(t.bruecke) ? t.bruecke : '', rechts: String(t.rechts || ''), links: String(t.links || '') });
            }
            teile.push(x); KLEMMEN(x).forEach(k => enden.add(x.id + ':' + k));
        });
        const draehte = (Array.isArray(o.draehte) ? o.draehte : []).slice(0, 600).filter(d => d && d.a !== d.b && enden.has(d.a) && enden.has(d.b))
            .map(d => Object.assign({ a: d.a, b: d.b }, isFinite(d.y) && d.y !== null ? { y: lage(d.y, 0) } : {}, isFinite(d.x) && d.x !== null ? { x: lage(d.x, 0) } : {}));
        return teile.length ? { teile, draehte } : null;
    }
    // Meldung zu einem Motor im freien Plan
    function motorMeldung(netz, Z, t, netzDa) {
        const z = Z[t.id]; if (!netzDa || !z || !Z._) return ['', 'Anlage ist aus'];
        if (Z._.vorn) return ['fehler', 'Kurzschluss vor den Sicherungen: Zwei Leiter der Einspeisung sind direkt verbunden.'];
        if (netz.teile.some(x => Z[x.id] && Z[x.id].grund === 'kurz')) return ['fehler', 'Kurzschluss: Zwei Außenleiter waren verbunden. Der Schutz hat ausgelöst.'];
        if (z.peFehlt) return ['fehler', 'Der Schutzleiter am Motor fehlt.'];
        if (netz.teile.some(x => x.art === 'relais' && Z[x.id].ausgeloest) && z.verbunden) return ['fehler', 'Ein Motorschutzrelais hat ausgelöst, aber sein Hilfskontakt schaltet das Schütz nicht ab.'];
        if (netz.teile.some(x => (x.art === 'schalter' || x.art === 'relais') && Z[x.id].ausgeloest) && !z.verbunden) return ['fehler', 'Der Motorschutz hat ausgelöst. Zum Rückstellen anklicken.'];
        if (z.phaseFehlt) return ['fehler', Math.abs(z.n) > 60 ? 'Ein Außenleiter fehlt: Der Motor läuft weiter und nimmt zu viel Strom auf.' : 'Ein Außenleiter fehlt: Der Motor läuft nicht an.'];
        if (z.schief) return ['fehler', 'Die Stränge werden ungleich belastet: Ein Strang oder eine Verbindung ist unterbrochen.'];
        if (z.richtung) return ['an', z.richtung > 0 ? 'läuft rechts' : 'läuft links'];
        return ['', Math.abs(z.n) > 0 ? 'läuft aus' : 'steht'];
    }

    const api = { pruefeNetz, motorMeldung, KLEMMEN, ANFANG, pruefeMotor: pruefeAntrieb, MOTOREN, ROLLEN, POLE, OBEN, UNTEN, SCHIENEN, LX, PLAN_Y, netzliste, simuliere, neuerZustand, schritt, schutzBedienen, hilfskontakt, meldung, einstellwert, pruefeAntrieb };
    if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
    wurzel.Hauptstromkreis = api;

    // ---------- Oberfläche ----------
    const NS = 'http://www.w3.org/2000/svg';
    let an = false, antriebe = [], bilder = {};
    const zustaende = {};
    let frei = null, freiZ = {};              // freier Plan aus dem Elektroplan-Editor (hauptplan.js), gilt statt der Antriebe
    const zustand = a => zustaende[a.id] || (zustaende[a.id] = neuerZustand());
    const dok = () => { try { return typeof _iecDoc === 'function' ? _iecDoc() : document; } catch (e) { return document; } };
    const aktiv = () => !!isSimulationActive;
    const zahl = (x, s) => x.toFixed(s).replace('.', (wurzel.currentLang === 'en') ? '.' : ',');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const toast = (s, f) => { try { _showToast(s, f || '#e65100'); } catch (e) {} };

    // Simulation: Hilfskontakte vor der Logik, Motoren nach der Logik
    const schutzteile = () => frei ? frei.teile.filter(t => t.art === 'schalter' || t.art === 'relais').map(t => ({ a: { schutz: t }, z: { get ausgeloest() { return !!(freiZ[t.id] || {}).ausgeloest; }, get schutzEin() { return !freiZ[t.id] || freiZ[t.id].ein; } } }))
        : antriebe.map(a => ({ a, z: zustand(a) }));
    api.vorLogik = st => {
        if (!an) return;
        const signal = {};      // mehrere Hilfskontakte am selben Eingang: in Reihe
        schutzteile().forEach(({ a, z }) => {
            const v = a.schutz.variable, x = hilfskontakt(a, z); if (!v || !(v in st)) return;
            signal[v] = signal[v] === undefined ? x : (a.schutz.meldung === 'ausgeloest' ? signal[v] || x : signal[v] && x);
        });
        Object.assign(st, signal);
    };
    api.nachLogik = (st, ms) => {
        if (!an) return;
        if (frei) { simuliere(frei, freiZ, v => !!st[v], ms / 1000, aktiv()); if (wurzel.Hauptplan) wurzel.Hauptplan.anzeigen(st); return; }
        antriebe.forEach(a => schritt(a, zustand(a), v => !!st[v], ms / 1000, aktiv()));
        anzeigen(st);
    };
    /* 2D-Anlage: Band, Lüfter, Tor … hängen am Motor. Die Variable des Schützes gilt
     * dort als „Motor dreht in dieser Richtung“; bei der Wendeschaltung steht das
     * erste Schütz für rechts, das zweite für links. */
    const MOTORTEILE = /^(conveyor|fan|rolltor|lift_palette|bohrspindel|portal_crane|pump_fluid|turntable|rotary_table|carrier_belt|drehfluegel)/;
    api.fuer2D = (typ, st) => {
        if (!an || !MOTORTEILE.test(typ)) return st;
        const s = Object.create(st);
        const setze = (n, rechts, links) => { if (rechts && links) { s[rechts] = n > 0.3; s[links] = n < -0.3; } else if (rechts || links) s[rechts || links] = Math.abs(n) > 0.3; };
        if (frei) frei.teile.forEach(t => { if (t.art === 'motor') setze(((freiZ[t.id] || {}).n || 0) / drehfeldzahl(t.motor.n), t.rechts, t.links); });
        else antriebe.forEach(a => setze(zustand(a).n / drehfeldzahl(a.motor.n), a.schuetz.netz, a.schaltung === 'wende' ? a.schuetz.links : ''));
        return s;
    };
    api.istHauptschuetz = v => an && (frei ? frei.teile.some(t => t.art === 'schuetz' && t.variable === v) : antriebe.some(a => Object.values(a.schuetz).includes(v)));
    api.antriebe = () => antriebe;
    api.zustand = id => { const a = antriebe.find(x => x.id === id || x.name === id); return a ? zustand(a) : null; };
    api.sichtbar = () => an;
    api.frei = () => frei;
    api.freiZustand = () => freiZ;
    // Freien Plan übernehmen (null = wieder die Antriebe). still: nur Lage geändert
    api.freiSetzen = (netz, still) => {
        const vorher = frei ? frei.teile.filter(t => t.art === 'schuetz').map(t => t.variable).join() : null;
        frei = pruefeNetz(netz);
        const ids = new Set(frei ? frei.teile.map(t => t.id) : []); Object.keys(freiZ).forEach(k => { if (k !== '_' && !ids.has(k)) delete freiZ[k]; });
        if (!frei) freiZ = {}; else if (!an) an = true;
        if (!frei && !antriebe.length) an = false;
        const nachher = frei ? frei.teile.filter(t => t.art === 'schuetz').map(t => t.variable).join() : null;
        knoepfe(); if (!still || vorher !== nachher) neuZeichnen(); sichern();
    };
    // Aus allen Antrieben einen freien Plan bauen (dieselbe Netzliste wie im Auto-Schaltplan)
    api.freiAusAntrieben = () => {
        let x = 160; const teile = [], draehte = [];
        antriebe.forEach(a => {
            const n = netzliste(a, x, a.id + '.'), m = n.teile.find(t => t.art === 'motor');
            m.rechts = a.schuetz.netz; m.links = a.schaltung === 'wende' ? a.schuetz.links : '';
            teile.push(...n.teile); draehte.push(...n.draehte); x += a.schaltung === 'sterndreieck' ? 680 : a.schaltung === 'wende' ? 500 : 320;
        });
        return teile.length ? { teile, draehte } : null;
    };

    api.exportieren = () => (antriebe.length || frei ? Object.assign({ v: 1, an, antriebe: JSON.parse(JSON.stringify(antriebe)) }, frei ? { frei: JSON.parse(JSON.stringify(frei)) } : {}) : null);
    api.importieren = o => {
        const alt = JSON.stringify(api.exportieren());
        antriebe = o && Array.isArray(o.antriebe) ? o.antriebe.slice(0, 12).map((x, i) => pruefeAntrieb(x, i + 1)) : [];
        frei = pruefeNetz(o && o.frei);
        an = !!(o && o.an && (antriebe.length || frei));
        if (JSON.stringify(api.exportieren()) === alt) return;
        Object.keys(zustaende).forEach(k => { delete zustaende[k]; }); freiZ = {};
        knoepfe(); neuZeichnen();
        if (wurzel.Hauptplan) wurzel.Hauptplan.neuLaden();
    };
    api.umbenennen = (alt, neu) => {
        antriebe.forEach(a => {
            Object.keys(a.schuetz).forEach(k => { if (a.schuetz[k] === alt) a.schuetz[k] = neu; });
            if (a.schutz.variable === alt) a.schutz.variable = neu;
            NETZE.delete(a);
        });
        if (frei) { frei.teile.forEach(t => ['variable', 'rechts', 'links'].forEach(k => { if (t[k] === alt) t[k] = neu; })); if (wurzel.Hauptplan) wurzel.Hauptplan.neuLaden(); }
    };
    function neuZeichnen() {
        try { if (currentGraph) { drawCircuitPlan(currentGraph, globalInputs, globalOutputs, true); runSimulationTick(); } } catch (e) { console.warn('Hauptstromkreis', e); }
    }
    function sichern() { try { saveFactoryState(); } catch (e) {} }
    function knoepfe() {
        const b = dok().getElementById('btn-toggle-haupt'); if (!b) return;
        const k = an ? 'iec_haupt_on' : 'iec_haupt_off';
        b.style.backgroundColor = an ? '#c0392b' : '#555';
        b.setAttribute('data-i18n', k); try { b.textContent = t(k); } catch (e) {}
    }
    api.umschalten = wert => {
        if (!an && !antriebe.length && !frei && wert !== false) { dialog(); return; }
        an = typeof wert === 'boolean' ? wert : !an;
        knoepfe(); neuZeichnen(); sichern();
    };

    // ---------- Zeichnen ----------
    const TINTE = '#000', AN = 'var(--circuit-active, #f58231)';
    const Y = { L: [0, 20, 40], PE: 60, F: 112, S: 178, ab: [226, 238, 250], K: 300, um: [342, 354, 366], R: 392, M: 474 };
    function pinsel(doc, g) {
        const el = (n, a, eltern) => { const e = doc.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); (eltern || g).appendChild(e); return e; };
        const p = {
            el, teile: [],
            linie: (pts, knoten, b) => { const e = el('polyline', { points: pts.map(q => q.join(',')).join(' '), fill: 'none', stroke: TINTE, 'stroke-width': b || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }); if (knoten) { e.setAttribute('data-hs-knoten', knoten); p.teile.push(e); } return e; },
            punkt: (x, y) => el('circle', { cx: x, cy: y, r: 2.6, fill: TINTE }),
            text: (x, y, s, o) => { o = o || {}; const e = el('text', { x, y, 'font-size': o.g || 12, 'text-anchor': o.a || 'start', fill: o.f || TINTE, 'font-family': 'Segoe UI, Tahoma, sans-serif' }, o.in); if (o.b) e.setAttribute('font-weight', 'bold'); e.textContent = s; return e; }
        };
        return p;
    }
    // Drei Schaltkontakte, gekuppelt. Rückgabe: setzen(zu)
    function kontakte(p, xs, y, name, pins, art, titel, klick, variable) {
        const g = p.el('g', { 'data-hs-kontakt': name });
        const messer = xs.map((x, i) => {
            p.el('line', { x1: x, y1: y - 26, x2: x, y2: y - 13, stroke: TINTE, 'stroke-width': 2 }, g);
            p.el('line', { x1: x, y1: y + 13, x2: x, y2: y + 26, stroke: TINTE, 'stroke-width': 2 }, g);
            // Hauptkontakt des Schützes: Halbkreis am festen Kontakt; Leistungsschalter: Kreuz
            if (art === 'schuetz') p.el('path', { d: `M ${x} ${y - 19} a 3 3 0 0 0 0 6`, fill: 'none', stroke: TINTE, 'stroke-width': 1.5 }, g);
            else p.el('path', { d: `M ${x - 4} ${y - 17} l 8 8 M ${x + 4} ${y - 17} l -8 8`, fill: 'none', stroke: TINTE, 'stroke-width': 1.5 }, g);
            p.text(x + 4, y - 17, pins[i][0], { g: 9, f: '#666', in: g }); p.text(x + (art === 'schuetz' ? 4 : 9), y + 24, pins[i][1], { g: 9, f: '#666', in: g });
            return p.el('line', { x1: x, y1: y + 13, x2: x - 11, y2: y - 11, stroke: TINTE, 'stroke-width': 2, 'data-hs-messer': '1' }, g);
        });
        const kuppl = p.el('line', { x1: xs[0] - 22, y1: y, x2: xs[2] - 6, y2: y, stroke: TINTE, 'stroke-width': 1.2, 'stroke-dasharray': '4 3' }, g);
        p.text(xs[0] - 26, y + 4, name, { a: 'end', b: true, in: g }); if (variable) p.text(xs[0] - 26, y + 17, '(' + variable + ')', { a: 'end', g: 10, f: '#555', in: g });
        if (titel) { const tt = p.el('title', {}, g); tt.textContent = titel; }
        if (klick) { p.el('rect', { x: xs[0] - 60, y: y - 26, width: xs[2] - xs[0] + 72, height: 52, fill: 'transparent' }, g); g.style.cursor = 'pointer'; g.addEventListener('click', klick); }
        return zu => {
            messer.forEach((m, i) => { m.setAttribute('x2', zu ? xs[i] : xs[i] - 11); m.setAttribute('y2', zu ? y - 13 : y - 11); });
            kuppl.setAttribute('x2', zu ? xs[2] : xs[2] - 6);
        };
    }
    function klickSchutz(a) {
        const r = schutzBedienen(a, zustand(a));
        if (r === 'heiss') toast('Der Auslöser ist noch zu warm. Warte einen Moment und versuche es dann noch einmal.');
        try { runSimulationTick(); } catch (e) {}
    }
    const BREITE = { direkt: 300, wende: 430, sterndreieck: 590 };
    function zeichneAntrieb(doc, g, a, x0, nr, namen) {
        const p = pinsel(doc, g), z = zustand(a), xs = [0, 40, 80].map(d => x0 + 110 + d), setzer = {}, sd = a.schaltung === 'sterndreieck';
        const kz = v => (v ? String(namen[v] || v).split(' ')[0] : '?'), schalter = a.schutz.art === 'schalter';
        const nF = '-FC' + (2 * nr - 1), nS = '-FC' + (2 * nr);
        const pins = [['1', '2'], ['3', '4'], ['5', '6']];
        // Abgang, Sicherungen
        xs.forEach((x, i) => {
            p.punkt(x, Y.L[i]); p.linie([[x, Y.L[i]], [x, Y.F - 14]], LX[i]);
            const gs = p.el('g', { 'data-hs-sicherung': String(i) }); gs.style.cursor = 'pointer';
            const kasten = p.el('rect', { x: x - 6, y: Y.F - 14, width: 12, height: 28, fill: '#fff', stroke: TINTE, 'stroke-width': 2 }, gs);
            const faden = p.el('line', { x1: x, y1: Y.F - 14, x2: x, y2: Y.F + 14, stroke: TINTE, 'stroke-width': 1.5 }, gs);
            p.el('rect', { x: x - 14, y: Y.F - 16, width: 28, height: 32, fill: 'transparent' }, gs);
            const tt = p.el('title', {}, gs); tt.textContent = 'Sicherung: anklicken zum Unterbrechen oder Ersetzen';
            gs.addEventListener('click', () => { z.sicherung[i] = !z.sicherung[i]; if (!z.sicherung.includes(false) && z.grund === 'kurz' && !z.ausgeloest) z.grund = ''; try { runSimulationTick(); } catch (e) {} });
            (setzer.sicherung = setzer.sicherung || []).push(ganz => { faden.style.display = ganz ? '' : 'none'; kasten.setAttribute('stroke', ganz ? TINTE : '#c62828'); });
        });
        p.text(xs[0] - 26, Y.F + 4, nF, { a: 'end', b: true });
        // Motorschutzschalter in der Zuleitung oder durchgehende Leitung
        const klick = () => klickSchutz(a);
        if (schalter) {
            xs.forEach((x, i) => { p.linie([[x, Y.F + 14], [x, Y.S - 26]], 'F' + i); });
            setzer.schutz = kontakte(p, xs, Y.S, nS, pins, 'schalter', 'Motorschutzschalter: anklicken zum Ein- und Ausschalten oder Rückstellen', klick);
            // thermischer und magnetischer Auslöser
            xs.forEach(x => p.linie([[x, Y.S + 13], [x, Y.S + 15], [x + 6, Y.S + 15], [x + 6, Y.S + 21], [x, Y.S + 21], [x, Y.S + 26]], null, 1.6));
            p.text(xs[2] + 14, Y.S + 4, 'I> ' + zahl(a.schutz.ir, 1) + ' A', { g: 10, f: '#555' });
        }
        const obenAb = schalter ? Y.S + 26 : Y.F + 14;
        xs.forEach((x, i) => p.linie([[x, obenAb], [x, Y.K - 26]], 'S' + i));
        setzer.netz = kontakte(p, xs, Y.K, kz(a.schuetz.netz), pins, 'schuetz', '', null, a.schuetz.netz);
        const zweig = (rolle, x2) => {      // Abzweig zum zweiten Schütz, oben gleich angeschlossen
            x2.forEach((x, i) => { p.punkt(xs[i], Y.ab[i]); p.linie([[xs[i], Y.ab[i]], [x, Y.ab[i]], [x, Y.K - 26]], 'S' + i); });
            setzer[rolle] = kontakte(p, x2, Y.K, kz(a.schuetz[rolle]), pins, 'schuetz', '', null, a.schuetz[rolle]);
        };
        const unten = schalter ? Y.M - 44 : Y.R - 14;
        xs.forEach((x, i) => p.linie([[x, Y.K + 26], [x, unten]], OBEN[i]));
        if (a.schaltung === 'wende') {
            const x2 = xs.map(x => x + 165); zweig('links', x2);
            // unten L1 und L3 getauscht
            x2.forEach((x, i) => { const ziel = 2 - i; p.linie([[x, Y.K + 26], [x, Y.um[i]], [xs[ziel], Y.um[i]]], OBEN[ziel]); p.punkt(xs[ziel], Y.um[i]); });
        }
        if (!schalter) {
            const gr = p.el('g', { 'data-hs-kontakt': nS }); gr.style.cursor = 'pointer';
            p.el('rect', { x: xs[0] - 14, y: Y.R - 14, width: xs[2] - xs[0] + 34, height: 28, fill: '#fff', stroke: TINTE, 'stroke-width': 2 }, gr);
            xs.forEach(x => p.el('polyline', { points: `${x},${Y.R - 14} ${x},${Y.R - 6} ${x + 8},${Y.R - 6} ${x + 8},${Y.R + 6} ${x},${Y.R + 6} ${x},${Y.R + 14}`, fill: 'none', stroke: TINTE, 'stroke-width': 1.6 }, gr));
            p.text(xs[0] - 26, Y.R + 4, nS, { a: 'end', b: true, in: gr });
            p.text(xs[2] + 26, Y.R + 4, zahl(a.schutz.ir, 1) + ' A', { g: 10, f: '#555', in: gr });
            const tt = p.el('title', {}, gr); tt.textContent = 'Motorschutzrelais: anklicken zum Rückstellen'; gr.addEventListener('click', klick);
            xs.forEach((x, i) => p.linie([[x, Y.R + 14], [x, Y.M - 44]], OBEN[i]));
        }
        // Motor
        const xm = xs[1], r = 32, gm = p.el('g', { 'data-hs-motor': a.name });
        const rand = d => Math.sqrt(Math.max(0, r * r - d * d));
        xs.forEach((x, i) => { p.linie([[x, Y.M - 44], [xm + (i - 1) * 20, Y.M - 34], [xm + (i - 1) * 20, Y.M - rand((i - 1) * 20)]], OBEN[i]); p.text(x + 5, Y.M - 46, OBEN[i], { g: 9, f: '#666' }); });
        const kreis = p.el('circle', { cx: xm, cy: Y.M, r, fill: '#fff', stroke: TINTE, 'stroke-width': 2 }, gm);
        p.text(xm, Y.M + 1, 'M', { a: 'middle', g: 17, b: true, in: gm }); p.text(xm, Y.M + 17, '3~', { a: 'middle', g: 12, in: gm });
        const pfeil = p.el('path', { d: '', fill: 'none', stroke: AN, 'stroke-width': 3, 'stroke-linecap': 'round' }, gm);
        p.text(xs[0] - 26, Y.M + 4, a.name, { a: 'end', b: true, in: gm });
        const xPE = x0 + BREITE[a.schaltung] - 50;
        const yPE = Y.M; p.punkt(xPE, Y.PE);
        p.el('polyline', { points: `${xPE},${Y.PE} ${xPE},${yPE} ${xm + r},${yPE}`, fill: 'none', stroke: TINTE, 'stroke-width': 2, 'stroke-dasharray': '10 4 2 4' });
        let yText = Y.M + 54;
        if (sd) {
            const xS = xs.map(x => x + 155), xD = xs.map(x => x + 310), yu = [Y.M + 62, Y.M + 74, Y.M + 86], yS = Y.M + 130;
            zweig('dreieck', xD);
            xs.forEach((x, i) => {
                const k = UNTEN[i], xx = xm + (i - 1) * 20;
                p.linie([[xx, Y.M + rand((i - 1) * 20)], [xx, Y.M + 34], [x, Y.M + 44], [x, yu[i]], [xD[i], yu[i]], [xD[i], Y.K + 26]], k);
                p.text(x + 5, Y.M + 56, k, { g: 9, f: '#666' });
                p.punkt(xS[i], yu[i]); p.linie([[xS[i], yu[i]], [xS[i], yS - 26]], k);
            });
            setzer.stern = kontakte(p, xS, yS, kz(a.schuetz.stern), pins, 'schuetz', '', null, a.schuetz.stern);
            p.linie([[xS[0], yS + 26], [xS[0], yS + 34], [xS[2], yS + 34], [xS[2], yS + 26]]); p.linie([[xS[1], yS + 26], [xS[1], yS + 34]]);
            yText = Y.M + 190;
        }
        const m = a.motor, xT = xs[0] - 90;
        p.text(xT, yText, `${zahl(m.P, m.P % 1 ? (m.P * 10 % 1 ? 2 : 1) : 0)} kW · ${m.U} V · ${zahl(m.I, 1)} A · ${Math.round(m.n)} 1/min`, { g: 11, f: '#444' });
        const werte = p.text(xT, yText + 18, '', { g: 12, b: true }), hinweis = [0, 1, 2].map(i => p.text(xT, yText + 36 + i * 15, '', { g: 12 }));
        bilder[a.id] = { a, p, setzer, kreis, pfeil, werte, hinweis, xm, r, breite: BREITE[a.schaltung] };
        return yText + 70;
    }
    // Langen Hinweis auf bis zu drei Zeilen verteilen
    function zeilen(s, max) {
        const aus = ['']; s.split(' ').forEach(w => { if ((aus[aus.length - 1] + ' ' + w).length > max && aus.length < 3) aus.push(w); else aus[aus.length - 1] = (aus[aus.length - 1] + ' ' + w).trim(); });
        return aus;
    }
    const uebersetzt = s => { try { return wurzel.currentLang === 'en' && wurzel.VALIS_EN ? wurzel.VALIS_EN.t(s) || s : s; } catch (e) { return s; } };
    // Leitungsname der Zeichnung in der Netzliste
    const klemme = (a, k) => /^L/.test(k) ? k : /^F/.test(k) ? 'F:' + POLE[+k[1]][1] : /^S/.test(k) ? (a.schutz.art === 'schalter' ? 'S:' : 'F:') + POLE[+k[1]][1] : 'M:' + k;
    function anzeigen(st) {
        const da = aktiv();
        Object.values(bilder).forEach(b => {
            const a = b.a, z = zustand(a);
            b.setzer.sicherung.forEach((f, i) => f(z.sicherung[i]));
            if (b.setzer.schutz) b.setzer.schutz(z.schutzEin);
            Object.keys(a.schuetz).forEach(k => b.setzer[k] && b.setzer[k](!!st[a.schuetz[k]]));
            b.p.teile.forEach(e => {
                const k = e.getAttribute('data-hs-knoten'), knoten = z.Z._ && z.Z._.w(klemme(a, k)), heiss = da && z.Z._ && (z.Z._.spannung.has(knoten) || z.Z._.strom.has(knoten)) ? '1' : '0';
                if (e.getAttribute('data-hs-an') === heiss) return;
                e.setAttribute('data-hs-an', heiss); e.setAttribute('stroke', heiss === '1' ? AN : TINTE);
            });
            const dreht = Math.abs(z.n) > 20, r = b.r + 9, y = Y.M;
            b.kreis.setAttribute('stroke', dreht ? AN : TINTE);
            // Drehrichtung auf die Welle gesehen: rechts = im Uhrzeigersinn
            const v = z.n > 0 ? 1 : -1, xb = b.xm - Math.sqrt(r * r - 400), y2 = y - v * 20;
            b.pfeil.setAttribute('d', dreht ? `M ${xb} ${y + v * 20} A ${r} ${r} 0 0 ${v > 0 ? 1 : 0} ${xb} ${y2} l -8 ${v * 2} M ${xb} ${y2} l 1 ${v * 9}` : '');
            const [art, txt] = meldung(a, z, v2 => !!st[v2], da), i = Math.max(...z.i);
            const w = da && (z.verbunden || dreht) ? `${Math.round(Math.abs(z.n) / 5) * 5} 1/min · ${zahl(i, 1)} A` : '';
            if (b.werte.textContent !== w) b.werte.textContent = w;
            const text = uebersetzt(txt);
            if (b.txt !== text) {
                b.txt = text; const zl = zeilen(text, Math.floor(b.breite / 7));
                b.hinweis.forEach((h, j) => { h.textContent = zl[j] || ''; h.setAttribute('fill', art === 'fehler' ? '#c62828' : (art === 'an' ? '#2e7d32' : '#555')); });
            }
        });
    }

    // Nach jedem Auto-Schaltplan: eigenes Bild darunter setzen und den Kontaktspiegel ergänzen
    api.zeichnen = (content, info, namen) => {
        bilder = {};
        if (!an || !content || !(antriebe.length || frei)) return;
        const doc = content.ownerDocument;
        const oben = (info.fluidHoehe || 0) + Math.max(info.unten || 0, info.last ? info.last.offset + (info.yBot || 500) + 40 : 0) + 90;
        const g = doc.createElementNS(NS, 'g'); g.setAttribute('class', 'circ-haupt'); g.setAttribute('data-teil', 'haupt'); g.setAttribute('transform', `translate(40, ${oben})`);
        content.appendChild(g);
        if (frei) {
            const m = wurzel.Hauptplan ? wurzel.Hauptplan.imAutoplan(doc, g, namen || {}) : { breite: 0, hoehe: 0 };
            info.haupt = { breite: m.breite, hoehe: m.hoehe, oben };
            spiegel(content, doc);
            return;
        }
        const p = pinsel(doc, g), breite = antriebe.reduce((s, a) => s + BREITE[a.schaltung], 0) + 40;
        p.text(-15, -34, '— Hauptstromkreis (3/PE ~ 50 Hz 400 V) —', { g: 12, b: true, f: '#888' });
        LX.forEach((l, i) => { const e = p.linie([[20, Y.L[i]], [breite, Y.L[i]]], null, 2.5); e.setAttribute('data-hs-schiene', l); p.text(12, Y.L[i] + 4, l, { a: 'end', b: true }); });
        p.el('line', { x1: 20, y1: Y.PE, x2: breite, y2: Y.PE, stroke: TINTE, 'stroke-width': 2, 'stroke-dasharray': '10 4 2 4' }); p.text(12, Y.PE + 4, 'PE', { a: 'end', b: true });
        let x = 40, unten = 0;
        antriebe.forEach((a, i) => { unten = Math.max(unten, zeichneAntrieb(doc, g, a, x, i + 1, namen || {})); x += BREITE[a.schaltung]; });
        info.haupt = { breite, hoehe: unten, oben };
        spiegel(content, doc);
        try { anzeigen(spsState); } catch (e) {}
    };
    // Hauptkontakte unter der Spule nennen (im Spiegel zuerst die Hauptkontakte)
    function spiegel(content, doc) {
        const wo = {};
        if (frei) frei.teile.forEach(t => { if (t.art === 'schuetz' && t.variable) wo[t.variable] = ['Hauptstromkreis']; });
        else antriebe.forEach(a => Object.values(a.schuetz).forEach(v => { if (v) (wo[v] = wo[v] || []).push(a.name); }));
        Object.keys(wo).forEach(v => {
            const spule = content.querySelector('#circ-out-' + CSS.escape(v)); if (!spule) return;
            const g = spule.closest('.circ-colored-group'), x = +spule.getAttribute('x') + 26, y = +spule.getAttribute('y') - 1;
            const e = doc.createElementNS(NS, 'text');
            e.setAttribute('x', x); e.setAttribute('y', y + 14); e.setAttribute('font-size', '9'); e.setAttribute('fill', '#555'); e.setAttribute('font-family', 'Segoe UI, Tahoma, sans-serif'); e.setAttribute('class', 'circ-hs-spiegel');
            e.textContent = '1–6: ' + wo[v].join(', ');
            const tt = doc.createElementNS(NS, 'title'); tt.textContent = 'Hauptkontakte 1 bis 6 stehen im Hauptstromkreis'; e.appendChild(tt);
            (g || content).appendChild(e);
        });
    }
    // Blatt für den Druck (schaltplan-blatt.js): schwarz, ohne Laufanzeige
    api.blatt = content => {
        const g = content && content.querySelector('.circ-haupt'), I = wurzel._circPlanInfo; if (!g || !I || !I.haupt) return null;
        const k = g.cloneNode(true); k.removeAttribute('transform');
        k.querySelectorAll('[data-hs-an]').forEach(e => e.setAttribute('stroke', TINTE));
        k.querySelectorAll('[data-hs-motor] path').forEach(e => e.remove());
        k.querySelectorAll('[data-hs-motor] circle').forEach(e => e.setAttribute('stroke', TINTE));
        const vb = [-30, -20, I.haupt.breite + 50, I.haupt.hoehe + 10];
        [...k.children].forEach(e => { if (e.tagName === 'text' && e.getAttribute('y') === '-34') e.remove(); });
        k.querySelectorAll('.hp-hilfe').forEach(e => e.remove());
        return { titel: 'Hauptstromkreis', art: '3/PE ~ 50 Hz 400 V', mitte: true,
            inhalt: `<svg xmlns="${NS}" viewBox="${vb.join(' ')}" width="${vb[2] * 2}" height="${vb[3] * 2}">${new XMLSerializer().serializeToString(k)}</svg>` };
    };

    // ---------- Dialog ----------
    const SCHALTUNG = { direkt: 'Direkteinschaltung', wende: 'Wendeschaltung', sterndreieck: 'Stern-Dreieck-Schaltung' };
    const ROLLE = { direkt: { netz: 'Schütz' }, wende: { netz: 'Schütz rechts', links: 'Schütz links' }, sterndreieck: { netz: 'Netzschütz', stern: 'Sternschütz', dreieck: 'Dreieckschütz' } };
    function dialog(id) {
        const alt = document.querySelector('.hs-dialog'); if (alt) alt.remove();
        const box = document.createElement('div'); box.className = 'hs-dialog';
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Antriebe im Hauptstromkreis');
        box.setAttribute('style', 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:100000;background:#fff;color:#263238;border:1px solid #b0bec5;border-radius:6px;padding:14px 16px;font:13px Segoe UI,Tahoma,sans-serif;width:430px;max-width:94vw;max-height:90vh;overflow:auto;box-shadow:0 8px 30px rgba(0,0,0,.35)');
        document.body.appendChild(box);
        let e = id ? JSON.parse(JSON.stringify(antriebe.find(a => a.id === id))) : null;
        const frei = () => { const belegt = new Set([...Object.values(wurzel.iecSymMap || {}).map(s => String(s).split(' ')[0]), ...antriebe.map(a => a.name)]); let n = 1; while (belegt.has('-MA' + n)) n++; return '-MA' + n; };
        const neu = () => { let n = 1; while (antriebe.some(a => a.id === 'a' + n)) n++; const a = pruefeAntrieb({ id: 'a' + n, name: frei(), motor: MOTOREN[1] }, n); a.schutz.ir = einstellwert(a); return a; };
        if (!e && !antriebe.length) e = neu();
        const Z = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin:5px 0', F = 'width:210px;padding:4px;box-sizing:border-box;background:#fff;color:#263238;border:1px solid #90a4ae;border-radius:4px';
        const KN = 'padding:6px 12px;border-radius:4px;border:1px solid #90a4ae;background:#eceff1;color:#263238;cursor:pointer';
        const wahl = (name, liste, wert) => `<select data-f="${name}" style="${F}">${liste.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(wert) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
        const feld = (l, inhalt) => `<label style="${Z}"><span>${l}</span>${inhalt}</label>`;
        const num = (name, wert, st) => `<input type="number" data-f="${name}" value="${wert}" min="0" step="${st}" style="${F}">`;
        const kopf = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b>Antriebe im Hauptstromkreis</b><button type="button" data-a="zu" aria-label="Schließen" style="${KN}">✕</button></div>`;
        const lesen = () => {
            const g = k => { const x = box.querySelector(`[data-f="${k}"]`); return x ? x.value : undefined; };
            if (!e || g('name') === undefined) return;
            e.name = g('name').trim() || e.name; e.schaltung = g('schaltung');
            ROLLEN[e.schaltung].forEach(k => { const v = g('s_' + k); if (v !== undefined) e.schuetz[k] = v; });
            e.schutz.art = g('art'); e.schutz.ir = +g('ir'); e.schutz.variable = g('variable'); if (g('meldung')) e.schutz.meldung = g('meldung');
            ['P', 'I', 'cosphi', 'n'].forEach(k => { e.motor[k] = +String(g(k)).replace(',', '.'); }); e.motor.U = g('U'); e.last = +g('last') / 100;
        };
        const malen = () => {
            if (!e) {
                box.innerHTML = kopf + (frei ? '<p style="color:#5d4037;background:#fff3e0;border-radius:4px;padding:6px 8px;margin:4px 0 8px">Im Elektroplan-Editor gibt es einen frei verdrahteten Hauptstromkreis. Er gilt statt dieser Antriebe.</p>' : '') + antriebe.map(a => `<div style="${Z};border-top:1px solid #eceff1;padding-top:6px"><span><b>${esc(a.name)}</b> <span>${SCHALTUNG[a.schaltung]}</span></span><span><button type="button" data-a="aendern" data-id="${esc(a.id)}" style="${KN}">Ändern</button> <button type="button" data-a="loeschen" data-id="${esc(a.id)}" style="${KN}">Löschen</button></span></div>`).join('')
                    + `<div style="margin-top:12px;text-align:right"><button type="button" data-a="neu" style="${KN}">Neuer Antrieb</button></div>`;
                return;
            }
            const outs = (globalOutputs || []).filter(v => !/^[RS]\d+(_(?:RS|SR))?$/i.test(v) && componentTypes[v] !== 'analog_out'), ins = (globalInputs || []).filter(v => componentTypes[v] !== 'analog_in');
            const passt = MOTOREN.findIndex(m => ['P', 'U', 'I', 'cosphi', 'n'].every(k => m[k] === e.motor[k]));
            const mitWert = (l, v) => (v && !l.includes(v) ? l.concat(v) : l).map(x => [x, x]);
            box.innerHTML = kopf
                + feld('Kennzeichen des Motors', `<input data-f="name" value="${esc(e.name)}" maxlength="12" style="${F}">`)
                + feld('Schaltung', wahl('schaltung', Object.entries(SCHALTUNG), e.schaltung))
                + ROLLEN[e.schaltung].map(k => feld(ROLLE[e.schaltung][k], wahl('s_' + k, [['', 'Ausgang wählen …']].concat(mitWert(outs, e.schuetz[k])), e.schuetz[k] || ''))).join('')
                + `<hr style="border:0;border-top:1px solid #cfd8dc;margin:8px 0">`
                + feld('Motor', wahl('vorlage', [[-1, 'eigene Werte']].concat(MOTOREN.map((m, i) => [i, `${zahl(m.P, m.P % 1 ? (m.P * 10 % 1 ? 2 : 1) : 0)} kW, ${m.U} V`])), passt))
                + feld('Leistung in kW', num('P', e.motor.P, 0.01)) + feld('Spannung in V', wahl('U', [['230/400', '230/400'], ['400/690', '400/690']], e.motor.U))
                + feld('Bemessungsstrom bei 400 V in A', num('I', e.motor.I, 0.1)) + feld('Leistungsfaktor', num('cosphi', e.motor.cosphi, 0.01)) + feld('Drehzahl in 1/min', num('n', e.motor.n, 1))
                + feld('Belastung in %', num('last', Math.round(e.last * 100), 5))
                + `<hr style="border:0;border-top:1px solid #cfd8dc;margin:8px 0">`
                + feld('Motorschutz', wahl('art', [['schalter', 'Motorschutzschalter'], ['relais', 'Motorschutzrelais']], e.schutz.art))
                + feld('Einstellwert in A', num('ir', e.schutz.ir, 0.1))
                + feld('Hilfskontakt als Eingang', wahl('variable', [['', 'nicht im Programm']].concat(mitWert(ins, e.schutz.variable)), e.schutz.variable))
                + (e.schutz.variable ? feld('Signal 1 bedeutet', wahl('meldung', [['bereit', 'Motorschutz in Ordnung'], ['ausgeloest', 'Motorschutz hat ausgelöst']], e.schutz.meldung)) : '')
                + (e.schaltung === 'sterndreieck' && e.motor.U !== '400/690' ? '<p style="color:#c62828;margin:6px 0">Dieser Motor verträgt im 400-V-Netz nur die Sternschaltung. Für Stern-Dreieck braucht er 400/690 V.</p>' : '')
                + '<p style="color:#607d8b;font-size:12px;margin:8px 0">Hochlauf und thermische Auslösung laufen in VALIS schneller ab als in Wirklichkeit.</p>'
                + `<div data-hs-fehler style="color:#c62828;min-height:1em"></div><div style="text-align:right;margin-top:6px">${antriebe.length ? `<button type="button" data-a="liste" style="${KN}">Zurück</button> ` : ''}<button type="button" data-a="ok" style="${KN};background:#1565c0;border-color:#0d47a1;color:#fff">Übernehmen</button></div>`;
        };
        box.addEventListener('change', ev => {
            const f = ev.target.getAttribute('data-f'); if (!f || !e) return;
            const vorher = einstellwert(e), gleich = e.schutz.ir === vorher;
            lesen();
            if (f === 'vorlage' && MOTOREN[ev.target.value]) Object.assign(e.motor, MOTOREN[ev.target.value]);
            if (f === 'schaltung' && e.schaltung === 'sterndreieck' && e.motor.U !== '400/690') Object.assign(e.motor, MOTOREN[3]);
            if (f !== 'ir' && gleich) e.schutz.ir = einstellwert(e);
            if (['vorlage', 'schaltung', 'art', 'variable', 'U', 'I'].includes(f)) malen();
        });
        box.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') box.remove(); });
        box.addEventListener('click', ev => {
            const b = ev.target.closest('button'), was = b && b.getAttribute('data-a'); if (!was) return;
            const nr = b.getAttribute('data-id');
            if (was === 'zu') { box.remove(); return; }
            if (was === 'neu') { e = neu(); malen(); return; }
            if (was === 'liste') { e = null; malen(); return; }
            if (was === 'aendern') { e = JSON.parse(JSON.stringify(antriebe.find(a => a.id === nr))); malen(); return; }
            if (was === 'loeschen') { antriebe = antriebe.filter(a => a.id !== nr); delete zustaende[nr]; if (!antriebe.length && !frei) an = false; knoepfe(); neuZeichnen(); sichern(); malen(); return; }
            if (was === 'ok') {
                lesen();
                const gewaehlt = ROLLEN[e.schaltung].map(k => e.schuetz[k]), zeige = s => { box.querySelector('[data-hs-fehler]').textContent = s; };
                if (gewaehlt.some(v => !v)) return zeige((globalOutputs || []).length ? 'Wähle für jedes Schütz einen Ausgang.' : 'Schreibe zuerst ein Programm mit einem Ausgang für das Schütz.');
                if (new Set(gewaehlt).size < gewaehlt.length) return zeige('Jedes Schütz braucht einen eigenen Ausgang.');
                if (['P', 'I', 'cosphi', 'n'].some(k => !(e.motor[k] > 0))) return zeige('Die Angaben vom Leistungsschild fehlen oder sind null.');
                setzen(e); box.remove();
            }
        });
        malen();
        const erstes = box.querySelector('input,select,button'); if (erstes) erstes.focus();
        return box;
    }
    const alsSchuetz = v => { if (v && componentTypes[v] && componentTypes[v] !== 'relais' && componentTypes[v] !== 'contactor') changeType(v, 'contactor'); };
    const alsHilfskontakt = v => { if (v && !/^schalter/.test(componentTypes[v] || '')) changeType(v, 'schalter'); };
    // Antrieb übernehmen (Dialog, Prüfung). Ausgänge, die ein Hauptschütz schalten, werden Schütze.
    function setzen(o) {
        const a = pruefeAntrieb(o, antriebe.length + 1), i = antriebe.findIndex(x => x.id === a.id);
        if (i < 0) antriebe.push(a); else antriebe[i] = a;
        delete zustaende[a.id]; an = true;
        Object.values(a.schuetz).forEach(alsSchuetz); alsHilfskontakt(a.schutz.variable);
        knoepfe(); neuZeichnen(); sichern();
        return a;
    }
    Object.assign(api, { dialog, setzen, alsSchuetz, alsHilfskontakt, pinsel, kontakte, zahl, esc, toast, uebersetzt, zeilen, aktiv, dok, TINTE, AN });
    if (wurzel._hsRoh) api.importieren(wurzel._hsRoh);
})(typeof window !== 'undefined' ? window : globalThis);
