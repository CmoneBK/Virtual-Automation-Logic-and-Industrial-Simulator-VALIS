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
    function neuerZustand() {
        return { n: 0, waerme: 0, schutzEin: true, ausgeloest: false, sicherung: [true, true, true],
            grund: '', kurz: false, i: [0, 0, 0], u: 0, richtung: 0, phasenFehlen: 0, strom: new Set(), spannung: new Set() };
    }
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

    /* Verbindungen aus Schützen, Schutz und Klemmbrett. Knoten: L1…L3 Netz,
     * F0…F2 hinter den Sicherungen, S0…S2 hinter dem Motorschutzschalter,
     * U1 V1 W1 und W2 U2 V2 (untereinander) am Motor. */
    const OBEN = ['U1', 'V1', 'W1'], UNTEN = ['W2', 'U2', 'V2'];
    function verbinden(a, z, an) {
        const eltern = {};
        const w = k => { while (eltern[k] !== undefined) k = eltern[k]; return k; };
        const zu = (x, y) => { x = w(x); y = w(y); if (x !== y) { if (/^L/.test(y)) eltern[x] = y; else eltern[y] = x; } };
        const s = a.schuetz, e = k => !!(s[k] && an(s[k]));
        const phasen = [];
        for (let i = 0; i < 3; i++) {
            if (z.sicherung[i]) zu(LX[i], 'F' + i);
            if (a.schutz.art !== 'schalter' || z.schutzEin) zu('F' + i, 'S' + i);
        }
        const schliessen = (x, y) => {
            const p = w(x), q = w(y);
            if (p !== q && /^L/.test(p) && /^L/.test(q)) { phasen.push(p, q); return; }
            zu(x, y);
        };
        if (e('netz')) OBEN.forEach((k, i) => schliessen('S' + i, k));
        if (a.schaltung === 'wende' && e('links')) OBEN.forEach((k, i) => schliessen('S' + (2 - i), k));
        if (a.schaltung === 'sterndreieck') {
            if (e('dreieck')) UNTEN.forEach((k, i) => schliessen('S' + i, k));
            if (e('stern')) { schliessen('W2', 'U2'); schliessen('U2', 'V2'); }
        } else if (a.motor.U === '400/690') OBEN.forEach((k, i) => schliessen(k, UNTEN[i]));
        else { schliessen('W2', 'U2'); schliessen('U2', 'V2'); }
        return { w, kurz: phasen.length ? [...new Set(phasen)] : null };
    }

    const STRAENGE = [['U1', 'U2'], ['V1', 'V2'], ['W1', 'W2']];
    // Netz rechnen: Strangspannungen, Ströme in den Zuleitungen, Phasenfolge
    function rechne(a, z, an) {
        const V = verbinden(a, z, an), w = V.w;
        const m = a.motor, stern = m.U !== '400/690';
        const Us = stern ? U_STERN : 400, Is = stern ? m.I : m.I / Math.sqrt(3);
        const sync = drehfeldzahl(m.n), sN = Math.max(0.005, 1 - m.n / sync);
        const D = N.drehstrom(U_STERN);
        const erg = { V, kurz: V.kurz, u1: 0, u2: 0, i: [0, 0, 0], iSchutz: [0, 0, 0], U: new Map(), sN, sync, fehlt: 0 };
        if (V.kurz) return erg;
        const nr = z.n / sync;
        const bau = y => {
            const phi = Math.acos(Math.min(1, m.cosphi)) * 180 / Math.PI;
            const g = C.polar(y * Is / Us, -(y > 2 ? 65 : phi));
            return STRAENGE.map(([p, q]) => ({ a: w(p), b: w(q), g }));
        };
        const fest = LX.map(l => [l, D[l]]);
        const zw = bau(1).filter(x => x.a !== x.b);
        const U = zw.length ? N.wechsel({ zweige: zw, fest }) : new Map(fest);
        const uS = STRAENGE.map(([p, q]) => { const x = U.get(w(p)), y = U.get(w(q)); return x && y ? C.minus(x, y) : C.neu(0); });
        const f = C.polar(1, 120), f2 = C.polar(1, -120);
        erg.u1 = C.betrag(C.plus(uS[0], C.plus(C.mal(f, uS[1]), C.mal(f2, uS[2])))) / 3 / Us;
        erg.u2 = C.betrag(C.plus(uS[0], C.plus(C.mal(f2, uS[1]), C.mal(f, uS[2])))) / 3 / Us;
        erg.U = U; erg.uS = uS;
        erg.unsym = erg.u1 > 0.02 && erg.u2 > 0.02 && Math.min(erg.u1, erg.u2) > 0.4 * Math.max(erg.u1, erg.u2);
        // Stromfaktor aus dem Schlupf gegen das Drehfeld; ohne Drehfeld läuft der Motor in seiner Richtung weiter
        erg.dir = erg.unsym ? Math.sign(nr) || 1 : (erg.u1 >= erg.u2 ? 1 : -1);
        erg.y = drehzahl => {
            const s = 1 - erg.dir * drehzahl / sync, y = stromfaktor(s, sN);
            return erg.unsym && s < 0.4 ? Math.max(0.9, 2.08 * y) : y;
        };
        erg.stroeme = y => {
            const netz = bau(y), iS = netz.map((x, k) => C.mal(x.g, uS[k]));
            const summe = k => { let i = C.neu(0); netz.forEach((x, j) => { if (x.a === x.b) return; if (x.a === k) i = C.plus(i, iS[j]); if (x.b === k) i = C.minus(i, iS[j]); }); return C.betrag(i); };
            const i = LX.map((l, k) => w('F' + k) === l ? summe(l) : 0);
            return { i, strang: iS.map(C.betrag) };
        };
        return erg;
    }

    /* Einen Simulationsschritt rechnen. an(variable) = Schütz angezogen,
     * netzDa = Anlage eingeschaltet. dt in s. */
    function schritt(a, z, an, dt, netzDa) {
        z.strom = new Set(); z.spannung = new Set();
        const leer = () => { z.i = [0, 0, 0]; z.u = 0; z.richtung = 0; z.phasenFehlen = 0; z.verbunden = false; };
        let e = netzDa ? rechne(a, z, an) : null;
        z.kurz = false;
        if (e && e.kurz) {
            // Kurzschluss zwischen Außenleitern: Der Schalter löst magnetisch aus, sonst schmelzen die Sicherungen
            if (a.schutz.art === 'schalter') { z.schutzEin = false; z.ausgeloest = true; }
            else e.kurz.forEach(l => { z.sicherung[LX.indexOf(l)] = false; });
            z.grund = 'kurz'; z.kurz = true;
            e = rechne(a, z, an);
        }
        const sync = drehfeldzahl(a.motor.n), last = Math.max(0, a.last == null ? 0.8 : a.last);
        const gegen = n => last * (0.2 + 0.8 * (n / sync) * (n / sync));
        const ir = a.schutz.ir || einstellwert(a);
        const strang = a.schaltung === 'sterndreieck' && a.schutz.art === 'relais';
        const versorgt = e && !e.kurz && Math.max(e.u1, e.u2) > 0.02;
        let rest = Math.min(5, Math.max(0, dt));
        do {
            const h = Math.min(0.005, rest); rest -= h;
            let M = 0, iRel = 0;
            if (versorgt) {
                const nr = z.n / sync;
                if (e.unsym) {
                    // Ein Außenleiter fehlt: kein Anlauf, ein laufender Motor zieht mit weniger Moment weiter
                    M = Math.abs(nr) < 0.4 ? 0 : 0.65 * e.dir * moment(1 - e.dir * nr, e.sN);
                } else M = e.u1 * e.u1 * moment(1 - nr, e.sN) - e.u2 * e.u2 * moment(1 + nr, e.sN);
                const S = e.stroeme(e.y(z.n));
                iRel = Math.max(...(strang ? S.strang : S.i)) / ir;
            }
            if (h > 0) {
                const reib = gegen(z.n) + (versorgt ? 0 : 0.15), v = Math.sign(z.n);
                let dn = M * h / HOCHLAUF * sync;
                if (z.n === 0) dn = Math.abs(M) > gegen(0) ? dn - Math.sign(M) * gegen(0) * h / HOCHLAUF * sync : 0;
                else { const b = v * reib * h / HOCHLAUF * sync; dn = Math.abs(b) > Math.abs(z.n + dn) && Math.sign(z.n + dn) === v && !M ? -z.n : dn - b; }
                z.n += dn;
                if (Math.abs(z.n) < 2 && !versorgt) z.n = 0;
                z.waerme += (Math.min(5, iRel) ** 2 - z.waerme) * h / TAU;
            }
            if (iRel > 0 && z.waerme > AUSLOESE && !z.ausgeloest) {
                z.ausgeloest = true; z.grund = 'thermisch';
                if (a.schutz.art === 'schalter') { z.schutzEin = false; break; }
            }
        } while (rest > 1e-9);
        if (netzDa && !z.schutzEin && versorgt) e = rechne(a, z, an);
        leer();
        if (!e || e.kurz) return z;
        const da = Math.max(e.u1, e.u2) > 0.02, S = da ? e.stroeme(e.y(z.n)) : { i: [0, 0, 0], strang: [0, 0, 0] };
        z.i = S.i; z.iStrang = S.strang; z.u = da ? Math.max(e.u1, e.u2) : 0; z.verbunden = da;
        z.richtung = !da || e.unsym ? 0 : e.dir;
        z.phasenFehlen = da && e.unsym ? 1 : 0;
        ['L1', 'L2', 'L3', 'F0', 'F1', 'F2', 'S0', 'S1', 'S2'].concat(OBEN, UNTEN).forEach(k => {
            const u = e.U.get(e.V.w(k)); if (u && C.betrag(u) > 5) z.spannung.add(k);
        });
        S.strang.forEach((i, k) => { if (i > 0.02) { z.strom.add(STRAENGE[k][0]); z.strom.add(STRAENGE[k][1]); } });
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

    const api = { MOTOREN, ROLLEN, neuerZustand, schritt, schutzBedienen, hilfskontakt, meldung, einstellwert, pruefeAntrieb };
    if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
    wurzel.Hauptstromkreis = api;

    // ---------- Oberfläche ----------
    const NS = 'http://www.w3.org/2000/svg';
    let an = false, antriebe = [], bilder = {};
    const zustaende = {};
    const zustand = a => zustaende[a.id] || (zustaende[a.id] = neuerZustand());
    const dok = () => { try { return typeof _iecDoc === 'function' ? _iecDoc() : document; } catch (e) { return document; } };
    const aktiv = () => !!isSimulationActive;
    const zahl = (x, s) => x.toFixed(s).replace('.', (wurzel.currentLang === 'en') ? '.' : ',');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const toast = (s, f) => { try { _showToast(s, f || '#e65100'); } catch (e) {} };

    // Simulation: Hilfskontakte vor der Logik, Motoren nach der Logik
    api.vorLogik = st => {
        if (!an) return;
        const signal = {};      // mehrere Antriebe am selben Eingang: Hilfskontakte in Reihe
        antriebe.forEach(a => {
            const v = a.schutz.variable, x = hilfskontakt(a, zustand(a)); if (!v || !(v in st)) return;
            signal[v] = signal[v] === undefined ? x : (a.schutz.meldung === 'ausgeloest' ? signal[v] || x : signal[v] && x);
        });
        Object.assign(st, signal);
    };
    api.nachLogik = (st, ms) => {
        if (!an) return;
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
        antriebe.forEach(a => {
            const n = zustand(a).n / drehfeldzahl(a.motor.n);
            if (a.schaltung === 'wende') { s[a.schuetz.netz] = n > 0.3; s[a.schuetz.links] = n < -0.3; } else s[a.schuetz.netz] = Math.abs(n) > 0.3;
        });
        return s;
    };
    api.istHauptschuetz = v => an && antriebe.some(a => Object.values(a.schuetz).includes(v));
    api.antriebe = () => antriebe;
    api.zustand = id => { const a = antriebe.find(x => x.id === id || x.name === id); return a ? zustand(a) : null; };
    api.sichtbar = () => an;

    api.exportieren = () => (antriebe.length ? { v: 1, an, antriebe: JSON.parse(JSON.stringify(antriebe)) } : null);
    api.importieren = o => {
        const alt = JSON.stringify(api.exportieren());
        antriebe = o && Array.isArray(o.antriebe) ? o.antriebe.slice(0, 12).map((x, i) => pruefeAntrieb(x, i + 1)) : [];
        an = !!(o && o.an && antriebe.length);
        if (JSON.stringify(api.exportieren()) === alt) return;
        Object.keys(zustaende).forEach(k => { delete zustaende[k]; });
        knoepfe(); neuZeichnen();
    };
    api.umbenennen = (alt, neu) => antriebe.forEach(a => {
        Object.keys(a.schuetz).forEach(k => { if (a.schuetz[k] === alt) a.schuetz[k] = neu; });
        if (a.schutz.variable === alt) a.schutz.variable = neu;
    });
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
        if (!an && !antriebe.length && wert !== false) { dialog(); return; }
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
    function anzeigen(st) {
        const da = aktiv();
        Object.values(bilder).forEach(b => {
            const a = b.a, z = zustand(a);
            b.setzer.sicherung.forEach((f, i) => f(z.sicherung[i]));
            if (b.setzer.schutz) b.setzer.schutz(z.schutzEin);
            Object.keys(a.schuetz).forEach(k => b.setzer[k] && b.setzer[k](!!st[a.schuetz[k]]));
            b.p.teile.forEach(e => {
                const k = e.getAttribute('data-hs-knoten'), heiss = da && (z.spannung.has(k) || z.strom.has(k)) ? '1' : '0';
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
        if (!an || !antriebe.length || !content) return;
        const doc = content.ownerDocument;
        const oben = (info.fluidHoehe || 0) + Math.max(info.unten || 0, info.last ? info.last.offset + (info.yBot || 500) + 40 : 0) + 90;
        const g = doc.createElementNS(NS, 'g'); g.setAttribute('class', 'circ-haupt'); g.setAttribute('data-teil', 'haupt'); g.setAttribute('transform', `translate(40, ${oben})`);
        content.appendChild(g);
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
        antriebe.forEach(a => Object.values(a.schuetz).forEach(v => { if (v) (wo[v] = wo[v] || []).push(a.name); }));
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
                box.innerHTML = kopf + antriebe.map(a => `<div style="${Z};border-top:1px solid #eceff1;padding-top:6px"><span><b>${esc(a.name)}</b> <span>${SCHALTUNG[a.schaltung]}</span></span><span><button type="button" data-a="aendern" data-id="${esc(a.id)}" style="${KN}">Ändern</button> <button type="button" data-a="loeschen" data-id="${esc(a.id)}" style="${KN}">Löschen</button></span></div>`).join('')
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
            if (was === 'loeschen') { antriebe = antriebe.filter(a => a.id !== nr); delete zustaende[nr]; if (!antriebe.length) an = false; knoepfe(); neuZeichnen(); sichern(); malen(); return; }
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
    // Antrieb übernehmen (Dialog, Prüfung). Ausgänge, die ein Hauptschütz schalten, werden Schütze.
    function setzen(o) {
        const a = pruefeAntrieb(o, antriebe.length + 1), i = antriebe.findIndex(x => x.id === a.id);
        if (i < 0) antriebe.push(a); else antriebe[i] = a;
        delete zustaende[a.id]; an = true;
        Object.values(a.schuetz).forEach(v => { if (v && componentTypes[v] && componentTypes[v] !== 'relais' && componentTypes[v] !== 'contactor') changeType(v, 'contactor'); });
        const h = a.schutz.variable; if (h && !/^schalter/.test(componentTypes[h] || '')) changeType(h, 'schalter');
        knoepfe(); neuZeichnen(); sichern();
        return a;
    }
    api.dialog = dialog; api.setzen = setzen;
    if (wurzel._hsRoh) api.importieren(wurzel._hsRoh);
})(typeof window !== 'undefined' ? window : globalThis);
