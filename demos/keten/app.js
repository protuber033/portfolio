// SupplyChain Desk. De server bepaalt wie wat ziet; dit bestand tekent
// alleen wat er binnenkomt. Het zwarte kaartje rechtsonder laat bij elke
// vraag zien wat de server zojuist controleerde — dat is het interessante
// deel van deze demo, dus het blijft even staan.
(function () {
  'use strict';
  var app = document.getElementById('app');
  var bewakingVak = document.getElementById('bewaking');
  var ik = null, org = null, lev = null, aantalSig = 0;
  var cache = {};
  var bewakingKlok = null;

  /* ---------- hulpjes ---------- */
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var MAANDEN = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function datum(d) { if (!d) return '—'; var p = String(d).slice(0, 10).split('-'); return Number(p[2]) + ' ' + MAANDEN[Number(p[1]) - 1] + ' ' + p[0]; }
  function tijd(d) { if (!d) return ''; return d.length > 10 ? datum(d) + ', ' + d.slice(11, 16) : datum(d); }
  function vandaag() { return new Date().toISOString().slice(0, 10); }
  function plusDagen(n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); }
  function dagenTot(d) { return d ? Math.round((Date.parse(d) - Date.parse(vandaag())) / 86400000) : null; }
  function relatief(n) {
    if (n == null) return '';
    if (n === 0) return 'vandaag';
    if (n === 1) return 'morgen';
    if (n === -1) return 'gisteren';
    return n > 0 ? 'over ' + n + ' dagen' : n * -1 + ' dagen geleden';
  }
  function groet() { var u = new Date().getHours(); return u < 6 ? 'Goedenacht' : u < 12 ? 'Goedemorgen' : u < 18 ? 'Goedemiddag' : 'Goedenavond'; }
  function letters(n) { return String(n || '?').split(' ').filter(Boolean).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
  function mb(b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB'; }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  var magSchrijven = function () { return ik && ik.rol === 'security'; };

  var KLEUR = { laag: '#13795B', gemiddeld: '#D4A000', hoog: '#E07A10', kritiek: '#B42318' };
  var CATS = ['kritiek', 'hoog', 'gemiddeld', 'laag'];
  var ST = {
    goedgekeurd: 'groen', gecontroleerd: 'blauw', 'in behandeling': 'paars', nieuw: '', afgekeurd: 'rood', verlopen: 'rood', quarantaine: 'oranje', geblokkeerd: 'rood',
    afgerond: 'groen', 'ter controle': 'paars', 'wacht op bewijs': 'oranje', 'in uitvoering': 'blauw', toegewezen: '', afgewezen: 'rood',
    beoordeeld: 'groen', 'beoordeling open': 'paars', 'vragenlijst uitstaand': 'oranje', gearchiveerd: '',
    uitgenodigd: 'oranje', ingediend: 'paars'
  };
  function status(s) { return '<span class="status ' + (ST[s] || '') + '">' + esc(s) + '</span>'; }
  function risico(cat, override) { return '<span class="risico ' + esc(cat) + '">' + esc(cat) + (override ? ' <span class="hand">· handmatig</span>' : '') + '</span>'; }
  function scorebalk(s, cat) { return '<span class="scorebalk"><i><span style="width:' + s + '%;background:' + KLEUR[cat] + '"></span></i><b>' + s + '</b></span>'; }

  var IK = {
    dash: '<path d="M3 3h6v8H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 13h6v4H3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>',
    lev: '<path d="M3 17V7l7-4 7 4v10M7 17v-5h6v5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>',
    doc: '<path d="M11.5 2.5H5.5A1.5 1.5 0 0 0 4 4v12a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 16 16V7l-4.5-4.5Z M11.5 2.5V7H16" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>',
    actie: '<path d="M4 10.5l3.5 3.5L16 5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
    model: '<path d="M4 16V9M10 16V4M16 16v-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none"/>',
    bel: '<path d="M10 17.5a2 2 0 0 0 2-2H8a2 2 0 0 0 2 2ZM15 13.5V9a5 5 0 0 0-10 0v4.5L3.5 15h13L15 13.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>',
    rapport: '<path d="M5 2.5h10v15H5zM8 6.5h4M8 9.5h4M8 12.5h2" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>',
    audit: '<path d="M10 2.5l6 2.5v4.5c0 4-2.7 6.7-6 8-3.3-1.3-6-4-6-8V5l6-2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none"/>',
    vraag: '<path d="M4 3.5h12v10H8l-4 3v-13Z M8 7.5h4M8 10h2.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>',
    sig: '<path d="M10 3l8 14H2L10 3Z M10 8v4M10 14.5v.01" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>',
    zoek: '<circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    menu: '<path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    ok: '<circle cx="10" cy="10" r="8" fill="#E2F4EC"/><path d="M6.5 10.2l2.4 2.4 4.6-4.9" stroke="#13795B" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    nee: '<circle cx="10" cy="10" r="8" fill="#FDECEA"/><path d="M7.2 7.2l5.6 5.6M12.8 7.2l-5.6 5.6" stroke="#B42318" stroke-width="1.8" stroke-linecap="round"/>',
    upload: '<path d="M10 13V4M6.5 7.5L10 4l3.5 3.5M4 13.5v2A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
    download: '<path d="M10 4v9M6.5 9.5L10 13l3.5-3.5M4 13.5v2A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
  };
  function ik_(n) { return '<svg viewBox="0 0 20 20" aria-hidden="true">' + IK[n] + '</svg>'; }
  var MERK = '<span class="merk-teken"><svg viewBox="0 0 20 20" fill="none"><circle cx="4.5" cy="10" r="2.2" fill="#fff"/><circle cx="15.5" cy="5" r="2.2" fill="#fff" opacity=".8"/><circle cx="15.5" cy="15" r="2.2" fill="#fff" opacity=".8"/><path d="M6.5 9l7-3.3M6.5 11l7 3.3" stroke="#fff" stroke-width="1.4"/></svg></span>';

  /* ---------- server ---------- */
  function haal(pad, invoer, stil) {
    var o = invoer ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(invoer) } : {};
    return fetch('/api/keten' + pad, o).then(function (a) {
      return a.json().catch(function () { return {}; }).then(function (j) {
        j.__ok = a.ok && !j.fout;
        j.__status = a.status;
        if (!j.__ok && !j.fout) j.fout = 'Er ging iets mis.';
        if (j.bewaking && !stil) toonBewaking(j.bewaking, j.__ok, a.status);
        return j;
      });
    }).catch(function () { return { __ok: false, fout: 'Geen verbinding met de server.' }; });
  }
  function toonBewaking(tekst, ok, code) {
    bewakingVak.className = 'bewaking' + (ok ? '' : ' nee');
    bewakingVak.innerHTML = '<button type="button" aria-label="Sluiten">&times;</button><b>Server · ' + (ok ? 'toegestaan' : 'geweigerd') + (code && !ok ? ' · ' + code : '') + '</b>' + esc(tekst);
    bewakingVak.hidden = false;
    $('button', bewakingVak).onclick = function () { bewakingVak.hidden = true; };
    clearTimeout(bewakingKlok);
    bewakingKlok = setTimeout(function () { bewakingVak.hidden = true; }, 14000);
  }
  function melding(tekst, soort) {
    var m = document.createElement('div');
    m.className = 'melding ' + (soort || 'ok');
    m.textContent = tekst;
    return m;
  }

  /* ---------- dialoog ---------- */
  function dialoog(titel, lijf, knoppen, bijVersturen) {
    var achter = document.createElement('div');
    achter.className = 'dialoog-achter';
    achter.innerHTML = '<form class="dialoog" role="dialog" aria-modal="true" aria-label="' + esc(titel) + '" novalidate>' +
      '<div class="dialoog-kop"><h2>' + esc(titel) + '</h2><button type="button" data-dicht aria-label="Sluiten">&times;</button></div>' +
      '<div class="dialoog-lijf"><div class="fout-plek"></div>' + lijf + '</div>' +
      '<div class="dialoog-voet"><button type="button" class="knop" data-dicht>Annuleren</button>' + (knoppen || '') + '</div></form>';
    document.body.appendChild(achter);
    var form = $('form', achter);
    var dicht = function () { achter.remove(); document.removeEventListener('keydown', esc_); };
    var esc_ = function (e) { if (e.key === 'Escape') dicht(); };
    document.addEventListener('keydown', esc_);
    achter.addEventListener('click', function (e) { if (e.target === achter || e.target.hasAttribute('data-dicht')) dicht(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var knop = e.submitter || $('button[type=submit]', form);
      var plek = $('.fout-plek', form);
      plek.innerHTML = '';
      if (knop) knop.disabled = true;
      Promise.resolve(bijVersturen(form, knop)).then(function (j) {
        if (knop) knop.disabled = false;
        if (j && j.fout) { plek.appendChild(melding(j.fout, 'fout')); return; }
        if (j !== false) dicht();
      });
    });
    var eerste = $('input:not([type=hidden]), select, textarea', form);
    if (eerste) setTimeout(function () { eerste.focus(); }, 30);
    return form;
  }

  /* ---------- router ---------- */
  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    var pad = h.split('?')[0];
    var q = {};
    (h.split('?')[1] || '').split('&').forEach(function (p) { if (p) { var kv = p.split('='); q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); } });
    var delen = pad.split('/');
    return { naam: delen[0] || '', id: delen[1] || null, q: q };
  }
  function ga(h) { if (location.hash === h) teken(); else location.hash = h; }
  window.addEventListener('hashchange', teken);

  function teken() {
    if (!ik) { tekenInlog(); return; }
    var r = route();
    window.scrollTo(0, 0);
    if (ik.rol === 'leverancier') {
      if (r.naam === 'vragenlijst' && r.id) return levVragenlijst(r.id);
      return levStart();
    }
    var paginas = { '': dashboard, dashboard: dashboard, leveranciers: leveranciers, dossier: dossier, documenten: documenten, acties: acties, signaleringen: signaleringenPagina, model: model, rapportages: rapportages, rapport: rapport, audit: audit };
    (paginas[r.naam] || dashboard)(r);
  }

  /* ---------- inloggen ---------- */
  function tekenInlog(fout) {
    app.className = '';
    app.innerHTML =
      '<div class="inlog"><div class="inlog-zij">' +
        '<a class="merk" href="#/">' + MERK + '<span>SupplyChain Desk<small>Leveranciersrisico\'s onder NIS2</small></span></a>' +
        '<div><h1>Grip op de digitale veiligheid van je leveranciers.</h1>' +
        '<p>Eén dossier per leverancier: risicoclassificatie, vragenlijst, bewijsstukken, verbeteracties en de volgende herbeoordeling. Wat verloopt of ontbreekt, meldt het platform vanzelf.</p>' +
        '<ul class="keten"><li>Inventariseren</li><li>Classificeren</li><li>Beoordelen</li><li>Bewijs verzamelen</li><li>Opvolgen</li><li>Rapporteren</li><li>Herbeoordelen</li></ul></div>' +
        '<p class="inlog-noot">Het platform ondersteunt risicobeheer en compliance. Een score is een hulpmiddel bij een beslissing, geen wettelijke conformiteitsverklaring onder de Cyberbeveiligingswet of NIS2.</p>' +
      '</div>' +
      '<div class="inlog-vak"><div class="inlog-doos">' +
        '<h2>Inloggen</h2><p>Met je zakelijke account.</p>' +
        (fout ? '<div class="melding fout">' + esc(fout) + '</div>' : '') +
        '<form id="inlogform">' +
          '<div class="veld"><label for="email">E-mailadres</label><input id="email" type="email" autocomplete="username" required></div>' +
          '<div class="veld"><label for="ww">Wachtwoord</label><input id="ww" type="password" autocomplete="current-password" required></div>' +
          '<button class="knop knop-vol breed" type="submit" id="inlogknop">Inloggen</button>' +
        '</form>' +
        '<div class="proef"><p>Vier accounts staan klaar. Klik er een om hem in te vullen:</p>' +
          [['Sanne de Wit', 'Security manager · Drinkwaterbedrijf Eemdal', 'sanne@eemdal.voorbeeld.nl', 'klant'],
           ['Joost Kramer', 'Auditor · alleen lezen bij Eemdal', 'joost@eemdal.voorbeeld.nl', 'auditor'],
           ['Leila Amrani', 'Leverancier · NetVast Beheer', 'leila@netvast.voorbeeld.nl', 'leverancier'],
           ['Pieter Hoekstra', 'Security manager · Zorggroep Vechtzicht', 'pieter@vechtzicht.voorbeeld.nl', 'andere klant']]
            .map(function (a) {
              return '<button type="button" class="proefknop" data-e="' + esc(a[2]) + '"><i>' + letters(a[0]) + '</i><span><b>' + esc(a[0]) + '</b><small>' + esc(a[1]) + '</small></span><em>' + esc(a[3]) + '</em></button>';
            }).join('') +
        '</div>' +
      '</div></div></div>';

    $$('.proefknop', app).forEach(function (k) {
      k.addEventListener('click', function () {
        $('#email').value = k.getAttribute('data-e');
        $('#ww').value = 'welkom';
        $('#inlogform').requestSubmit();
      });
    });
    $('#inlogform').addEventListener('submit', function (e) {
      e.preventDefault();
      var knop = $('#inlogknop');
      knop.disabled = true; knop.textContent = 'Even kijken…';
      haal('/inloggen', { email: $('#email').value, wachtwoord: $('#ww').value }).then(function (j) {
        if (!j.__ok) { tekenInlog(j.fout + (j.resterend != null ? ' Nog ' + j.resterend + ' pogingen.' : '')); return; }
        laadIk().then(function () { location.hash = ik.rol === 'leverancier' ? '#/start' : '#/dashboard'; teken(); });
      });
    });
  }
  function laadIk() {
    return haal('/ik', null, true).then(function (j) {
      ik = j.ik || null; org = j.org || null; lev = j.leverancier || null; aantalSig = j.aantalSignaleringen || 0;
    });
  }
  function uitloggen() { haal('/uitloggen', {}, true).then(function () { ik = null; cache = {}; location.hash = ''; tekenInlog(); }); }

  /* ---------- schil ---------- */
  function schil(actief, html) {
    var nav = ik.rol === 'leverancier'
      ? [['start', 'dash', 'Mijn opdrachtgevers']]
      : [['dashboard', 'dash', 'Dashboard'], ['leveranciers', 'lev', 'Leveranciers'], ['acties', 'actie', 'Verbeteracties'], ['documenten', 'doc', 'Documenten'], ['signaleringen', 'sig', 'Signaleringen', aantalSig], ['model', 'model', 'Risicomodel'], ['rapportages', 'rapport', 'Rapportages'], ['audit', 'audit', 'Auditlog']];
    var rolNaam = { security: 'Security manager', auditor: 'Auditor · alleen lezen', leverancier: 'Leverancierscontact' }[ik.rol];
    app.className = '';
    app.innerHTML =
      '<div class="schil" id="schil">' +
        '<aside class="zij"><a class="merk" href="#/">' + MERK + '<span>SupplyChain Desk<small>' + esc(org ? org.naam : lev ? lev.naam : '') + '</small></span></a>' +
          '<nav class="nav" aria-label="Hoofdmenu">' + nav.map(function (n) {
            return '<a href="#/' + n[0] + '"' + (n[0] === actief ? ' class="aan" aria-current="page"' : '') + '>' + ik_(n[1]) + esc(n[2]) + (n[3] ? '<span class="tel">' + n[3] + '</span>' : '') + '</a>';
          }).join('') + '</nav>' +
          '<div class="zij-voet">Ingelogd als ' + esc(ik.naam) + '<br><a href="#" data-doe="uitloggen" style="color:#9FB2D2">Uitloggen</a></div>' +
        '</aside>' +
        '<div class="hoofd">' +
          '<header class="top">' +
            '<button class="menu-knop" type="button" data-doe="menu" aria-label="Menu">' + ik_('menu') + '</button>' +
            (ik.rol !== 'leverancier' ? '<div class="zoek">' + ik_('zoek') + '<input id="zoekveld" type="search" placeholder="Zoek leverancier, KvK of dossiernummer" autocomplete="off" aria-label="Zoeken"><div class="zoek-uit" id="zoekuit" hidden></div></div>' : '') +
            '<div class="top-rechts">' +
              (org ? '<span class="org">Organisatie: <b>' + esc(org.naam) + '</b></span>' : '<span class="org">Leverancier: <b>' + esc(lev ? lev.naam : '') + '</b></span>') +
              (ik.rol !== 'leverancier' ? '<button class="bel" type="button" data-doe="bel" aria-label="Meldingen">' + ik_('bel') + (aantalSig ? '<b>' + aantalSig + '</b>' : '') + '</button>' : '') +
              '<span class="profiel"><i>' + letters(ik.naam) + '</i><span>' + esc(ik.naam) + '<small>' + esc(rolNaam) + '</small></span></span>' +
            '</div>' +
          '</header>' +
          '<div id="beluit" class="bel-uit" hidden></div>' +
          '<main class="inhoud" id="inhoud">' + html + '</main>' +
        '</div>' +
      '</div>';
    koppelZoek();
    return $('#inhoud');
  }

  function koppelZoek() {
    var veld = $('#zoekveld'), uit = $('#zoekuit');
    if (!veld) return;
    veld.addEventListener('input', function () {
      var t = veld.value.trim().toLowerCase();
      if (t.length < 2) { uit.hidden = true; return; }
      laadLeveranciers().then(function (rijen) {
        var hits = rijen.filter(function (r) { return (r.naam + ' ' + r.kvk + ' ' + r.id + ' ' + r.dienst).toLowerCase().indexOf(t) > -1; }).slice(0, 8);
        uit.innerHTML = hits.length ? hits.map(function (r) {
          return '<a href="#/dossier/' + esc(r.id) + '"><span><b>' + esc(r.naam) + '</b> <span class="zacht klein">' + esc(r.id) + '</span></span>' + risico(r.cat) + '</a>';
        }).join('') : '<div class="leeg">Niets gevonden binnen ' + esc(org.naam) + '.</div>';
        uit.hidden = false;
      });
    });
    veld.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { var a = $('a', uit); if (a) { location.hash = a.getAttribute('href'); uit.hidden = true; } }
      if (e.key === 'Escape') uit.hidden = true;
    });
    veld.addEventListener('blur', function () { setTimeout(function () { uit.hidden = true; }, 180); });
  }
  function laadLeveranciers(vers) {
    if (cache.lev && !vers) return Promise.resolve(cache.lev);
    return haal('/leveranciers', null, true).then(function (j) { cache.lev = j.rijen || []; cache.soorten = j.soorten || []; return cache.lev; });
  }
  function ververs() { cache = {}; return haal('/ik', null, true).then(function (j) { aantalSig = j.aantalSignaleringen || 0; }); }

  // klikken door de hele app heen
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-doe]');
    if (!el) return;
    var doe = el.getAttribute('data-doe');
    if (doe === 'uitloggen') { e.preventDefault(); uitloggen(); }
    if (doe === 'menu') { $('#schil').classList.toggle('menu-open'); }
    if (doe === 'bel') {
      var uit = $('#beluit');
      if (!uit.hidden) { uit.hidden = true; return; }
      haal('/signaleringen', null, true).then(function (j) {
        uit.innerHTML = '<h4>Signaleringen (' + j.signaleringen.length + ')</h4><ul class="lijst">' + j.signaleringen.slice(0, 10).map(sigRegel).join('') + '</ul>' +
          '<div style="padding:10px 14px"><a href="#/signaleringen" class="klein">Alle signaleringen bekijken</a></div>';
        uit.hidden = false;
      });
    }
  });
  document.addEventListener('click', function (e) {
    var uit = $('#beluit');
    if (uit && !uit.hidden && !e.target.closest('#beluit, [data-doe=bel]')) uit.hidden = true;
  });

  function sigRegel(s) {
    return '<li><a href="#/dossier/' + esc(s.dossierId) + '"><span class="stip ' + s.ernst + '"></span><span class="groei">' + esc(s.tekst) + '<small>' + esc(s.soort) + ' · ' + esc(s.dossierId) + '</small></span></a></li>';
  }

  /* ======================= klantportaal ======================= */

  function dashboard() {
    var inh = schil('dashboard', '<div class="laden">Dashboard laden…</div>');
    haal('/dashboard').then(function (j) {
      if (!j.__ok) { inh.innerHTML = '<div class="melding fout">' + esc(j.fout) + '</div>'; return; }
      aantalSig = j.aantalSignaleringen;
      var k = j.kpi, v = j.verdeling, tot = k.totaal || 1;
      var kpi = function (href, label, waarde, sub, kleur) { return '<a class="kpi ' + (kleur || '') + '" href="' + href + '"><span>' + label + '</span><b>' + waarde + '</b><small>' + sub + '</small></a>'; };
      inh.innerHTML =
        '<div class="kopregel"><div><h1>' + groet() + ', ' + esc(ik.naam.split(' ')[0]) + '</h1><p>Zo staat de leveranciersketen van ' + esc(j.org.naam) + ' er vandaag voor.</p></div>' +
          '<div class="knoppen">' + (magSchrijven() ? '<button class="knop knop-vol" type="button" id="nieuwLev">+ Leverancier toevoegen</button>' : '<span class="status">Alleen-lezen</span>') + '</div></div>' +
        '<div class="kpis">' +
          kpi('#/leveranciers', 'Leveranciers', k.totaal, k.beoordeeldPct + '% beoordeeld in de laatste 12 maanden') +
          kpi('#/leveranciers?cat=kritiek', 'Kritieke leveranciers', k.kritiek, 'Halfjaarlijkse herbeoordeling', 'rood') +
          kpi('#/leveranciers?cat=hoog', 'Hoog risico', k.hoog, 'Jaarlijkse herbeoordeling', 'oranje') +
          kpi('#/leveranciers?fase=open', 'Open beoordelingen', k.openBeoordelingen, 'Vragenlijst uitstaand of te beoordelen') +
          kpi('#/documenten?status=verlopen', 'Verlopen documenten', k.verlopen, 'Certificaten en rapporten', k.verlopen ? 'rood' : '') +
          kpi('#/signaleringen?soort=Bewijs ontbreekt', 'Ontbrekend bewijs', k.ontbrekend, 'Vereist bij hoog en kritiek', k.ontbrekend ? 'oranje' : '') +
          kpi('#/acties', 'Open verbeteracties', k.openActies, 'Bij leveranciers uitgezet') +
          kpi('#/leveranciers?filter=herbeoordeling', 'Herbeoordelingen', k.herbeoordelingen, 'Binnen 30 dagen of te laat', k.herbeoordelingen ? 'oranje' : '') +
        '</div>' +
        '<div class="raster-2">' +
          '<section class="kaart"><div class="kaart-kop"><h2>Leveranciers met het hoogste risico</h2><a href="#/leveranciers">Alle leveranciers</a></div>' +
            '<ul class="lijst">' + j.top.map(function (r) {
              return '<li><a href="#/dossier/' + esc(r.id) + '"><span class="groei"><b>' + esc(r.naam) + '</b><small>' + esc(r.dienst) + '</small></span>' + risico(r.cat, r.override) + scorebalk(r.score, r.cat) + '</a></li>';
            }).join('') + '</ul></section>' +
          '<section class="kaart"><div class="kaart-kop"><h2>Risicoverdeling</h2><a href="#/model">Model</a></div><div class="kaart-lijf">' +
            '<div class="verdeling">' + CATS.slice().reverse().map(function (c) { return v[c] ? '<a href="#/leveranciers?cat=' + c + '" title="' + c + ': ' + v[c] + '" style="width:' + (v[c] / tot * 100) + '%;background:' + KLEUR[c] + '"></a>' : ''; }).join('') + '</div>' +
            '<div class="legenda">' + CATS.map(function (c) { return '<a href="#/leveranciers?cat=' + c + '"><i style="background:' + KLEUR[c] + '"></i><span style="text-transform:capitalize">' + c + '</span><b>' + v[c] + '</b></a>'; }).join('') + '</div>' +
          '</div></section>' +
        '</div>' +
        '<div class="raster-2">' +
          '<section class="kaart"><div class="kaart-kop"><h2>Signaleringen</h2><a href="#/signaleringen">Alle ' + j.aantalSignaleringen + '</a></div>' +
            '<ul class="lijst">' + (j.signaleringen.length ? j.signaleringen.map(sigRegel).join('') : '<li class="leeg">Niets dat aandacht vraagt.</li>') + '</ul></section>' +
          '<section class="kaart"><div class="kaart-kop"><h2>Eerstvolgende deadlines</h2><a href="#/acties">Verbeteracties</a></div>' +
            '<ul class="lijst">' + j.deadlines.map(function (a) {
              return '<li><a href="#/dossier/' + esc(a.dossierId) + '?tab=acties"><span class="stip ' + (a.dagen < 0 ? 'rood' : a.dagen <= 14 ? 'oranje' : 'grijs') + '"></span><span class="groei">' + esc(a.omschrijving) + '<small>' + esc(a.naam) + ' · ' + esc(a.id) + '</small></span><span class="klein ' + (a.dagen < 0 ? '' : 'zacht') + '" style="' + (a.dagen < 0 ? 'color:var(--rood);font-weight:600' : '') + '">' + relatief(a.dagen) + '</span></a></li>';
            }).join('') + '</ul></section>' +
        '</div>' +
        '<div class="raster-2">' +
          '<section class="kaart"><div class="kaart-kop"><h2>Recente activiteit</h2><a href="#/audit">Auditlog</a></div>' +
            '<ul class="lijst">' + j.activiteit.map(function (a) {
              return '<li><' + (a.dossierId ? 'a href="#/dossier/' + esc(a.dossierId) + '"' : 'div class="regel"') + '><span class="groei">' + esc(a.wat) + '<small>' + esc(a.wie) + ' · ' + tijd(a.op) + '</small></span></' + (a.dossierId ? 'a' : 'div') + '></li>';
            }).join('') + '</ul></section>' +
          probeerKlant() +
        '</div>';
      var n = $('#nieuwLev'); if (n) n.onclick = nieuwLeverancier;
      koppelProbeer();
    });
  }

  function probeerKlant() {
    var ander = org.id === 'o1' ? 'LEV-0101' : 'LEV-0001';
    var anderNaam = org.id === 'o1' ? 'Zorggroep Vechtzicht' : 'Drinkwaterbedrijf Eemdal';
    return '<section class="probeer"><h3>Probeer het zelf: kun je bij een andere klant?</h3>' +
      '<p>Dossier ' + ander + ' bestaat echt, maar hoort bij ' + anderNaam + '. Vraag het op en vergelijk het antwoord met een nummer dat nergens bestaat. De server geeft beide keren hetzelfde antwoord, zodat je ook niet kunt raden welke nummers bij anderen in gebruik zijn.</p>' +
      '<div class="knoppen"><button class="knop knop-klein" type="button" data-probeer="/dossier?id=' + ander + '">Open ' + ander + ' (andere klant)</button>' +
      '<button class="knop knop-klein" type="button" data-probeer="/dossier?id=LEV-9999">Open LEV-9999 (bestaat niet)</button>' +
      (ik.rol === 'auditor' ? '<button class="knop knop-klein" type="button" data-probeer-post="/dossier/archiveren" data-id="LEV-0009">Archiveer LEV-0009</button>' : '') +
      '</div><div class="probeer-uit"></div></section>';
  }
  function koppelProbeer() {
    $$('[data-probeer], [data-probeer-post]').forEach(function (k) {
      k.onclick = function () {
        var post = k.getAttribute('data-probeer-post');
        var p = post ? haal(post, { id: k.getAttribute('data-id'), docId: k.getAttribute('data-doc'), orgId: k.getAttribute('data-org'), aan: true }) : haal(k.getAttribute('data-probeer'));
        p.then(function (j) {
          var uit = $('.probeer-uit', k.closest('.probeer'));
          uit.innerHTML = '<div class="melding ' + (j.__ok ? 'ok' : 'fout') + '" style="margin:0">HTTP ' + j.__status + ' — ' + esc(j.fout || 'toegestaan') + '</div>';
        });
      };
    });
  }

  /* ---------- leverancier toevoegen (intake) ---------- */
  function nieuwLeverancier() {
    var schaal = function (naam, labels) {
      return '<div class="keuzes">' + labels.map(function (l, i) { return '<label><input type="radio" name="' + naam + '" value="' + i + '"' + (i === 2 ? ' checked' : '') + '><span>' + esc(l) + '</span></label>'; }).join('') + '</div>';
    };
    var form = dialoog('Leverancier toevoegen',
      '<p class="zacht klein" style="margin:0 0 14px">Vijf intakevragen bepalen de eerste risicoclassificatie en welke vragenlijst de leverancier krijgt. Een kantoorartikelenleverancier krijgt zo niet dezelfde lijst als een IT-beheerder.</p>' +
      '<div class="twee"><div class="veld"><label for="n-naam">Bedrijfsnaam</label><input id="n-naam" name="naam" required></div>' +
      '<div class="veld"><label for="n-kvk">KvK-nummer</label><input id="n-kvk" name="kvk" inputmode="numeric" maxlength="8" placeholder="8 cijfers"><span class="veld-hulp">Tip: 71234560 is NetVast, die al bij een andere klant werkt.</span></div></div>' +
      '<div class="veld"><label for="n-dienst">Geleverde dienst</label><input id="n-dienst" name="dienst" placeholder="Bijv. beheer van het klantportaal"></div>' +
      '<div class="twee"><div class="veld"><label for="n-soort">Soort dienstverlening</label><select id="n-soort" name="soort">' + ['IT-beheer', 'Cloud en SaaS', 'OT en procesautomatisering', 'Softwareontwikkeling', 'Telecom', 'Technisch onderhoud', 'Zakelijke dienst', 'Facilitair'].map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></div>' +
      '<div class="veld"><label for="n-einde">Einde contract</label><input id="n-einde" name="einde" type="date"></div></div>' +
      '<div class="veld"><span class="label">Toegang tot onze systemen</span><div class="keuzes">' + ['Geen toegang', 'Beperkte toegang', 'Beheerdersrechten'].map(function (l, i) { return '<label><input type="radio" name="toegang" value="' + l + '"' + (i === 1 ? ' checked' : '') + '><span>' + l + '</span></label>'; }).join('') + '</div></div>' +
      '<div class="veld"><span class="label">Verwerkt persoonsgegevens</span><div class="keuzes">' + ['Geen', 'Persoonsgegevens', 'Bijzondere persoonsgegevens'].map(function (l, i) { return '<label><input type="radio" name="gegevens" value="' + l + '"' + (i === 1 ? ' checked' : '') + '><span>' + l + '</span></label>'; }).join('') + '</div></div>' +
      '<div class="veld"><span class="label">Impact als de dienst uitvalt</span>' + schaal('kritikaliteit', ['Geen', 'Klein', 'Merkbaar', 'Groot', 'Bedrijfskritisch']) + '</div>' +
      '<div class="veld"><span class="label">Hoe makkelijk is de leverancier te vervangen?</span>' + schaal('afhankelijkheid', ['Direct', 'Binnen een week', 'Binnen een maand', 'Maanden', 'Nauwelijks']) + '</div>' +
      '<div class="twee"><div class="veld"><label for="n-cn">Contactpersoon</label><input id="n-cn" name="contactNaam"></div><div class="veld"><label for="n-ce">E-mail contactpersoon</label><input id="n-ce" name="contactEmail" type="email"></div></div>' +
      '<label class="klein" style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" name="onderaannemers"> De leverancier werkt met onderaannemers</label>' +
      '<label class="klein" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="uitnodigen" checked> Meteen de passende vragenlijst versturen</label>' +
      '<div id="n-voorspel" class="uitleg" style="margin-top:14px"></div>',
      '<button class="knop knop-vol" type="submit">Toevoegen</button>',
      function (f) {
        var d = Object.fromEntries(new FormData(f));
        d.onderaannemers = !!f.onderaannemers.checked; d.uitnodigen = !!f.uitnodigen.checked;
        return haal('/dossier/nieuw', d).then(function (j) {
          if (!j.__ok) return j;
          cache = {};
          ga('#/dossier/' + j.id);
        });
      });
    // de eerste score alvast laten zien, met hetzelfde model als de server
    var voorspel = function () {
      var d = Object.fromEntries(new FormData(form));
      haal('/model', null, true).then(function (m) {
        var f = [{ 'Geen toegang': 0, 'Beperkte toegang': 2, 'Beheerdersrechten': 4 }[d.toegang], { Geen: 0, Persoonsgegevens: 2, 'Bijzondere persoonsgegevens': 4 }[d.gegevens], Number(d.kritikaliteit), Number(d.afhankelijkheid), 2, form.onderaannemers.checked ? 2 : 0];
        var s = scoreVan(f, m.model, m.factoren);
        $('#n-voorspel', form).innerHTML = 'Eerste classificatie: ' + risico(catVan(s)) + ' <b>' + s + '</b>/100 · vragenlijst: <b>' + (s >= 30 ? 'volledig (16 vragen)' : 'basis (6 vragen)') + '</b>. Ontbrekende maatregelen staat op "onbekend" tot de antwoorden binnen zijn.';
      });
    };
    form.addEventListener('change', voorspel);
    voorspel();
  }
  function scoreVan(f, model, factoren) {
    var tot = 0, som = 0;
    factoren.forEach(function (x, i) { tot += model[x.k] * f[i] / 4; som += model[x.k]; });
    return som ? Math.round(tot / som * 100) : 0;
  }
  function catVan(s) { return s >= 70 ? 'kritiek' : s >= 50 ? 'hoog' : s >= 30 ? 'gemiddeld' : 'laag'; }

  /* ---------- leverancierslijst ---------- */
  var KOLOMMEN = [
    ['naam', 'Leverancier', true], ['soort', 'Soort', true], ['cat', 'Risico', true], ['score', 'Score', true], ['fase', 'Status', true],
    ['laatste', 'Laatste beoordeling', true], ['volgende', 'Volgende beoordeling', true], ['openActies', 'Open acties', true],
    ['toegang', 'Systeemtoegang', false], ['gegevens', 'Gegevens', false], ['contractEinde', 'Einde contract', false], ['kvk', 'KvK', false]
  ];
  var lijstStaat = { zoek: '', cat: '', soort: '', fase: '', sorteer: 'score', af: true, kolommen: null };
  function bewaardeKolommen() {
    try { var k = JSON.parse(localStorage.getItem('keten-kolommen')); if (Array.isArray(k)) return k; } catch (e) { /* geen opslag */ }
    return KOLOMMEN.filter(function (k) { return k[2]; }).map(function (k) { return k[0]; });
  }

  function leveranciers(r) {
    if (!lijstStaat.kolommen) lijstStaat.kolommen = bewaardeKolommen();
    if (r.q.cat != null) lijstStaat.cat = r.q.cat;
    lijstStaat.fase = r.q.fase || (r.q.cat != null ? '' : lijstStaat.fase);
    lijstStaat.filter = r.q.filter || '';
    var inh = schil('leveranciers', '<div class="laden">Leveranciers laden…</div>');
    haal('/leveranciers').then(function (j) {
      cache.lev = j.rijen; cache.soorten = j.soorten;
      inh.innerHTML =
        '<div class="kopregel"><div><h1>Leveranciers</h1><p>Elke leverancier een eigen dossier, met een uniek dossiernummer.</p></div><div class="knoppen">' +
          '<a class="knop" href="/api/keten/export?soort=leveranciers">' + ik_('download') + 'Excel (CSV)</a>' +
          (magSchrijven() ? '<button class="knop knop-vol" type="button" id="nieuwLev">+ Leverancier toevoegen</button>' : '') + '</div></div>' +
        '<section class="kaart">' +
          '<div class="filters">' +
            '<input class="invoer" type="search" id="f-zoek" placeholder="Zoek op naam, dienst of nummer" value="' + esc(lijstStaat.zoek) + '" aria-label="Zoeken">' +
            '<select class="invoer" id="f-cat" aria-label="Risico"><option value="">Alle risico\'s</option>' + CATS.map(function (c) { return '<option value="' + c + '"' + (lijstStaat.cat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>' +
            '<select class="invoer" id="f-soort" aria-label="Soort"><option value="">Alle soorten</option>' + j.soorten.map(function (s) { return '<option' + (lijstStaat.soort === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
            '<select class="invoer" id="f-fase" aria-label="Status"><option value="">Alle statussen</option>' + [['open', 'Nog niet beoordeeld'], ['beoordeeld', 'Beoordeeld'], ['vragenlijst uitstaand', 'Vragenlijst uitstaand'], ['beoordeling open', 'Te beoordelen'], ['nieuw', 'Nieuw']].map(function (s) { return '<option value="' + s[0] + '"' + (lijstStaat.fase === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select>' +
            (lijstStaat.filter === 'herbeoordeling' ? '<span class="status oranje">Herbeoordeling binnen 30 dagen <a href="#/leveranciers" style="margin-left:4px">&times;</a></span>' : '') +
            '<div class="kolommen"><button class="knop knop-klein" type="button" id="k-knop">Kolommen</button><div class="kolommen-uit" id="k-uit" hidden>' +
              KOLOMMEN.map(function (k) { return '<label><input type="checkbox" value="' + k[0] + '"' + (lijstStaat.kolommen.indexOf(k[0]) > -1 ? ' checked' : '') + (k[0] === 'naam' ? ' disabled' : '') + '> ' + esc(k[1]) + '</label>'; }).join('') +
            '</div></div>' +
            '<span class="tel" id="f-tel"></span>' +
          '</div>' +
          '<div class="tabelvak"><table id="tabel"></table></div>' +
        '</section>';
      var n = $('#nieuwLev'); if (n) n.onclick = nieuwLeverancier;
      ['f-zoek', 'f-cat', 'f-soort', 'f-fase'].forEach(function (id) {
        $('#' + id).addEventListener('input', function () {
          lijstStaat.zoek = $('#f-zoek').value; lijstStaat.cat = $('#f-cat').value; lijstStaat.soort = $('#f-soort').value; lijstStaat.fase = $('#f-fase').value;
          tekenTabel();
        });
      });
      $('#k-knop').onclick = function () { $('#k-uit').hidden = !$('#k-uit').hidden; };
      $$('#k-uit input').forEach(function (c) {
        c.onchange = function () {
          lijstStaat.kolommen = $$('#k-uit input:checked').map(function (x) { return x.value; });
          try { localStorage.setItem('keten-kolommen', JSON.stringify(lijstStaat.kolommen)); } catch (e) { /* geen opslag */ }
          tekenTabel();
        };
      });
      tekenTabel();
    });
  }
  function tekenTabel() {
    var s = lijstStaat, t = s.zoek.trim().toLowerCase();
    var rijen = cache.lev.filter(function (r) {
      if (t && (r.naam + ' ' + r.dienst + ' ' + r.id + ' ' + r.kvk).toLowerCase().indexOf(t) < 0) return false;
      if (s.cat && r.cat !== s.cat) return false;
      if (s.soort && r.soort !== s.soort) return false;
      if (s.fase === 'open' && r.fase === 'beoordeeld') return false;
      if (s.fase && s.fase !== 'open' && r.fase !== s.fase) return false;
      if (s.filter === 'herbeoordeling' && !(dagenTot(r.volgende) <= 30)) return false;
      return true;
    });
    var rang = { laag: 0, gemiddeld: 1, hoog: 2, kritiek: 3 };
    rijen.sort(function (a, b) {
      var x = a[s.sorteer], y = b[s.sorteer];
      if (s.sorteer === 'cat') { x = rang[x]; y = rang[y]; }
      if (x == null) x = ''; if (y == null) y = '';
      var c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return s.af ? -c : c;
    });
    var kol = KOLOMMEN.filter(function (k) { return s.kolommen.indexOf(k[0]) > -1 || k[0] === 'naam'; });
    var cel = function (k, r) {
      switch (k) {
        case 'naam': return '<span class="naam">' + esc(r.naam) + '</span><small>' + esc(r.id) + ' · ' + esc(r.dienst) + '</small>';
        case 'cat': return risico(r.cat, r.override);
        case 'score': return scorebalk(r.score, r.cat);
        case 'fase': return status(r.fase);
        case 'laatste': return r.laatste ? datum(r.laatste) : '<span class="zacht">nog nooit</span>';
        case 'volgende': var n = dagenTot(r.volgende); return '<span' + (n < 0 ? ' style="color:var(--rood);font-weight:600"' : n <= 30 ? ' style="color:var(--oranje);font-weight:600"' : '') + '>' + datum(r.volgende) + '</span><small>' + relatief(n) + '</small>';
        case 'openActies': return r.openActies ? '<b>' + r.openActies + '</b>' : '<span class="zacht">0</span>';
        case 'contractEinde': return datum(r.contractEinde);
        default: return esc(r[k]);
      }
    };
    $('#tabel').innerHTML = '<thead><tr>' + kol.map(function (k) { return '<th><button type="button" data-sorteer="' + k[0] + '">' + esc(k[1]) + (s.sorteer === k[0] ? (s.af ? ' ↓' : ' ↑') : '') + '</button></th>'; }).join('') + '</tr></thead>' +
      '<tbody>' + (rijen.length ? rijen.map(function (r) { return '<tr data-id="' + esc(r.id) + '" tabindex="0">' + kol.map(function (k) { return '<td>' + cel(k[0], r) + '</td>'; }).join('') + '</tr>'; }).join('') : '<tr><td colspan="' + kol.length + '"><div class="leeg">Geen leveranciers met deze filters.</div></td></tr>') + '</tbody>';
    $('#f-tel').textContent = rijen.length + ' van ' + cache.lev.length;
    $$('#tabel [data-sorteer]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-sorteer'); if (s.sorteer === k) s.af = !s.af; else { s.sorteer = k; s.af = k === 'score' || k === 'cat' || k === 'openActies'; } tekenTabel(); }; });
    $$('#tabel tbody tr[data-id]').forEach(function (tr) {
      tr.onclick = function () { ga('#/dossier/' + tr.getAttribute('data-id')); };
      tr.onkeydown = function (e) { if (e.key === 'Enter') tr.onclick(); };
    });
  }

  /* ---------- dossier ---------- */
  function dossier(r) {
    var tab = r.q.tab || 'overzicht';
    var inh = schil('leveranciers', '<div class="laden">Dossier laden…</div>');
    haal('/dossier?id=' + encodeURIComponent(r.id)).then(function (j) {
      if (!j.__ok) {
        inh.innerHTML = '<div class="kruimel"><a href="#/leveranciers">Leveranciers</a></div><div class="kaart"><div class="leeg"><b>' + esc(j.fout) + '</b><br>Kijk in het zwarte kaartje rechtsonder wat de server controleerde.</div></div>';
        return;
      }
      tekenDossier(inh, j, tab);
    });
  }
  function tekenDossier(inh, j, tab) {
    var d = j.dossier, l = j.leverancier, vl = j.vragenlijst;
    var schrijf = magSchrijven() && d.fase !== 'gearchiveerd';
    var tabs = [['overzicht', 'Overzicht'], ['vragenlijst', 'Vragenlijst', vl && vl.status === 'ingediend' ? 'te beoordelen' : ''], ['documenten', 'Documenten', j.documenten.length], ['acties', 'Verbeteracties', j.acties.filter(function (a) { return a.status !== 'afgerond'; }).length], ['historie', 'Historie', j.historie.length]];
    inh.innerHTML =
      '<div><div class="kruimel"><a href="#/leveranciers">Leveranciers</a> / ' + esc(d.id) + '</div>' +
      '<div class="dossierkop"><div><h1>' + esc(l.naam) + ' ' + risico(d.cat, d.override) + ' ' + status(d.fase) + '</h1>' +
        '<div class="feiten"><span>Dossier <b>' + esc(d.id) + '</b></span><span>KvK <b>' + esc(l.kvk) + '</b></span><span>' + esc(l.land) + '</span><span>' + esc(d.soort) + '</span><span>Volgende beoordeling <b>' + datum(d.volgende) + '</b> (' + relatief(dagenTot(d.volgende)) + ')</span></div></div>' +
        '<div class="knoppen" style="display:flex;gap:8px;flex-wrap:wrap">' + (schrijf ?
          ((!vl || vl.status === 'beoordeeld') ? '<button class="knop" type="button" data-d="uitnodigen">Vragenlijst versturen</button>' : '') +
          '<button class="knop" type="button" data-d="actie">+ Verbeteractie</button>' +
          '<button class="knop" type="button" data-d="override">Categorie aanpassen</button>' : '') +
          (magSchrijven() ? '<button class="knop knop-klein" type="button" data-d="archief">' + (d.fase === 'gearchiveerd' ? 'Terugzetten' : 'Archiveren') + '</button>' : '') +
        '</div></div></div>' +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) { return '<button type="button" role="tab" data-tab="' + t[0] + '"' + (t[0] === tab ? ' class="aan" aria-selected="true"' : '') + '>' + t[1] + (t[2] ? '<em>' + t[2] + '</em>' : '') + '</button>'; }).join('') + '</div>' +
      '<div id="tabinhoud"></div>';

    var tekenTab = function (t) {
      tab = t;
      $$('.tabs button', inh).forEach(function (b) { var aan = b.getAttribute('data-tab') === t; b.classList.toggle('aan', aan); b.setAttribute('aria-selected', aan); });
      history.replaceState(null, '', '#/dossier/' + d.id + (t === 'overzicht' ? '' : '?tab=' + t));
      var vak = $('#tabinhoud', inh);
      vak.innerHTML = ({ overzicht: tabOverzicht, vragenlijst: tabVragenlijst, documenten: tabDocumenten, acties: tabActies, historie: tabHistorie })[t](j, schrijf);
      koppelDocs(vak, function () { herlaad('documenten'); });
      $$('[data-actie]', vak).forEach(function (k) { k.onclick = function () { actieDetail(j.acties.find(function (a) { return a.id === k.getAttribute('data-actie'); }), d.naam, function () { herlaad('acties'); }); }; });
      $$('[data-bevinding]', vak).forEach(function (k) {
        k.onclick = function () {
          var b = j.bevindingen[Number(k.getAttribute('data-bevinding'))];
          nieuweActie(d, { omschrijving: b.voorstel, prioriteit: b.prioriteit, categorie: b.onderwerp, bron: { vlId: vl.id, vraagId: b.vraagId } }, function () { herlaad('vragenlijst'); });
        };
      });
      var bo = $('#beoordeel', vak); if (bo) bo.onclick = function () { beoordelen(j, function () { herlaad('historie'); }); };
      var fb = $('#factorenBewerk', vak); if (fb) fb.onclick = function () { factorenBewerken(j, function () { herlaad('overzicht'); }); };
    };
    var herlaad = function (t) { ververs().then(function () { haal('/dossier?id=' + d.id, null, true).then(function (n) { j = n; tekenDossier(inh, n, t || tab); }); }); };

    $$('.tabs button', inh).forEach(function (b) { b.onclick = function () { tekenTab(b.getAttribute('data-tab')); }; });
    $$('[data-d]', inh).forEach(function (k) {
      k.onclick = function () {
        var w = k.getAttribute('data-d');
        if (w === 'uitnodigen') { k.disabled = true; haal('/dossier/uitnodigen', { id: d.id }).then(function (n) { if (n.__ok) { j = n; tekenDossier(inh, n, 'vragenlijst'); } else { k.disabled = false; alert(n.fout); } }); }
        if (w === 'actie') nieuweActie(d, {}, function () { herlaad('acties'); });
        if (w === 'override') override(j, function (n) { j = n; tekenDossier(inh, n, 'historie'); });
        if (w === 'archief') haal('/dossier/archiveren', { id: d.id }).then(function (n) { if (n.__ok) { cache = {}; tekenDossier(inh, n, tab); } });
      };
    });
    tekenTab(tab);
  }

  function tabOverzicht(j, schrijf) {
    var d = j.dossier, l = j.leverancier;
    var omtrek = 2 * Math.PI * 62;
    return '<div class="raster-2">' +
      '<section class="kaart"><div class="kaart-kop"><h2>Risicoscore</h2>' + (schrijf ? '<button class="knop knop-klein" type="button" id="factorenBewerk">Factoren aanpassen</button>' : '') + '</div><div class="kaart-lijf" style="display:grid;grid-template-columns:minmax(0,1fr);gap:16px">' +
        '<div class="scoreblok"><div class="meter"><svg viewBox="0 0 150 150"><circle cx="75" cy="75" r="62" fill="none" stroke="#E8ECF3" stroke-width="14"/><circle cx="75" cy="75" r="62" fill="none" stroke="' + KLEUR[d.berekend] + '" stroke-width="14" stroke-linecap="round" stroke-dasharray="' + (omtrek * d.score / 100) + ' ' + omtrek + '"/></svg><div><b>' + d.score + '</b><small>van 100</small></div></div>' +
        '<div class="factoren">' + j.factoren.map(function (f) {
          return '<div class="factor" title="' + esc(f.uitleg) + '"><span>' + esc(f.naam) + '<br><em>' + f.waarde + ' van 4 · weegt ' + f.gewicht + '%</em></span><span class="balk"><span style="width:' + (f.waarde / 4 * 100) + '%"></span></span><span class="rechts">+' + String(f.bijdrage).replace('.', ',') + '</span></div>';
        }).join('') + '</div></div>' +
        '<div class="uitleg">Berekend: ' + risico(d.berekend) + (d.override ? ' · Vastgesteld: ' + risico(d.cat) + '<br><b>Reden van afwijking:</b> ' + esc(d.overrideReden) : '') + '<br>De score is een optelsom van factor × gewicht en dus altijd na te rekenen. Het is een hulpmiddel bij een beslissing, geen conformiteitsverklaring.</div>' +
        (j.voorstelMaatregelen ? '<div class="melding info" style="margin:0">De ingediende vragenlijst wijst op ontbrekende maatregelen <b>' + j.voorstelMaatregelen.naar + '</b> in plaats van <b>' + j.voorstelMaatregelen.van + '</b>. Dat neem je over bij het afronden van de beoordeling.</div>' : '') +
      '</div></section>' +
      '<div style="display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-content:start">' +
        '<section class="kaart"><div class="kaart-kop"><h2>Vereist bewijs voor ' + esc(d.cat) + ' risico</h2></div><div class="kaart-lijf">' +
          (j.vereist.length ? '<ul class="vereist">' + j.vereist.map(function (v) { return '<li>' + ik_(v.ok ? 'ok' : 'nee') + esc(v.naam) + (v.zacht && !v.ok ? ' <span class="zacht klein">(aanbevolen)</span>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="zacht klein" style="margin:0">Bij laag risico vragen we geen certificaten. Niet elke leverancier hoeft alles aan te leveren.</p>') +
        '</div></section>' +
        '<section class="kaart"><div class="kaart-kop"><h2>Profiel en dienstverlening</h2></div><div class="kaart-lijf"><dl class="feitenlijst" style="display:grid;grid-template-columns:minmax(100px,150px) minmax(0,1fr);gap:7px 12px;margin:0;font-size:.88rem;overflow-wrap:anywhere">' +
          [['Dienst', d.dienst], ['Systeemtoegang', d.toegang], ['Persoonsgegevens', d.gegevens], ['Onderaannemers', d.onder.length ? d.onder.join(', ') : 'Geen gemeld'], ['Contract', d.contract.nr + (d.contract.einde ? ' · loopt tot ' + datum(d.contract.einde) : '')], ['Contactpersoon', (d.contact.naam || '—') + (d.contact.email ? ' · ' + d.contact.email : '')], ['Website', l.website], ['Laatste beoordeling', d.laatste ? datum(d.laatste) : 'Nog nooit']]
            .map(function (p) { return '<dt class="zacht">' + esc(p[0]) + '</dt><dd style="margin:0">' + esc(p[1]) + '</dd>'; }).join('') +
        '</dl></div></section>' +
      '</div></div>';
  }

  function antwoordTekst(v, a) {
    if (!a || a.waarde == null || a.waarde === '' || (Array.isArray(a.waarde) && !a.waarde.length)) return '<span class="zacht">Niet beantwoord</span>';
    var w = a.waarde;
    if (v.type === 'janee') w = { ja: 'Ja', nee: 'Nee', gedeeltelijk: 'Gedeeltelijk', nvt: 'Niet van toepassing' }[w];
    if (v.type === 'meer') w = w.join(', ');
    if (v.type === 'datum') w = datum(w);
    if (v.type === 'getal') w = w + ' ' + (v.eenheid || '');
    if (v.type === 'document') w = 'Document ' + w;
    var kl = a.waarde === 'nee' ? 'rood' : a.waarde === 'gedeeltelijk' ? 'oranje' : a.waarde === 'ja' ? 'groen' : '';
    return (kl ? '<span class="status ' + kl + '">' + esc(w) + '</span>' : '<b>' + esc(w) + '</b>') + (a.toelichting ? ' <q>' + esc(a.toelichting) + '</q>' : '');
  }

  function tabVragenlijst(j, schrijf) {
    var vl = j.vragenlijst;
    if (!vl) return '<section class="kaart"><div class="leeg">Er is nog geen vragenlijst verstuurd.' + (schrijf ? '<br><br>Gebruik <b>Vragenlijst versturen</b> bovenaan. Het platform kiest de basis- of volledige lijst op basis van het risicoprofiel.' : '') + '</div></section>';
    var v = vl.voortgang;
    var kop = '<section class="kaart"><div class="kaart-kop"><h2>Vragenlijst ' + esc(vl.id) + ' · ' + esc(vl.niveau) + '</h2>' + status(vl.status) + '</div><div class="kaart-lijf voortgang">' +
      '<div class="voortgang-balk"><span style="width:' + (v.beantwoord / v.totaal * 100) + '%"></span></div>' +
      '<div class="voortgang-cijfers"><span><b>' + v.totaal + '</b> vragen</span><span><b>' + v.beantwoord + '</b> beantwoord</span><span><b>' + v.documenten + '</b> documenten</span><span><b>' + v.open + '</b> open</span><span>Verstuurd ' + datum(vl.verstuurd) + '</span>' + (vl.ingediend ? '<span>Ingediend ' + datum(vl.ingediend) + '</span>' : '') + '</div></div></section>';
    if (vl.status === 'uitgenodigd') return kop + '<section class="kaart"><div class="leeg">De leverancier is bezig. Concepten blijven bij de leverancier tot hij indient — je ziet hier alleen de voortgang.<br><br>Log in als <b>Leila Amrani</b> om de vragenlijst van NetVast zelf in te vullen.</div></section>';
    if (!vl.vragen) return kop + '<section class="kaart"><div class="leeg">Beoordeeld op ' + datum(j.dossier.laatste) + '. De antwoorden van deze ronde staan in het archief en zijn niet in deze demo opgenomen.</div></section>';
    var bev = j.bevindingen;
    return kop +
      (vl.status === 'ingediend' && schrijf ? '<div class="melding info" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:0"><span>Ingediend en klaar voor beoordeling. Zet de bevindingen die je deelt om in acties, en rond daarna af.</span><button class="knop knop-vol knop-klein" type="button" id="beoordeel">Beoordeling afronden</button></div>' : '') +
      '<div class="raster-2">' +
        '<section class="kaart"><div class="kaart-kop"><h2>Antwoorden</h2></div><div class="kaart-lijf" style="padding-top:0">' + vl.vragen.map(function (q, i) {
          return '<div class="vraag"><div class="vraag-kop"><span class="mono">' + String(i + 1).padStart(2, '0') + '</span><div><small>' + esc(q.onderwerp) + '</small>' + esc(q.tekst) + '</div></div><div class="antwoord">' + antwoordTekst(q, q.antwoord) + '</div></div>';
        }).join('') + '</div></section>' +
        '<section class="kaart" style="align-self:start"><div class="kaart-kop"><h2>Bevindingen (' + bev.length + ')</h2><span class="assistent">Assistent · voorstel</span></div><div class="kaart-lijf" style="display:grid;gap:12px">' +
          '<p class="zacht klein" style="margin:0">Elke bevinding wijst naar het antwoord waar ze uit komt. Niets wordt een actie zonder dat iemand het besluit.</p>' +
          (bev.length ? bev.map(function (b, i) {
            return '<div class="bevinding ' + b.prioriteit + '"><h4>' + esc(b.tekst) + '</h4>' +
              '<div class="bron"><b>Bron:</b> vraag ' + esc(b.vraagId.slice(1)) + ' — ' + esc(b.vraag) + '<br><b>Antwoord:</b> ' + esc(Array.isArray(b.antwoord) ? b.antwoord.join(', ') : b.antwoord == null ? 'geen' : b.antwoord) + (b.toelichting ? ' — “' + esc(b.toelichting) + '”' : '') + '</div>' +
              '<div class="bevinding-voet"><span class="klein zacht">Voorstel: ' + esc(b.voorstel) + '</span>' +
              (b.actie ? '<span class="status groen">Actie ' + esc(b.actie) + '</span>' : schrijf ? '<button class="knop knop-klein" type="button" data-bevinding="' + i + '">Maak actie</button>' : '') + '</div></div>';
          }).join('') : '<div class="leeg">Geen bevindingen.</div>') +
        '</div></section>' +
      '</div>';
  }

  function docRegel(x, schrijf, metLev) {
    var n = x.dagen;
    var verval = x.vervalt ? '<span' + (n < 0 ? ' style="color:var(--rood)"' : n <= 90 ? ' style="color:var(--oranje)"' : '') + '>vervalt ' + datum(x.vervalt) + ' (' + relatief(n) + ')</span>' : 'geen vervaldatum';
    var b = x.beoordeling;
    return '<div class="doc"><span class="doc-ikoon">' + ik_('doc') + '</span><div><b>' + esc(x.naam) + '</b><small>' + (metLev ? '<a href="#/dossier/' + esc(x.dossierId) + '?tab=documenten">' + esc(x.leverancier) + '</a> · ' : '') + esc(x.categorie) + ' · ' + mb(x.grootte) + ' · geüpload ' + datum(x.geupload) + ' · ' + verval + '</small>' +
      (b ? '<small>' + esc(b.status) + ' door ' + esc(b.door) + ' op ' + datum(b.op) + (b.notitie ? ' — ' + esc(b.notitie) : '') + '</small>' : '') + '</div>' +
      '<div class="doc-knoppen">' + status(x.status) +
        (schrijf && ['nieuw', 'in behandeling', 'gecontroleerd'].indexOf(x.status) > -1 ? '<button class="knop knop-klein" type="button" data-doc="' + esc(x.id) + '" data-st="goedgekeurd">Goedkeuren</button><button class="knop knop-klein knop-rood" type="button" data-doc="' + esc(x.id) + '" data-st="afgekeurd">Afkeuren</button>' : '') +
        (schrijf && x.status === 'nieuw' ? '<button class="knop knop-klein" type="button" data-doc="' + esc(x.id) + '" data-st="in behandeling">Oppakken</button>' : '') +
      '</div>' +
      (x.uitlezing && !x.uitlezing.bevestigd ? '<div class="uitlezing"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><span class="assistent">Uitgelezen met OCR · voorstel</span><span class="klein zacht">Zekerheid ' + Math.round(x.uitlezing.zekerheid * 100) + '% · nog niet opgeslagen</span></div>' +
        '<dl><dt>Certificaathouder</dt><dd>' + esc(x.uitlezing.houder) + '</dd><dt>Certificaatnummer</dt><dd class="mono">' + esc(x.uitlezing.nummer) + '</dd><dt>Certificerende instelling</dt><dd>' + esc(x.uitlezing.instelling) + '</dd><dt>Afgegeven</dt><dd>' + datum(x.uitlezing.afgifte) + '</dd><dt>Vervaldatum</dt><dd>' + (schrijf ? '<input class="invoer" type="date" value="' + esc(x.uitlezing.vervalt) + '" data-vervalt="' + esc(x.id) + '" style="max-width:180px;padding:5px 8px">' : datum(x.uitlezing.vervalt)) + '</dd><dt>Scope</dt><dd>' + esc(x.uitlezing.scope) + '</dd></dl>' +
        '<p class="klein zacht" style="margin:0">Controleer elk veld tegen het document. De uitlezing zegt niets over echtheid: verifieer het certificaatnummer bij de certificerende instelling.</p>' +
        (schrijf ? '<div><button class="knop knop-vol knop-klein" type="button" data-uitlezing="' + esc(x.id) + '">Gegevens bevestigen</button></div>' : '') + '</div>' : '') +
      (x.uitlezing && x.uitlezing.bevestigd ? '<div class="klein zacht" style="grid-column:1/-1">Uitlezing bevestigd door ' + esc(x.uitlezing.door || '—') + '; vervaldatum wordt bewaakt.</div>' : '') +
      '</div>';
  }
  function koppelDocs(vak, klaar) {
    $$('[data-doc]', vak).forEach(function (k) {
      k.onclick = function () {
        var st = k.getAttribute('data-st'), id = k.getAttribute('data-doc');
        if (st === 'afgekeurd') {
          dialoog('Document afkeuren', '<div class="veld"><label for="af-n">Wat ontbreekt er?</label><textarea id="af-n" name="notitie" placeholder="De leverancier ziet deze toelichting"></textarea></div>', '<button class="knop knop-vol" type="submit">Afkeuren</button>',
            function (f) { return haal('/document/beoordeel', { id: id, status: st, notitie: f.notitie.value }).then(function (j) { if (j.__ok) klaar(); return j; }); });
          return;
        }
        k.disabled = true;
        haal('/document/beoordeel', { id: id, status: st }).then(function (j) { if (j.__ok) klaar(); else k.disabled = false; });
      };
    });
    $$('[data-uitlezing]', vak).forEach(function (k) {
      k.onclick = function () {
        var id = k.getAttribute('data-uitlezing'), v = $('[data-vervalt="' + id + '"]', vak);
        k.disabled = true;
        haal('/document/uitlezing', { id: id, vervalt: v ? v.value : null }).then(function (j) { if (j.__ok) klaar(); else k.disabled = false; });
      };
    });
  }
  function tabDocumenten(j, schrijf) {
    return '<section class="kaart"><div class="kaart-kop"><h2>Gedeelde documenten</h2><span class="klein zacht">Alleen wat ' + esc(j.leverancier.naam) + ' met jullie deelt</span></div>' +
      (j.documenten.length ? j.documenten.map(function (x) { return docRegel(x, schrijf); }).join('') : '<div class="leeg">Deze leverancier heeft nog geen documenten met jullie gedeeld.</div>') + '</section>';
  }

  function actieKaart(a) {
    var n = dagenTot(a.deadline);
    return '<div class="actiekaart"><div class="actiekaart-kop"><h4>' + esc(a.omschrijving) + '</h4><div style="display:flex;gap:6px">' + status(a.status) + '<button class="knop knop-klein" type="button" data-actie="' + esc(a.id) + '">Openen</button></div></div>' +
      '<div class="meta"><span class="mono">' + esc(a.id) + '</span><span>Prioriteit <b>' + esc(a.prioriteit) + '</b></span><span>' + esc(a.verantwoordelijke) + '</span><span' + (n < 0 && a.status !== 'afgerond' ? ' style="color:var(--rood);font-weight:600"' : '') + '>Deadline ' + datum(a.deadline) + (a.status !== 'afgerond' ? ' (' + relatief(n) + ')' : '') + '</span><span>Bewijs: ' + esc(a.bewijs) + '</span></div>' +
      (a.opmerkingen.length ? '<div class="opmerking">' + esc(a.opmerkingen[a.opmerkingen.length - 1].door) + ': ' + esc(a.opmerkingen[a.opmerkingen.length - 1].tekst) + '</div>' : '') + '</div>';
  }
  function tabActies(j) {
    return '<section class="kaart"><div class="kaart-kop"><h2>Verbeteracties</h2></div>' + (j.acties.length ? j.acties.map(actieKaart).join('') : '<div class="leeg">Geen verbeteracties voor deze leverancier.</div>') + '</section>';
  }
  function tabHistorie(j) {
    return '<div class="raster-2"><section class="kaart"><div class="kaart-kop"><h2>Beoordelingshistorie</h2><span class="klein zacht">Niets wordt stil overschreven</span></div><div class="kaart-lijf">' +
      (j.historie.length ? '<ol class="tijdlijn">' + j.historie.map(function (h) {
        return '<li><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>' + h.score + '</b>' + risico(h.cat) + '</div>' + esc(h.reden) + '<small>' + datum(h.op) + ' · ' + esc(h.door) + '</small></li>';
      }).join('') + '</ol>' : '<div class="leeg">Nog geen beoordelingen.</div>') + '</div></section>' +
      '<section class="kaart"><div class="kaart-kop"><h2>Auditregels van dit dossier</h2></div><ul class="lijst">' + (j.audit.length ? j.audit.map(function (a) { return '<li><div class="regel"><span class="groei">' + esc(a.wat) + '<small>' + esc(a.wie) + ' · ' + tijd(a.op) + '</small></span></div></li>'; }).join('') : '<li class="leeg">Nog geen regels.</li>') + '</ul></section></div>';
  }

  function override(j, klaar) {
    var d = j.dossier;
    dialoog('Risicocategorie aanpassen',
      '<div class="uitleg" style="margin-bottom:14px">Het model berekent <b>' + d.score + '</b> → ' + risico(d.berekend) + '. Wijk je af, dan leg je vast waarom: bij een audit moet dat te verdedigen zijn. De vorige beoordeling blijft in de historie staan.</div>' +
      '<div class="veld"><span class="label">Vastgestelde categorie</span><div class="keuzes">' + ['', 'laag', 'gemiddeld', 'hoog', 'kritiek'].map(function (c) { return '<label><input type="radio" name="cat" value="' + c + '"' + ((d.override || '') === c ? ' checked' : '') + '><span>' + (c || 'Volg de berekening') + '</span></label>'; }).join('') + '</div></div>' +
      '<div class="veld"><label for="ov-r">Reden</label><textarea id="ov-r" name="reden" placeholder="Bijv. vitale procesbesturing: uitval raakt de drinkwaterlevering direct."></textarea></div>',
      '<button class="knop knop-vol" type="submit">Vastleggen</button>',
      function (f) { return haal('/dossier/override', { id: d.id, cat: f.querySelector('input[name=cat]:checked').value || null, reden: f.reden.value }).then(function (n) { if (n.__ok) { cache = {}; klaar(n); } return n; }); });
  }

  function factorenBewerken(j, klaar) {
    dialoog('Risicofactoren aanpassen',
      '<p class="zacht klein" style="margin:0 0 12px">0 is geen risico, 4 is het hoogste. De score rekent mee terwijl je kiest.</p>' +
      j.factoren.map(function (f, i) {
        return '<div class="veld"><span class="label">' + esc(f.naam) + ' <span class="zacht">· ' + esc(f.uitleg) + '</span></span><div class="stapjes">' + [0, 1, 2, 3, 4].map(function (w) { return '<input type="radio" id="fx' + i + '-' + w + '" name="f' + i + '" value="' + w + '"' + (w === f.waarde ? ' checked' : '') + '><label for="fx' + i + '-' + w + '">' + w + '</label>'; }).join('') + '</div></div>';
      }).join('') +
      '<div class="uitleg" id="fx-uit"></div>' +
      '<div class="veld" style="margin-top:12px"><label for="fx-r">Reden van de wijziging</label><textarea id="fx-r" name="reden"></textarea></div>',
      '<button class="knop knop-vol" type="submit">Opslaan</button>',
      function (f) { var w = j.factoren.map(function (x, i) { return Number(f.querySelector('input[name=f' + i + ']:checked').value); }); return haal('/dossier/factoren', { id: j.dossier.id, f: w, reden: f.reden.value }).then(function (n) { if (n.__ok) { cache = {}; klaar(); } return n; }); });
    var form = $('.dialoog');
    var reken = function () {
      var w = j.factoren.map(function (x, i) { return Number(form.querySelector('input[name=f' + i + ']:checked').value); });
      var model = {}; j.factoren.forEach(function (x) { model[x.k] = x.gewicht; });
      var s = scoreVan(w, model, j.factoren);
      $('#fx-uit', form).innerHTML = 'Nieuwe score: <b>' + s + '</b> ' + risico(catVan(s)) + ' (nu ' + j.dossier.score + ')';
    };
    form.addEventListener('change', reken); reken();
  }

  function beoordelen(j, klaar) {
    var vm = j.voorstelMaatregelen;
    var open = j.bevindingen.filter(function (b) { return !b.actie; }).length;
    dialoog('Beoordeling afronden',
      (open ? '<div class="melding let">' + open + ' bevindingen zijn nog geen actie. Dat mag — niet elke bevinding hoeft een actie te worden — maar leg dan in de onderbouwing vast waarom.</div>' : '') +
      (vm ? '<label class="uitleg" style="display:flex;gap:10px;align-items:flex-start;margin-bottom:14px"><input type="checkbox" name="voorstel" checked style="margin-top:4px"><span>Factor <b>ontbrekende maatregelen</b> aanpassen van ' + vm.van + ' naar ' + vm.naar + ' op basis van de ingediende antwoorden.</span></label>' : '') +
      '<div class="veld"><label for="bo-n">Onderbouwing</label><textarea id="bo-n" name="notitie" placeholder="Bijv. akkoord onder voorwaarde dat VA-001 voor de deadline is afgerond."></textarea></div>' +
      '<p class="klein zacht" style="margin:0">Na afronden plant het platform de volgende herbeoordeling: elk half jaar bij kritiek, jaarlijks bij hoog en gemiddeld, elke twee jaar bij laag.</p>',
      '<button class="knop knop-vol" type="submit">Afronden</button>',
      function (f) { return haal('/dossier/beoordelen', { id: j.dossier.id, notitie: f.notitie.value, voorstelOvernemen: !!(f.voorstel && f.voorstel.checked) }).then(function (n) { if (n.__ok) { cache = {}; klaar(); } return n; }); });
  }

  function nieuweActie(d, vooraf, klaar) {
    dialoog('Verbeteractie voor ' + (d.naam || d.id),
      '<div class="veld"><label for="va-o">Omschrijving</label><textarea id="va-o" name="omschrijving">' + esc(vooraf.omschrijving || '') + '</textarea></div>' +
      '<div class="twee"><div class="veld"><label for="va-p">Prioriteit</label><select id="va-p" name="prioriteit">' + ['laag', 'gemiddeld', 'hoog', 'kritiek'].map(function (p) { return '<option' + (p === (vooraf.prioriteit || 'gemiddeld') ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select></div>' +
      '<div class="veld"><label for="va-d">Deadline</label><input id="va-d" name="deadline" type="date" value="' + plusDagen(vooraf.prioriteit === 'hoog' ? 30 : 60) + '"></div></div>' +
      '<div class="twee"><div class="veld"><label for="va-c">Categorie</label><input id="va-c" name="categorie" value="' + esc(vooraf.categorie || '') + '"></div>' +
      '<div class="veld"><label for="va-v">Verantwoordelijke</label><input id="va-v" name="verantwoordelijke" value="' + esc(d.contact ? d.contact.naam : '') + '"></div></div>' +
      '<div class="veld"><label for="va-b">Benodigd bewijs</label><input id="va-b" name="bewijs" placeholder="Wat moet de leverancier aanleveren?"></div>',
      '<button class="knop knop-vol" type="submit">Actie aanmaken</button>',
      function (f) {
        var data = Object.fromEntries(new FormData(f)); data.dossierId = d.id; data.bron = vooraf.bron || null;
        return haal('/actie/nieuw', data).then(function (j) { if (j.__ok) { cache = {}; klaar(); } return j; });
      });
  }

  function actieDetail(a, naam, klaar) {
    var schrijf = magSchrijven();
    var terControle = a.status === 'ter controle';
    dialoog(a.id + ' · ' + (a.naam || naam || ''),
      '<p style="margin:0 0 12px;font-weight:600">' + esc(a.omschrijving) + '</p>' +
      '<div style="display:grid;grid-template-columns:minmax(100px,140px) minmax(0,1fr);overflow-wrap:anywhere;gap:6px 12px;font-size:.88rem;margin-bottom:14px">' +
        [['Status', status(a.status)], ['Prioriteit', esc(a.prioriteit)], ['Categorie', esc(a.categorie)], ['Verantwoordelijke', esc(a.verantwoordelijke)], ['Deadline', datum(a.deadline) + ' (' + relatief(dagenTot(a.deadline)) + ')'], ['Benodigd bewijs', esc(a.bewijs)], ['Aangeleverd', a.bewijsDoc ? '<span class="mono">' + esc(a.bewijsDoc) + '</span>' : '<span class="zacht">nog niets</span>'], ['Hercontrole', datum(a.hercontrole)]]
          .map(function (p) { return '<span class="zacht">' + p[0] + '</span><span>' + p[1] + '</span>'; }).join('') + '</div>' +
      (a.opmerkingen.length ? '<div style="display:grid;gap:8px;margin-bottom:14px">' + a.opmerkingen.map(function (o) { return '<div class="opmerking"><b>' + esc(o.door) + '</b> · ' + datum(o.op) + '<br>' + esc(o.tekst) + '</div>'; }).join('') + '</div>' : '') +
      (schrijf && a.status !== 'afgerond' ? (terControle ? '' : '<div class="veld"><label for="ad-s">Status</label><select id="ad-s" name="status">' + ['nieuw', 'toegewezen', 'in uitvoering', 'wacht op bewijs', 'afgerond'].map(function (s) { return '<option' + (s === a.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>') +
        '<div class="veld"><label for="ad-o">Opmerking</label><textarea id="ad-o" name="opmerking" placeholder="' + (terControle ? 'Verplicht bij afwijzen' : 'Optioneel') + '"></textarea></div>' : '') +
      '<p class="klein" style="margin:0"><a href="#/dossier/' + esc(a.dossierId) + '?tab=acties">Naar het dossier</a></p>',
      schrijf && a.status !== 'afgerond' ? (terControle ? '<button class="knop knop-rood" type="submit" value="afgewezen">Bewijs afwijzen</button><button class="knop knop-vol" type="submit" value="afgerond">Akkoord, afronden</button>' : '<button class="knop knop-vol" type="submit">Opslaan</button>') : '',
      function (f, knop) {
        var st = terControle ? knop.value : f.status.value;
        return haal('/actie/status', { id: a.id, status: st, opmerking: f.opmerking.value }).then(function (j) { if (j.__ok) { cache = {}; klaar(); } return j; });
      });
  }

  /* ---------- verbeteracties ---------- */
  function acties() {
    var inh = schil('acties', '<div class="laden">Acties laden…</div>');
    haal('/acties').then(function (j) {
      var kolommen = [['Open', ['nieuw', 'toegewezen']], ['In uitvoering', ['in uitvoering', 'wacht op bewijs']], ['Ter controle', ['ter controle']], ['Afgerond', ['afgerond', 'afgewezen']]];
      inh.innerHTML = '<div class="kopregel"><div><h1>Verbeteracties</h1><p>Wat leveranciers moeten verbeteren, met deadline en het bewijs dat erbij hoort. Een actie sluit pas op bewijs.</p></div><div class="knoppen"><a class="knop" href="/api/keten/export?soort=acties">' + ik_('download') + 'Excel (CSV)</a></div></div>' +
        '<div class="bord">' + kolommen.map(function (k) {
          var hier = j.acties.filter(function (a) { return k[1].indexOf(a.status) > -1; });
          return '<div class="kolom"><h3>' + k[0] + '<span>' + hier.length + '</span></h3>' + hier.map(function (a) {
            var n = a.dagen, laat = n < 0 && a.status !== 'afgerond';
            return '<button type="button" class="kaartje" data-a="' + esc(a.id) + '"><span class="meta"><span class="mono">' + esc(a.id) + '</span>' + status(a.status) + '</span><b>' + esc(a.omschrijving) + '</b><span class="meta"><span>' + esc(a.naam) + '</span><span' + (laat ? ' style="color:var(--rood);font-weight:600"' : '') + '>' + (a.status === 'afgerond' ? datum(a.deadline) : relatief(n)) + '</span></span></button>';
          }).join('') + '</div>';
        }).join('') + '</div>';
      $$('[data-a]', inh).forEach(function (k) { k.onclick = function () { actieDetail(j.acties.find(function (a) { return a.id === k.getAttribute('data-a'); }), null, function () { ververs().then(acties); }); }; });
    });
  }

  /* ---------- documenten ---------- */
  function documenten(r) {
    var inh = schil('documenten', '<div class="laden">Documenten laden…</div>');
    haal('/documenten').then(function (j) {
      var filter = r.q.status || '';
      var teken = function () {
        var docs = j.documenten.filter(function (x) { return !filter || x.status === filter; });
        $('#doclijst').innerHTML = docs.length ? docs.map(function (x) { return docRegel(x, magSchrijven(), true); }).join('') : '<div class="leeg">Geen documenten met deze status.</div>';
        koppelDocs($('#doclijst'), function () { documenten(r); });
      };
      var statussen = ['nieuw', 'in behandeling', 'gecontroleerd', 'goedgekeurd', 'afgekeurd', 'verlopen'];
      inh.innerHTML = '<div class="kopregel"><div><h1>Documenten</h1><p>Certificaten, rapporten en beleid die leveranciers met ' + esc(org.naam) + ' delen. Verlopen data worden bewaakt; uploads zijn eerst op malware gescand.</p></div></div>' +
        '<section class="kaart"><div class="filters"><select class="invoer" id="d-st" aria-label="Status"><option value="">Alle statussen</option>' + statussen.map(function (s) { return '<option' + (s === filter ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select><span class="tel">' + j.documenten.length + ' documenten</span></div><div id="doclijst"></div></section>';
      $('#d-st').onchange = function () { filter = this.value; teken(); };
      teken();
    });
  }

  /* ---------- signaleringen ---------- */
  function signaleringenPagina(r) {
    var inh = schil('signaleringen', '<div class="laden">Laden…</div>');
    haal('/signaleringen').then(function (j) {
      var soort = r.q.soort || '';
      var soorten = []; j.signaleringen.forEach(function (s) { if (soorten.indexOf(s.soort) < 0) soorten.push(s.soort); });
      var lijst = j.signaleringen.filter(function (s) { return !soort || s.soort === soort; });
      inh.innerHTML = '<div class="kopregel"><div><h1>Signaleringen</h1><p>Wat verloopt, ontbreekt of opnieuw moet. Het platform rekent dit elke keer opnieuw uit, je hoeft niets bij te houden.</p></div></div>' +
        '<div class="raster-2"><section class="kaart"><div class="filters"><select class="invoer" id="s-soort" aria-label="Soort"><option value="">Alles (' + j.signaleringen.length + ')</option>' + soorten.map(function (s) { return '<option' + (s === soort ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></div>' +
          '<ul class="lijst">' + (lijst.length ? lijst.map(sigRegel).join('') : '<li class="leeg">Niets.</li>') + '</ul></section>' +
        '<section class="kaart" style="align-self:start"><div class="kaart-kop"><h2>Automatiseringen</h2></div><div class="kaart-lijf"><ul class="vereist">' +
          ['Certificaat of rapport verloopt binnen 90 dagen', 'Document is verlopen', 'Verbeteractie is over de deadline', 'Vragenlijst na 7 dagen niet ingediend', 'Herbeoordeling binnen 30 dagen of te laat', 'Contract loopt binnen 90 dagen af', 'Vereist bewijs ontbreekt bij hoog of kritiek risico'].map(function (t) { return '<li>' + ik_('ok') + esc(t) + '</li>'; }).join('') +
          '</ul><p class="klein zacht" style="margin:14px 0 0">In productie gaan deze ook als e-mail, dagelijkse takenlijst en wekelijkse samenvatting de deur uit. In de demo verstuurt het platform niets.</p></div></section></div>';
      $('#s-soort').onchange = function () { location.hash = '#/signaleringen' + (this.value ? '?soort=' + encodeURIComponent(this.value) : ''); };
    });
  }

  /* ---------- risicomodel ---------- */
  function model() {
    var inh = schil('model', '<div class="laden">Model laden…</div>');
    haal('/model').then(function (j) {
      var m = Object.assign({}, j.model);
      var schrijf = magSchrijven();
      inh.innerHTML = '<div class="kopregel"><div><h1>Risicomodel</h1><p>Hoe zwaar elke factor weegt voor ' + esc(org.naam) + '. Elke klant stelt dit zelf in; de score blijft altijd na te rekenen.</p></div></div>' +
        '<div class="raster-2"><section class="kaart"><div class="kaart-kop"><h2>Gewichten</h2></div><div class="kaart-lijf">' +
          j.factoren.map(function (f) { return '<div class="gewicht"><span>' + esc(f.naam) + '<small>' + esc(f.uitleg) + '</small></span><input type="range" min="0" max="60" step="5" value="' + m[f.k] + '" data-k="' + f.k + '"' + (schrijf ? '' : ' disabled') + ' aria-label="' + esc(f.naam) + '"><output id="o-' + f.k + '">' + m[f.k] + '%</output></div>'; }).join('') +
          '<div class="som" id="som"></div>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' + (schrijf ? '<button class="knop knop-vol" type="button" id="m-opslaan">Opslaan</button><button class="knop" type="button" id="m-terug">Terugzetten</button>' : '<span class="status">Alleen-lezen</span>') + '</div>' +
          '<div id="m-uit" style="margin-top:12px"></div>' +
          '<p class="klein zacht" style="margin:14px 0 0">Categorieën: laag onder 30, gemiddeld vanaf 30, hoog vanaf 50, kritiek vanaf 70. Na opslaan krijgt elk dossier waarvan de score verandert een regel in zijn historie.</p>' +
        '</div></section>' +
        '<section class="kaart" style="align-self:start"><div class="kaart-kop"><h2>Wat verschuift er?</h2><span class="klein zacht" id="m-tel"></span></div><div class="tabelvak"><table class="verschuiving" id="m-tabel"></table></div></section></div>';
      var reken = function () {
        var som = 0; j.factoren.forEach(function (f) { som += m[f.k]; $('#o-' + f.k).textContent = m[f.k] + '%'; });
        $('#som').className = 'som' + (som !== 100 ? ' fout' : '');
        $('#som').innerHTML = '<span>Totaal</span><b>' + som + '%</b>';
        var rijen = j.voorbeelden.map(function (v) {
          var oud = scoreVan(v.f, j.model, j.factoren), nieuw = scoreVan(v.f, m, j.factoren);
          return { id: v.id, naam: v.naam, oud: oud, nieuw: nieuw, oc: v.override || catVan(oud), nc: v.override || catVan(nieuw), over: v.override };
        }).filter(function (r) { return r.oud !== r.nieuw; }).sort(function (a, b) { return (b.oc !== b.nc) - (a.oc !== a.nc) || Math.abs(b.nieuw - b.oud) - Math.abs(a.nieuw - a.oud); });
        var anders = rijen.filter(function (r) { return r.oc !== r.nc; }).length;
        $('#m-tel').textContent = rijen.length + ' scores, ' + anders + ' categorieën';
        $('#m-tabel').innerHTML = rijen.length ? '<tbody>' + rijen.slice(0, 14).map(function (r) { return '<tr><td>' + esc(r.naam) + '</td><td class="rechts">' + r.oud + ' → <b>' + r.nieuw + '</b></td><td>' + (r.oc !== r.nc ? risico(r.oc) + ' → ' + risico(r.nc) : '<span class="zacht klein">' + (r.over ? 'handmatig vastgesteld' : 'zelfde categorie') + '</span>') + '</td></tr>'; }).join('') + '</tbody>' : '<tbody><tr><td><div class="leeg">Verschuif een gewicht om het effect te zien.</div></td></tr></tbody>';
        var o = $('#m-opslaan'); if (o) o.disabled = som !== 100;
      };
      $$('input[type=range]', inh).forEach(function (s) { s.oninput = function () { m[s.getAttribute('data-k')] = Number(s.value); reken(); }; });
      var o = $('#m-opslaan');
      if (o) o.onclick = function () {
        o.disabled = true;
        haal('/model', { gewichten: m }).then(function (n) {
          $('#m-uit').innerHTML = ''; $('#m-uit').appendChild(melding(n.__ok ? 'Opgeslagen. ' + n.gewijzigd + ' dossiers kregen een nieuwe score.' : n.fout, n.__ok ? 'ok' : 'fout'));
          if (n.__ok) { j.model = n.model; cache = {}; ververs(); }
          reken();
        });
      };
      var t = $('#m-terug'); if (t) t.onclick = function () { m = Object.assign({}, j.model); $$('input[type=range]', inh).forEach(function (s) { s.value = m[s.getAttribute('data-k')]; }); reken(); };
      reken();
    });
  }

  /* ---------- rapportages ---------- */
  function rapportages() {
    var inh = schil('rapportages', '');
    var kaart = function (titel, tekst, knop) { return '<section class="kaart"><div class="kaart-lijf" style="display:grid;gap:10px"><h2 style="font-size:1rem">' + titel + '</h2><p class="zacht klein" style="margin:0">' + tekst + '</p><div>' + knop + '</div></div></section>'; };
    inh.innerHTML = '<div class="kopregel"><div><h1>Rapportages</h1><p>Voor management, inkoop en de auditor. Elke export komt in de auditlog.</p></div></div>' +
      '<div class="raster-3">' +
        kaart('Managementrapportage', 'Totaalbeeld op één pagina: risicoverdeling, de zwaarste leveranciers, achterstallige acties en wat er ontbreekt. Af te drukken of op te slaan als pdf.', '<a class="knop knop-vol" href="#/rapport">Rapport openen</a>') +
        kaart('Leveranciersoverzicht', 'Alle dossiers met score, categorie, status en beoordelingsdata. Opent direct in Excel.', '<a class="knop" href="/api/keten/export?soort=leveranciers">' + ik_('download') + 'Download CSV</a>') +
        kaart('Verbeteracties', 'Alle acties met prioriteit, status, deadline en verantwoordelijke.', '<a class="knop" href="/api/keten/export?soort=acties">' + ik_('download') + 'Download CSV</a>') +
      '</div>' +
      '<p class="klein zacht">Exports zijn beperkt tot ' + esc(org.naam) + '. Cellen die met =, +, - of @ beginnen worden onschadelijk gemaakt, zodat een leveranciersnaam geen formule in Excel kan uitvoeren.</p>';
  }

  function rapport() {
    var inh = schil('rapportages', '<div class="laden">Rapport opstellen…</div>');
    haal('/rapport', null, true).then(function (j) {
      var tot = j.rijen.length, v = j.verdeling;
      var laat = j.acties.filter(function (a) { return a.dagen < 0 && a.status !== 'afgerond' && a.status !== 'afgewezen'; });
      var open = j.acties.filter(function (a) { return a.status !== 'afgerond' && a.status !== 'afgewezen'; });
      var ontbreekt = j.signaleringen.filter(function (s) { return s.soort === 'Bewijs ontbreekt'; });
      inh.innerHTML = '<div class="kopregel niet-printen"><div class="kruimel"><a href="#/rapportages">Rapportages</a> / Managementrapportage</div><div class="knoppen"><button class="knop knop-vol" type="button" onclick="window.print()">Afdrukken of opslaan als pdf</button></div></div>' +
        '<article class="rapport">' +
          '<header><div class="zacht klein">' + esc(j.org.naam) + ' · ' + datum(j.gemaakt) + '</div><h1>Leveranciersrisico\'s — managementrapportage</h1></header>' +
          '<div class="kpis"><div class="kpi"><span>Leveranciers</span><b>' + tot + '</b></div><div class="kpi rood"><span>Kritiek</span><b>' + v.kritiek + '</b></div><div class="kpi oranje"><span>Hoog</span><b>' + v.hoog + '</b></div><div class="kpi"><span>Open acties</span><b>' + open.length + '</b><small>' + laat.length + ' over de deadline</small></div></div>' +
          '<section><h2>Belangrijkste aandachtspunten</h2><ul style="margin:0;padding-left:20px;display:grid;gap:6px">' +
            (laat.length ? '<li>' + laat.length + ' verbeteracties zijn over de deadline, waarvan ' + laat.filter(function (a) { return a.prioriteit === 'hoog' || a.prioriteit === 'kritiek'; }).length + ' met hoge prioriteit.</li>' : '') +
            (ontbreekt.length ? '<li>Bij ' + ontbreekt.length + ' leveranciers met hoog of kritiek risico ontbreekt vereist bewijs.</li>' : '') +
            j.signaleringen.filter(function (s) { return s.soort === 'Verlopen'; }).map(function (s) { return '<li>' + esc(s.tekst) + '.</li>'; }).join('') +
            j.signaleringen.filter(function (s) { return s.soort === 'Herbeoordeling' && s.dagen < 0; }).map(function (s) { return '<li>' + esc(s.tekst) + '.</li>'; }).join('') +
          '</ul></section>' +
          '<section><h2>Leveranciers met hoog of kritiek risico</h2><div class="tabelvak"><table><thead><tr><th>Leverancier</th><th>Dienst</th><th>Risico</th><th class="rechts">Score</th><th>Volgende beoordeling</th><th class="rechts">Open acties</th></tr></thead><tbody>' +
            j.rijen.filter(function (r) { return r.cat === 'hoog' || r.cat === 'kritiek'; }).map(function (r) { return '<tr><td><b>' + esc(r.naam) + '</b></td><td>' + esc(r.dienst) + '</td><td>' + risico(r.cat, r.override) + '</td><td class="rechts">' + r.score + '</td><td>' + datum(r.volgende) + '</td><td class="rechts">' + r.openActies + '</td></tr>'; }).join('') +
          '</tbody></table></div></section>' +
          '<section><h2>Openstaande verbeteracties</h2><div class="tabelvak"><table><thead><tr><th>Actie</th><th>Leverancier</th><th>Prioriteit</th><th>Status</th><th>Deadline</th></tr></thead><tbody>' +
            open.map(function (a) { return '<tr><td>' + esc(a.omschrijving) + '</td><td>' + esc(a.naam) + '</td><td>' + esc(a.prioriteit) + '</td><td>' + status(a.status) + '</td><td' + (a.dagen < 0 ? ' style="color:var(--rood);font-weight:600"' : '') + '>' + datum(a.deadline) + '</td></tr>'; }).join('') +
          '</tbody></table></div></section>' +
          '<section><h2>Gebruikt scoringsmodel</h2><p class="klein" style="margin:0">' + j.factoren.map(function (f) { return esc(f.naam) + ' ' + j.model[f.k] + '%'; }).join(' · ') + '</p></section>' +
          '<p class="disclaimer">Dit rapport ondersteunt risicobeheer. Scores zijn een hulpmiddel bij beslissingen en geen wettelijke conformiteitsverklaring onder de Cyberbeveiligingswet of NIS2. Gegenereerd door SupplyChain Desk; de generatie staat in de auditlog.</p>' +
        '</article>';
    });
  }

  /* ---------- auditlog ---------- */
  function audit() {
    var inh = schil('audit', '<div class="laden">Auditlog laden…</div>');
    haal('/audit').then(function (j) {
      inh.innerHTML = '<div class="kopregel"><div><h1>Auditlog</h1><p>Inloggen, beoordelingen, statuswijzigingen, exports en geweigerde pogingen. Alleen-lezen; er bestaat geen route om regels te wijzigen.</p></div></div>' +
        '<section class="kaart"><div class="tabelvak"><table><thead><tr><th>Moment</th><th>Wie</th><th>Wat</th><th>Dossier</th></tr></thead><tbody>' +
        j.audit.map(function (a) { return '<tr' + (a.dossierId ? ' data-id="' + esc(a.dossierId) + '"' : ' style="cursor:default"') + '><td style="white-space:nowrap">' + tijd(a.op) + '</td><td>' + esc(a.wie) + '</td><td' + (/geweigerd/i.test(a.wat) ? ' style="color:var(--rood)"' : '') + '>' + esc(a.wat) + '</td><td class="mono">' + esc(a.dossierId || '') + '</td></tr>'; }).join('') +
        '</tbody></table></div></section>';
      $$('tr[data-id]', inh).forEach(function (tr) { tr.onclick = function () { ga('#/dossier/' + tr.getAttribute('data-id')); }; });
    });
  }

  /* ======================= leveranciersportaal ======================= */

  function levStart() {
    var inh = schil('start', '<div class="laden">Laden…</div>');
    haal('/lev/overzicht').then(function (j) {
      if (!j.__ok) { inh.innerHTML = '<div class="melding fout">' + esc(j.fout) + '</div>'; return; }
      var klantNaam = function (id) { return (j.klanten.find(function (k) { return k.id === id; }) || {}).naam; };
      inh.innerHTML =
        '<div class="kopregel"><div><h1>Welkom, ' + esc(ik.naam.split(' ')[0]) + '</h1><p>' + esc(j.leverancier.naam) + ' werkt voor ' + j.relaties.length + ' opdrachtgevers op dit platform. Je vult informatie één keer in en bepaalt zelf wie wat mag zien.</p></div></div>' +
        '<div class="raster-2">' +
          '<section class="kaart"><div class="kaart-kop"><h2>Vragenlijsten</h2></div><ul class="lijst">' + j.relaties.map(function (r) {
            var vl = r.vragenlijst;
            return '<li><div class="regel" style="flex-wrap:wrap"><span class="groei"><b>' + esc(r.klant) + '</b><small>' + esc(r.dienst) + '</small>' +
              (vl && vl.totaal ? '<span class="voortgang-balk" style="display:block;margin-top:8px;max-width:260px"><span style="width:' + (vl.beantwoord / vl.totaal * 100) + '%"></span></span><small>' + vl.beantwoord + ' van ' + vl.totaal + ' beantwoord</small>' : '') + '</span>' +
              (vl ? status(vl.status) : '<span class="zacht klein">Geen vragenlijst</span>') +
              (vl && vl.status === 'uitgenodigd' ? '<a class="knop knop-vol knop-klein" href="#/vragenlijst/' + esc(vl.id) + '">Verder invullen</a>' : vl && vl.totaal ? '<a class="knop knop-klein" href="#/vragenlijst/' + esc(vl.id) + '">Bekijken</a>' : '') +
              '</div></li>';
          }).join('') + '</ul></section>' +
          '<section class="probeer"><h3>Probeer het zelf: kun je verder kijken dan je eigen dossier?</h3><p>VL-0004 is de vragenlijst van een andere leverancier van Eemdal. En het dashboard van Eemdal is voor Eemdal. Vraag beide op.</p>' +
            '<div class="knoppen"><button class="knop knop-klein" type="button" data-probeer="/lev/vragenlijst?id=VL-0004">Open VL-0004</button><button class="knop knop-klein" type="button" data-probeer="/dashboard">Open het Eemdal-dashboard</button><button class="knop knop-klein" type="button" data-probeer="/dossier?id=LEV-0001">Bekijk mijn risicoscore</button></div><div class="probeer-uit"></div></section>' +
        '</div>' +
        '<section class="kaart"><div class="kaart-kop"><h2>Mijn documenten</h2><label class="knop knop-klein" style="cursor:pointer">' + ik_('upload') + 'Document toevoegen<input type="file" id="upload" hidden accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"></label></div>' +
          '<div class="kaart-lijf" style="padding-bottom:0"><p class="klein zacht" style="margin:0">Vink per opdrachtgever aan wie een document mag inzien. Niets wordt gedeeld zonder jouw vinkje — ook niet als je voor beide werkt. Tip: een bestand met <span class="mono">eicar</span> in de naam laat zien wat de malwarescan doet.</p></div>' +
          '<div id="uploaduit" style="padding:0 18px"></div>' +
          '<div class="tabelvak"><table><thead><tr><th>Document</th><th>Status</th>' + j.klanten.map(function (k) { return '<th>Gedeeld met ' + esc(k.naam) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          j.documenten.map(function (x) {
            return '<tr style="cursor:default"><td><span class="naam">' + esc(x.naam) + '</span><small>' + esc(x.categorie) + ' · ' + mb(x.grootte) + ' · ' + datum(x.geupload) + (x.vervalt ? ' · vervalt ' + datum(x.vervalt) : '') + '</small>' + (x.scan && x.status ? '<small style="color:var(--rood)">' + esc(x.scan) + '</small>' : '') + '</td>' +
              '<td>' + (x.status ? status(x.status) : '<span class="status groen">vrijgegeven</span>') + '</td>' +
              j.klanten.map(function (k) {
                var aan = x.gedeeldMet.indexOf(k.id) > -1;
                return '<td><label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" data-deel="' + esc(x.id) + '" data-org="' + esc(k.id) + '"' + (aan ? ' checked' : '') + (x.status ? ' disabled' : '') + '> <span class="klein">' + (aan ? 'Ja · ' + esc(x.oordeel[k.id] || 'nieuw') : 'Nee') + '</span></label></td>';
              }).join('') + '</tr>';
          }).join('') + '</tbody></table></div></section>' +
        '<section class="kaart"><div class="kaart-kop"><h2>Verbeteracties van je opdrachtgevers</h2></div>' +
          (j.acties.length ? j.acties.map(function (a) {
            var kan = a.status !== 'afgerond' && a.status !== 'afgewezen' && a.status !== 'ter controle';
            return '<div class="actiekaart"><div class="actiekaart-kop"><h4>' + esc(a.omschrijving) + '</h4><div style="display:flex;gap:6px">' + status(a.status) + (kan ? '<button class="knop knop-vol knop-klein" type="button" data-bewijs="' + esc(a.id) + '">Bewijs aanleveren</button>' : '') + '</div></div>' +
              '<div class="meta"><span class="mono">' + esc(a.id) + '</span><span>Voor <b>' + esc(a.klant) + '</b></span><span>Deadline ' + datum(a.deadline) + ' (' + relatief(a.dagen) + ')</span><span>Gevraagd: ' + esc(a.bewijs) + '</span></div></div>';
          }).join('') : '<div class="leeg">Geen openstaande acties.</div>') + '</section>';

      koppelProbeer();
      $$('[data-deel]', inh).forEach(function (c) {
        c.onchange = function () { haal('/lev/delen', { docId: c.getAttribute('data-deel'), orgId: c.getAttribute('data-org'), aan: c.checked }).then(function () { levStart(); }); };
      });
      $('#upload').onchange = function () { uploaden(this.files[0], null, $('#uploaduit'), levStart); };
      $$('[data-bewijs]', inh).forEach(function (k) {
        k.onclick = function () {
          var a = j.acties.find(function (x) { return x.id === k.getAttribute('data-bewijs'); });
          var docs = j.documenten.filter(function (x) { return !x.status; });
          dialoog('Bewijs aanleveren voor ' + a.id,
            '<p style="margin:0 0 12px">' + esc(a.omschrijving) + '</p><div class="uitleg" style="margin-bottom:14px">Gevraagd: <b>' + esc(a.bewijs) + '</b>. Het gekozen document wordt daarmee gedeeld met ' + esc(a.klant) + '.</div>' +
            '<div class="veld"><label for="bw-d">Document</label><select id="bw-d" name="docId">' + docs.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.naam) + '</option>'; }).join('') + '</select><span class="veld-hulp">Staat het er niet bij? Voeg het eerst toe onder Mijn documenten.</span></div>' +
            '<div class="veld"><label for="bw-o">Toelichting</label><textarea id="bw-o" name="opmerking"></textarea></div>',
            '<button class="knop knop-vol" type="submit">Aanleveren</button>',
            function (f) { return haal('/lev/bewijs', { actieId: a.id, docId: f.docId.value, opmerking: f.opmerking.value }).then(function (n) { if (n.__ok) levStart(); return n; }); });
        };
      });
    });
  }

  function uploaden(bestand, vlId, vak, klaar, categorie) {
    if (!bestand) return;
    var kies = function (cat) {
      // alleen naam en grootte gaan naar de server: de demo bewaart geen bestanden
      haal('/lev/upload', { naam: bestand.name, grootte: bestand.size, categorie: cat, vlId: vlId }).then(function (j) {
        vak.innerHTML = '';
        vak.appendChild(melding(j.__ok ? bestand.name + ' staat in quarantaine voor de malwarescan…' : j.fout, j.__ok ? 'info' : 'fout'));
        if (j.__ok) setTimeout(klaar, 4600);
      });
    };
    if (categorie) return kies(categorie);
    dialoog('Wat voor document is ' + bestand.name + '?',
      '<div class="veld"><label for="up-c">Categorie</label><select id="up-c" name="categorie">' + ['ISO-certificaat', 'SOC-rapport', 'Informatiebeveiligingsbeleid', 'Privacydocumentatie', 'Incidentprocedure', 'Back-upbeleid', 'Continuïteitsplan', 'Risicoanalyse', 'Pentest-rapport', 'Verwerkersovereenkomst', 'Overig bewijsstuk'].map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select></div>' +
      '<p class="klein zacht" style="margin:0">Toegestaan: pdf, docx, xlsx, png en jpg tot 25 MB. In deze demo gaan alleen de naam en grootte naar de server; het bestand zelf blijft op je computer.</p>',
      '<button class="knop knop-vol" type="submit">Uploaden</button>',
      function (f) { kies(f.categorie.value); });
  }

  function levVragenlijst(id) {
    var inh = schil('start', '<div class="laden">Vragenlijst laden…</div>');
    haal('/lev/vragenlijst?id=' + encodeURIComponent(id)).then(function (j) {
      if (!j.__ok) { inh.innerHTML = '<div class="kruimel"><a href="#/start">Mijn opdrachtgevers</a></div><div class="kaart"><div class="leeg"><b>' + esc(j.fout) + '</b></div></div>'; return; }
      var vl = j.vragenlijst, open = vl.status === 'uitgenodigd';
      var veld = function (v, i) {
        var a = v.antwoord || {}, w = a.waarde, nm = 'v-' + v.id;
        var invoer = '';
        if (v.type === 'janee') invoer = '<div class="keuzes">' + [['ja', 'Ja'], ['nee', 'Nee'], ['gedeeltelijk', 'Gedeeltelijk'], ['nvt', 'Niet van toepassing']].map(function (o) { return '<label><input type="radio" name="' + nm + '" value="' + o[0] + '"' + (w === o[0] ? ' checked' : '') + (open ? '' : ' disabled') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>';
        if (v.type === 'een') invoer = '<div class="keuzes">' + v.opties.map(function (o) { return '<label><input type="radio" name="' + nm + '" value="' + esc(o) + '"' + (w === o ? ' checked' : '') + (open ? '' : ' disabled') + '><span>' + esc(o) + '</span></label>'; }).join('') + '</div>';
        if (v.type === 'meer') invoer = '<div class="keuzes">' + v.opties.map(function (o) { return '<label><input type="checkbox" name="' + nm + '" value="' + esc(o) + '"' + (Array.isArray(w) && w.indexOf(o) > -1 ? ' checked' : '') + (open ? '' : ' disabled') + '><span>' + esc(o) + '</span></label>'; }).join('') + '</div><span class="veld-hulp">Meerdere keuzes mogelijk.</span>';
        if (v.type === 'getal') invoer = '<div style="display:flex;gap:8px;align-items:center"><input class="invoer" type="number" min="0" name="' + nm + '" value="' + esc(w == null ? '' : w) + '" style="max-width:140px"' + (open ? '' : ' disabled') + '><span class="zacht">' + esc(v.eenheid || '') + '</span></div>';
        if (v.type === 'datum') invoer = '<input class="invoer" type="date" name="' + nm + '" value="' + esc(w || '') + '" style="max-width:200px"' + (open ? '' : ' disabled') + '>';
        if (v.type === 'tekst') invoer = '<textarea class="invoer" name="' + nm + '" rows="3"' + (open ? '' : ' disabled') + '>' + esc(w || '') + '</textarea>';
        if (v.type === 'document') invoer = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><select class="invoer" name="' + nm + '" style="max-width:340px"' + (open ? '' : ' disabled') + '><option value="">Kies een document</option>' + j.documenten.map(function (x) { return '<option value="' + esc(x.id) + '"' + (w === x.id ? ' selected' : '') + '>' + esc(x.naam) + (x.gedeeld ? '' : ' (wordt gedeeld bij kiezen)') + '</option>'; }).join('') + '</select>' + (open ? '<label class="knop knop-klein" style="cursor:pointer">' + ik_('upload') + 'Nieuw uploaden<input type="file" hidden data-upload="' + v.id + '" data-cat="' + esc(v.categorie) + '" accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"></label>' : '') + '</div><div data-uploaduit="' + v.id + '"></div>';
        var toel = v.type === 'janee' || v.type === 'getal' || v.type === 'meer';
        var sug = open && v.suggestie && JSON.stringify(v.suggestie.waarde) !== JSON.stringify(w) ? '<div class="suggestie"><span><span class="assistent">Eerder antwoord</span> <b>' + esc(Array.isArray(v.suggestie.waarde) ? v.suggestie.waarde.join(', ') : v.type === 'document' ? (j.documenten.find(function (x) { return x.id === v.suggestie.waarde; }) || {}).naam : v.type === 'datum' ? datum(v.suggestie.waarde) : v.suggestie.waarde) + '</b>' + (v.suggestie.toelichting ? ' — “' + esc(v.suggestie.toelichting) + '”' : '') + '<small>' + esc(v.suggestie.bron) + '. Controleer of het nog klopt.</small></span><button class="knop knop-klein" type="button" data-neem="' + v.id + '">Overnemen</button></div>' : '';
        var nodig = (w === 'nee' || w === 'gedeeltelijk');
        return '<div class="invul' + (leegA(v, a) ? '' : ' klaar') + '" id="vr-' + v.id + '"><div class="invul-kop"><span class="vraag-nr">' + (i + 1) + '</span><div><small>' + esc(v.onderwerp) + '</small><h3>' + esc(v.tekst) + '</h3></div></div>' +
          '<div class="invul-lijf">' + sug + invoer +
          (toel ? '<div class="veld" style="margin:0"' + (nodig || a.toelichting ? '' : ' data-toel-verborgen') + '><label for="t-' + v.id + '">Toelichting' + (nodig ? ' (verplicht bij ' + esc(w) + ')' : '') + '</label><textarea class="invoer" id="t-' + v.id + '" name="t-' + v.id + '" rows="2"' + (open ? '' : ' disabled') + '>' + esc(a.toelichting || '') + '</textarea></div>' : '') +
          '<span class="bewaard" data-bewaard="' + v.id + '"></span></div></div>';
      };
      var p = j.voortgang;
      inh.innerHTML =
        '<div><div class="kruimel"><a href="#/start">Mijn opdrachtgevers</a> / ' + esc(vl.id) + '</div>' +
        '<div class="kopregel"><div><h1>Beveiligingsvragenlijst voor ' + esc(vl.klant) + '</h1><p>' + esc(vl.dienst) + ' · ' + esc(vl.niveau) + ' · verstuurd ' + datum(vl.verstuurd) + '</p></div>' + status(vl.status) + '</div></div>' +
        '<section class="kaart" style="position:sticky;top:68px;z-index:5"><div class="kaart-lijf voortgang"><div class="voortgang-balk"><span id="vg-balk" style="width:' + (p.beantwoord / p.totaal * 100) + '%"></span></div>' +
          '<div class="voortgang-cijfers" style="align-items:center"><span><b>' + p.totaal + '</b> vragen</span><span><b id="vg-b">' + p.beantwoord + '</b> beantwoord</span><span><b id="vg-d">' + p.documenten + '</b> documenten</span><span><b id="vg-o">' + p.open + '</b> open</span>' +
          (open ? '<span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">' + (j.vragen.some(function (v) { return v.suggestie && v.type !== 'document' && leegA(v, v.antwoord || {}); }) ? '<button class="knop knop-klein" type="button" id="alles">Eerdere antwoorden overnemen</button>' : '') + '<button class="knop knop-vol knop-klein" type="button" id="indienen">Definitief indienen</button></span>' : '<span style="margin-left:auto"><button class="knop knop-klein" type="button" id="kopie">Kopie downloaden</button></span>') + '</div>' +
          '<div id="vl-uit"></div></div></section>' +
        (open ? '<div class="melding info" style="margin:0">Elk antwoord wordt meteen als concept bewaard; je kunt stoppen en later verder. ' + esc(vl.klant) + ' ziet niets tot je indient.</div>' : '') +
        j.vragen.map(veld).join('');

      $$('[data-toel-verborgen]', inh).forEach(function (t) { t.hidden = true; });
      var klok = {};
      var bewaar = function (vId) {
        var v = j.vragen.find(function (x) { return x.id === vId; });
        var box = $('#vr-' + vId), nm = 'v-' + vId, w;
        if (v.type === 'janee' || v.type === 'een') { var c = $('input[name="' + nm + '"]:checked', box); w = c ? c.value : null; }
        else if (v.type === 'meer') w = $$('input[name="' + nm + '"]:checked', box).map(function (x) { return x.value; });
        else w = $('[name="' + nm + '"]', box).value;
        var t = $('[name="t-' + vId + '"]', box);
        if (t) {
          var nodig = w === 'nee' || w === 'gedeeltelijk';
          t.closest('.veld').hidden = !(nodig || t.value);
          $('label', t.closest('.veld')).textContent = 'Toelichting' + (nodig ? ' (verplicht bij ' + w + ')' : '');
          if (nodig && !t.value) t.closest('.veld').hidden = false;
        }
        haal('/lev/antwoord', { id: vl.id, vraagId: vId, waarde: w, toelichting: t ? t.value : '' }, true).then(function (n) {
          var b = $('[data-bewaard="' + vId + '"]', box);
          if (!n.__ok) { b.style.color = 'var(--rood)'; b.textContent = n.fout; return; }
          b.style.color = ''; b.textContent = 'Bewaard';
          v.antwoord = n.antwoord;
          box.classList.toggle('klaar', !leegA(v, n.antwoord));
          box.classList.remove('fout');
          var p = n.voortgang;
          $('#vg-balk').style.width = (p.beantwoord / p.totaal * 100) + '%';
          $('#vg-b').textContent = p.beantwoord; $('#vg-d').textContent = p.documenten; $('#vg-o').textContent = p.open;
        });
      };
      if (open) {
        inh.addEventListener('change', function (e) {
          var box = e.target.closest('.invul'); if (!box || e.target.type === 'file') return;
          bewaar(box.id.slice(3));
        });
        inh.addEventListener('input', function (e) {
          if (e.target.tagName !== 'TEXTAREA') return;
          var box = e.target.closest('.invul'); if (!box) return;
          var id = box.id.slice(3);
          clearTimeout(klok[id]); klok[id] = setTimeout(function () { bewaar(id); }, 700);
        });
        var neem = function (vId) {
          var v = j.vragen.find(function (x) { return x.id === vId; });
          return haal('/lev/antwoord', { id: vl.id, vraagId: vId, waarde: v.suggestie.waarde, toelichting: v.suggestie.toelichting }, true);
        };
        $$('[data-neem]', inh).forEach(function (k) { k.onclick = function () { neem(k.getAttribute('data-neem')).then(function () { levVragenlijst(id); }); }; });
        var alles = $('#alles');
        if (alles) alles.onclick = function () {
          alles.disabled = true;
          // documenten niet in bulk: kiezen betekent delen, en dat doe je per stuk
          var lijst = j.vragen.filter(function (v) { return v.suggestie && v.type !== 'document' && leegA(v, v.antwoord || {}); });
          lijst.reduce(function (p, v) { return p.then(function () { return neem(v.id); }); }, Promise.resolve()).then(function () {
            levVragenlijst(id);
            setTimeout(function () { toonBewaking(lijst.length + ' eerdere antwoorden als concept overgenomen. Ze staan nu klaar om te controleren; ' + vl.klant + ' ziet ze pas na indienen.', true); }, 300);
          });
        };
        $$('[data-upload]', inh).forEach(function (f) {
          f.onchange = function () { var vId = f.getAttribute('data-upload'); uploaden(f.files[0], vl.id, $('[data-uploaduit="' + vId + '"]', inh), function () { levVragenlijst(id); }, f.getAttribute('data-cat')); };
        });
        $('#indienen').onclick = function () {
          var k = this; k.disabled = true;
          haal('/lev/indienen', { id: vl.id }).then(function (n) {
            k.disabled = false;
            var uit = $('#vl-uit'); uit.innerHTML = '';
            if (n.__ok) { levVragenlijst(id); return; }
            uit.appendChild(melding(n.fout, 'fout'));
            $$('.invul.fout', inh).forEach(function (b) { b.classList.remove('fout'); });
            (n.open || []).concat(n.zonderUitleg || []).forEach(function (vId) { var b = $('#vr-' + vId); if (b) { b.classList.add('fout'); var t = $('[name="t-' + vId + '"]', b); if (t) t.closest('.veld').hidden = false; } });
            var eerste = $('.invul.fout', inh); if (eerste) eerste.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        };
      } else {
        $('#kopie').onclick = function () {
          var tekst = 'Vragenlijst ' + vl.id + ' voor ' + vl.klant + '\nIngediend: ' + (vl.ingediend || '-') + '\n\n' + j.vragen.map(function (v, i) {
            var a = v.antwoord || {}; return (i + 1) + '. ' + v.tekst + '\n   ' + (Array.isArray(a.waarde) ? a.waarde.join(', ') : a.waarde == null ? '-' : a.waarde) + (a.toelichting ? '\n   Toelichting: ' + a.toelichting : '');
          }).join('\n\n');
          var url = URL.createObjectURL(new Blob([tekst], { type: 'text/plain;charset=utf-8' }));
          var l = document.createElement('a'); l.href = url; l.download = vl.id + '-antwoorden.txt'; l.click();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        };
      }
    });
  }
  function leegA(v, a) { var w = a && a.waarde; return w == null || w === '' || (Array.isArray(w) && !w.length); }

  /* ---------- start ---------- */
  demobalk('keten', 'Drinkwaterbedrijf Eemdal');
  laadIk().then(teken);
}());
