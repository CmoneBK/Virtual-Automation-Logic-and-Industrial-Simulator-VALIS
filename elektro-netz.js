/* =====================================================================
 * VALIS – Rechenkern für elektrische Netze
 * ---------------------------------------------------------------------
 * Gemeinsame Rechnung für das Multimeter an der Anlage (elektro-messen.js)
 * und den Messplatz (grundlagen-elektro.js). Kennt keine Oberfläche und
 * läuft auch in Node (Prüfung: pruefungen/elektro-netz-pruefung.js).
 *
 * Ein Netz ist ein Objekt:
 *   zweige:     [{ a, b, g }]     Leitwert in S; bei Wechselstrom darf g
 *                                 komplex sein: { re, im }
 *   fest:       [[knoten, u]]     feste Potentiale (u Zahl oder { re, im });
 *                                 mindestens eines, meist 0 V
 *   quellen:    [{ p, m, u, ri }] Spannungsquellen mit Innenwiderstand
 *   stroeme:    [[knoten, i]]     eingespeiste Ströme
 *   halbleiter: [{ typ, … }]      nur Gleichstrom und Augenblickswerte
 * Knoten sind beliebige Schlüssel. Ideal leitende Verbindungen (Kabel,
 * geschlossene Kontakte) fasst der Aufrufer vorher zu einem Knoten zusammen.
 *
 * Das Ergebnis ist eine Map Knoten → Spannung. Knoten ohne Verbindung zu
 * einem festen Potential fehlen darin: Sie liegen frei.
 *
 * Wechselstrom: ruhende Zeiger mit Effektivwerten. Halbleiter: Newton-
 * Verfahren auf der Kennlinie; am Gleichrichter wird jeder Zeitpunkt einer
 * Periode einzeln gerechnet (periode). Speichernde Bauteile (L, C) und
 * Halbleiter zusammen rechnet dieser Kern nicht.
 * ===================================================================== */
(function (wurzel) {
    'use strict';
    if (wurzel.ElNetz) return;

    // ---------- Komplexe Zahlen ----------
    const re = z => typeof z === 'number' ? z : z.re;
    const im = z => typeof z === 'number' ? 0 : z.im;
    const C = {
        neu: (r, i) => ({ re: r, im: i || 0 }),
        polar: (betrag, grad) => ({ re: betrag * Math.cos(grad * Math.PI / 180), im: betrag * Math.sin(grad * Math.PI / 180) }),
        plus: (x, y) => ({ re: re(x) + re(y), im: im(x) + im(y) }),
        minus: (x, y) => ({ re: re(x) - re(y), im: im(x) - im(y) }),
        mal: (x, y) => ({ re: re(x) * re(y) - im(x) * im(y), im: re(x) * im(y) + im(x) * re(y) }),
        durch: (x, y) => { const n = re(y) * re(y) + im(y) * im(y); return { re: (re(x) * re(y) + im(x) * im(y)) / n, im: (im(x) * re(y) - re(x) * im(y)) / n }; },
        konj: x => ({ re: re(x), im: -im(x) }),
        betrag: x => Math.hypot(re(x), im(x)),
        winkel: x => Math.atan2(im(x), re(x)) * 180 / Math.PI     // in Grad
    };

    // Lineares Gleichungssystem (Gauß mit Spaltenpivot). Verändert A und b.
    function loese(A, b) {
        const n = b.length;
        for (let i = 0; i < n; i++) {
            let p = i;
            for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
            if (Math.abs(A[p][i]) < 1e-15) continue;
            if (p !== i) { [A[p], A[i]] = [A[i], A[p]]; [b[p], b[i]] = [b[i], b[p]]; }
            for (let r = i + 1; r < n; r++) {
                const f = A[r][i] / A[i][i]; if (!f) continue;
                for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
                b[r] -= f * b[i];
            }
        }
        const x = new Array(n).fill(0);
        for (let i = n - 1; i >= 0; i--) {
            let s = b[i];
            for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
            x[i] = Math.abs(A[i][i]) < 1e-15 ? 0 : s / A[i][i];
        }
        return x;
    }

    // Alle Knoten, die über die Kanten [a, b] an einem der Startknoten hängen
    function erreichbar(start, kanten) {
        const nb = new Map();
        const add = (x, y) => { if (!nb.has(x)) nb.set(x, []); nb.get(x).push(y); };
        kanten.forEach(([a, b]) => { add(a, b); add(b, a); });
        const da = new Set(start), offen = Array.from(da);
        while (offen.length) for (const y of (nb.get(offen.pop()) || [])) if (!da.has(y)) { da.add(y); offen.push(y); }
        return da;
    }

    // Vorarbeit für beide Rechnungen: feste, erreichte und unbekannte Knoten
    function vorbereiten(netz, zusatzKanten) {
        const fest = new Map(netz.fest || []);
        const zweige = (netz.zweige || []).filter(z => z.a !== z.b);
        const quellen = (netz.quellen || []).filter(q => q.p !== q.m);
        const da = erreichbar(fest.keys(), zweige.map(z => [z.a, z.b]).concat(quellen.map(q => [q.p, q.m]), zusatzKanten || []));
        const unb = Array.from(da).filter(k => !fest.has(k));
        return { fest, zweige: zweige.filter(z => da.has(z.a)), quellen: quellen.filter(q => da.has(q.p)), unb, idx: new Map(unb.map((k, i) => [k, i])) };
    }

    // ---------- Gleichstrom ----------
    const UT = 0.02585;              // Temperaturspannung bei 27 °C
    // Dioden: Is Sperrsättigungsstrom, n Emissionskoeffizient, uz Durchbruch-
    // spannung bei 5 mA. LED: Flussspannung bei 20 mA je Farbe.
    const isAus = (u, i, n) => i / (Math.exp(u / (n * UT)) - 1);
    const DIODEN = {
        diode: { is: isAus(0.7, 0.1, 1.6), n: 1.6 },
        led_rot: { is: isAus(1.9, 0.02, 2), n: 2 },
        led_gelb: { is: isAus(2.1, 0.02, 2), n: 2 },
        led_gruen: { is: isAus(2.2, 0.02, 2), n: 2 },
        led_blau: { is: isAus(3.2, 0.02, 3), n: 3 },
        led_weiss: { is: isAus(3.2, 0.02, 3), n: 3 }
    };
    const TRANSISTOR = { is: 1e-14, b: 200, br: 2 };
    const I_ZENER = 0.005;
    // Strom und differentieller Leitwert einer Diode bei der Spannung u
    function diode(u, d) {
        const nut = d.n * UT;
        const e = Math.exp(Math.min(u / nut, 200));
        let i = d.is * (e - 1), g = d.is * e / nut;
        if (d.uz) { const z = I_ZENER * Math.exp(Math.min((-u - d.uz) / nut, 200)); i -= z; g += z / nut; }
        return { i, g };
    }
    // Schritt an der steilen Kennlinie begrenzen, sonst läuft Newton davon
    function begrenzt(neu, alt, nut, ukrit) {
        if (neu <= ukrit || Math.abs(neu - alt) <= 2 * nut) return neu;
        if (alt <= 0) return nut * Math.log(Math.max(neu, nut) / nut) > ukrit ? ukrit : Math.min(neu, ukrit);
        const arg = 1 + (neu - alt) / nut;
        return arg > 0 ? alt + nut * Math.log(arg) : ukrit;
    }
    const uKrit = (is, nut) => nut * Math.log(nut / (Math.SQRT2 * is));
    function kennwerte(h) {
        const d = Object.assign({}, DIODEN[h.typ] || DIODEN.diode, h.kennwerte || {});
        if (h.typ === 'z') d.uz = h.uz;
        return d;
    }

    /* Gleichspannungen. halbleiter:
     *   { typ: 'diode' | 'led_rot' … | 'z', a: Anode, b: Katode, uz }
     *   { typ: 'npn', c, b, e }                 Transistor
     * start: Ergebnis einer ähnlichen Rechnung als Anfangswert.
     * Liefert null, wenn das Verfahren nicht zum Ziel kommt. */
    function gleich(netz, start) {
        const hl = netz.halbleiter || [];
        const kanten = [];
        hl.forEach(h => { if (h.typ === 'npn') kanten.push([h.b, h.e], [h.c, h.b]); else kanten.push([h.a, h.b]); });
        const V = vorbereiten(netz, kanten);
        const { fest, idx, unb } = V, n = unb.length;
        const G0 = unb.map(() => new Array(n).fill(0)), b0 = new Array(n).fill(0);
        // Eintrag: Aus Knoten x fließt der Strom w · U(y) ab
        const eintrag = (A, b, x, y, w) => {
            const i = idx.get(x); if (i === undefined) return;
            const j = idx.get(y);
            if (j !== undefined) A[i][j] += w; else b[i] -= w * fest.get(y);
        };
        const leitwert = (A, b, x, y, g) => { eintrag(A, b, x, x, g); eintrag(A, b, x, y, -g); eintrag(A, b, y, y, g); eintrag(A, b, y, x, -g); };
        const strom = (b, x, i) => { if (idx.has(x)) b[idx.get(x)] += i; };
        V.zweige.forEach(z => leitwert(G0, b0, z.a, z.b, z.g));
        V.quellen.forEach(q => { leitwert(G0, b0, q.p, q.m, 1 / q.ri); strom(b0, q.p, q.u / q.ri); strom(b0, q.m, -q.u / q.ri); });
        (netz.stroeme || []).forEach(([k, i]) => strom(b0, k, i));
        const ergebnis = x => { const U = new Map(fest); unb.forEach((k, i) => U.set(k, x[i])); return U; };
        const aktiv = hl.filter(h => h.typ === 'npn' ? [h.b, h.c, h.e].some(k => idx.has(k) || fest.has(k)) : h.a !== h.b && (idx.has(h.a) || fest.has(h.a)));
        if (!aktiv.length) return ergebnis(loese(G0, b0));

        const T = Object.assign({}, TRANSISTOR);
        const D = aktiv.map(h => h.typ === 'npn' ? null : kennwerte(h));
        const wert = (U, k) => U && U.has(k) ? U.get(k) : 0;
        // Letzte (begrenzte) Sperrschichtspannungen
        const S = aktiv.map(h => h.typ === 'npn'
            ? { be: start ? wert(start, h.b) - wert(start, h.e) : 0, bc: start ? wert(start, h.b) - wert(start, h.c) : 0 }
            : { u: start ? wert(start, h.a) - wert(start, h.b) : 0 });
        const kritT = uKrit(T.is, UT);
        let alt = null;
        for (let runde = 0; runde < 300; runde++) {
            const A = G0.map(z => z.slice()), b = b0.slice();
            aktiv.forEach((h, k) => {
                const s = S[k];
                if (h.typ !== 'npn') {
                    const { i, g } = diode(s.u, D[k]), gg = g + 1e-12;
                    leitwert(A, b, h.a, h.b, gg);
                    strom(b, h.a, gg * s.u - i); strom(b, h.b, i - gg * s.u);
                    return;
                }
                // Transistor nach Ebers und Moll (Transportform)
                const eF = Math.exp(Math.min(s.be / UT, 200)), eR = Math.exp(Math.min(s.bc / UT, 200));
                const gF = T.is * eF / UT, gR = T.is * eR / UT;
                const iF = T.is * (eF - 1), iR = T.is * (eR - 1);
                const iC = iF - iR - iR / T.br, iB = iF / T.b + iR / T.br;
                // d iC = gF · dUbe − gR (1 + 1/br) · dUbc;  d iB = gF/b · dUbe + gR/br · dUbc
                const cBe = gF, cBc = -gR * (1 + 1 / T.br), bBe = gF / T.b, bBc = gR / T.br;
                const rC = iC - cBe * s.be - cBc * s.bc, rB = iB - bBe * s.be - bBc * s.bc;
                const knoten = (x, wBe, wBc, rest) => {
                    eintrag(A, b, x, h.b, wBe + wBc); eintrag(A, b, x, h.e, -wBe); eintrag(A, b, x, h.c, -wBc); strom(b, x, -rest);
                };
                knoten(h.c, cBe, cBc, rC); knoten(h.b, bBe, bBc, rB); knoten(h.e, -cBe - bBe, -cBc - bBc, -rC - rB);
                leitwert(A, b, h.b, h.e, 1e-12); leitwert(A, b, h.b, h.c, 1e-12);
            });
            const x = loese(A, b), U = ergebnis(x);
            let ruhig = !!alt;
            if (alt) for (let i = 0; i < n; i++) if (!(Math.abs(x[i] - alt[i]) < 1e-7 + 1e-7 * Math.abs(x[i]))) { ruhig = false; break; }
            aktiv.forEach((h, k) => {
                const s = S[k];
                if (h.typ === 'npn') {
                    const be = wert(U, h.b) - wert(U, h.e), bc = wert(U, h.b) - wert(U, h.c);
                    const nBe = begrenzt(be, s.be, UT, kritT), nBc = begrenzt(bc, s.bc, UT, kritT);
                    if (Math.abs(nBe - be) > 1e-6 || Math.abs(nBc - bc) > 1e-6) ruhig = false;
                    s.be = nBe; s.bc = nBc;
                } else {
                    const d = D[k], nut = d.n * UT, u = wert(U, h.a) - wert(U, h.b);
                    let neu = begrenzt(u, s.u, nut, uKrit(d.is, nut));
                    // Durchbruch der Z-Diode: dieselbe Begrenzung von der anderen Seite
                    if (d.uz && u < -d.uz) neu = -(begrenzt(-u - d.uz, -s.u - d.uz, nut, 2 * nut) + d.uz);
                    if (Math.abs(neu - u) > 1e-6) ruhig = false;
                    s.u = neu;
                }
            });
            if (ruhig) return U;
            alt = x;
        }
        return null;
    }
    // Strom durch ein Halbleiterbauteil beim Ergebnis U (Diode: Anode → Katode)
    function halbleiterStrom(h, U) {
        const u = k => U.get(k) || 0;
        if (h.typ !== 'npn') return diode(u(h.a) - u(h.b), kennwerte(h)).i;
        const T = TRANSISTOR;
        const iF = T.is * (Math.exp((u(h.b) - u(h.e)) / UT) - 1), iR = T.is * (Math.exp((u(h.b) - u(h.c)) / UT) - 1);
        const c = iF - iR - iR / T.br, b = iF / T.b + iR / T.br;
        return { c, b, e: c + b };
    }
    /* Eine Periode in Augenblickswerten: bau(grad) liefert das Netz zum
     * Phasenwinkel (0 … 360°), Ergebnis ist die Liste [{ grad, U }]. */
    function periode(bau, punkte) {
        const N = punkte || 180, liste = [];
        let U = null;
        for (let i = 0; i < N; i++) {
            const grad = i * 360 / N, netz = bau(grad);
            U = gleich(netz, U) || gleich(netz);
            liste.push({ grad, U });
        }
        return liste;
    }
    const mittelwert = w => w.reduce((s, x) => s + x, 0) / w.length;
    const effektivwert = w => Math.sqrt(mittelwert(w.map(x => x * x)));

    // ---------- Wechselstrom ----------
    // Leitwerte der Grundbauteile bei der Frequenz f (Hz)
    const leitwert = {
        r: r => C.neu(1 / r),
        l: (l, f) => C.neu(0, -1 / (2 * Math.PI * f * l)),
        c: (c, f) => C.neu(0, 2 * Math.PI * f * c),
        // Widerstand und Induktivität in Reihe, etwa ein Motorstrang
        rl: (r, l, f) => C.durch(1, C.neu(r, 2 * Math.PI * f * l))
    };
    // Zeiger aller Knoten. Komplexes System als doppelt so großes reelles.
    function wechsel(netz) {
        const V = vorbereiten(netz), { fest, idx, unb } = V, n = unb.length;
        const A = Array.from({ length: 2 * n }, () => new Array(2 * n).fill(0)), b = new Array(2 * n).fill(0);
        const zweig = (x, y, g) => {
            const i = idx.get(x); if (i === undefined) return;
            const gr = re(g), gi = im(g);
            A[i][i] += gr; A[i][n + i] -= gi; A[n + i][i] += gi; A[n + i][n + i] += gr;
            const j = idx.get(y);
            if (j !== undefined) { A[i][j] -= gr; A[i][n + j] += gi; A[n + i][j] -= gi; A[n + i][n + j] -= gr; }
            else { const s = C.mal(g, fest.get(y)); b[i] += s.re; b[n + i] += s.im; }
        };
        const strom = (k, i) => { const j = idx.get(k); if (j !== undefined) { b[j] += re(i); b[n + j] += im(i); } };
        V.zweige.forEach(z => { zweig(z.a, z.b, z.g); zweig(z.b, z.a, z.g); });
        V.quellen.forEach(q => {
            zweig(q.p, q.m, 1 / q.ri); zweig(q.m, q.p, 1 / q.ri);
            const i = C.durch(q.u, q.ri); strom(q.p, i); strom(q.m, C.minus(0, i));
        });
        (netz.stroeme || []).forEach(([k, i]) => strom(k, i));
        const x = loese(A, b), U = new Map();
        fest.forEach((u, k) => U.set(k, C.neu(re(u), im(u))));
        unb.forEach((k, i) => U.set(k, C.neu(x[i], x[n + i])));
        return U;
    }
    const zweigstrom = (z, U) => C.mal(z.g, C.minus(U.get(z.a) || 0, U.get(z.b) || 0));
    // Leistung aus Effektivwertzeigern: P in W, Q in var (induktiv positiv), S in VA
    function leistung(u, i) {
        const s = C.mal(u, C.konj(i)), S = C.betrag(s);
        return { P: s.re, Q: s.im, S, cosphi: S ? s.re / S : 1 };
    }

    // ---------- Drehstrom ----------
    // Außenleiterspannungen gegen N, Rechtsdrehfeld L1 → L2 → L3
    const drehstrom = u => ({ L1: C.polar(u, 0), L2: C.polar(u, -120), L3: C.polar(u, 120), N: C.neu(0) });
    /* Drehfeld aus drei Spannungen in der Reihenfolge der Klemmen: 'rechts',
     * 'links' oder null (Außenleiter fehlt, zwei gleich, zu unsymmetrisch). */
    function drehfeld(u1, u2, u3) {
        const a = C.polar(1, 120), a2 = C.polar(1, -120);
        const mit = C.betrag(C.plus(u1, C.plus(C.mal(a, u2), C.mal(a2, u3)))) / 3;
        const gegen = C.betrag(C.plus(u1, C.plus(C.mal(a2, u2), C.mal(a, u3)))) / 3;
        const gross = Math.max(mit, gegen);
        if (gross < 1 || Math.min(mit, gegen) > 0.4 * gross) return null;
        return mit > gegen ? 'rechts' : 'links';
    }

    // ---------- Widerstand ----------
    // Ersatzwiderstand zwischen a und b (Ω): 1 A einspeisen, R = U.
    // Infinity = keine Verbindung.
    function widerstand(zweige, a, b) {
        if (a === b) return 0;
        const u = gleich({ zweige, fest: [[b, 0]], stroeme: [[a, 1]] }).get(a);
        return u === undefined ? Infinity : u;
    }

    const api = {
        C, loese, erreichbar, gleich, halbleiterStrom, periode, mittelwert, effektivwert,
        leitwert, wechsel, zweigstrom, leistung, drehstrom, drehfeld, widerstand, DIODEN
    };
    wurzel.ElNetz = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
