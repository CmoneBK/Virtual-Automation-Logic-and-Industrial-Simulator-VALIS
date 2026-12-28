/* =====================================================================
 * VALIS – Hauptstromkreis im Elektroplan-Editor frei verdrahten
 * ---------------------------------------------------------------------
 * Eigene Zeichenfläche neben dem Steuerstromkreis: Bauteile aus der Leiste
 * ziehen, Klemmen mit Leitungen verbinden, an L1, L2, L3, N und PE anschließen.
 * Gerechnet wird mit der Netzliste aus hauptstromkreis.js, deshalb verhält
 * sich der Plan so, wie er verdrahtet ist. Der freie Plan gilt in der
 * Simulation statt der Antriebe aus dem Dialog und erscheint auch im
 * Auto-Schaltplan. Gespeichert wird er mit der Anlage.
 * ===================================================================== */
(function () {
    'use strict';
    const H = window.Hauptstromkreis;
    if (!H || window.Hauptplan) return;
    const { POLE, OBEN, UNTEN, SCHIENEN, LX, PLAN_Y, TINTE, AN, zahl, esc } = H;
    const NS = 'http://www.w3.org/2000/svg', RASTER = 10;
    const HOEHE = { sicherung: 50, schalter: 60, relais: 50, schuetz: 60, motor: 90, knoten: 0 };
    const TEXT = { sicherung: 'Sicherungen', schalter: 'Motorschutzschalter', relais: 'Motorschutzrelais', schuetz: 'Hauptkontakte Schütz', motor: 'Drehstrommotor', knoten: 'Abzweig' };
    let plan = { teile: [], draehte: [] }, wahl = null, offen = false, zoom = 1, box = null, zieht = null, bilder = [], rueck = [];
    const doc = () => { try { return window._cedDoc ? window._cedDoc() : document; } catch (e) { return document; } };
    const teil = id => plan.teile.find(t => t.id === id);
    const rast = v => Math.round(v / RASTER) * RASTER;
    const sym = () => window.iecSymMap || {};
    const wirksam = () => (window.Hauptmessen ? window.Hauptmessen.wirksam() : null);      // eingebaute Fehler
    const sucht = () => !!(window.Hauptmessen && window.Hauptmessen.laeuft());             // Fehlersuche: keine Ursache verraten

    // ---------- Geometrie ----------
    function klemme(p, ende) {
        const i = ende.indexOf(':'); if (i < 0) return { schiene: ende, y: PLAN_Y[ende] };
        const t = p.teile.find(x => x.id === ende.slice(0, i)), k = ende.slice(i + 1); if (!t) return null;
        if (t.art === 'knoten') return { x: t.x, y: t.y, dir: '' };
        if (t.art === 'motor') {
            if (k === 'PE') return { x: t.x + 80, y: t.y + 45, dir: 'r' };
            const o = OBEN.indexOf(k), u = UNTEN.indexOf(k);
            return o >= 0 ? { x: t.x + 40 * o, y: t.y, dir: 'u' } : { x: t.x + 40 * u, y: t.y + HOEHE.motor, dir: 'd' };
        }
        const o = POLE.findIndex(q => q[0] === k), u = POLE.findIndex(q => q[1] === k);
        return o >= 0 ? { x: t.x + 40 * o, y: t.y, dir: 'u' } : { x: t.x + 40 * u, y: t.y + HOEHE[t.art], dir: 'd' };
    }
    const klemmen = t => t.art === 'knoten' ? ['k'] : t.art === 'motor' ? OBEN.concat(t.bruecke ? [] : UNTEN, 'PE') : [].concat(...POLE);
    // Rechtwinkliger Weg einer Leitung. d.y = Höhe der waagerechten Strecke, d.x = Abgriff an der Schiene
    function weg(p, d) {
        let a = klemme(p, d.a), b = klemme(p, d.b); if (!a || !b) return null;
        if (b.schiene) [a, b] = [b, a];
        const sauber = l => l.filter((q, i) => !i || q[0] !== l[i - 1][0] || q[1] !== l[i - 1][1]);
        if (a.schiene && b.schiene) { const x = d.x || 100; return [[x, a.y], [x, b.y]]; }
        if (a.schiene) {
            if (b.dir === 'r') { const x = Math.max(d.x || 0, b.x + 20); return [[x, a.y], [x, b.y], [b.x, b.y]]; }
            if (b.dir === 'd') { const x = d.x != null && Math.abs(d.x - b.x) >= 20 ? d.x : b.x + 20, y = d.y || b.y + 20; return [[x, a.y], [x, y], [b.x, y], [b.x, b.y]]; }
            return [[b.x, a.y], [b.x, b.y]];
        }
        if (a.dir === 'r' || b.dir === 'r') {
            if (b.dir === 'r') [a, b] = [b, a];
            const x = a.x + 20, y = d.y || (b.dir === 'd' ? b.y + 20 : b.dir === 'u' ? b.y - 20 : b.y);
            return sauber([[a.x, a.y], [x, a.y], [x, y], [b.x, y], [b.x, b.y]]);
        }
        if (!a.dir || !b.dir) {
            const k = a.dir ? b : a, q = a.dir ? a : b;
            let y = d.y != null ? d.y : k.y;
            if (q.dir === 'u' && y > q.y) y = q.y - 10; if (q.dir === 'd' && y < q.y) y = q.y + 10;
            return sauber([[k.x, k.y], [k.x, y], [q.x, y], [q.x, q.y]]);
        }
        if (a.dir === 'u' && b.dir === 'd') [a, b] = [b, a];
        if (a.dir === 'd' && b.dir === 'u') {
            if (b.y >= a.y + 10) { if (a.x === b.x) return [[a.x, a.y], [b.x, b.y]]; const y = d.y != null && d.y > a.y && d.y < b.y ? d.y : rast((a.y + b.y) / 2); return [[a.x, a.y], [a.x, y], [b.x, y], [b.x, b.y]]; }
            const x = d.x != null ? d.x : Math.max(a.x, b.x) + 60, ya = a.y + 20, yb = b.y - 20;
            return [[a.x, a.y], [a.x, ya], [x, ya], [x, yb], [b.x, yb], [b.x, b.y]];
        }
        const y = a.dir === 'd' ? Math.max(d.y || 0, Math.max(a.y, b.y) + 10) : Math.min(d.y != null ? d.y : 1e9, Math.min(a.y, b.y) - 10);
        return [[a.x, a.y], [a.x, y], [b.x, y], [b.x, b.y]];
    }
    // Neue Leitung so legen, dass sie nicht auf einer anderen waagerechten Strecke liegt
    function legen(p, d) {
        const strecken = l => { const r = []; for (let i = 1; l && i < l.length; i++) if (l[i][1] === l[i - 1][1] && l[i][0] !== l[i - 1][0]) r.push([l[i][1], Math.min(l[i][0], l[i - 1][0]), Math.max(l[i][0], l[i - 1][0])]); return r; };
        const andere = [].concat(...p.draehte.filter(x => x !== d && ![x.a, x.b].some(e => e === d.a || e === d.b)).map(x => strecken(weg(p, x))));
        const frei = () => strecken(weg(p, d)).every(([y, x1, x2]) => andere.every(([y2, a, b]) => Math.abs(y - y2) > 4 || x2 <= a || x1 >= b));
        if (frei()) return d;
        const s = strecken(weg(p, d))[0]; if (!s) return d;
        for (let k = 1; k < 12; k++) for (const v of [k, -k]) { d.y = s[0] + v * RASTER; if (frei()) return d; }
        delete d.y; return d;
    }

    // ---------- Zeichnen (Editor und Auto-Schaltplan) ----------
    function groesse(p) {
        let b = 500, h = 300;
        p.teile.forEach(t => { b = Math.max(b, t.x + (t.art === 'motor' ? 260 : 130)); h = Math.max(h, t.y + HOEHE[t.art] + (t.art === 'motor' ? (t.bruecke ? 120 : 190) : 40)); });
        p.draehte.forEach(d => (weg(p, d) || []).forEach(q => { b = Math.max(b, q[0] + 40); h = Math.max(h, q[1] + 30); }));
        return { breite: b, hoehe: h };
    }
    function kennzeichen(p, namen) {
        const n = {}; let f = 1;
        p.teile.forEach(t => {
            if (t.art === 'sicherung' || t.art === 'schalter' || t.art === 'relais') n[t.id] = '-FC' + f++;
            else if (t.art === 'schuetz') n[t.id] = t.variable ? String(namen[t.variable] || t.variable).split(' ')[0] : '-QA?';
            else if (t.art === 'motor') n[t.id] = t.name;
        });
        return n;
    }
    function bedienen(t, pol) {
        const Z = H.zustaende(), z = Z[t.id]; if (!z) return;
        if (t.art === 'sicherung') { z.ganz[pol] = !z.ganz[pol]; if (!z.ganz.includes(false)) z.grund = ''; }
        else if (H.schutzBedienen({ schutz: t }, z) === 'heiss') H.toast('Der Auslöser ist noch zu warm. Warte einen Moment und versuche es dann noch einmal.');
        try { runSimulationTick(); } catch (e) {}
    }
    /* Plan in g zeichnen. Rückgabe: { g, neu(st) } mit der Anzeige der Simulation.
     * o.fest = Bild im Auto-Schaltplan (nur Bedienen), sonst mit Klemmen und Griffen. */
    function zeichne(d, g, p, o) {
        const P = H.pinsel(d, g), kz = kennzeichen(p, o.namen || {}), M = groesse(p), setzer = [], linien = [];
        SCHIENEN.forEach(s => {
            const y = PLAN_Y[s];
            P.el('line', { x1: 60, y1: y, x2: M.breite, y2: y, stroke: TINTE, 'stroke-width': 2.5, 'stroke-dasharray': s === 'PE' ? '10 4 2 4' : (s === 'N' ? '14 4' : 'none') });
            P.text(50, y + 4, s, { a: 'end', b: true });
            P.el('line', { x1: 60, y1: y, x2: M.breite, y2: y, stroke: 'transparent', 'stroke-width': 16, 'data-hp-schiene': s });
        });
        p.draehte.forEach((x, i) => {
            const l = weg(p, x); if (!l) return;
            const pts = l.map(q => q.join(',')).join(' '), pe = [x.a, x.b].some(e => e === 'PE' || /:PE$/.test(e));
            const e = P.el('polyline', { points: pts, fill: 'none', stroke: wahl === 'd' + i && !o.fest ? '#1976d2' : TINTE, 'stroke-width': wahl === 'd' + i && !o.fest ? 3.5 : 2, 'stroke-linejoin': 'round', 'data-hp-linie': i });
            if (pe) e.setAttribute('stroke-dasharray', '10 4 2 4');
            if (!(wahl === 'd' + i && !o.fest)) linien.push([e, x.a]);
            [x.a, x.b].forEach((en, k) => { if (SCHIENEN.includes(en)) { const q = (SCHIENEN.includes(x.b) && !SCHIENEN.includes(x.a)) || k === 0 ? l[0] : l[l.length - 1]; P.punkt(q[0], q[1]); } });
            P.el('polyline', { points: pts, fill: 'none', stroke: 'transparent', 'stroke-width': 12, 'data-hp-draht': i, style: o.fest ? '' : 'cursor:pointer' });
        });
        p.teile.forEach(t => {
            const gt = P.el('g', { 'data-hp-teil': t.id }), Q = H.pinsel(d, gt), xs = [0, 40, 80].map(v => t.x + v), h = HOEHE[t.art], n = kz[t.id];
            if (t.art !== 'knoten' && !o.fest) Q.el('rect', { x: t.x - 16, y: t.y - 2, width: t.art === 'motor' ? 100 : 112, height: h + 4, rx: 4, fill: wahl === t.id ? 'rgba(25,118,210,.10)' : 'transparent', stroke: wahl === t.id ? '#1976d2' : 'none', 'stroke-dasharray': '4 3', style: 'cursor:move' });
            const titel = s => { const e = d.createElementNS(NS, 'title'); e.textContent = s; gt.appendChild(e); };
            if (t.art === 'knoten') Q.el('circle', { cx: t.x, cy: t.y, r: wahl === t.id && !o.fest ? 5 : 3, fill: wahl === t.id && !o.fest ? '#1976d2' : TINTE });
            if (t.art === 'sicherung') {
                xs.forEach((x, i) => {
                    Q.linie([[x, t.y], [x, t.y + 11]]); Q.linie([[x, t.y + 39], [x, t.y + 50]]);
                    const gs = Q.el('g', { 'data-hp-pol': i }), r = Q.el('rect', { x: x - 6, y: t.y + 11, width: 12, height: 28, fill: '#fff', stroke: TINTE, 'stroke-width': 2 }, gs), f = Q.el('line', { x1: x, y1: t.y + 11, x2: x, y2: t.y + 39, stroke: TINTE, 'stroke-width': 1.5 }, gs);
                    setzer.push(z => { f.style.display = !z[t.id] || z[t.id].ganz[i] ? '' : 'none'; r.setAttribute('stroke', !z[t.id] || z[t.id].ganz[i] ? TINTE : '#c62828'); });
                });
                Q.text(xs[0] - 26, t.y + 29, n, { a: 'end', b: true }); titel('Sicherung: anklicken zum Unterbrechen oder Ersetzen');
            }
            if (t.art === 'schuetz' || t.art === 'schalter') {
                const s = H.kontakte(Q, xs, t.y + 30, n, POLE, t.art, t.art === 'schalter' ? 'Motorschutzschalter: anklicken zum Ein- und Ausschalten oder Rückstellen' : '', t.variable && t.art === 'schuetz' ? t.variable : '');
                xs.forEach(x => { Q.linie([[x, t.y], [x, t.y + 5]]); Q.linie([[x, t.y + 55], [x, t.y + 60]]); });
                if (t.art === 'schalter') { xs.forEach(x => Q.linie([[x, t.y + 43], [x, t.y + 45], [x + 6, t.y + 45], [x + 6, t.y + 51], [x, t.y + 51], [x, t.y + 56]], null, 1.6)); Q.text(xs[2] + 16, t.y + 34, 'I> ' + zahl(H.irWirksam(t, wirksam()), 1) + ' A', { g: 10, f: '#555' }); setzer.push(z => s(!z[t.id] || z[t.id].ein)); }
                else setzer.push((z, st) => s(!!(t.variable && st[t.variable])));
            }
            if (t.art === 'relais') {
                Q.el('rect', { x: xs[0] - 14, y: t.y + 11, width: 114, height: 28, fill: '#fff', stroke: TINTE, 'stroke-width': 2 });
                xs.forEach(x => Q.linie([[x, t.y], [x, t.y + 19], [x + 8, t.y + 19], [x + 8, t.y + 31], [x, t.y + 31], [x, t.y + 50]], null, 1.8));
                Q.text(xs[0] - 26, t.y + 29, n, { a: 'end', b: true }); Q.text(xs[2] + 26, t.y + 29, zahl(H.irWirksam(t, wirksam()), 1) + ' A', { g: 10, f: '#555' }); titel('Motorschutzrelais: anklicken zum Rückstellen');
            }
            if (t.art === 'motor') motor(Q, t, n, setzer, o, xs);
            if (o.fest && ['sicherung', 'schalter', 'relais'].includes(t.art)) {
                gt.style.cursor = 'pointer';
                gt.addEventListener('click', e => { const pol = e.target.closest('[data-hp-pol]'); if (t.art !== 'sicherung' || pol) bedienen(t, pol ? +pol.getAttribute('data-hp-pol') : 0); });
            }
            if (!o.fest) klemmen(t).forEach(k => { const q = klemme(p, t.id + ':' + k); Q.el('circle', { cx: q.x, cy: q.y, r: t.art === 'knoten' ? 6 : 5, fill: t.art === 'knoten' ? 'transparent' : 'rgba(25,118,210,.25)', stroke: t.art === 'knoten' ? 'none' : '#1976d2', 'stroke-width': 1, 'data-hp-klemme': t.id + ':' + k, style: 'cursor:crosshair' }); });
        });
        return { g, ...M, neu(st) {
            const Z = H.zustaende(), da = H.aktiv(), still = sucht();
            setzer.forEach(f => f(Z, st || {}));
            linien.forEach(([e, k]) => { const kn = Z._ && Z._.w(k), an = da && !still && Z._ && (Z._.spannung.has(kn) || Z._.strom.has(kn)) ? AN : TINTE; if (e.getAttribute('stroke') !== an) { e.setAttribute('stroke', an); e.setAttribute('data-hs-an', an === AN ? '1' : '0'); } });
        } };
    }
    function motor(Q, t, name, setzer, o, xs) {
        const xm = xs[1], y = t.y + 45, r = 31, rand = v => Math.sqrt(r * r - v * v), g = Q.el('g', { 'data-hs-motor': t.name });
        xs.forEach((x, i) => {
            const q = xm + (i - 1) * 18;
            Q.linie([[x, t.y], [x, t.y + 4], [q, t.y + 11], [q, y - rand((i - 1) * 18)]]); Q.text(x + 5, t.y - 4, OBEN[i], { g: 9, f: '#666' });
            if (!t.bruecke) { Q.linie([[x, t.y + 90], [x, t.y + 86], [q, t.y + 79], [q, y + rand((i - 1) * 18)]]); Q.text(x + 5, t.y + 100, UNTEN[i], { g: 9, f: '#666' }); }
        });
        const kreis = Q.el('circle', { cx: xm, cy: y, r, fill: '#fff', stroke: TINTE, 'stroke-width': 2 }, g), pfeil = Q.el('path', { d: '', fill: 'none', stroke: AN, 'stroke-width': 3, 'stroke-linecap': 'round' }, g);
        Q.text(xm, y + 1, 'M', { a: 'middle', g: 17, b: true, in: g }); Q.text(xm, y + 17, '3~', { a: 'middle', g: 12, in: g });
        Q.linie([[xm + r, y], [t.x + 80, y]]); Q.text(t.x + 74, y - 5, 'PE', { g: 9, f: '#666' });
        Q.text(t.x - 26, y + 4, name, { a: 'end', b: true });
        const m = t.motor, x0 = t.x - 90, y0 = t.y + (t.bruecke ? 112 : 124) + (t.bruecke ? 0 : 60);
        Q.text(x0, y0, `${zahl(m.P, m.P % 1 ? (m.P * 10 % 1 ? 2 : 1) : 0)} kW · ${m.U} V · ${zahl(m.I, 1)} A · ${Math.round(m.n)} 1/min` + (t.bruecke ? ' · ' + (t.bruecke === 'stern' ? 'Y' : 'Δ') : ''), { g: 11, f: '#444' });
        const werte = Q.text(x0, y0 + 17, '', { b: true }), hinweis = [0, 1, 2].map(i => Q.text(x0, y0 + 34 + 14 * i, '')); let alt = null;
        setzer.push(Z => {
            const z = Z[t.id] || {}, dreht = Math.abs(z.n || 0) > 20, da = H.aktiv(), v = z.n > 0 ? 1 : -1, R = r + 8, xb = xm - Math.sqrt(R * R - 400);
            kreis.setAttribute('stroke', dreht ? AN : TINTE);
            pfeil.setAttribute('d', dreht ? `M ${xb} ${y + v * 20} A ${R} ${R} 0 0 ${v > 0 ? 1 : 0} ${xb} ${y - v * 20} l -8 ${v * 2} M ${xb} ${y - v * 20} l 1 ${v * 9}` : '');
            const w = da && !sucht() && (z.verbunden || dreht) ? `${Math.round(Math.abs(z.n) / 5) * 5} 1/min · ${zahl(z.i || 0, 1)} A` : ''; if (werte.textContent !== w) werte.textContent = w;
            let [art, s] = H.motorMeldung(H.netz() || plan, Z, t, da); if (sucht() && art === 'fehler') s = dreht ? 'Störung: Der Motor läuft nicht richtig.' : 'Störung: Der Motor steht.'; const txt = H.uebersetzt(s);
            if (txt !== alt) { alt = txt; const zl = H.zeilen(txt, 38); hinweis.forEach((e, j) => { e.textContent = zl[j] || ''; e.setAttribute('fill', art === 'fehler' ? '#c62828' : art === 'an' ? '#2e7d32' : '#555'); }); }
        });
    }

    // ---------- Editor ----------
    function speichern(still) { H.freiSetzen(plan.teile.length ? plan : null, still); malen(); }
    function merken() { rueck.push(JSON.stringify(plan)); if (rueck.length > 50) rueck.shift(); }
    function zurueck() { if (!rueck.length) return; plan = JSON.parse(rueck.pop()); wahl = null; speichern(); }
    function neueId(art) { const v = { sicherung: 'F', schalter: 'S', relais: 'R', schuetz: 'K', motor: 'M', knoten: 'T' }[art]; let n = 1; while (teil(v + n)) n++; return v + n; }
    function neuesTeil(art, x, y) {
        const t = { id: neueId(art), art, x: Math.max(100, rast(x)), y: Math.max(150, rast(y)) };
        if (art === 'schuetz') t.variable = '';
        if (art === 'schalter' || art === 'relais') Object.assign(t, { ir: H.MOTOREN[1].I, variable: '', meldung: 'bereit' });
        if (art === 'motor') { let n = 1; while (plan.teile.some(q => q.name === '-MA' + n)) n++; Object.assign(t, { name: '-MA' + n, motor: Object.assign({}, H.MOTOREN[1]), last: 0.8, bruecke: 'stern', rechts: '', links: '' }); }
        return t;
    }
    // Leitung ziehen: Enden verbinden, auf einer Leitung entsteht ein Abzweig
    function verbinden(a, b, x) {
        if (!a || !b || a === b || plan.draehte.some(d => (d.a === a && d.b === b) || (d.a === b && d.b === a))) return false;
        if (SCHIENEN.includes(a) && SCHIENEN.includes(b)) return false;
        const d = { a, b }; if (x != null && (SCHIENEN.includes(a) || SCHIENEN.includes(b))) d.x = rast(x);
        plan.draehte.push(legen(plan, d)); return true;
    }
    function abzweig(i, x, y) {
        const d = plan.draehte[i], l = weg(plan, d); if (!l) return null;
        let best = null;
        for (let k = 1; k < l.length; k++) {
            const [a, b] = [l[k - 1], l[k]], px = Math.max(Math.min(a[0], b[0]), Math.min(Math.max(a[0], b[0]), rast(x))), py = Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), rast(y))), e = Math.hypot(px - x, py - y);
            if (!best || e < best.e) best = { e, px, py, k };
        }
        // Reihenfolge des Wegs kann gegenüber a und b gedreht sein
        const ka = klemme(plan, d.a), vorn = SCHIENEN.includes(d.a) ? l[0][1] === ka.y : (l[0][0] === ka.x && l[0][1] === ka.y);
        const t = { id: neueId('knoten'), art: 'knoten', x: best.px, y: best.py }, [e1, e2] = vorn ? [d.a, d.b] : [d.b, d.a];
        plan.teile.push(t); plan.draehte.splice(i, 1);
        const q = l.slice(1, -1).map(z => z[1]), y1 = q.length ? q[0] : null;
        const teilen = (p1, p2) => { const n = { a: p1, b: p2 }; if (y1 != null && !SCHIENEN.includes(p1) && !SCHIENEN.includes(p2)) { n.y = y1; } if (d.x != null && (SCHIENEN.includes(p1) || SCHIENEN.includes(p2))) n.x = d.x; plan.draehte.push(n); const w = weg(plan, n); if (n.y != null && w && w.some(s => s[1] !== best.py && s[1] === n.y) && best.k !== 2 && !l.some(s => s[1] === n.y && w.length > 3)) delete n.y; };
        teilen(e1, t.id + ':k'); teilen(t.id + ':k', e2);
        return t.id + ':k';
    }
    function loeschen() {
        if (!wahl) return; merken();
        if (/^d\d+$/.test(wahl) && plan.draehte[+wahl.slice(1)]) plan.draehte.splice(+wahl.slice(1), 1);
        else { plan.draehte = plan.draehte.filter(d => ![d.a, d.b].some(e => e.startsWith(wahl + ':'))); plan.teile = plan.teile.filter(t => t.id !== wahl); }
        // Abzweige ohne Leitung verschwinden mit
        plan.teile = plan.teile.filter(t => t.art !== 'knoten' || plan.draehte.some(d => d.a === t.id + ':k' || d.b === t.id + ':k'));
        wahl = null; speichern();
    }
    const F = 'width:100%;box-sizing:border-box;background:#2d2d30;color:#fff;border:1px solid #555;border-radius:3px;font-size:11px;padding:3px;margin:2px 0 6px';
    function eigenschaften() {
        const e = box && box.querySelector('.hp-eigen'); if (!e) return;
        const t = teil(wahl);
        if (!t) { e.innerHTML = /^d\d+$/.test(wahl || '') ? '<b>Leitung</b><p>Mit Entf löschen. Die waagerechte Strecke lässt sich verschieben.</p>' : '<p>Ziehe Bauteile auf die Fläche. Verbinde Klemmen, indem du von einer Klemme zur nächsten ziehst. Leitungen enden auch auf L1, L2, L3, N und PE oder auf einer anderen Leitung.</p><p>Bei laufender Anlage schaltest du Sicherungen und Motorschutz mit einem Klick.</p>'; return; }
        const w = (k, l, v) => `<select data-e="${k}" style="${F}">${l.map(([a, b]) => `<option value="${esc(a)}"${String(a) === String(v) ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
        const f = (n, i) => `<label>${n}${i}</label>`, num = (k, v, s) => `<input type="number" data-e="${k}" value="${v}" min="0" step="${s}" style="${F}">`;
        const outs = (globalOutputs || []).filter(v => !/^[RS]\d+(_(?:RS|SR))?$/i.test(v) && componentTypes[v] !== 'analog_out'), ins = (globalInputs || []).filter(v => componentTypes[v] !== 'analog_in');
        const mit = (l, v, leer) => [['', leer]].concat((v && !l.includes(v) ? l.concat(v) : l).map(x => [x, x]));
        let h = `<b>${TEXT[t.art]}</b>`;
        if (t.art === 'schuetz') h += f('Ausgang der Spule', w('variable', mit(outs, t.variable, 'Ausgang wählen …'), t.variable));
        if (t.art === 'schalter' || t.art === 'relais') h += f('Einstellwert in A', num('ir', t.ir, 0.1)) + f('Hilfskontakt als Eingang', w('variable', mit(ins, t.variable, 'nicht im Programm'), t.variable)) + (t.variable ? f('Signal 1 bedeutet', w('meldung', [['bereit', 'Motorschutz in Ordnung'], ['ausgeloest', 'Motorschutz hat ausgelöst']], t.meldung)) : '');
        if (t.art === 'motor') {
            const m = t.motor, nr = H.MOTOREN.findIndex(x => ['P', 'U', 'I', 'cosphi', 'n'].every(k => x[k] === m[k]));
            h += f('Kennzeichen des Motors', `<input data-e="name" value="${esc(t.name)}" maxlength="12" style="${F}">`) + f('Motor', w('vorlage', [[-1, 'eigene Werte']].concat(H.MOTOREN.map((x, i) => [i, `${zahl(x.P, x.P % 1 ? (x.P * 10 % 1 ? 2 : 1) : 0)} kW, ${x.U} V`])), nr))
                + f('Leistung in kW', num('P', m.P, 0.01)) + f('Spannung in V', w('U', [['230/400', '230/400'], ['400/690', '400/690']], m.U)) + f('Bemessungsstrom bei 400 V in A', num('I', m.I, 0.1)) + f('Leistungsfaktor', num('cosphi', m.cosphi, 0.01)) + f('Drehzahl in 1/min', num('n', m.n, 1)) + f('Belastung in %', num('last', Math.round(t.last * 100), 5))
                + f('Brücken im Klemmkasten', w('bruecke', [['stern', 'Sternschaltung'], ['dreieck', 'Dreieckschaltung'], ['', 'keine (sechs Klemmen)']], t.bruecke))
                + f('2D-Anlage: Rechtslauf wirkt wie', w('rechts', mit(outs, t.rechts, 'keine Verbindung'), t.rechts)) + f('2D-Anlage: Linkslauf wirkt wie', w('links', mit(outs, t.links, 'keine Verbindung'), t.links));
        }
        e.innerHTML = h + `<button type="button" class="tool-btn" data-hp="loeschen" style="background:#777;color:#fff;width:100%">🗑 Löschen</button>`;
    }
    function aendern(k, v) {
        const t = teil(wahl); if (!t) return; merken();
        if (k === 'ir') t.ir = Math.max(0.1, +v || 0.1);
        else if (k === 'last') t.last = Math.max(0, Math.min(2, +v / 100));
        else if (k === 'vorlage') { if (H.MOTOREN[v]) t.motor = Object.assign({}, H.MOTOREN[v]); }
        else if (['P', 'I', 'cosphi', 'n'].includes(k)) { if (+v > 0) t.motor[k] = +v; }
        else if (k === 'U') t.motor.U = v;
        else if (k === 'bruecke') { t.bruecke = v; if (v) plan.draehte = plan.draehte.filter(d => ![d.a, d.b].some(e => UNTEN.some(u => e === t.id + ':' + u))); }
        else t[k] = k === 'name' ? String(v).trim() || t.name : v;
        if (t.art === 'schuetz' && k === 'variable') H.alsSchuetz(v);
        if ((t.art === 'schalter' || t.art === 'relais') && k === 'variable') H.alsHilfskontakt(v);
        speichern(); eigenschaften();
    }
    let bild = null;
    function malen() {
        if (!box || !offen) return;
        const svg = box.querySelector('svg.hp-svg'), M = groesse(plan), b = Math.max(1400, M.breite + 200), h = Math.max(800, M.hoehe + 100);
        svg.setAttribute('viewBox', `0 0 ${b} ${h}`); Object.assign(svg.style, { width: b * zoom + 'px', height: h * zoom + 'px' });
        svg.innerHTML = ''; const g = box.ownerDocument.createElementNS(NS, 'g'); g.setAttribute('class', 'hp-plan'); svg.appendChild(g);
        bild = zeichne(box.ownerDocument, g, plan, { namen: sym() });
        try { bild.neu(spsState); } catch (e) {}
        if (window.Hauptmessen) window.Hauptmessen.zeichnen();
    }
    // Zoom so wählen, dass der Plan in die Breite passt
    function einpassen() {
        const f = box.querySelector('.hp-flaeche'); zoom = plan.teile.length ? Math.max(0.5, Math.min(1.2, f.clientWidth / (groesse(plan).breite + 20))) : 1; malen(); f.scrollLeft = f.scrollTop = 0;
    }
    const ort = e => { const r = box.querySelector('svg.hp-svg').getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; };
    function ziel(e) {
        const p = ort(e); let best = null;
        plan.teile.forEach(t => klemmen(t).forEach(k => { const q = klemme(plan, t.id + ':' + k), a = Math.hypot(q.x - p.x, q.y - p.y); if (a < 14 && (!best || a < best.a)) best = { a, ende: t.id + ':' + k }; }));
        if (best) return best.ende;
        const s = SCHIENEN.find(k => Math.abs(PLAN_Y[k] - p.y) < 9); if (s) return s;
        const el = box.ownerDocument.elementFromPoint(e.clientX, e.clientY), d = el && el.getAttribute && el.getAttribute('data-hp-draht');
        return d != null ? { draht: +d, x: p.x, y: p.y } : null;
    }
    function unten(e) {
        if (e.button) return; const z = e.target, p = ort(e); box.focus({ preventScroll: true });
        const kl = z.getAttribute('data-hp-klemme'), sch = z.getAttribute('data-hp-schiene'), dr = z.getAttribute('data-hp-draht'), gt = z.closest('[data-hp-teil]');
        if (kl && !(teil(kl.split(':')[0]).art === 'knoten' && e.shiftKey)) zieht = { art: 'leitung', von: kl, p };
        else if (sch) zieht = { art: 'leitung', von: sch, p };
        else if (dr != null) { wahl = 'd' + dr; zieht = { art: 'draht', i: +dr, p, alt: JSON.stringify(plan) }; malen(); eigenschaften(); }
        else if (gt) { const t = teil(gt.getAttribute('data-hp-teil')), pol = z.closest('[data-hp-pol]'); zieht = { art: 'teil', t, p, x: t.x, y: t.y, pol: pol ? +pol.getAttribute('data-hp-pol') : null, alt: JSON.stringify(plan) }; wahl = t.id; malen(); eigenschaften(); }
        else { wahl = null; malen(); eigenschaften(); return; }
        e.preventDefault();
        const d = box.ownerDocument; d.addEventListener('pointermove', bewegen); d.addEventListener('pointerup', loslassen);
    }
    function bewegen(e) {
        if (!zieht) return; const p = ort(e);
        if (Math.hypot(p.x - zieht.p.x, p.y - zieht.p.y) > 4) zieht.bewegt = true; if (!zieht.bewegt) return;
        if (zieht.art === 'teil') { zieht.t.x = Math.max(100, rast(zieht.x + p.x - zieht.p.x)); zieht.t.y = Math.max(140, rast(zieht.y + p.y - zieht.p.y)); malen(); }
        if (zieht.art === 'draht') { const d = plan.draehte[zieht.i]; if (SCHIENEN.includes(d.a) || SCHIENEN.includes(d.b)) d.x = rast(p.x); else d.y = rast(p.y); malen(); }
        if (zieht.art === 'leitung') {
            const svg = box.querySelector('svg.hp-svg'); let l = svg.querySelector('.hp-vorschau');
            if (!l) { l = box.ownerDocument.createElementNS(NS, 'line'); l.setAttribute('class', 'hp-vorschau'); l.setAttribute('stroke', '#1976d2'); l.setAttribute('stroke-width', 2); l.setAttribute('stroke-dasharray', '5 4'); l.setAttribute('pointer-events', 'none'); svg.appendChild(l); }
            const q = klemme(plan, zieht.von); l.setAttribute('x1', q.schiene ? zieht.p.x : q.x); l.setAttribute('y1', q.y); l.setAttribute('x2', p.x); l.setAttribute('y2', p.y);
        }
        if (zieht.art === 'neu') { const s = zieht.schatten; s.style.left = e.clientX + 8 + 'px'; s.style.top = e.clientY + 8 + 'px'; }
    }
    function loslassen(e) {
        const d = box.ownerDocument; d.removeEventListener('pointermove', bewegen); d.removeEventListener('pointerup', loslassen);
        const z = zieht; zieht = null; if (!z) return;
        if (z.art === 'neu') {
            z.schatten.remove(); const f = box.querySelector('.hp-flaeche').getBoundingClientRect(), drin = e.clientX > f.left && e.clientX < f.right && e.clientY > f.top && e.clientY < f.bottom;
            merken(); let x, y;
            if (z.bewegt) { if (!drin) { rueck.pop(); return; } const p = ort(e); x = p.x - 40; y = p.y - HOEHE[z.teil] / 2; }
            else { x = 160; y = { sicherung: 150, schalter: 220, relais: 440, schuetz: 340, motor: 540 }[z.teil]; while (plan.teile.some(t => Math.abs(t.x - x) < 130 && Math.abs(t.y - y) < 60)) x += 180; }
            const t = neuesTeil(z.teil, x, y); plan.teile.push(t); wahl = t.id; speichern(); eigenschaften(); return;
        }
        if (z.art === 'leitung') {
            const v = box.querySelector('.hp-vorschau'); if (v) v.remove(); if (!z.bewegt) { const id = z.von.split(':')[0]; if (teil(id)) { wahl = id; malen(); eigenschaften(); } return; }
            merken(); let nach = ziel(e); if (nach && nach.draht != null) { const dd = plan.draehte[nach.draht]; nach = dd.a === z.von || dd.b === z.von ? null : abzweig(nach.draht, nach.x, nach.y); }
            const p = ort(e); if (!verbinden(z.von, nach, SCHIENEN.includes(z.von) ? z.p.x : p.x)) { plan = JSON.parse(rueck.pop()); malen(); return; }
            wahl = null; speichern(); eigenschaften(); return;
        }
        if (z.bewegt) { rueck.push(z.alt); speichern(true); return; }
        if (z.art === 'teil' && H.aktiv() && (z.t.art === 'schalter' || z.t.art === 'relais' || (z.t.art === 'sicherung' && z.pol != null))) bedienen(H.netz().teile.find(t => t.id === z.t.id), z.pol || 0);
    }
    function bauen() {
        const d = doc(), leiste = d.getElementById('ced-palette'); if (!leiste) return null;
        const alt = d.getElementById('hp-editor'); if (alt) alt.remove();
        box = d.createElement('div'); box.id = 'hp-editor'; box.tabIndex = 0;
        box.setAttribute('style', 'display:none;flex:1;min-height:0;outline:none;position:relative');
        const K = 'background:#555;color:#fff;';
        box.innerHTML = `<div style="width:190px;background:#252526;border-right:1px solid #444;overflow-y:auto;flex-shrink:0;padding:6px;color:#ddd;font-size:11px">
            <div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:6px"><button type="button" class="tool-btn" data-hp="antriebe" title="Aus den Antrieben im Dialog einen fertigen Plan zeichnen, den du dann ändern kannst" style="${K}background:#2e7d32">Aus Antrieben</button><button type="button" class="tool-btn" data-hp="zurueck" title="Rückgängig (Strg+Z)" style="${K}">↶</button><button type="button" class="tool-btn" data-hp="kleiner" title="Verkleinern" style="${K}">−</button><button type="button" class="tool-btn" data-hp="groesser" title="Vergrößern" style="${K}">+</button><button type="button" class="tool-btn" data-hp="einpassen" title="An Panel anpassen" style="${K}">⇲</button><button type="button" class="tool-btn" data-hp="messen" title="Multimeter und Fehlersuche im Hauptstromkreis: Spannung, Strom mit der Zange, Drehfeld und Durchgang" style="${K}background:#00838f">🩺 Messen</button><button type="button" class="tool-btn" data-hp="leeren" title="Den ganzen Hauptstromkreis löschen" style="${K}background:#777">♻ Leeren</button></div>
            <div class="ced-pal-cat">Hauptstromkreis</div>${['sicherung', 'schalter', 'schuetz', 'relais', 'motor'].map(a => `<div class="ced-pal-item" data-hp-neu="${a}" role="button" tabindex="0" style="touch-action:none"><span>${TEXT[a]}</span></div>`).join('')}
            <div class="hp-eigen" style="margin-top:10px;padding:6px;background:#1e1e1e;border-radius:3px;line-height:1.4"></div></div>
            <div class="hp-flaeche" style="flex:1;overflow:auto;position:relative;background:#fafafa;background-image:radial-gradient(#d0d0d0 1px,transparent 1px);background-size:10px 10px"><svg class="hp-svg" xmlns="${NS}" style="display:block;max-width:none;max-height:none;touch-action:none"></svg></div>`;
        leiste.parentElement.after(box);
        box.querySelector('svg.hp-svg').addEventListener('pointerdown', unten);
        box.addEventListener('pointerdown', e => {
            const n = e.target.closest('[data-hp-neu]'); if (!n || e.button) return; e.preventDefault(); const d = box.ownerDocument;      // Fenster kann inzwischen gewechselt haben
            const s = d.createElement('div'); s.textContent = n.textContent; s.setAttribute('style', 'position:fixed;z-index:100001;pointer-events:none;background:#1976d2;color:#fff;font:11px Segoe UI,sans-serif;padding:3px 7px;border-radius:3px;left:-999px'); d.body.appendChild(s);
            zieht = { art: 'neu', teil: n.getAttribute('data-hp-neu'), p: ort(e), schatten: s }; d.addEventListener('pointermove', bewegen); d.addEventListener('pointerup', loslassen);
        });
        box.addEventListener('change', e => { const k = e.target.getAttribute('data-e'); if (k) aendern(k, e.target.value); });
        box.addEventListener('click', e => {
            const b = e.target.closest('[data-hp]'), a = b && b.getAttribute('data-hp'); if (!a) return;
            if (a === 'loeschen') { loeschen(); eigenschaften(); } if (a === 'zurueck') zurueck(); if (a === 'einpassen') einpassen(); if (a === 'messen' && window.Hauptmessen) window.Hauptmessen.umschalten(undefined, 'editor');
            if (a === 'kleiner' || a === 'groesser') { zoom = Math.max(0.4, Math.min(2, zoom * (a === 'groesser' ? 1.2 : 1 / 1.2))); malen(); }
            if (a === 'leeren' && plan.teile.length) { const W = box.ownerDocument.defaultView || window; if (!W.confirm('Den ganzen Hauptstromkreis löschen?')) return; merken(); plan = { teile: [], draehte: [] }; wahl = null; speichern(); eigenschaften(); }
            if (a === 'antriebe') { const n = H.freiAusAntrieben(); if (!n) { H.dialog(); return; } const W = box.ownerDocument.defaultView || window; if (plan.teile.length && !W.confirm('Den gezeichneten Hauptstromkreis durch die Antriebe aus dem Dialog ersetzen?')) return; merken(); plan = n; wahl = null; speichern(); einpassen(); eigenschaften(); }
        });
        box.addEventListener('keydown', e => {
            e.stopPropagation(); if (/^(INPUT|SELECT)$/.test(e.target.tagName)) return;
            const n = e.target.closest('[data-hp-neu]');
            if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const s = box.ownerDocument.createElement('div'); zieht = { art: 'neu', teil: n.getAttribute('data-hp-neu'), p: {}, schatten: s }; loslassen(e); return; }
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); loeschen(); eigenschaften(); }
            if (e.key === 'Escape') { wahl = null; malen(); eigenschaften(); }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); zurueck(); eigenschaften(); }
        });
        return box;
    }
    function umschalten(wert) {
        const d = doc(), leiste = d.getElementById('ced-palette'), b = d.getElementById('ced-btn-haupt'); if (!leiste) return;
        offen = typeof wert === 'boolean' ? wert : !offen;
        if (offen && (!box || !box.isConnected || box.ownerDocument !== d)) bauen();
        if (offen) { plan = JSON.parse(JSON.stringify(H.frei() || { teile: [], draehte: [] })); try { window._cedState.selectedIds.clear(); } catch (e) {} }
        leiste.parentElement.style.display = offen ? 'none' : 'flex'; if (box) box.style.display = offen ? 'flex' : 'none';
        if (b) { b.style.background = offen ? '#c0392b' : '#555'; b.setAttribute('aria-pressed', String(offen)); }
        // Werkzeuge des Steuerstromkreises gelten hier nicht
        const wl = d.getElementById('ced-toolbar');
        if (wl) [...wl.children].slice(1).forEach(k => { if (k !== b && k.id !== 'ced-btn-blaetter') { if (offen && k.dataset.hpAlt === undefined) { k.dataset.hpAlt = k.style.display; k.style.display = 'none'; } else if (!offen && k.dataset.hpAlt !== undefined) { k.style.display = k.dataset.hpAlt; delete k.dataset.hpAlt; } } });
        if (offen) { einpassen(); eigenschaften(); }
    }
    window.cedToggleHaupt = w => umschalten(w);     // als Funktion, damit der Knopf auch im abgekoppelten Fenster geht
    window.Hauptplan = {
        umschalten, zeichne, weg, groesse, klemme, kennzeichen,
        flaeche: () => (offen && box && box.isConnected ? box.querySelector('.hp-flaeche') : null),
        neuMalen: () => malen(),
        plan: () => plan,
        neuLaden: () => { plan = JSON.parse(JSON.stringify(H.frei() || { teile: [], draehte: [] })); wahl = null; rueck = []; malen(); eigenschaften(); },
        anzeigen: st => { bilder = bilder.filter(b => b.g.isConnected); bilder.forEach(b => b.neu(st)); if (offen && bild && !zieht) bild.neu(st); },
        // Bild im Auto-Schaltplan: verschoben, damit L1 auf Höhe 0 liegt
        imAutoplan: (d, g, namen) => {
            const k = d.createElementNS(NS, 'g'); k.setAttribute('class', 'hp-plan'); k.setAttribute('transform', 'translate(-40, -40)'); g.appendChild(k);
            H.pinsel(d, g).text(-15, -34, '— Hauptstromkreis (3/N/PE ~ 50 Hz 400/230 V) —', { b: true, f: '#888' });
            const b = zeichne(d, k, H.netz(), { fest: true, namen }); bilder = [b]; try { b.neu(spsState); } catch (e) {}
            if (window.Hauptmessen) window.Hauptmessen.zeichnen();
            return { breite: b.breite, hoehe: b.hoehe };
        }
    };
    if (H.frei()) window.Hauptplan.neuLaden();
})();
