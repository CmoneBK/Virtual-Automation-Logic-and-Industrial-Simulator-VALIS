/* =====================================================================
 * VALIS – Messen und Fehlersuche im Hauptstromkreis
 * ---------------------------------------------------------------------
 * Ein Messgerät für den Drehstromteil, im Auto-Schaltplan und im
 * Elektroplan-Editor:
 *   • Wechselspannung zwischen zwei beliebigen Punkten,
 *   • Strom mit der Zange um eine Leitung,
 *   • Drehfeld an drei Punkten (rechts, links, Außenleiter fehlt),
 *   • Widerstand und Durchgang bei ausgeschalteter Anlage.
 * Die Werte kommen aus dem Rechenmodell in hauptstromkreis.js.
 *
 * Fehlersuche: Die Lehrkraft versteckt Fehler (Außenleiter fehlt,
 * Sicherung durchgebrannt, Hauptkontakt abgebrannt oder verschweißt,
 * Strang unterbrochen, Motorschutz falsch eingestellt). Lernende messen,
 * melden die Stelle und prüfen ihren Befund. Gespeichert wird mit der
 * Anlage (hauptstrom.suche), Aufgaben-Bedingung `haupt_fehler`.
 * ===================================================================== */
(function () {
    'use strict';
    const H = window.Hauptstromkreis, P = window.Hauptplan, UI = window.ElMessen && window.ElMessen.ui;
    if (!H || !P || !UI || window.Hauptmessen) return;
    const { h, s } = UI, N = window.ElNetz;
    const ARTEN = {
        netz: [['offen', 'Außenleiter fehlt']],
        sicherung: [['offen', 'Sicherung durchgebrannt (kein Durchgang)']],
        schuetz: [['offen', 'Kontakt abgebrannt (schließt nicht)'], ['verschweisst', 'Kontakt verschweißt (öffnet nicht)']],
        strombahn: [['offen', 'Strombahn unterbrochen']],
        motor: [['offen', 'Strang unterbrochen']],
        ir: [['niedrig', 'zu niedrig eingestellt'], ['hoch', 'zu hoch eingestellt']]
    };
    const MODI = [['volt', 'V~ Spannung', 'Wechselspannung zwischen zwei Punkten messen. Anlage eingeschaltet.'], ['ampere', 'A Zange', 'Strom mit der Zange messen: auf eine Leitung klicken. Anlage eingeschaltet.'],
        ['feld', '↻ Drehfeld', 'Drehfeld prüfen: nacheinander drei Punkte anklicken. Anlage eingeschaltet.'], ['ohm', 'Ω 🔊 Durchgang', 'Widerstand und Durchgang zwischen zwei Punkten messen. Nur bei ausgeschalteter Anlage.']];
    let an = false, ort = 'plan', reiter = 'messen', modus = 'volt', spitzen = [], box = null, uhr = null, anzeige = null, piepte = '', meldung = '', gewaehlt = '';
    const leer = () => ({ fehler: {}, laeuft: false, verdacht: [], behoben: [], fehlversuche: 0 });
    let F = leer();
    const uebersetzt = t => H.uebersetzt(t);

    // ---------- Fehler ----------
    // Alle Stellen, an denen ein Fehler sitzen kann: [Schlüssel, Name, Fehlerarten]
    function stellen() {
        const n = H.netz(); if (!n) return [];
        const kz = P.kennzeichen(n, window.iecSymMap || {}), aus = H.LX.map(l => [l, uebersetzt('Einspeisung') + ' ' + l, ARTEN.netz]);
        n.teile.forEach(t => {
            const name = kz[t.id], pol = (wort, liste) => H.POLE.forEach(([o, u], p) => aus.push([t.id + ':' + p, `${name} · ${uebersetzt(wort)} ${o}/${u}`, liste]));
            if (t.art === 'sicherung') H.LX.forEach((l, p) => aus.push([t.id + ':' + p, `${name} · ${uebersetzt('Sicherung')} ${p + 1}`, ARTEN.sicherung]));
            if (t.art === 'schuetz') pol('Kontakt', ARTEN.schuetz);
            if (t.art === 'schalter' || t.art === 'relais') { pol('Strombahn', ARTEN.strombahn); aus.push([t.id + ':ir', `${name} · ${uebersetzt('Einstellwert')}`, ARTEN.ir]); }
            if (t.art === 'motor') ['U', 'V', 'W'].forEach((x, p) => aus.push([t.id + ':' + p, `${name} · ${uebersetzt('Strang')} ${x}1–${x}2`, ARTEN.motor]));
        });
        return aus;
    }
    const stelle = k => stellen().find(x => x[0] === k);
    const eingebaut = () => { const da = new Set(stellen().map(x => x[0])); return Object.keys(F.fehler).filter(k => da.has(k)); };
    const fehlerName = k => { const x = stelle(k), a = x && x[2].find(y => y[0] === F.fehler[k]); return a ? uebersetzt(a[1]) : ''; };
    // Fehler, die gerade wirken, in der Form des Rechenmodells
    function wirksam() {
        const ks = Object.keys(F.fehler).filter(k => !F.behoben.includes(k)); if (!ks.length) return null;
        const o = {}; ks.forEach(k => { o[k] = F.fehler[k]; }); return o;
    }
    function gefunden() { const ks = eingebaut(); return ks.length > 0 && ks.every(k => F.behoben.includes(k)); }
    function geaendert() {
        H.sichern(); H.neuZeichnen(); P.neuMalen(); zeigen();
    }
    function setzen(k, art) { if (art) F.fehler[k] = art; else delete F.fehler[k]; F.behoben = F.behoben.filter(x => x !== k); geaendert(); }
    function starten() { Object.assign(F, { laeuft: true, verdacht: [], behoben: [], fehlversuche: 0 }); meldung = ''; gewaehlt = ''; geaendert(); }
    function beenden() { F.laeuft = false; F.verdacht = []; meldung = ''; geaendert(); }
    function verdacht(k) { const i = F.verdacht.indexOf(k); if (i >= 0) F.verdacht.splice(i, 1); else F.verdacht.push(k); H.sichern(); zeigen(); }
    function pruefen() {
        const treffer = F.verdacht.filter(k => F.fehler[k] && !F.behoben.includes(k)), falsch = F.verdacht.filter(k => !F.fehler[k]);
        F.behoben = F.behoben.concat(treffer); F.fehlversuche += falsch.length; F.verdacht = [];
        const ks = eingebaut(), offen = ks.filter(k => !F.behoben.includes(k)).length;
        meldung = treffer.map(k => `${uebersetzt('Richtig')}: ${stelle(k)[1]}, ${fehlerName(k)}. ${uebersetzt('Instand gesetzt.')}`)
            .concat(falsch.map(k => `${uebersetzt('Kein Fehler')}: ${(stelle(k) || [k, k])[1]}.`), [offen ? `${uebersetzt('Noch versteckt')}: ${offen}` : uebersetzt('Alle Fehler gefunden!')]).join('\n');
        geaendert();
        return { treffer: treffer.length, falsch: falsch.length, offen };
    }

    // ---------- Messen ----------
    const komma = (x, n) => H.zahl(x, n);
    // Punkte sind Klemmen ('a1.K:2') oder Schienen ('L1'), bei der Zange die Nummer der Leitung
    function messen(m, p) {
        const n = H.netz(), Z = H.zustaende(), da = H.aktiv(); if (!n) return { text: '– – –', hinweis: 'Es gibt noch keinen Hauptstromkreis.' };
        if (m === 'ohm') {
            if (da) return { text: '‼', warn: true, hinweis: 'Widerstand und Durchgang nur an der ausgeschalteten Anlage messen! Erst die Simulation stoppen.' };
            if (p.length < 2) return { text: 'OL', einheit: 'Ω', hinweis: 'Zwei Punkte anklicken.' };
            const r = H.widerstand(n, Z, wirksam(), p[0], p[1]);
            if (!isFinite(r) || r > 2e7) return { text: 'OL', einheit: 'Ω', wert: Infinity, hinweis: 'Kein Durchgang: Zwischen den Spitzen ist die Verbindung offen.' };
            return r < 0.05 ? { text: komma(0, 1), einheit: 'Ω', wert: 0, piep: true, hinweis: 'Durchgang: Die Punkte sind leitend verbunden.' } : { text: komma(r, 1), einheit: 'Ω', wert: r, hinweis: 'Zwischen den Spitzen liegt eine Motorwicklung.' };
        }
        const einheit = { volt: 'V~', ampere: 'A~', feld: '' }[m];
        if (!da) return { text: m === 'feld' ? '– – –' : komma(0, 1), einheit, wert: 0, hinweis: 'Die Anlage ist aus. Zum Messen die Simulation starten.' };
        if (Z._ && Z._.vorn) return { text: komma(0, 1), einheit, wert: 0, warn: true, hinweis: 'Kurzschluss vor den Sicherungen: Zwei Leiter der Einspeisung sind direkt verbunden.' };
        if (m === 'ampere') {
            if (!p.length) return { text: komma(0, 1), einheit, wert: 0, hinweis: 'Die Leitung anklicken, um die sich die Zange schließen soll.' };
            const i = Z._ ? H.leiterstrom(Z._.e, p[0]) : 0;
            return i === null ? { text: '– – –', hinweis: 'Hier teilt sich der Strom auf mehrere Wege auf. Miss an einer anderen Leitung.' } : { text: komma(i, 1), einheit, wert: i, hinweis: '' };
        }
        const U = p.map(k => (Z._ ? Z._.wert(k) : null));
        if (m === 'volt') {
            if (p.length < 2) return { text: komma(0, 1), einheit, wert: 0, hinweis: 'Zwei Punkte anklicken.' };
            const u = U[0] && U[1] ? N.C.betrag(N.C.minus(U[0], U[1])) : 0;
            return { text: komma(u, u >= 10 ? 0 : 1), einheit, wert: u, hinweis: U.includes(null) ? 'Ein Punkt hat keine Verbindung zum Netz. Das Messgerät zeigt 0 V.' : '' };
        }
        if (p.length < 3) return { text: '– – –', hinweis: 'Drei Punkte in der Reihenfolge L1, L2, L3 anklicken.' };
        const f = U.includes(null) ? null : N.drehfeld(U[0], U[1], U[2]);
        return f === 'rechts' ? { text: '↻ ' + uebersetzt('rechts'), wert: 'rechts', hinweis: 'Rechtsdrehfeld: Die drei Punkte folgen aufeinander wie L1, L2, L3.' }
            : f === 'links' ? { text: '↺ ' + uebersetzt('links'), wert: 'links', hinweis: 'Linksdrehfeld: Zwei Außenleiter sind vertauscht.' }
                : { text: '– – –', wert: null, warn: true, hinweis: 'Kein Drehfeld: Mindestens ein Außenleiter fehlt oder zwei Punkte liegen am selben Leiter.' };
    }
    const ANZAHL = { volt: 2, ohm: 2, feld: 3, ampere: 1 }, FARBE = ['#e53935', '#212121', '#1565c0'];
    function punktName(p) {
        if (H.SCHIENEN.includes(p.key)) return p.key;
        const n = H.netz(), kz = P.kennzeichen(n, window.iecSymMap || {}), nenne = e => { const [id, k] = e.split(':'); return H.SCHIENEN.includes(e) ? e : kz[id] ? kz[id] + ':' + k : uebersetzt('Abzweig'); };
        if (p.draht === undefined) return nenne(p.key);
        const d = n.draehte[p.draht]; return modus === 'ampere' && d ? nenne(d.a) + ' – ' + nenne(d.b) : nenne(kz[p.key.split(':')[0]] || H.SCHIENEN.includes(p.key) ? p.key : d ? d.b : p.key);
    }
    const auswertung = () => messen(modus, spitzen.map(p => (modus === 'ampere' ? p.draht : p.key)));

    // ---------- Fenster ----------
    const wirt = () => { const f = P.flaeche(); if (ort === 'editor' && f) return f.parentElement; const d = H.dok().getElementById('circuit-wrapper'); return d; };
    function fenster() {
        const w = wirt(); if (!w) return null;
        const d = w.ownerDocument; UI.css(d);
        if (box && box.parentElement !== w) { box.remove(); box = null; }
        if (box) return box;
        box = h(d, 'div', { id: 'hm-box', class: 'elm-box elm-mm', style: 'width:290px;max-height:calc(100% - 20px);overflow:auto;' + (ort === 'editor' ? 'left:auto;right:18px;bottom:18px' : '') }, w);
        ['mousedown', 'pointerdown', 'wheel', 'keydown'].forEach(t => box.addEventListener(t, e => e.stopPropagation()));
        const k = h(d, 'div', { class: 'kopf' }, box);
        h(d, 'span', { text: '🩺 Hauptstromkreis messen' }, k);
        h(d, 'button', { class: 'elm-x', title: 'Schließen', text: '✕', onclick: () => umschalten(false) }, k);
        UI.ziehbar(box, k);
        const r = h(d, 'div', { class: 'elm-modi', 'data-hm': 'reiter' }, box);
        [['messen', 'Messen'], ['suche', '🔍 Fehlersuche']].forEach(([v, t]) => h(d, 'button', { type: 'button', 'data-r': v, text: t, onclick: () => { reiter = v; zeigen(); } }, r));
        h(d, 'div', { 'data-hm': 'inhalt' }, box);
        return box;
    }
    function messBlatt(d, z) {
        h(d, 'div', { class: 'elm-lcd' }, z);
        for (let i = 0; i < 4; i += 2) { const mo = h(d, 'div', { class: 'elm-modi' }, z); MODI.slice(i, i + 2).forEach(([v, t, tt]) => h(d, 'button', { type: 'button', 'data-m': v, text: t, title: tt, onclick: () => { modus = v; spitzen = []; zeigen(); zeichnen(); } }, mo)); }
        h(d, 'div', { 'data-hm': 'spitzen' }, z);
        const kl = h(d, 'div', { class: 'elm-klein' }, z); h(d, 'button', { type: 'button', text: 'Spitzen abnehmen', onclick: () => { spitzen = []; zeigen(); zeichnen(); } }, kl);
        h(d, 'div', { class: 'elm-hinw' }, z);
    }
    function werte() {
        const r = anzeige = auswertung(), d = box.ownerDocument, lcd = box.querySelector('.elm-lcd'); if (!lcd) return;
        const txt = r.text + (r.einheit ? ' ' + r.einheit : ''); if (lcd.textContent !== txt) lcd.textContent = txt;
        lcd.classList.toggle('warn', !!r.warn);
        box.querySelectorAll('[data-m]').forEach(b => { const x = b.getAttribute('data-m') === modus; b.classList.toggle('an', x); b.setAttribute('aria-pressed', String(x)); });
        const sp = box.querySelector('[data-hm="spitzen"]'), namen = spitzen.map(punktName), sig = modus + namen.join('|');
        if (sp.dataset.sig !== sig) {
            sp.dataset.sig = sig; sp.innerHTML = '';
            const titel = modus === 'ampere' ? ['Leitung'] : modus === 'feld' ? ['1', '2', '3'] : ['rot', 'schwarz'];
            titel.forEach((t, i) => { const z = h(d, 'div', { class: 'elm-spitze' }, sp); h(d, 'i', { style: 'background:' + FARBE[i] }, z); const x = h(d, 'div', {}, z); h(d, 'b', { text: uebersetzt(t) + ': ' }, x); x.appendChild(d.createTextNode(namen[i] || uebersetzt('nicht angelegt'))); });
        }
        const hw = box.querySelector('.elm-hinw'), hin = uebersetzt(r.hinweis || ''); if (hw.textContent !== hin) hw.textContent = hin; hw.classList.toggle('warn', !!r.warn);
        if (r.piep && piepte !== sig) UI.piep(d); piepte = r.piep ? sig : '';
    }
    function suchBlatt(d, z) {
        const alle = stellen(), ks = eingebaut();
        const text = (t, o) => h(d, 'div', Object.assign({ class: 'elm-hinw', text: t }, o), z);
        const wahl = liste => { const sl = h(d, 'select', { 'data-hm': 'stelle', 'aria-label': 'Stelle' }, z); h(d, 'option', { value: '', text: 'Stelle wählen …' }, sl); liste.forEach(([k, n]) => h(d, 'option', { value: k, text: n }, sl)); sl.value = liste.some(x => x[0] === gewaehlt) ? gewaehlt : ''; sl.onchange = () => { gewaehlt = sl.value; zeigen(); }; return sl; };
        z.classList.add('elm-fs'); z.setAttribute('style', 'position:static;width:auto;max-height:none;padding:0;overflow:visible');
        if (F.laeuft) {
            text('Hier sind Fehler versteckt. Beobachte die Anlage und miss. Melde dann die Stelle, an der der Fehler sitzt.');
            text(`${uebersetzt('Versteckte Fehler')}: ${ks.length}, ${uebersetzt('davon gefunden')}: ${ks.filter(k => F.behoben.includes(k)).length}`);
            wahl(alle.filter(x => !F.behoben.includes(x[0])));
            if (gewaehlt) h(d, 'button', { class: 'start', type: 'button', 'data-hm': 'melden', text: F.verdacht.includes(gewaehlt) ? 'Meldung zurücknehmen' : 'Als defekt melden', onclick: () => verdacht(gewaehlt) }, z);
            F.verdacht.forEach(k => h(d, 'div', { class: 'gelb', text: '• ' + (stelle(k) || [k, k])[1] }, z));
            h(d, 'button', { class: 'start', type: 'button', 'data-hm': 'pruefen', text: '✓ Befund prüfen', onclick: () => pruefen(), disabled: F.verdacht.length ? null : '' }, z);
            if (meldung) h(d, 'div', { class: 'elm-hinw', text: meldung, style: 'color:#e0e0e0;font-size:11.5px;white-space:pre-line' }, z);
            h(d, 'button', { class: 'start', type: 'button', 'data-hm': 'beenden', text: 'Lehrkraft: Fehler zeigen', onclick: () => { const W = d.defaultView || window; if (W.confirm('Fehlersuche beenden und die versteckten Fehler zeigen?')) beenden(); } }, z);
            return;
        }
        text('Lehrkraft: Stelle und Fehler wählen. Die Fehler wirken sofort auf die Simulation. Nach dem Start der Fehlersuche sind sie nicht mehr zu sehen.');
        wahl(alle);
        const x = stelle(gewaehlt);
        if (x) {
            const sl = h(d, 'select', { 'data-hm': 'art', 'aria-label': 'Fehler', style: 'margin-top:4px' }, z);
            h(d, 'option', { value: '', text: '– kein Fehler –' }, sl); x[2].forEach(([v, t]) => h(d, 'option', { value: v, text: t }, sl));
            sl.value = F.fehler[gewaehlt] || ''; sl.onchange = () => setzen(gewaehlt, sl.value || null);
        }
        ks.forEach(k => { const zl = h(d, 'div', { class: 'rot', style: 'display:flex;gap:4px;margin:3px 0' }, z); h(d, 'div', { text: `• ${stelle(k)[1]}: ${fehlerName(k)}`, style: 'flex:1' }, zl); h(d, 'button', { class: 'elm-x', type: 'button', title: 'Fehler entfernen', text: '✕', onclick: () => setzen(k, null) }, zl); });
        h(d, 'button', { class: 'start', type: 'button', 'data-hm': 'starten', text: '▶ Fehlersuche starten', onclick: starten, disabled: ks.length ? null : '' }, z);
    }
    function zeigen() {
        if (!an) return; const b = fenster(); if (!b) return;
        const d = b.ownerDocument, z = b.querySelector('[data-hm="inhalt"]');
        b.querySelectorAll('[data-r]').forEach(k => { const x = k.getAttribute('data-r') === reiter; k.classList.toggle('an', x); k.setAttribute('aria-pressed', String(x)); });
        z.innerHTML = ''; z.className = ''; z.removeAttribute('style');
        if (reiter === 'messen') { messBlatt(d, z); werte(); } else suchBlatt(d, z);
    }

    // ---------- Spitzen im Bild ----------
    const plaene = () => { const l = [H.dok().querySelector('#circuit-content .hp-plan')], f = P.flaeche(); if (f) l.push(f.querySelector('.hp-plan')); return l.filter(Boolean); };
    function zeichnen() {
        plaene().forEach(g => {
            const alt = g.querySelector(':scope > .hm-spitzen'); if (alt) alt.remove();
            if (!an || reiter !== 'messen') return;
            const d = g.ownerDocument, k = s(d, 'g', { class: 'hm-spitzen hp-hilfe', 'pointer-events': 'none' }, g);
            spitzen.forEach((p, i) => {
                if (modus === 'ampere') { s(d, 'ellipse', { cx: p.x, cy: p.y, rx: 13, ry: 8, fill: 'none', stroke: FARBE[0], 'stroke-width': 4 }, k); return; }
                const dx = [16, -16, 24][i];
                s(d, 'line', { x1: p.x, y1: p.y, x2: p.x + dx, y2: p.y - 30, stroke: FARBE[i], 'stroke-width': 4, 'stroke-linecap': 'round' }, k);
                s(d, 'circle', { cx: p.x, cy: p.y, r: 4, fill: FARBE[i], stroke: '#fff', 'stroke-width': 1.2 }, k);
                if (modus === 'feld') { const t = s(d, 'text', { x: p.x + dx, y: p.y - 34, 'font-size': 12, 'font-weight': 'bold', 'text-anchor': 'middle', fill: FARBE[i], 'font-family': 'Segoe UI,sans-serif' }, k); t.textContent = i + 1; }
            });
        });
        binden();
    }
    // Klicks auf Klemmen, Leitungen und Schienen gehören beim Messen dem Messgerät
    function binden() {
        plaene().forEach(g => {
            const svg = g.ownerSVGElement; if (!svg || svg._hmGebunden) return; svg._hmGebunden = true;
            ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(t => svg.addEventListener(t, klick, true));
        });
    }
    function klick(e) {
        if (!an || reiter !== 'messen' || e.button) return;
        const z = e.target.closest && e.target.closest('[data-hp-klemme],[data-hp-draht],[data-hp-schiene]'), g = z && z.closest('.hp-plan'); if (!g) return;
        e.stopPropagation(); e.stopImmediatePropagation(); if (e.type === 'mousedown') e.preventDefault(); if (e.type !== 'click') return;
        const n = H.netz(), q = UI.zuSvg(g, e.clientX, e.clientY); if (!n || !q) return;
        const kl = z.getAttribute('data-hp-klemme'), dr = z.getAttribute('data-hp-draht'), sch = z.getAttribute('data-hp-schiene'); let p;
        if (dr !== null) {
            // Punkt auf die Leitung setzen
            const l = P.weg(n, n.draehte[+dr]); let best = null;
            for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], x = Math.max(Math.min(a[0], b[0]), Math.min(Math.max(a[0], b[0]), q.x)), y = Math.max(Math.min(a[1], b[1]), Math.min(Math.max(a[1], b[1]), q.y)), w = Math.hypot(x - q.x, y - q.y); if (!best || w < best.w) best = { w, x, y }; }
            p = { key: n.draehte[+dr].a, draht: +dr, x: best.x, y: best.y };
        } else if (modus === 'ampere') return;
        else if (kl) { const k = P.klemme(n, kl); p = { key: kl, x: k.x, y: k.y }; } else p = { key: sch, x: q.x, y: H.PLAN_Y[sch] };
        if (spitzen.length >= ANZAHL[modus]) spitzen = [];
        spitzen.push(p); zeigen(); zeichnen();
    }

    // ---------- Ein und aus ----------
    function umschalten(wert, wo) {
        const neu = typeof wert === 'boolean' ? wert : !(an && (!wo || wo === ort));
        if (box) { box.remove(); box = null; }
        if (neu) { ort = wo || 'plan'; if (!H.sichtbar()) { if (H.netz()) H.umschalten(true); else return; } }
        an = neu; spitzen = an ? spitzen.filter(p => p.draht === undefined || H.netz().draehte[p.draht]) : [];
        const b = H.dok().getElementById('btn-haupt-messen'); if (b) b.style.backgroundColor = an ? '#c0392b' : '#00838f';
        zeigen(); zeichnen();
        if (an && !uhr) uhr = setInterval(() => { if (!fensterDa()) { zeigen(); return; } if (reiter === 'messen') werte(); }, 200);
        if (!an && uhr) { clearInterval(uhr); uhr = null; }
    }
    const fensterDa = () => box && box.isConnected && box.parentElement === wirt();
    window.hauptMessenUmschalten = () => umschalten(undefined, 'plan');
    window.Hauptmessen = {
        umschalten, zeichnen, wirksam, gefunden, setzen, starten, beenden, verdacht, pruefen, stellen,
        laeuft: () => F.laeuft && !gefunden(),
        messen: (m, ...punkte) => messen(m, punkte),
        anzeige: () => anzeige,
        zustand: () => JSON.parse(JSON.stringify(F)),
        exportieren: () => (Object.keys(F.fehler).length ? JSON.parse(JSON.stringify(F)) : null),
        importieren: o => {
            F = leer(); meldung = ''; gewaehlt = ''; spitzen = [];
            if (o && o.fehler && typeof o.fehler === 'object') {
                Object.keys(o.fehler).forEach(k => { if (/^[\w.-]{1,24}(:(\d|ir))?$/.test(k) && ['offen', 'verschweisst', 'niedrig', 'hoch'].includes(o.fehler[k])) F.fehler[k] = o.fehler[k]; });
                const l = x => (Array.isArray(x) ? x.filter(k => typeof k === 'string') : []);
                Object.assign(F, { laeuft: !!o.laeuft, verdacht: l(o.verdacht), behoben: l(o.behoben).filter(k => F.fehler[k]), fehlversuche: o.fehlversuche | 0 });
            }
            zeigen();
        }
    };
    if (H._suche) { window.Hauptmessen.importieren(H._suche); H.neuZeichnen(); }
})();
