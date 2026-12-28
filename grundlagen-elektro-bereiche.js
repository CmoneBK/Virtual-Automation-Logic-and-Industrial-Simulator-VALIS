/* =====================================================================
 * VALIS – Grundlagen Elektrotechnik: weitere Bereiche des Messplatzes
 * ---------------------------------------------------------------------
 * Ergänzt das Fenster aus grundlagen-elektro.js um die Bereiche
 *   wechsel   Wechselstrom: R, L, C an einem Generator mit einstellbarer
 *             Frequenz; Effektivwerte, Zeigerbild, Linienbild, Leistung
 *   dreh      Drehstrom: drei Stränge in Stern oder Dreieck, Neutralleiter
 *             abklemmbar; Leiter- und Strangwerte, Neutralleiterstrom
 *   halb      Halbleiter: Dioden, LED, Z-Diode und Transistor an Gleich- oder
 *             Wechselspannung; Kennlinie mit Arbeitspunkt, Linienbild. Ohne
 *             Glättungskondensator: gerechnet wird jeder Zeitpunkt einzeln.
 *
 * brett(def) baut ein Steckbrett mit Kabeln, Messspitzen, Stromzange,
 * Vorlagen und Aufgaben. Was einen Bereich ausmacht (Bauteile, Quelle,
 * Rechnung, Messarten, Diagramme), steht in seiner Beschreibung def.
 *
 * Rechenmodell: Kabel und geschlossene Schalter haben 1 mΩ. So ist auch
 * der Strom in jedem einzelnen Kabel bestimmt, und die Stromzange kann ihn
 * messen. Verteilerleisten sind ein Knoten. Rechenkern: elektro-netz.js.
 *
 * Für Prüfungen und Lektionen: GrundlagenE.brett('wechsel').setzen({ … }).
 * Prüfung: pruefungen/messplatz-bereiche-pruefung.js
 * ===================================================================== */
(function () {
    'use strict';
    const G = window.GrundlagenE, N = window.ElNetz;
    if (!G || !N || G.brett) return;
    const { h, s, fmt, pruefeFelder, FARBEN, R_AMP, R_VOLT } = G.werk, { C } = N;
    const G_KABEL = 1000;                    // 1 mΩ
    const Y_A = 150, Y_B = 290;
    const BRETTER = {};

    const CSS = `
    #ge-fenster .ge-links{flex:1;min-width:0;display:flex;flex-direction:column;background:#eceff1;overflow:auto}
    #ge-fenster .ge-links>svg{display:block;flex:1 1 300px;min-height:280px;width:100%}
    #ge-fenster .ge-bilder{display:flex;gap:6px;padding:6px;border-top:1px solid #b0bec5;background:#cfd8dc}
    #ge-fenster .ge-bild{background:#fff;border-radius:4px;min-width:0;color:#263238;display:flex;flex-direction:column}
    #ge-fenster .ge-bild .ge-reihe{margin:3px 5px;min-height:24px}
    #ge-fenster .ge-bild h5{margin:0 6px 0 0;font-size:12px;color:#00695c}
    #ge-fenster .ge-bild svg{display:block;width:100%}
    #ge-fenster table.ge-tab{border-collapse:collapse;width:100%}
    #ge-fenster table.ge-tab td{padding:1px 3px;border-bottom:1px solid #37474f}
    #ge-fenster table.ge-tab td:last-child{text-align:right;font-family:monospace;font-size:13px;color:#b9f6ca;white-space:nowrap}
    #ge-fenster .ge-reihe input[type=number]{width:62px}`;

    // ---------- Zahlen anzeigen ----------
    const volt = u => fmt(u, 2) + ' V';
    const ampere = i => Math.abs(i) < 1 ? fmt(i * 1000, 1) + ' mA' : fmt(i, 3) + ' A';
    const ohm = r => r >= 1000 ? fmt(r / 1000, 3) + ' kΩ' : fmt(r, 1) + ' Ω';
    // Beschriftung einer Auswahl: Wert in Grundeinheiten → „220 mH“, „4,7 µF“
    const einheit = (v, e) => {
        const [f, vor] = v >= 1000 ? [1e-3, 'k'] : v >= 1 || v === 0 ? [1, ''] : v >= 1e-3 ? [1e3, 'm'] : [1e6, 'µ'];
        return fmt(v * f, 2) + ' ' + vor + e;
    };
    const auswahl = (B, k, liste, e, namen) => `<select data-wert="${k}">${liste.map(v => `<option value="${v}"${B.Z.w[k] === v ? ' selected' : ''}>${namen && namen[v] || einheit(v, e)}</option>`).join('')}</select>`;
    const regler = (B, k, min, max, schritt, e) => `<input type="range" data-wert="${k}" min="${min}" max="${max}" step="${schritt}" value="${B.Z.w[k]}" style="width:100px"><input type="number" data-wert="${k}" min="${min}" max="${max}" step="${schritt}" value="${B.Z.w[k]}"> <span>${e}</span>`;

    const LED_FARBE = { led_rot: '#f44336', led_gelb: '#ffc107', led_gruen: '#4caf50', led_blau: '#2196f3', led_weiss: '#e3f2fd' };
    // ---------- Bauteile zeichnen ----------
    const text = (p, x, y, t, a) => { const e = s('text', Object.assign({ x, y, fill: '#263238', 'font-size': 11 }, a), p); e.textContent = t; return e; };
    const strich = (p, d, a) => s('path', Object.assign({ d, fill: 'none', stroke: '#263238', 'stroke-width': 2 }, a), p);
    const ZEICHEN = {
        r(p, x) { strich(p, `M${x} ${Y_A} V190 M${x} 250 V${Y_B}`); s('rect', { x: x - 11, y: 190, width: 22, height: 60, fill: '#fff', stroke: '#263238', 'stroke-width': 2 }, p); },
        spule(p, x) { strich(p, `M${x} ${Y_A} V190 ${'a7.5 7.5 0 0 1 0 15 '.repeat(4)} V${Y_B}`); },
        kondensator(p, x) { strich(p, `M${x} ${Y_A} V215 M${x} 225 V${Y_B}`); strich(p, `M${x - 15} 215 H${x + 15} M${x - 15} 225 H${x + 15}`, { 'stroke-width': 3 }); },
        strang(p, x, t, B) {
            const ab = !B.Z.w[t.id];
            strich(p, ab ? `M${x} ${Y_A} V178 M${x} 186 V190 M${x} 250 V${Y_B}` : `M${x} ${Y_A} V190 M${x} 250 V${Y_B}`);
            s('rect', { x: x - 13, y: 190, width: 26, height: 60, fill: ab ? '#ffcdd2' : '#fff', stroke: '#263238', 'stroke-width': 2 }, p);
            [[t.klemmen[0], Y_A - 14], [t.klemmen[1], Y_B + 22]].forEach(([n, y]) => text(p, x - 24, y + 4, n, { fill: '#546e7a', 'font-size': 10 }));
        },
        // Diode und LED: Anode oben. Z-Diode: Katode oben (Betrieb in Sperrrichtung)
        diode(p, x, t, B) {
            const z = t.art === 'z', led = t.art === 'led', ab = B.Z.defekt[t.id];
            const hell = led && B.L && !ab ? Math.max(0, Math.min(1, B.L.mittel(t.id) / 0.02)) : 0;
            strich(p, `M${x} ${Y_A} V${ab ? 196 : 208} M${x} 232 V${Y_B}`);
            if (hell > 0.02) s('circle', { cx: x, cy: 220, r: 12 + 10 * hell, fill: LED_FARBE[B.Z.w.led], opacity: (0.15 + 0.5 * hell).toFixed(2), class: 'ge-lampe' }, p);
            strich(p, z ? `M${x} 208 L${x - 11} 232 H${x + 11} Z` : `M${x} 232 L${x - 11} 208 H${x + 11} Z`, { fill: ab ? '#ffcdd2' : led ? LED_FARBE[B.Z.w.led] : '#fff' });
            strich(p, z ? `M${x - 11} 214 V208 H${x + 11}` : `M${x - 11} 232 H${x + 11}`, { 'stroke-width': 3 });
            if (led) strich(p, `M${x - 13} 212 l-9 -7 m0 5 v-5 h5 M${x - 13} 222 l-9 -7 m0 5 v-5 h5`, { 'stroke-width': 1.3 });
        },
        npn(p, x, t, B) {
            s('circle', { cx: x - 6, cy: 220, r: 21, fill: B.Z.defekt[t.id] ? '#ffcdd2' : '#fff', stroke: '#263238', 'stroke-width': 1.5 }, p);
            strich(p, `M${x - 44} 220 H${x - 14} M${x} ${Y_A} V206 L${x - 14} 215 M${x - 14} 225 L${x} 234 V${Y_B}`);
            strich(p, `M${x - 14} 208 V232`, { 'stroke-width': 4 });
            s('path', { d: `M${x} 234 l-9 -1 l4.5 -6.5 Z`, fill: '#263238' }, p);
            [['C', x - 16, Y_A + 4], ['B', x - 44, 206], ['E', x - 16, Y_B + 4]].forEach(([n, a, b]) => text(p, a, b, n, { fill: '#546e7a', 'text-anchor': 'middle' }));
        },
        schalter(p, x, t, B) {
            const zu = B.Z.schalter[t.id];
            const g = s('g', { class: 'ge-schalter', 'data-s': t.id, style: 'cursor:pointer' }, p);
            s('rect', { x: x - 20, y: 185, width: 40, height: 70, fill: 'transparent' }, g);
            strich(g, `M${x} ${Y_A} V200 M${x} 240 V${Y_B}`);
            strich(g, `M${x} 240 L${zu ? x : x - 16} ${zu ? 200 : 203}`, { 'stroke-width': 3 });
        }
    };

    ZEICHEN.led = ZEICHEN.z = ZEICHEN.diode;

    // ---------- Diagramme ----------
    // Aufrunden auf 1, 2, 5 · 10ⁿ für die Achsen
    const rund = v => { if (!(v > 1e-9)) return 1; const z = Math.pow(10, Math.floor(Math.log10(v))); return [1, 2, 5, 10].map(f => f * z).find(x => x >= v * 0.999); };
    function pfeil(p, x1, y1, x2, y2, farbe, strichel) {
        const l = Math.hypot(x2 - x1, y2 - y1); if (l < 1.5) return;
        const ex = (x2 - x1) / l, ey = (y2 - y1) / l, k = Math.min(9, l * 0.6), bx = x2 - ex * k, by = y2 - ey * k;
        strich(p, `M${x1} ${y1} L${bx} ${by}`, Object.assign({ stroke: farbe, 'stroke-width': 2.2 }, strichel ? { 'stroke-dasharray': '5 3' } : {}));
        s('path', { d: `M${x2} ${y2} L${bx - ey * 4} ${by + ex * 4} L${bx + ey * 4} ${by - ex * 4} Z`, fill: farbe }, p);
    }
    /* Zeigerbild: [{ n, z, von, farbe, art: 'u' | 'i' }], von = Anfangspunkt
     * (Zeiger, sonst Ursprung). Spannungen und Ströme haben eigene Maßstäbe. */
    function zeigerbild(svg, zeiger) {
        svg.innerHTML = '';
        const B = 260, H = 190, x0 = B / 2, y0 = H / 2;
        strich(svg, `M8 ${y0} H${B - 8} M${x0} 6 V${H - 6}`, { stroke: '#cfd8dc', 'stroke-width': 1 });
        const mass = {}, null0 = C.neu(0);
        ['u', 'i'].forEach(art => {
            const m = Math.max(0, ...zeiger.filter(q => q.art === art).map(q => Math.max(C.betrag(C.plus(q.von || null0, q.z)), C.betrag(q.von || null0))));
            mass[art] = m > 1e-9 ? (art === 'u' ? 78 : 56) / m : 0;
        });
        const orte = [];
        zeiger.forEach(q => {
            const m = mass[q.art], v = q.von || null0, e = C.plus(v, q.z);
            const x1 = x0 + v.re * m, y1 = y0 - v.im * m, x2 = x0 + e.re * m, y2 = y0 - e.im * m, l = Math.hypot(x2 - x1, y2 - y1);
            pfeil(svg, x1, y1, x2, y2, q.farbe, q.art === 'i');
            if (l < 1.5) return;
            // Beschriftung hinter die Spitze, bei Überdeckung weiterrücken
            let tx = x2 + (x2 - x1) / l * 12, ty = y2 + (y2 - y1) / l * 11 + 4;
            // Zeiger mit eigenem Anfangspunkt: neben die Mitte, vom Ursprung weg
            if (q.von) {
                const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, nx = -(y2 - y1) / l, ny = (x2 - x1) / l, w = nx * (mx - x0) + ny * (my - y0) < 0 ? -1 : 1;
                tx = mx + w * nx * 18; ty = my + w * ny * 12 + 4;
            }
            ty = Math.min(H - 6, Math.max(12, ty));
            while (orte.some(o => Math.abs(o[0] - tx) < 24 && Math.abs(o[1] - ty) < 11)) ty += 11;
            orte.push([tx, ty]);
            text(svg, tx, ty, q.n, { fill: q.farbe, 'text-anchor': 'middle', 'font-weight': 'bold' });
        });
    }
    /* Linienbild einer Periode: [{ n, farbe, art: 'u' | 'i' | 'p', w: [Werte] }],
     * dauer = Periodendauer in s. Links Volt, rechts Ampere. */
    function linienbild(svg, kurven, dauer) {
        svg.innerHTML = '';
        const X0 = 44, X1 = 432, YM = 104, HOCH = 70;
        const max = {};
        ['u', 'i', 'p'].forEach(a => { max[a] = rund(Math.max(0, ...kurven.filter(k => k.art === a).map(k => Math.max(...k.w.map(Math.abs))))); });
        for (const q of [-1, -0.5, 0, 0.5, 1]) {
            const y = YM - q * HOCH;
            strich(svg, `M${X0} ${y} H${X1}`, { stroke: q ? '#e0e0e0' : '#78909c', 'stroke-width': 1 });
            if (kurven.some(k => k.art === 'u')) text(svg, X0 - 4, y + 3, fmt(q * max.u, 2), { 'text-anchor': 'end', 'font-size': 9 });
            if (kurven.some(k => k.art === 'i')) text(svg, X1 + 4, y + 3, fmt(q * max.i * (max.i < 1 ? 1000 : 1), 2), { 'font-size': 9 });
        }
        if (kurven.some(k => k.art === 'u')) text(svg, X0 - 4, 24, 'V', { 'text-anchor': 'end', 'font-size': 10 });
        if (kurven.some(k => k.art === 'i')) text(svg, X1 + 4, 24, max.i < 1 ? 'mA' : 'A', { 'font-size': 10 });
        for (let q = 0; q <= 4; q++) {
            const x = X0 + (X1 - X0) * q / 4;
            strich(svg, `M${x} ${YM - HOCH} V${YM + HOCH}`, { stroke: '#e0e0e0', 'stroke-width': 1 });
            text(svg, x, 188, fmt(dauer * 1000 * q / 4, 2) + (q === 4 ? ' ms' : ''), { 'text-anchor': 'middle', 'font-size': 9 });
        }
        let lx = X0 + 4;
        kurven.forEach(k => {
            const d = k.w.map((w, i) => (i ? 'L' : 'M') + (X0 + (X1 - X0) * i / (k.w.length - 1)).toFixed(1) + ' ' + (YM - w / max[k.art] * HOCH).toFixed(1)).join(' ');
            strich(svg, d, Object.assign({ stroke: k.farbe }, k.art === 'i' ? { 'stroke-dasharray': '6 3' } : k.art === 'p' ? { 'stroke-width': 1.3 } : {})).setAttribute('data-kurve', k.n);
            strich(svg, `M${lx} 14 h16`, Object.assign({ stroke: k.farbe }, k.art === 'i' ? { 'stroke-dasharray': '6 3' } : {}));
            const n = k.n + (k.art === 'p' ? ` (±${fmt(max.p, 2)} W)` : '');
            text(svg, lx + 20, 18, n, { fill: k.farbe, 'font-weight': 'bold' });
            lx += 34 + n.length * 6.5;
        });
    }
    // Augenblickswerte zu einem Effektivwertzeiger
    const sinus = z => Array.from({ length: 121 }, (_, k) => Math.SQRT2 * C.betrag(z) * Math.sin((k * 3 + C.winkel(z)) * Math.PI / 180));

    // ---------- Steckbrett ----------
    function brett(def) {
        const BUCHSEN = {};
        const Z = {
            w: Object.assign({}, def.werte), schalter: {}, an: false, ausgeloest: false,
            kabel: [], rot: null, com: null, zange: null, modus: Object.keys(def.modi)[0], werkzeug: 'kabel', start: null,
            aufgabe: 0, ansicht: Object.assign({}, def.ansicht), meldung: '', defekt: {}
        };
        const buchse = (id, x, y, knoten, farbe) => { BUCHSEN[id] = { id, x, y, knoten: knoten || id, farbe: farbe || '#212121' }; };
        def.quelle.buchsen.forEach(b => buchse(...b));
        def.teile.forEach(t => {
            if (t.buchsen) { t.buchsen.forEach(b => buchse(...b)); return; }
            buchse(t.id + 'a', t.x, Y_A); buchse(t.id + 'b', t.x, Y_B);
            if (t.art === 'schalter') Z.schalter[t.id] = true;
        });
        const SCHIENE = def.schiene || 86;       // Abstand der Buchsen auf den Verteilerleisten
        for (let i = 1; i <= 6; i++) { buchse('A' + i, 200 + (i - 1) * SCHIENE, 70, 'LA'); buchse('B' + i, 200 + (i - 1) * SCHIENE, 370, 'LB'); }
        const B = { def, Z, BUCHSEN, svg: null, seite: null, L: null };
        const kn = b => BUCHSEN[b].knoten;

        // Alle Zweige der Schaltung; mitMesser: Messgerät eingeschlossen
        B.zweige = mitMesser => {
            const el = Z.kabel.map(k => ({ kabel: k, a: kn(k.a), b: kn(k.b), g: G_KABEL }));
            def.teile.forEach(t => {
                if (t.art === 'schalter') { if (Z.schalter[t.id]) el.push({ id: t.id, a: t.id + 'a', b: t.id + 'b', g: G_KABEL }); return; }
                const g = def.leitwert(t, B); if (g) el.push({ id: t.id, a: t.id + 'a', b: t.id + 'b', g });
            });
            const art = def.modi[Z.modus].innen;
            if (mitMesser && art && Z.rot && Z.com) el.push({ id: 'MESSER', a: kn(Z.rot), b: kn(Z.com), g: 1 / (art === 'A' ? R_AMP : R_VOLT) });
            return el;
        };
        // Nach jeder Änderung: rechnen, Sicherung prüfen
        B.neu = () => {
            B.L = def.rechne(B, Z.an && !Z.ausgeloest);
            if (Z.an && !Z.ausgeloest && def.ueberlast(B)) { Z.ausgeloest = true; B.L = def.rechne(B, false); }
        };
        B.messen = () => {
            const m = def.modi[Z.modus];
            if (m.zange) {
                if (!Z.zange) return { text: '– – –', wert: null, hinweis: 'Ein Kabel anklicken: Die Zange umschließt es.' };
            } else if (!Z.rot || !Z.com) return { text: '– – –', wert: null, hinweis: 'Rote Spitze und COM an Buchsen anlegen.' };
            return m.messen(B, m.zange ? null : kn(Z.rot), m.zange ? null : kn(Z.com));
        };

        // ---------- Oberfläche ----------
        B.bauen = wurzel => {
            if (!document.getElementById('ge-css2')) h('style', { id: 'ge-css2' }, document.head, CSS);
            const links = h('div', { class: 'ge-links' }, wurzel);
            B.svg = s('svg', { viewBox: `0 0 ${def.breite || 740} 430` }, links);
            const bilder = h('div', { class: 'ge-bilder' }, links);
            B.bilder = def.bilder.map(b => {
                const k = h('div', { class: 'ge-bild', style: `flex:${b.breite} 1 0` }, bilder);
                const leiste = h('div', { class: 'ge-reihe' }, k);
                return { b, leiste, svg: s('svg', { viewBox: `0 0 ${b.breite} 192`, 'data-bild': b.id }, k) };
            });
            B.seite = h('div', { class: 'ge-seite' }, wurzel);
            B.svg.addEventListener('click', klick);
            bilder.addEventListener('click', e => { const k = e.target.closest('[data-ansicht]'); if (k && k.tagName === 'BUTTON') { Z.ansicht[k.dataset.ansicht] = isNaN(k.dataset.zu) ? k.dataset.zu : +k.dataset.zu; bilderZeichnen(true); } });
            bilder.addEventListener('change', e => { if (e.target.dataset.ansicht) { Z.ansicht[e.target.dataset.ansicht] = e.target.value; bilderZeichnen(); } });
            B.seite.addEventListener('click', seiteKlick);
            // Schieberegler: Während des Ziehens bleibt das Eingabefeld bestehen
            B.seite.addEventListener('input', e => { if (e.target.type === 'range') wertAendern(e.target, true); });
            B.seite.addEventListener('change', e => wertAendern(e.target, false));
        };
        function wertAendern(t, ziehen) {
            const k = t.dataset.wert; if (!k) return;
            let v = t.value;
            if (t.type === 'number' || t.type === 'range') { v = parseFloat(v); if (!isFinite(v)) v = Z.w[k]; v = Math.min(+t.max, Math.max(+t.min, v)); }
            else if (!isNaN(v)) v = +v;
            Z.w[k] = v; Z.meldung = '';
            if (!ziehen) { B.zeichnen(); return; }
            const zahl = B.seite.querySelector(`input[type=number][data-wert="${k}"]`); if (zahl) zahl.value = v;
            B.neu(); brettZeichnen(); bilderZeichnen(); live();
        }
        function klick(e) {
            const b = e.target.closest('.ge-buchse'), k = e.target.closest('.ge-kabel'), sch = e.target.closest('.ge-schalter');
            const gesperrt = def.stromlosStecken && Z.an && !Z.ausgeloest;
            Z.meldung = '';
            if (sch) Z.schalter[sch.dataset.s] = !Z.schalter[sch.dataset.s];
            else if (b) {
                const id = b.dataset.b;
                if (Z.werkzeug === 'rot') Z.rot = id;
                else if (Z.werkzeug === 'com') Z.com = id;
                else if (Z.werkzeug === 'kabel') {
                    if (gesperrt) Z.meldung = 'Erst die Quelle ausschalten, dann umstecken.';
                    else if (!Z.start) Z.start = id;
                    else {
                        if (Z.start !== id && !Z.kabel.some(q => (q.a === Z.start && q.b === id) || (q.a === id && q.b === Z.start)))
                            Z.kabel.push({ a: Z.start, b: id, f: FARBEN[Z.kabel.length % FARBEN.length] });
                        Z.start = null;
                    }
                }
            } else if (k) {
                const kabel = Z.kabel[+k.dataset.k];
                if (Z.werkzeug === 'zange') Z.zange = kabel;
                else if (Z.werkzeug === 'kabel') {
                    if (gesperrt) Z.meldung = 'Erst die Quelle ausschalten, dann umstecken.';
                    else { Z.kabel.splice(+k.dataset.k, 1); if (Z.zange === kabel) Z.zange = null; }
                }
            } else Z.start = null;
            B.zeichnen();
        }
        function brettZeichnen() {
            const svg = B.svg; svg.innerHTML = '';
            def.quelle.zeichnen(svg, B);
            [['A', 70], ['B', 370]].forEach(([n, y]) => {
                s('rect', { x: 180, y: y - 16, width: 40 + 5 * SCHIENE, height: 32, rx: 4, fill: '#cfd8dc', stroke: '#90a4ae' }, svg);
                strich(svg, `M200 ${y} h${5 * SCHIENE}`, { stroke: '#78909c', 'stroke-width': 3 });
                text(svg, 226 + 5 * SCHIENE, y + 4, 'Verteilerleiste ' + n, { fill: '#546e7a', 'font-size': 10 });
            });
            def.teile.forEach(t => {
                ZEICHEN[t.art](svg, t.x, t, B);
                text(svg, t.x + 17, 208, t.name, { 'font-size': 12, 'font-weight': 'bold' });
                (t.art === 'schalter' ? [Z.schalter[t.id] ? 'zu' : 'offen'] : def.beschriftung(t, B)).forEach((z, i) => text(svg, t.x + 17, 224 + i * 13, z, { fill: '#455a64' }));
            });
            Z.kabel.forEach((k, i) => {
                const a = BUCHSEN[k.a], b = BUCHSEN[k.b], my = Math.max(a.y, b.y) + 40 + (i % 3) * 8;
                s('path', { d: `M${a.x} ${a.y} C ${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}`, fill: 'none', stroke: k.f, 'stroke-width': 4, 'stroke-linecap': 'round', class: 'ge-kabel', 'data-k': i, opacity: 0.9 }, svg);
                if (Z.zange === k && def.modi[Z.modus].zange) {
                    const x = (a.x + b.x) / 2, y = (a.y + b.y + 6 * my) / 8;
                    const g = s('g', { class: 'ge-zange', 'pointer-events': 'none' }, svg);
                    s('ellipse', { cx: x, cy: y, rx: 10, ry: 15, fill: 'none', stroke: '#d84315', 'stroke-width': 5 }, g);
                    s('rect', { x: x - 8, y: y + 14, width: 16, height: 24, rx: 3, fill: '#d84315' }, g);
                }
            });
            Object.values(BUCHSEN).forEach(b => {
                const g = s('g', { class: 'ge-buchse', 'data-b': b.id }, svg);
                s('circle', { cx: b.x, cy: b.y, r: 8, fill: b.farbe, stroke: Z.start === b.id ? '#ff9800' : '#9e9e9e', 'stroke-width': Z.start === b.id ? 4 : 2 }, g);
                s('circle', { cx: b.x, cy: b.y, r: 3, fill: '#000' }, g);
            });
            if (!def.modi[Z.modus].zange) [['rot', '#e53935', 'V Ω A'], ['com', '#212121', 'COM']].forEach(([w, f, t]) => {
                const b = BUCHSEN[Z[w]]; if (!b) return;
                const dx = w === 'rot' ? -14 : 14;
                strich(svg, `M${b.x} ${b.y} l${dx} -28 l${dx / 2} -6`, { stroke: f, 'stroke-width': 5, 'stroke-linecap': 'round' });
                text(svg, b.x + dx * 1.6, b.y - 38, t, { fill: f, 'font-size': 9, 'text-anchor': 'middle', 'font-weight': 'bold' });
            });
        }
        function bilderZeichnen(leisten) {
            B.bilder.forEach(x => {
                if (leisten || !x.leiste.firstChild) x.leiste.innerHTML = `<h5>${x.b.titel}</h5>` + x.b.leiste(B);
                x.b.zeichnen(x.svg, B);
            });
        }
        // Anzeigen, die sich ohne Umbau der Seite ändern
        function live() {
            const m = B.messen();
            B.seite.querySelector('[data-anzeige]').textContent = m.text;
            B.seite.querySelector('.ge-hinw').textContent = Z.meldung || m.hinweis || def.modi[Z.modus].hinweis;
            B.seite.querySelector('[data-werte]').innerHTML = def.anzeige(B);
        }
        function seiteZeichnen() {
            const a = def.aufgaben[Z.aufgabe], knopf = (attr, an, t, titel) => `<button type="button" ${attr} class="${an ? 'an' : ''}"${titel ? ` title="${titel}"` : ''}>${t}</button>`;
            const alt = {}; B.seite.querySelectorAll('[data-feld]').forEach(i => { alt[i.dataset.feld] = i.value; });
            const erg = B.seite.querySelector('.ge-erg'), altErg = erg ? erg.innerHTML : '';
            B.seite.innerHTML = `
            <div class="ge-box"><h4>Multimeter</h4>
              <div class="ge-reihe">${Object.entries(def.modi).map(([k, m]) => knopf(`data-modus="${k}"`, Z.modus === k, m.knopf)).join('')}</div>
              <div class="ge-anz" data-anzeige></div><div class="ge-hinw"></div>
            </div>
            <div class="ge-box"><h4>Werkzeug</h4><div class="ge-reihe">
              ${knopf('data-w="kabel"', Z.werkzeug === 'kabel', '🔌 Kabel', 'Buchse anklicken, dann die zweite Buchse. Kabel anklicken: entfernen')}
              ${def.modi[Z.modus].zange ? knopf('data-w="zange"', Z.werkzeug === 'zange', 'Stromzange', 'Kabel anklicken: Die Zange umschließt es') : `
              ${knopf('data-w="rot"', Z.werkzeug === 'rot', '🔴 Spitze', 'Rote Messspitze an eine Buchse')}
              ${knopf('data-w="com"', Z.werkzeug === 'com', '⚫ COM', 'Schwarze Messspitze (COM) an eine Buchse')}
              ${knopf('data-a="spitzen"', false, '✋ ab', 'Messspitzen abnehmen')}`}
            </div></div>
            <div class="ge-box"><h4>${def.quelle.titel}</h4>
              <div class="ge-reihe">${knopf('data-a="netz"', Z.an, Z.an ? '⏻ ein' : '⏻ aus')}</div>
              ${def.einstellen(B)}
              <div class="ge-reihe">Vorlage: ${def.vorlagen.map((v, i) => knopf(`data-v="${i}"`, false, v.name)).join('')}${knopf('data-v="leer"', false, '🧹 leer')}</div>
            </div>
            <div class="ge-box" data-werte></div>
            <div class="ge-box"><h4>Aufgabe ${Z.aufgabe + 1}: ${a.titel}</h4>
              <div class="ge-reihe">${def.aufgaben.map((x, i) => knopf(`data-auf="${i}"`, i === Z.aufgabe, i + 1)).join('')} ${knopf('data-a="laden"', false, '⚙ Werte einstellen', 'Quelle und Bauteile auf die Werte der Aufgabe einstellen')}</div>
              <div style="margin:4px 0;line-height:1.4">${a.text}</div>
              ${a.felder.map(([n, e]) => `<div class="ge-reihe"><span style="width:88px">${n} =</span><input class="ge-wert" data-feld="${n}"> ${e}</div>`).join('')}
              <div class="ge-reihe"><button type="button" data-a="pruefen">✓ Prüfen</button></div>
              <div class="ge-erg">${altErg}</div>
            </div>`;
            B.seite.querySelectorAll('[data-feld]').forEach(i => { if (alt[i.dataset.feld] != null) i.value = alt[i.dataset.feld]; });
            live();
        }
        B.zeichnen = () => {
            B.neu();
            if (!B.svg) return;
            brettZeichnen(); bilderZeichnen(true); seiteZeichnen();
        };
        function seiteKlick(e) {
            const b = e.target.closest('button'); if (!b) return;
            const d = b.dataset;
            Z.meldung = '';
            if (d.modus) { Z.modus = d.modus; if (def.modi[Z.modus].zange) Z.werkzeug = 'zange'; else if (Z.werkzeug === 'zange') Z.werkzeug = 'rot'; Z.start = null; }
            if (d.w) { Z.werkzeug = d.w; Z.start = null; }
            if (d.v) B.vorlage(d.v === 'leer' ? null : def.vorlagen[+d.v].id);
            if (d.auf) { Z.aufgabe = +d.auf; B.seite.querySelectorAll('[data-feld]').forEach(i => { i.value = ''; }); B.seite.querySelector('.ge-erg').innerHTML = ''; }
            if (d.ansicht) Z.ansicht[d.ansicht] = !Z.ansicht[d.ansicht];
            if (d.a === 'netz') { Z.an = !Z.an; Z.ausgeloest = false; }
            if (d.a === 'spitzen') Z.rot = Z.com = null;
            if (d.a === 'laden') B.aufgabeLaden(Z.aufgabe);
            if (def.aktion) def.aktion(d.a, B);
            if (d.a === 'pruefen') {
                const w = {}; B.seite.querySelectorAll('[data-feld]').forEach(i => { w[i.dataset.feld] = i.value; });
                const r = pruefeFelder(def.aufgaben[Z.aufgabe].felder, w);
                B.seite.querySelector('.ge-erg').innerHTML = r.map(x => `<div class="${x.ok ? 'ge-ok' : 'ge-falsch'}"><span>${x.ok ? '✓' : '✗'} ${x.n}</span> <span>${x.ok ? 'stimmt' : 'passt nicht – nachmessen oder nachrechnen'}</span></div>`).join('')
                    + (r.every(x => x.ok) ? '<div class="ge-ok"><b>Alle Werte stimmen.</b></div>' : '');
                return;
            }
            B.zeichnen();
        }

        // ---------- Schnittstelle ----------
        const kabelListe = k => k.map((q, i) => ({ a: q[0], b: q[1], f: FARBEN[i % FARBEN.length] }));
        B.vorlage = id => {
            const v = def.vorlagen.find(x => x.id === id);
            Z.kabel = kabelListe(v ? v.kabel : []);
            Object.assign(Z.schalter, v && v.schalter); Object.assign(Z.w, v && v.werte);
            Z.rot = Z.com = Z.start = Z.zange = null; Z.ausgeloest = false; Z.defekt = {};
            // Ein Umbau geschieht spannungsfrei
            if (def.stromlosStecken) Z.an = false;
            B.zeichnen();
        };
        B.aufgabeLaden = i => { const a = def.aufgaben[i]; if (!a) return; Z.aufgabe = i; Object.assign(Z.w, a.werte); Z.ausgeloest = false; B.zeichnen(); };
        BRETTER[def.id] = {
            AUFGABEN: def.aufgaben, BUCHSEN, vorlage: B.vorlage, aufgabeLaden: B.aufgabeLaden,
            aufgabePruefen: (i, w) => pruefeFelder(def.aufgaben[i].felder, w),
            zustand: () => ({ an: Z.an, ausgeloest: Z.ausgeloest, defekt: Object.keys(Z.defekt), werte: Object.assign({}, Z.w), schalter: Object.assign({}, Z.schalter), kabel: Z.kabel.map(k => [k.a, k.b]) }),
            setzen: o => {
                Z.meldung = '';
                Object.assign(Z.w, o.werte); Object.assign(Z.schalter, o.schalter); Object.assign(Z.ansicht, o.ansicht);
                if (o.kabel) { Z.kabel = kabelListe(o.kabel); Z.zange = null; }
                if (o.an != null) { Z.an = !!o.an; Z.ausgeloest = false; }
                if (o.ersetzen) Z.defekt = {};
                B.zeichnen();
            },
            // messen('V', rot, com) oder messen('Z', Nummer des Kabels)
            messen: (modus, a, b) => {
                Z.modus = modus;
                if (def.modi[modus].zange) { Z.zange = Z.kabel[a] || null; Z.werkzeug = 'zange'; } else { Z.rot = a; Z.com = b; }
                B.zeichnen(); return B.messen();
            },
            ergebnis: () => { B.neu(); return def.ergebnis(B); }
        };
        G.bereich({ id: def.id, name: def.name, bauen: B.bauen, zeichnen: B.zeichnen });
    }
    G.brett = id => BRETTER[id];

    // ---------- Gemeinsames für Wechsel- und Drehstrom ----------
    // Rechnung mit Zeigern; quellen(B) liefert die Quellen gegen den Bezugsknoten
    function rechneZeiger(bezug, quellen) {
        return (B, aktiv) => {
            const zweige = B.zweige(true), q = quellen(B);
            const U = aktiv ? N.wechsel({ zweige, fest: [[bezug, 0]], quellen: q }) : new Map();
            const u = k => U.get(k) || C.neu(0);
            const strom = {}, spannung = {}, null0 = C.neu(0);
            B.def.teile.forEach(t => { strom[t.id] = null0; spannung[t.id] = C.minus(u(t.id + 'a'), u(t.id + 'b')); });
            zweige.forEach(z => { const i = aktiv ? N.zweigstrom(z, U) : null0; if (z.id) strom[z.id] = i; else z.kabel.i = i; });
            const quelle = q.map(x => { const uk = C.minus(u(x.p), u(x.m)); return { u: uk, i: aktiv ? C.durch(C.minus(x.u, uk), x.ri) : null0 }; });
            return { u, strom, spannung, quelle };
        };
    }
    const OFFEN = { text: 'OL', wert: Infinity, hinweis: 'Offen: kein Stromweg zwischen den Spitzen.' };
    const MODI_ZEIGER = {
        V: { knopf: 'V~ Spannung', innen: 'V', hinweis: 'Effektivwert der Spannung: parallel zum Bauteil messen.',
             messen: (B, a, b) => { const v = C.betrag(C.minus(B.L.u(a), B.L.u(b))); return { text: volt(v), wert: v }; } },
        A: { knopf: 'A~ Strom', innen: 'A', hinweis: 'Effektivwert des Stroms: Messgerät in den Stromweg legen (Kabel auftrennen).',
             messen: B => { if (B.Z.ausgeloest) return { text: '0 mA', wert: 0, hinweis: 'Die Sicherung hat ausgelöst.' }; const i = C.betrag(B.L.strom.MESSER || C.neu(0)); return { text: ampere(i), wert: i }; } },
        Z: { knopf: 'Stromzange', zange: true, hinweis: 'Die Zange misst den Strom im Kabel, ohne es aufzutrennen.',
             messen: B => { const i = C.betrag(B.Z.zange.i || C.neu(0)); return { text: ampere(i), wert: i }; } },
        O: { knopf: 'Ω Widerstand', hinweis: 'Widerstand: Quelle aus.',
             messen: (B, a, b) => {
                 if (B.Z.an) return { text: 'Err', wert: null, hinweis: 'Widerstand nur spannungsfrei messen: Quelle ausschalten.' };
                 // Das Messgerät arbeitet mit Gleichstrom: Spule = Wicklung, Kondensator = offen
                 const el = B.zweige(false).map(z => ({ a: z.a, b: z.b, g: z.id && B.def.gleichLeitwert ? B.def.gleichLeitwert(z.id, z.g, B) : z.g })).filter(z => z.g);
                 const r = N.widerstand(el, a, b);
                 return r < 2e6 ? { text: ohm(r), wert: r } : OFFEN;
             } }
    };
    const phasenText = (phi, S) => S < 1e-6 || Math.abs(phi) < 0.5 ? 'U und I in Phase' : phi > 0 ? 'Strom eilt nach (induktiv)' : 'Strom eilt vor (kapazitiv)';

    // =================================================================
    // Wechselstrom
    // =================================================================
    const W_TEILE = [{ id: 'R1', art: 'r', x: 250, name: 'R1' }, { id: 'R2', art: 'r', x: 340, name: 'R2' }, { id: 'L1', art: 'spule', x: 430, name: 'L1' }, { id: 'C1', art: 'kondensator', x: 520, name: 'C1' }, { id: 'S1', art: 'schalter', x: 610, name: 'S1' }];
    const W_FARBE = { R1: '#c62828', R2: '#ad1457', L1: '#2e7d32', C1: '#6a1b9a', Q: '#1565c0', I: '#ef6c00' };
    const W_R = [10, 22, 47, 100, 220, 470, 1000, 2200], W_L = [0.01, 0.047, 0.1, 0.22, 0.47, 1], W_RW = [0, 5, 10, 22, 47], W_C = [1e-6, 2.2e-6, 4.7e-6, 1e-5, 2.2e-5, 3.3e-5, 4.7e-5, 1e-4];
    const wLeistung = B => { const q = B.L.quelle[0], l = N.leistung(q.u, q.i); l.phi = l.S > 1e-9 ? Math.atan2(l.Q, l.P) * 180 / Math.PI : 0; return l; };
    brett({
        id: 'wechsel', name: 'Wechselstrom',
        werte: { u: 24, f: 50, R1: 100, R2: 220, L1: 0.47, RW: 0, C1: 1e-5 },
        ansicht: { teil: 'Q', zeiger: 'u', p: 0 },
        teile: W_TEILE,
        quelle: {
            titel: 'Generator und Bauteile',
            buchsen: [['Q1', 90, 170, 'Q1', '#5d4037'], ['Q2', 90, 270, 'Q2', '#1565c0']],
            zeichnen(svg, B) {
                const Z = B.Z, aus = !Z.an || Z.ausgeloest;
                s('rect', { x: 20, y: 120, width: 140, height: 190, rx: 8, fill: '#37474f', stroke: '#263238' }, svg);
                text(svg, 90, 142, 'Generator', { 'text-anchor': 'middle', fill: '#fff', 'font-size': 13, 'font-weight': 'bold' });
                s('rect', { x: 38, y: 190, width: 104, height: 50, rx: 3, fill: '#0b2e13' }, svg);
                const f = Z.ausgeloest ? '#ff5252' : aus ? '#2e7d32' : '#76ff03', a = { 'text-anchor': 'end', fill: f, 'font-size': 17, 'font-weight': 'bold' };
                if (Z.ausgeloest) text(svg, 134, 220, 'ÜBERLAST', a);
                else { text(svg, 134, 210, aus ? '-- V' : fmt(Z.w.u, 1) + ' V~', a); text(svg, 134, 232, fmt(Z.w.f, 1) + ' Hz', a); }
                text(svg, 108, 176, '~', { fill: '#fff', 'font-size': 18, 'font-weight': 'bold' });
                text(svg, 90, 300, Z.an ? (Z.ausgeloest ? 'Sicherung ausgelöst' : 'ein') : 'aus', { 'text-anchor': 'middle', fill: '#b0bec5', 'font-size': 10 });
            }
        },
        leitwert(t, B) {
            const w = B.Z.w;
            return t.art === 'r' ? N.leitwert.r(w[t.id]) : t.art === 'spule' ? N.leitwert.rl(w.RW, w.L1, w.f) : N.leitwert.c(w.C1, w.f);
        },
        gleichLeitwert: (id, g, B) => id === 'C1' ? 0 : id === 'L1' ? 1 / Math.max(B.Z.w.RW, 1e-3) : g.re,
        beschriftung(t, B) {
            const w = B.Z.w;
            return t.art === 'r' ? [einheit(w[t.id], 'Ω')] : t.art === 'spule' ? [einheit(w.L1, 'H')].concat(w.RW ? [einheit(w.RW, 'Ω')] : []) : [einheit(w.C1, 'F')];
        },
        rechne: rechneZeiger('Q2', B => [{ p: 'Q1', m: 'Q2', u: B.Z.w.u, ri: 0.1 }]),
        ueberlast: B => C.betrag(B.L.quelle[0].i) > 2,
        modi: MODI_ZEIGER,
        einstellen: B => `
            <div class="ge-reihe"><span style="width:14px">U</span>${regler(B, 'u', 0, 24, 0.5, 'V')}</div>
            <div class="ge-reihe"><span style="width:14px">f</span>${regler(B, 'f', 10, 500, 1, 'Hz')}</div>
            <div class="ge-reihe">R1 ${auswahl(B, 'R1', W_R, 'Ω')} R2 ${auswahl(B, 'R2', W_R, 'Ω')}</div>
            <div class="ge-reihe">L1 ${auswahl(B, 'L1', W_L, 'H')} <span title="Wirkwiderstand der Spulenwicklung">Wicklung</span> ${auswahl(B, 'RW', W_RW, 'Ω')}</div>
            <div class="ge-reihe">C1 ${auswahl(B, 'C1', W_C, 'F')}</div>`,
        anzeige(B) {
            const l = wLeistung(B), z = (n, k, w) => `<tr><td>${n}</td><td>${k}</td><td>${w}</td></tr>`;
            return `<h4>Leistung am Generator</h4><table class="ge-tab">
              ${z('Scheinleistung', 'S', fmt(l.S, 2) + ' VA')}${z('Wirkleistung', 'P', fmt(l.P, 2) + ' W')}${z('Blindleistung', 'Q', fmt(l.Q, 2) + ' var')}
              ${z('Leistungsfaktor', 'cos φ', l.S > 1e-9 ? fmt(l.cosphi, 3) : '–')}${z('Phasenwinkel', 'φ', l.S > 1e-9 ? fmt(l.phi, 1) + '°' : '–')}</table>
              <div class="ge-hinw">${l.S > 1e-9 ? phasenText(l.phi, l.S) : ''}</div>`;
        },
        ergebnis: B => Object.assign({ i: C.betrag(B.L.quelle[0].i) }, wLeistung(B)),
        bilder: [
            { id: 'zeiger', titel: 'Zeigerbild', breite: 260,
              leiste: B => ['u', 'i'].map(k => `<button type="button" data-ansicht="zeiger" data-zu="${k}" class="${B.Z.ansicht.zeiger === k ? 'an' : ''}">${k === 'u' ? 'Spannungen' : 'Ströme'}</button>`).join(''),
              zeichnen(svg, B) {
                  const L = B.L, art = B.Z.ansicht.zeiger, Q = L.quelle[0], z = [{ n: 'U', z: Q.u, farbe: W_FARBE.Q, art: 'u' }];
                  if (C.betrag(Q.i) > 1e-6) z.push({ n: 'I', z: Q.i, farbe: W_FARBE.I, art: 'i' });
                  ['R1', 'R2', 'L1', 'C1'].forEach(t => {
                      if (C.betrag(L.strom[t]) < 1e-6) return;
                      z.push(art === 'u' ? { n: 'U' + t, z: L.spannung[t], farbe: W_FARBE[t], art } : { n: 'I' + t, z: L.strom[t], farbe: W_FARBE[t], art });
                  });
                  zeigerbild(svg, z);
              } },
            { id: 'linien', titel: 'Linienbild', breite: 470,
              leiste: B => `<select data-ansicht="teil">${[['Q', 'Generator'], ['R1', 'R1'], ['R2', 'R2'], ['L1', 'L1'], ['C1', 'C1']].map(([k, n]) => `<option value="${k}"${B.Z.ansicht.teil === k ? ' selected' : ''}>${n}</option>`).join('')}</select>
                <button type="button" data-ansicht="p" data-zu="${B.Z.ansicht.p ? 0 : 1}" class="${B.Z.ansicht.p ? 'an' : ''}" title="Augenblicksleistung p = u · i einblenden">Leistung p</button>`,
              zeichnen(svg, B) {
                  const t = B.Z.ansicht.teil, L = B.L, u = sinus(t === 'Q' ? L.quelle[0].u : L.spannung[t]), i = sinus(t === 'Q' ? L.quelle[0].i : L.strom[t]);
                  const k = [{ n: 'u', farbe: W_FARBE.Q, art: 'u', w: u }, { n: 'i', farbe: W_FARBE.I, art: 'i', w: i }];
                  if (B.Z.ansicht.p) k.push({ n: 'p', farbe: '#2e7d32', art: 'p', w: u.map((x, j) => x * i[j]) });
                  linienbild(svg, k, 1 / B.Z.w.f);
              } }
        ],
        vorlagen: [
            { id: 'rl', name: 'R-L Reihe', kabel: [['Q1', 'R1a'], ['R1b', 'L1a'], ['L1b', 'Q2']] },
            { id: 'rc', name: 'R-C Reihe', kabel: [['Q1', 'R1a'], ['R1b', 'C1a'], ['C1b', 'Q2']] },
            { id: 'rlc', name: 'R-L-C Reihe', kabel: [['Q1', 'R1a'], ['R1b', 'L1a'], ['L1b', 'C1a'], ['C1b', 'Q2']] },
            { id: 'parallel', name: 'R-L-C parallel', kabel: [['Q1', 'A1'], ['A2', 'R1a'], ['A4', 'L1a'], ['A5', 'C1a'], ['R1b', 'B2'], ['L1b', 'B4'], ['C1b', 'B5'], ['B1', 'Q2']] },
            { id: 'kompensation', name: 'Kompensation', schalter: { S1: false }, kabel: [['Q1', 'A1'], ['A2', 'R1a'], ['R1b', 'L1a'], ['L1b', 'B4'], ['A6', 'S1a'], ['S1b', 'C1a'], ['C1b', 'B5'], ['B1', 'Q2']] }
        ],
        aufgaben: (() => {
            const w = 2 * Math.PI * 50;
            // 1: R und L in Reihe
            const x1 = w * 0.47, i1 = 24 / Math.hypot(100, x1);
            // 2: Resonanz
            const f0 = 1 / (2 * Math.PI * Math.sqrt(0.1 * 1e-5)), i2 = 24 / 47;
            // 3: Kompensation
            const x3 = w * 0.1, z3 = Math.hypot(47, x3), i3 = 24 / z3, p3 = i3 * i3 * 47, q3 = i3 * i3 * x3 - 24 * 24 * w * 3.3e-5, s3 = Math.hypot(p3, q3);
            return [
                { titel: 'Spule und Widerstand in Reihe', werte: { u: 24, f: 50, R1: 100, L1: 0.47, RW: 0 },
                  text: 'Schalte R1 und L1 in Reihe an den Generator (24 V, 50 Hz). Miss den Strom I und die Spannungen UR und UL. Lies den Phasenwinkel φ ab. UR + UL ist größer als U: Erkläre das mit dem Zeigerbild.',
                  felder: [['I', 'mA', i1 * 1000], ['UR', 'V', i1 * 100], ['UL', 'V', i1 * x1], ['φ', '°', Math.atan(x1 / 100) * 180 / Math.PI]] },
                { titel: 'Resonanz', werte: { u: 24, f: 50, R1: 47, L1: 0.1, RW: 0, C1: 1e-5 },
                  text: 'Schalte R1, L1 und C1 in Reihe an 24 V. Verändere die Frequenz, bis der Strom am größten ist. Miss bei dieser Resonanzfrequenz f0 den Strom I und die Spannung UC am Kondensator. Vergleiche UC mit der Spannung des Generators.',
                  felder: [['f0', 'Hz', f0], ['I', 'mA', i2 * 1000], ['UC', 'V', i2 / (2 * Math.PI * f0 * 1e-5)]] },
                { titel: 'Blindleistung kompensieren', werte: { u: 24, f: 50, R1: 47, L1: 0.1, RW: 0, C1: 3.3e-5 },
                  text: 'R1 und L1 in Reihe sind der Verbraucher, C1 liegt über S1 parallel dazu (Vorlage „Kompensation“). Miss den Strom I des Generators und lies cos φ ab, erst ohne C1 (S1 offen), dann mit C1 (S1 zu).',
                  felder: [['I ohne C1', 'mA', i3 * 1000], ['cos φ ohne C1', '', 47 / z3], ['I mit C1', 'mA', s3 / 24 * 1000], ['cos φ mit C1', '', p3 / s3]] }
            ];
        })()
    });

    // =================================================================
    // Drehstrom
    // =================================================================
    const D_TEILE = [['Z1', 250, 'U1', 'U2'], ['Z2', 350, 'V1', 'V2'], ['Z3', 450, 'W1', 'W2']].map(([id, x, k1, k2]) => ({ id, art: 'strang', x, name: id, klemmen: [k1, k2] })).concat({ id: 'S1', art: 'schalter', x: 590, name: 'S1' });
    const STRAENGE = ['Z1', 'Z2', 'Z3'], D_FARBE = ['#6d4c41', '#212121', '#78909c'], D_BUNT = ['#c62828', '#2e7d32', '#6a1b9a'];
    const D_Z = [46, 100, 230, 460, 0], LEITER = ['L1', 'L2', 'L3'];
    // Alle Werte der Schaltung aus der gerechneten Lösung
    function drehWerte(B) {
        const L = B.L, u = LEITER.map(k => L.u(k)), iL = L.quelle.map(q => q.i);
        const r = {
            uLeiter: [C.minus(u[0], u[1]), C.minus(u[1], u[2]), C.minus(u[2], u[0])], uStrang: STRAENGE.map(k => L.spannung[k]),
            iLeiter: iL, iStrang: STRAENGE.map(k => L.strom[k]), iN: iL.reduce((x, y) => C.plus(x, y), C.neu(0)), P: 0, Q: 0
        };
        L.quelle.forEach(q => { const l = N.leistung(q.u, q.i); r.P += l.P; r.Q += l.Q; });
        r.S = Math.hypot(r.P, r.Q);
        return r;
    }
    brett({
        id: 'dreh', name: 'Drehstrom', stromlosStecken: true,
        werte: { u: 230, Z1: 100, Z2: 100, Z3: 100, cos: 1 },
        ansicht: { zeiger: 'u', linien: 'strang', werte: false },
        teile: D_TEILE,
        quelle: {
            titel: 'Drehstromnetz und Stränge',
            buchsen: [['L1', 90, 168, 'L1', D_FARBE[0]], ['L2', 90, 206, 'L2', D_FARBE[1]], ['L3', 90, 244, 'L3', D_FARBE[2]], ['N', 90, 282, 'N', '#1565c0']],
            zeichnen(svg, B) {
                const Z = B.Z, aus = !Z.an || Z.ausgeloest;
                s('rect', { x: 20, y: 88, width: 140, height: 240, rx: 8, fill: '#37474f', stroke: '#263238' }, svg);
                text(svg, 90, 106, 'Drehstromnetz', { 'text-anchor': 'middle', fill: '#fff', 'font-size': 13, 'font-weight': 'bold' });
                s('rect', { x: 34, y: 114, width: 112, height: 28, rx: 3, fill: '#0b2e13' }, svg);
                text(svg, 90, 133, Z.ausgeloest ? 'ÜBERLAST' : aus ? '-- V' : Z.w.u === 230 ? '230/400 V' : '24/42 V', { 'text-anchor': 'middle', fill: Z.ausgeloest ? '#ff5252' : aus ? '#2e7d32' : '#76ff03', 'font-size': 16, 'font-weight': 'bold' });
                LEITER.concat('N').forEach((k, i) => text(svg, 110, 172 + i * 38, k, { fill: '#fff', 'font-size': 13, 'font-weight': 'bold' }));
                text(svg, 90, 316, Z.an ? (Z.ausgeloest ? 'Sicherung ausgelöst' : 'ein') : 'aus', { 'text-anchor': 'middle', fill: '#b0bec5', 'font-size': 10 });
            }
        },
        leitwert(t, B) { const z = B.Z.w[t.id]; return z ? C.durch(1, C.polar(z, Math.acos(B.Z.w.cos) * 180 / Math.PI)) : null; },
        gleichLeitwert: (id, g, B) => typeof g === 'number' ? g : 1 / (B.Z.w[id] * B.Z.w.cos),
        beschriftung: (t, B) => [B.Z.w[t.id] ? einheit(B.Z.w[t.id], 'Ω') : 'unterbrochen'],
        rechne: rechneZeiger('N', B => { const d = N.drehstrom(B.Z.w.u); return LEITER.map(k => ({ p: k, m: 'N', u: d[k], ri: 0.05 })); }),
        ueberlast: B => B.L.quelle.some(q => C.betrag(q.i) > 16),
        modi: MODI_ZEIGER,
        einstellen: B => `
            <div class="ge-reihe">Netz ${auswahl(B, 'u', [230, 24], 'V', { 230: '230/400 V', 24: '24/42 V' })}</div>
            <div class="ge-reihe">${STRAENGE.map(k => `<span>${k}</span> ${auswahl(B, k, D_Z, 'Ω', { 0: 'unterbrochen' })}`).join(' ')}</div>
            <div class="ge-reihe">cos φ ${auswahl(B, 'cos', [1, 0.9, 0.8, 0.5], '', { 1: '1 (Heizung)', 0.9: '0,9 (Motor)', 0.8: '0,8 (Motor)', 0.5: '0,5 (Motor)' })}</div>
            <div class="ge-hinw">An echten Anlagen vor dem Umstecken immer freischalten, gegen Wiedereinschalten sichern und Spannungsfreiheit feststellen.</div>`,
        anzeige(B) {
            const an = B.Z.ansicht.werte, knopf = `<div class="ge-reihe"><button type="button" data-ansicht="werte" class="${an ? 'an' : ''}">${an ? 'Werte ausblenden' : 'Werte einblenden'}</button></div>`;
            if (!an) return `<h4>Alle Werte</h4>${knopf}<div>Erst selbst messen, dann hier vergleichen.</div>`;
            const w = drehWerte(B), reihe = (n, z, e, k) => `<tr><td>${n}</td>${z.map((x, i) => `<td>${k ? `<small>${k[i]}</small> ` : ''}${fmt(C.betrag(x), e === 'V' ? 1 : 2)}</td>`).join('')}<td>${e}</td></tr>`;
            const eine = (n, x, e, st) => `<tr><td>${n}</td><td colspan="3" style="text-align:right">${fmt(x, st)}</td><td>${e}</td></tr>`;
            return `<h4>Alle Werte</h4>${knopf}<table class="ge-tab">
              ${reihe('Außenleiter', w.uLeiter, 'V', ['L1-L2', 'L2-L3', 'L3-L1'])}${reihe('Strang', w.uStrang, 'V', STRAENGE)}
              ${reihe('Außenleiter', w.iLeiter, 'A', LEITER)}${reihe('Strang', w.iStrang, 'A', STRAENGE)}${eine('Neutralleiter', C.betrag(w.iN), 'A', 2)}
              ${eine('Wirkleistung', w.P, 'W', 0)}${eine('Blindleistung', w.Q, 'var', 0)}${eine('Scheinleistung', w.S, 'VA', 0)}</table>`;
        },
        ergebnis(B) { const w = drehWerte(B), b = l => l.map(C.betrag); return { uLeiter: b(w.uLeiter), uStrang: b(w.uStrang), iLeiter: b(w.iLeiter), iStrang: b(w.iStrang), iN: C.betrag(w.iN), P: w.P, Q: w.Q, S: w.S }; },
        bilder: [
            { id: 'zeiger', titel: 'Zeigerbild', breite: 260,
              leiste: B => ['u', 'i'].map(k => `<button type="button" data-ansicht="zeiger" data-zu="${k}" class="${B.Z.ansicht.zeiger === k ? 'an' : ''}">${k === 'u' ? 'Spannungen' : 'Ströme'}</button>`).join(''),
              zeichnen(svg, B) {
                  const L = B.L, w = drehWerte(B), z = [];
                  if (B.Z.ansicht.zeiger === 'u') {
                      // Netz grau vom Neutralleiter aus, Strangspannungen an ihrer wahren
                      // Lage: Stern (auch mit verschobenem Sternpunkt) oder Dreieck
                      LEITER.forEach(k => z.push({ n: k, z: L.u(k), farbe: '#b0bec5', art: 'u' }));
                      STRAENGE.forEach((k, i) => { if (C.betrag(w.iStrang[i]) > 1e-4) z.push({ n: 'U' + k, z: w.uStrang[i], von: L.u(k + 'b'), farbe: D_BUNT[i], art: 'u' }); });
                  } else {
                      LEITER.forEach((k, i) => { if (C.betrag(w.iLeiter[i]) > 1e-4) z.push({ n: 'I' + k, z: w.iLeiter[i], farbe: D_FARBE[i], art: 'i' }); });
                      if (C.betrag(w.iN) > 1e-3) z.push({ n: 'IN', z: w.iN, farbe: '#1565c0', art: 'i' });
                  }
                  zeigerbild(svg, z);
              } },
            { id: 'linien', titel: 'Linienbild', breite: 470,
              leiste: B => `<select data-ansicht="linien">${[['strang', 'Strangspannungen'], ['leiter', 'Außenleiterspannungen'], ['strom', 'Ströme in den Außenleitern']].map(([k, n]) => `<option value="${k}"${B.Z.ansicht.linien === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`,
              zeichnen(svg, B) {
                  const w = drehWerte(B), a = B.Z.ansicht.linien;
                  const k = a === 'strang' ? w.uStrang.map((z, i) => ({ n: 'u' + STRAENGE[i], farbe: D_BUNT[i], art: 'u', w: sinus(z) }))
                      : a === 'leiter' ? w.uLeiter.map((z, i) => ({ n: 'u' + ['L1-L2', 'L2-L3', 'L3-L1'][i], farbe: D_FARBE[i], art: 'u', w: sinus(z) }))
                      : w.iLeiter.map((z, i) => ({ n: 'i' + LEITER[i], farbe: D_FARBE[i], art: 'i', w: sinus(z) })).concat({ n: 'iN', farbe: '#1565c0', art: 'i', w: sinus(w.iN) });
                  linienbild(svg, k, 0.02);
              } }
        ],
        vorlagen: [
            { id: 'stern', name: 'Stern mit N', schalter: { S1: true }, kabel: [['L1', 'Z1a'], ['L2', 'Z2a'], ['L3', 'Z3a'], ['Z1b', 'B2'], ['Z2b', 'B3'], ['Z3b', 'B4'], ['N', 'S1a'], ['S1b', 'B5']] },
            { id: 'dreieck', name: 'Dreieck', kabel: [['L1', 'Z1a'], ['L2', 'Z2a'], ['L3', 'Z3a'], ['Z1b', 'Z2a'], ['Z2b', 'Z3a'], ['Z3b', 'Z1a']] }
        ],
        aufgaben: (() => {
            const uL = 230 * Math.sqrt(3);
            // Unsymmetrische Last 46/230/230 Ω: mit N ist IN = I1 − I2, ohne N
            // liegt der Sternpunkt bei (5 − 1)/7 · 230 V auf der Seite von L1
            const us = 230 * 4 / 7;
            return [
                { titel: 'Sternschaltung', werte: { u: 230, Z1: 100, Z2: 100, Z3: 100, cos: 1 },
                  text: 'Schalte die drei Stränge in Stern an 230/400 V, den Sternpunkt über S1 an N. Miss die Spannung zwischen zwei Außenleitern, die Spannung an einem Strang und den Strom in einem Außenleiter. Berechne die Wirkleistung P. Öffne S1: Ändert sich etwas?',
                  felder: [['U Außenleiter', 'V', uL], ['U Strang', 'V', 230], ['I Außenleiter', 'A', 2.3], ['P', 'W', 3 * 230 * 2.3]] },
                { titel: 'Dreieckschaltung', werte: { u: 230, Z1: 100, Z2: 100, Z3: 100, cos: 1 },
                  text: 'Schalte dieselben Stränge in Dreieck. Miss den Strom in einem Strang und den Strom in einem Außenleiter (Stromzange). Berechne die Wirkleistung P und vergleiche sie mit der Sternschaltung.',
                  felder: [['I Strang', 'A', uL / 100], ['I Außenleiter', 'A', uL / 100 * Math.sqrt(3)], ['P', 'W', 3 * uL * uL / 100]] },
                { titel: 'Neutralleiter unterbrochen', werte: { u: 230, Z1: 46, Z2: 230, Z3: 230, cos: 1 },
                  text: 'Sternschaltung mit ungleichen Strängen: Miss den Strom IN im Neutralleiter. Öffne dann S1 und miss die Spannungen an Z1 und Z2. Was bedeutet das für Geräte, die für 230 V gebaut sind?',
                  felder: [['IN', 'A', 4], ['UZ1 ohne N', 'V', 230 - us], ['UZ2 ohne N', 'V', Math.hypot(115 + us, uL / 2)]] }
            ];
        })()
    });

    // =================================================================
    // Halbleiter
    // =================================================================
    const H_TEILE = [['R1', 'r'], ['R2', 'r'], ['D1', 'diode'], ['D2', 'diode'], ['D3', 'diode'], ['D4', 'diode'], ['H1', 'led'], ['DZ', 'z'], ['S1', 'schalter']]
        .map(([id, art], i) => ({ id, art, x: 215 + i * 62, name: id }))
        .concat({ id: 'T1', art: 'npn', x: 815, name: 'T1', buchsen: [['T1c', 815, Y_A], ['T1e', 815, Y_B], ['T1b', 771, 220]] });
    const H_R = [47, 100, 220, 330, 470, 560, 680, 1000, 2200, 4700, 10000], H_RI = 0.5, PUNKTE = 120;
    // Darüber geht das Bauteil kaputt und unterbricht (A, Spitzenwert)
    const GRENZE = { H1: 0.05, DZ: 0.25, T1: 1, basis: 0.2 };
    const quelleBei = (w, grad) => w.art === 'wechsel' ? w.u * Math.SQRT2 * Math.sin(grad * Math.PI / 180) : w.u;
    // Halbleiter der Schaltung in der Form des Rechenkerns, ohne defekte
    const halbleiter = (B, ohne) => H_TEILE.filter(t => /^(diode|led|z|npn)$/.test(t.art) && !B.Z.defekt[t.id] && t.id !== ohne).map(t =>
        t.art === 'npn' ? { id: t.id, typ: 'npn', c: 'T1c', b: 'T1b', e: 'T1e' }
            : t.art === 'z' ? { id: t.id, typ: 'z', uz: B.Z.w.UZ, a: t.id + 'b', b: t.id + 'a' }
                : { id: t.id, typ: t.art === 'led' ? B.Z.w.led : 'diode', a: t.id + 'a', b: t.id + 'b' });
    const oben = id => id === 'T1' ? 'T1c' : id + 'a', unten = id => id === 'T1' ? 'T1e' : id + 'b';
    // Ströme und Spannungen als Listen: ein Wert bei Gleichspannung, sonst eine Periode.
    // Stromrichtung bei allen Bauteilen von der oberen zur unteren Buchse.
    function rechneHalb(B, aktiv) {
        const w = B.Z.w, zweige = B.zweige(true), hl = halbleiter(B);
        const netz = grad => ({ zweige, halbleiter: hl, fest: [['Q-', 0]], quellen: [{ p: 'Q+', m: 'Q-', u: quelleBei(w, grad), ri: H_RI }] });
        const liste = !aktiv ? [new Map()] : w.art === 'wechsel' ? N.periode(netz, PUNKTE).map(x => x.U || new Map()) : [N.gleich(netz(0)) || new Map()];
        const u = k => liste.map(U => U.get(k) || 0), strom = {};
        zweige.forEach(z => { if (z.id) strom[z.id] = liste.map(U => z.g * ((U.get(z.a) || 0) - (U.get(z.b) || 0))); });
        hl.forEach(x => {
            const i = liste.map(U => N.halbleiterStrom(x, U));
            if (x.typ === 'npn') { strom[x.id] = i.map(q => q.c); strom.basis = i.map(q => q.b); } else strom[x.id] = x.typ === 'z' ? i.map(q => -q) : i;
        });
        const null0 = liste.map(() => 0);
        const L = {
            u, i: id => strom[id] || null0,
            spannung: id => { const a = u(oben(id)), b = u(unten(id)); return a.map((x, k) => x - b[k]); },
            mittel: id => N.mittelwert(strom[id] || null0), aktiv, zweige, wechsel: liste.length > 1
        };
        L.quelle = u('Q+');
        L.iQuelle = aktiv ? L.quelle.map((x, k) => (quelleBei(w, k * 360 / PUNKTE) - x) / H_RI) : null0;
        return L;
    }
    const spitze = l => Math.max(...l.map(Math.abs));
    // Welligkeit als Effektivwert des Wechselanteils, wie ein übliches Multimeter
    const wechselanteil = l => { const m = N.mittelwert(l); return N.effektivwert(l.map(x => x - m)); };
    const diff = (B, a, b) => { const x = B.L.u(a), y = B.L.u(b); return x.map((v, k) => v - y[k]); };

    // Kennlinie des gewählten Bauteils mit Arbeitspunkt und Arbeitsgerade
    const stufe = v => { if (!(v > 1e-9)) return 1; const z = Math.pow(10, Math.floor(Math.log10(v))); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(f => f * z).find(x => x >= v * 0.999); };
    function kennlinie(svg, B) {
        svg.innerHTML = '';
        const id = B.Z.ansicht.kenn, L = B.L, w = B.Z.w, teil = halbleiter({ Z: { w, defekt: {} } }).find(x => x.id === id);
        const X0 = 40, X1 = 246, Y0 = 166, Y1 = 22, us = L.spannung(id), is = L.i(id), ib = id === 'T1' ? N.mittelwert(L.i('basis')) : 0;
        // Strom des Bauteils allein bei der Spannung u (oben gegen unten)
        const strom = (u, basis) => {
            if (id === 'T1') { const U = N.gleich({ fest: [['T1e', 0], ['T1c', u]], stroeme: [['T1b', basis === undefined ? Math.max(0, ib) : basis]], halbleiter: [teil] }); return U ? N.halbleiterStrom(teil, U).c : NaN; }
            const U = new Map([[id + 'a', u], [id + 'b', 0]]), i = N.halbleiterStrom(teil, U);
            return id === 'DZ' ? -i : i;
        };
        // Arbeitsgerade: Was der Rest der Schaltung bei der Spannung u liefert
        const rest = u => {
            const U = N.gleich({ zweige: L.zweige, halbleiter: halbleiter(B, id), fest: [['Q-', 0]],
                quellen: [{ p: 'Q+', m: 'Q-', u: w.u, ri: H_RI }, { p: oben(id), m: unten(id), u, ri: 0.01 }] });
            return U && U.has(oben(id)) ? (U.get(oben(id)) - U.get(unten(id)) - u) / 0.01 : 0;
        };
        const gerade = [], an = L.aktiv && !L.wechsel && !B.Z.defekt[id];
        let u0 = 0, ik = 0;
        if (an) { ik = rest(0); if (Math.abs(ik) > 1e-5) { u0 = w.u * Math.sign(ik); for (let k = 0; k <= 12; k++) gerade.push([u0 * k / 12, rest(u0 * k / 12)]); } }
        const norm = { T1: 5, DZ: w.UZ * 1.2, H1: 3.5 }[id] || 1, tot = B.Z.defekt[id] ? 0 : 1;
        let uMax = stufe(Math.max(u0, tot * Math.max(...us), gerade.length ? 0 : norm));
        let uMin = Math.min(u0, tot * Math.min(...us)) < -0.05 ? -stufe(-Math.min(u0, tot * Math.min(...us))) : 0;
        let iMax = stufe(Math.max(ik, tot * Math.max(...is) * 1.1, gerade.length ? 0 : 0.02));
        const iMin = Math.min(ik, tot * Math.min(...is)) < -1e-4 ? -stufe(-Math.min(ik, tot * Math.min(...is))) : 0;
        // Sperrbereich: bei Wechselspannung nur angeschnitten, sonst gleiche Teilung
        if (uMin < 0) { if (L.wechsel) uMin = -uMax; else uMax = Math.max(uMax, -uMin / 3); }
        if (iMin < 0) iMax = Math.max(iMax, -iMin);
        const px = u => X0 + (u - uMin) / (uMax - uMin) * (X1 - X0), py = i => Y0 - (i - iMin) / (iMax - iMin) * (Y0 - Y1);
        const klemm = i => Math.max(iMin, Math.min(iMax, i)), f = iMax < 1 ? 1000 : 1;
        for (let q = 0; q <= 4; q++) {
            const x = X0 + (X1 - X0) * q / 4, y = Y0 - (Y0 - Y1) * q / 4;
            strich(svg, `M${x} ${Y0} V${Y1} M${X0} ${y} H${X1}`, { stroke: '#e0e0e0', 'stroke-width': 1 });
            text(svg, x, Y0 + 12, fmt(uMin + (uMax - uMin) * q / 4, 2), { 'text-anchor': 'middle', 'font-size': 9 });
            text(svg, X0 - 4, y + 3, fmt((iMin + (iMax - iMin) * q / 4) * f, 1), { 'text-anchor': 'end', 'font-size': 9 });
        }
        strich(svg, `M${X0} ${py(0)} H${X1} M${px(0)} ${Y0} V${Y1}`, { stroke: '#78909c', 'stroke-width': 1 });
        const nu = { T1: 'UCE', DZ: 'UZ', H1: 'UF' }[id] || 'U', ni = { T1: 'IC', DZ: 'IZ' }[id] || 'I';
        text(svg, X1, Y0 + 23, nu + ' in V', { 'text-anchor': 'end', 'font-size': 10 }); text(svg, 4, 12, ni + (f > 1 ? ' in mA' : ' in A'), { 'font-size': 10 });
        // Kennlinie: im steilen Teil fein genug abtasten
        const kurve = basis => {
            const l = [], M = 160;
            for (let k = 0; k <= M; k++) {
                const a = k / M, u = uMin < 0 ? uMin + (uMax - uMin) * a : uMax * a * a, i = strom(u, basis);
                if (isFinite(i)) l.push([u, Math.abs(i) < iMax * 1e-2 ? Math.max(i, iMin) : i]);
            }
            return l;
        };
        const weg = l => { let d = '', vor = null; l.forEach(q => {
            const drin = q[1] <= iMax && q[1] >= iMin && q[0] >= uMin - 1e-9;
            if (vor && vor.drin !== drin && q[0] >= uMin && vor.q[0] >= uMin) {    // am Rand abschneiden
                const g = (vor.drin ? q[1] : vor.q[1]) > iMax ? iMax : iMin, a = (g - vor.q[1]) / (q[1] - vor.q[1]), x = vor.q[0] + a * (q[0] - vor.q[0]);
                d += (vor.drin ? 'L' : 'M') + px(x).toFixed(1) + ' ' + py(g).toFixed(1) + ' ';
                if (drin) d += 'L' + px(q[0]).toFixed(1) + ' ' + py(q[1]).toFixed(1) + ' ';
            } else if (drin) d += (d ? 'L' : 'M') + px(q[0]).toFixed(1) + ' ' + py(q[1]).toFixed(1) + ' ';
            vor = { q, drin };
        }); return d; };
        // Transistor: Kennlinienfeld für vier Basisströme als Hintergrund
        if (id === 'T1') [0.25, 0.5, 0.75, 1].forEach(q => strich(svg, weg(kurve(iMax * 0.95 * q / 200)), { stroke: '#90caf9', 'stroke-width': 1.3 }));
        strich(svg, weg(kurve()), { stroke: '#1565c0', 'stroke-width': 2.2 }).setAttribute('data-kennlinie', id);
        if (id === 'T1' && L.aktiv) text(svg, X1, 12, 'IB = ' + ampere(ib), { 'text-anchor': 'end', fill: '#1565c0', 'font-weight': 'bold' });
        if (gerade.length) strich(svg, weg(gerade), { stroke: '#2e7d32', 'stroke-width': 1.8 }).setAttribute('data-gerade', '1');
        if (an && gerade.length) s('circle', { cx: px(us[0]), cy: py(klemm(is[0])), r: 5, fill: '#d84315', stroke: '#fff', 'stroke-width': 1.5, 'data-punkt': us[0].toFixed(3) + ';' + is[0].toFixed(5) }, svg);
        // Wechselspannung: durchlaufener Teil der Kennlinie
        if (L.aktiv && L.wechsel && tot && spitze(us) > 0.01) {
            const l = us.map((u, k) => [u, is[k]]).sort((a, b) => a[0] - b[0]);
            strich(svg, weg(l), { stroke: '#d84315', 'stroke-width': 4, opacity: 0.55 }).setAttribute('data-bereichslinie', '1');
        }
    }

    // Musterlösungen mit dem Rechenkern (Innenwiderstand der Quelle inbegriffen)
    const mitQuelle = (u, zweige, hl) => N.gleich({ fest: [['-', 0]], quellen: [{ p: '+', m: '-', u, ri: H_RI }], zweige, halbleiter: hl });
    const wid = (a, b, ohmwert) => ({ a, b, g: 1 / ohmwert });
    const einmal = f => { let w = null; return () => w || (w = f()); };
    const LOESUNG = [
        einmal(() => { const led = { typ: 'led_rot', a: 'x', b: '-' }, U = mitQuelle(12, [wid('+', 'x', 560)], [led]); return [['R1', 'Ω', 560], ['UF', 'V', U.get('x')], ['I', 'mA', N.halbleiterStrom(led, U) * 1000]]; }),
        einmal(() => { const T = { typ: 'npn', c: 'c', b: 'b', e: '-' }, U = mitQuelle(12, [wid('+', 'c', 100), wid('+', 'b', 1000)], [T]), i = N.halbleiterStrom(T, U); return [['IB', 'mA', i.b * 1000], ['IC', 'mA', i.c * 1000], ['UCE bei S1 offen', 'V', 12]]; }),
        einmal(() => {
            const D = (a, b) => ({ typ: 'diode', a, b }), ud = (hl, a, b) => N.mittelwert(N.periode(g => ({ fest: [['-', 0]], quellen: [{ p: '+', m: '-', u: 24 * Math.SQRT2 * Math.sin(g * Math.PI / 180), ri: H_RI }], zweige: [wid(a, b, 100)], halbleiter: hl }), PUNKTE).map(x => x.U.get(a) - x.U.get(b)));
            const e = ud([D('+', 'x')], 'x', '-'), b = ud([D('+', 'p'), D('-', 'p'), D('m', '+'), D('m', '-')], 'p', 'm');
            return [['Ud Einweg', 'V', e], ['Ud Brücke', 'V', b], ['Id Brücke', 'mA', b * 10]];
        })
    ];
    const H_AUSWAHL = ['R1', 'R2', 'D1', 'D2', 'D3', 'D4', 'H1', 'DZ', 'T1'];
    brett({
        id: 'halb', name: 'Halbleiter', breite: 910, schiene: 118,
        werte: { art: 'gleich', u: 12, R1: 560, R2: 1000, led: 'led_rot', UZ: 5.1 },
        ansicht: { kenn: 'H1', teil: 'R1' },
        teile: H_TEILE,
        quelle: {
            titel: 'Netzteil und Bauteile',
            buchsen: [['Q+', 90, 170, 'Q+', '#c62828'], ['Q-', 90, 270, 'Q-', '#1565c0']],
            zeichnen(svg, B) {
                const Z = B.Z, aus = !Z.an || Z.ausgeloest, ac = Z.w.art === 'wechsel';
                s('rect', { x: 20, y: 120, width: 140, height: 190, rx: 8, fill: '#37474f', stroke: '#263238' }, svg);
                text(svg, 90, 142, 'Netzteil', { 'text-anchor': 'middle', fill: '#fff', 'font-size': 13, 'font-weight': 'bold' });
                s('rect', { x: 38, y: 196, width: 104, height: 38, rx: 3, fill: '#0b2e13' }, svg);
                text(svg, 134, 222, Z.ausgeloest ? 'ÜBERLAST' : aus ? '-- V' : fmt(Z.w.u, 1) + (ac ? ' V~' : ' V'), { 'text-anchor': 'end', fill: Z.ausgeloest ? '#ff5252' : aus ? '#2e7d32' : '#76ff03', 'font-size': 17, 'font-weight': 'bold' });
                text(svg, 108, 175, ac ? '~' : '+', { fill: '#fff', 'font-size': 16, 'font-weight': 'bold' }); text(svg, 108, 275, ac ? '~' : '−', { fill: '#fff', 'font-size': 16, 'font-weight': 'bold' });
                text(svg, 90, 300, Z.an ? (Z.ausgeloest ? 'Sicherung ausgelöst' : 'ein') : 'aus', { 'text-anchor': 'middle', fill: '#b0bec5', 'font-size': 10 });
            }
        },
        leitwert: (t, B) => t.art === 'r' ? 1 / B.Z.w[t.id] : null,
        beschriftung(t, B) {
            const w = B.Z.w;
            if (B.Z.defekt[t.id]) return ['defekt'];
            return t.art === 'r' ? [einheit(w[t.id], 'Ω')] : t.art === 'z' ? [einheit(w.UZ, 'V')] : [];
        },
        rechne: rechneHalb,
        ueberlast(B) {
            for (let runde = 0; runde < 4; runde++) {
                const zu = ['H1', 'DZ', 'T1'].filter(id => !B.Z.defekt[id] && (spitze(B.L.i(id)) > GRENZE[id] || (id === 'T1' && spitze(B.L.i('basis')) > GRENZE.basis)));
                if (!zu.length) break;
                zu.forEach(id => { B.Z.defekt[id] = true; });
                B.L = rechneHalb(B, true);
            }
            return spitze(B.L.iQuelle) > 2;
        },
        aktion(a, B) { if (a === 'ersetzen') { B.Z.defekt = {}; B.Z.an = false; } },
        modi: {
            V: { knopf: 'V⎓ Spannung', innen: 'V', hinweis: 'Gleichspannung (Mittelwert): parallel zum Bauteil messen.',
                 messen: (B, a, b) => { const v = N.mittelwert(diff(B, a, b)); return { text: volt(v), wert: v }; } },
            W: { knopf: 'V~ Spannung', innen: 'V', hinweis: 'Effektivwert des Wechselanteils: parallel zum Bauteil messen.',
                 messen: (B, a, b) => { const v = wechselanteil(diff(B, a, b)); return { text: volt(v), wert: v }; } },
            A: { knopf: 'A⎓ Strom', innen: 'A', hinweis: 'Gleichstrom (Mittelwert): Messgerät in den Stromweg legen (Kabel auftrennen).',
                 messen: B => { if (B.Z.ausgeloest) return { text: '0 mA', wert: 0, hinweis: 'Die Sicherung hat ausgelöst.' }; const i = B.L.mittel('MESSER'); return { text: ampere(i), wert: i }; } },
            D: { knopf: 'Diodentest', hinweis: 'Diodentest: Netzteil aus. Rot an die Anode, COM an die Katode.',
                 messen: (B, a, b) => {
                     if (B.Z.an) return { text: 'Err', wert: null, hinweis: 'Diodentest nur spannungsfrei: Netzteil ausschalten.' };
                     if (a === b) return { text: volt(0), wert: 0 };
                     const U = N.gleich({ zweige: B.zweige(false), halbleiter: halbleiter(B), fest: [[b, 0]], quellen: [{ p: a, m: b, u: 3, ri: 2000 }] });
                     const u = U ? U.get(a) : 3;
                     return u > 2.8 ? { text: 'OL', wert: Infinity, hinweis: 'Sperrrichtung oder offen: Es fließt kein Strom.' } : { text: fmt(u, 3) + ' V', wert: u };
                 } }
        },
        einstellen: B => `
            <div class="ge-reihe">${auswahl(B, 'art', ['gleich', 'wechsel'], '', { gleich: 'Gleichspannung', wechsel: 'Wechselspannung 50 Hz' })}</div>
            <div class="ge-reihe"><span style="width:14px">U</span>${regler(B, 'u', 0, 24, 0.5, 'V')}</div>
            <div class="ge-reihe">R1 ${auswahl(B, 'R1', H_R, 'Ω')} R2 ${auswahl(B, 'R2', H_R, 'Ω')}</div>
            <div class="ge-reihe">H1 ${auswahl(B, 'led', Object.keys(LED_FARBE), '', { led_rot: 'LED rot', led_gelb: 'LED gelb', led_gruen: 'LED grün', led_blau: 'LED blau', led_weiss: 'LED weiß' })} DZ ${auswahl(B, 'UZ', [3.3, 5.1, 9.1, 12], 'V')}</div>`,
        anzeige(B) {
            const z = (n, w) => `<tr><td>${n}</td><td>${w}</td></tr>`, kaputt = Object.keys(B.Z.defekt);
            return `<h4>Grenzwerte</h4><table class="ge-tab">${z('LED H1', '20 mA')}${z('Z-Diode DZ', '250 mA')}${z('Transistor T1, Kollektor', '1 A')}${z('Transistor T1, Basis', '200 mA')}</table>`
                + (kaputt.length ? `<div class="ge-falsch"><b>Bauteil defekt:</b> <span>${kaputt.join(', ')}</span></div><div>Der Strom war zu groß. Prüfe die Schaltung und den Vorwiderstand.</div><div class="ge-reihe"><button type="button" data-a="ersetzen">Bauteil ersetzen</button></div>` : '');
        },
        ergebnis(B) { const m = {}; H_AUSWAHL.forEach(id => { m[id] = { u: N.mittelwert(B.L.spannung(id)), i: B.L.mittel(id) }; }); return Object.assign(m, { basis: B.L.mittel('basis') }); },
        bilder: [
            { id: 'kennlinie', titel: 'Kennlinie', breite: 260,
              leiste: B => `<select data-ansicht="kenn">${[['D1', 'Diode D1'], ['H1', 'LED H1'], ['DZ', 'Z-Diode DZ'], ['T1', 'Transistor T1']].map(([k, n]) => `<option value="${k}"${B.Z.ansicht.kenn === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`,
              zeichnen: kennlinie },
            { id: 'linien', titel: 'Linienbild', breite: 470,
              leiste: B => `<select data-ansicht="teil">${H_AUSWAHL.map(k => `<option value="${k}"${B.Z.ansicht.teil === k ? ' selected' : ''}>${k}</option>`).join('')}</select>`,
              zeichnen(svg, B) {
                  const id = B.Z.ansicht.teil, ganz = l => l.length > 1 ? l.concat(l[0]) : new Array(PUNKTE + 1).fill(l[0]);
                  linienbild(svg, [{ n: 'u Netzteil', farbe: '#90a4ae', art: 'u', w: ganz(B.L.quelle) }, { n: 'u ' + id, farbe: '#1565c0', art: 'u', w: ganz(B.L.spannung(id)) }, { n: 'i ' + id, farbe: '#ef6c00', art: 'i', w: ganz(B.L.i(id)) }], 0.02);
              } }
        ],
        vorlagen: [
            { id: 'led', name: 'LED', werte: { art: 'gleich' }, kabel: [['Q+', 'R1a'], ['R1b', 'H1a'], ['H1b', 'Q-']] },
            { id: 'z', name: 'Z-Diode', werte: { art: 'gleich' }, kabel: [['Q+', 'R1a'], ['R1b', 'DZa'], ['R1b', 'R2a'], ['DZb', 'B4'], ['R2b', 'B2'], ['B1', 'Q-']] },
            { id: 'transistor', name: 'Transistor', werte: { art: 'gleich' }, schalter: { S1: true }, kabel: [['Q+', 'A1'], ['A2', 'R1a'], ['R1b', 'T1c'], ['T1e', 'B5'], ['A5', 'S1a'], ['S1b', 'R2a'], ['R2b', 'T1b'], ['B1', 'Q-']] },
            { id: 'einweg', name: 'Einweg', werte: { art: 'wechsel' }, kabel: [['Q+', 'D1a'], ['D1b', 'R1a'], ['R1b', 'Q-']] },
            { id: 'bruecke', name: 'Brücke', werte: { art: 'wechsel' }, kabel: [['Q+', 'D1a'], ['Q-', 'D2a'], ['D1b', 'A2'], ['D2b', 'A3'], ['B2', 'D3a'], ['B3', 'D4a'], ['D3b', 'D1a'], ['D4b', 'D2a'], ['A1', 'R1a'], ['R1b', 'B1']] }
        ],
        aufgaben: [
            { titel: 'LED mit Vorwiderstand', werte: { art: 'gleich', u: 12, R1: 1000, led: 'led_rot' }, get felder() { return LOESUNG[0](); },
              text: 'Die rote LED H1 (UF etwa 1,9 V) soll an 12 V mit höchstens 20 mA leuchten. Berechne den Vorwiderstand und stelle R1 auf den nächstgrößeren Wert aus der Liste. Baue die Schaltung auf, miss die Flussspannung UF und den Strom I.' },
            { titel: 'Transistor als Schalter', werte: { art: 'gleich', u: 12, R1: 100, R2: 1000 }, get felder() { return LOESUNG[1](); },
              text: 'R1 ist die Last am Kollektor, R2 der Basisvorwiderstand hinter dem Schalter S1 (Vorlage „Transistor“). Miss bei geschlossenem S1 den Basisstrom IB und den Kollektorstrom IC. Öffne S1 und miss UCE. Wie groß ist UCE im durchgeschalteten Zustand?' },
            { titel: 'Gleichrichter', werte: { art: 'wechsel', u: 24, R1: 100 }, get felder() { return LOESUNG[2](); },
              text: 'Baue mit D1 und R1 einen Einweggleichrichter an 24 V~ und miss die Gleichspannung Ud an R1. Baue danach den Brückengleichrichter mit D1 bis D4. Miss Ud und den Gleichstrom Id. Vergleiche die Linienbilder an R1.' }
        ]
    });
})();
