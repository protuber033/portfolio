// SupplyChain Desk: leveranciersrisico's beheren onder NIS2.
//
// Drie dingen worden hier op de server besloten en nergens anders:
//
// 1. Tenant-isolatie. Elk dossier wordt opgezocht binnen de organisatie van
//    wie er vraagt. Een dossiernummer van een andere klant levert hetzelfde
//    antwoord op als een nummer dat niet bestaat, zodat je ook niet kunt
//    raden welke nummers elders in gebruik zijn.
// 2. Rollen. Een auditor leest mee maar kan niets wijzigen; een leverancier
//    ziet alleen zijn eigen vragenlijsten, documenten en acties, en nooit de
//    risicoscore die de klant intern aan hem geeft.
// 3. Toestemming. Een leverancier die voor twee klanten werkt, beslist zelf
//    welk document welke klant mag inzien.
//
// Elk antwoord krijgt een regel `bewaking` mee: wat de server zojuist
// controleerde. In een echt product zie je die niet; in de demo is het
// precies het punt.

const DAG = 86400000;
const MAX_POGINGEN = 5;
const vandaag = () => new Date().toISOString().slice(0, 10);
const plus = (n) => new Date(Date.now() + n * DAG).toISOString().slice(0, 10);
const dagenTot = (d) => (d ? Math.round((Date.parse(d) - Date.parse(vandaag())) / DAG) : null);

// de gegevens staan als "d:+30" in het zaad, zodat de demo over een jaar
// nog steeds dezelfde verhoudingen laat zien
function datums(w) {
  if (Array.isArray(w)) { for (let i = 0; i < w.length; i++) w[i] = datums(w[i]); return w; }
  if (w && typeof w === 'object') { for (const k of Object.keys(w)) w[k] = datums(w[k]); return w; }
  if (typeof w === 'string') { const m = /^d:([+-]\d+)$/.exec(w); if (m) return plus(Number(m[1])); }
  return w;
}

export const FACTOREN = [
  { k: 'systeemtoegang', naam: 'Systeemtoegang', uitleg: 'Welke rechten heeft de leverancier op onze systemen?' },
  { k: 'gegevens', naam: 'Gegevensverwerking', uitleg: 'Verwerkt de leverancier (bijzondere) persoonsgegevens?' },
  { k: 'kritikaliteit', naam: 'Kritikaliteit van de dienst', uitleg: 'Wat gebeurt er als deze dienst uitvalt?' },
  { k: 'afhankelijkheid', naam: 'Afhankelijkheid', uitleg: 'Hoe snel is de leverancier te vervangen?' },
  { k: 'maatregelen', naam: 'Ontbrekende maatregelen', uitleg: 'Hoeveel ontbreekt er aan de beveiliging van de leverancier?' },
  { k: 'onderaannemers', naam: 'Onderaannemers', uitleg: 'Besteedt de leverancier werk voor ons verder uit?' }
];
const CATS = ['laag', 'gemiddeld', 'hoog', 'kritiek'];
const DOC_CATS = ['ISO-certificaat', 'SOC-rapport', 'Informatiebeveiligingsbeleid', 'Privacydocumentatie', 'Incidentprocedure',
  'Back-upbeleid', 'Continuïteitsplan', 'Risicoanalyse', 'Pentest-rapport', 'Verwerkersovereenkomst', 'SLA', 'Contract', 'Overig bewijsstuk'];
const TOEGESTAAN = ['pdf', 'docx', 'xlsx', 'png', 'jpg', 'jpeg'];
const MAX_BYTES = 25 * 1024 * 1024;
const ACTIE_STATUS = ['nieuw', 'toegewezen', 'in uitvoering', 'wacht op bewijs', 'ter controle', 'afgerond', 'afgewezen'];
const OPEN = (a) => a.status !== 'afgerond' && a.status !== 'afgewezen';

function score(d, model) {
  let tot = 0, som = 0;
  FACTOREN.forEach((f, i) => { tot += model[f.k] * d.f[i] / 4; som += model[f.k]; });
  return som ? Math.round(tot / som * 100) : 0;
}
const catVan = (s) => (s >= 70 ? 'kritiek' : s >= 50 ? 'hoog' : s >= 30 ? 'gemiddeld' : 'laag');
const categorie = (d, model) => d.override || catVan(score(d, model));

const schoon = (g) => { if (!g) return null; const { wachtwoord, ...rest } = g; return rest; };
const tekst = (v, max = 500) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

function log(data, orgId, wie, wat, dossierId = null) {
  data.audit.unshift({ orgId, op: new Date().toISOString(), wie, wat, dossierId });
  if (data.audit.length > 400) data.audit.length = 400;
}
const volgnummer = (data, voor) => voor + String(++data.teller).padStart(4, '0');

/* ---------- documenten ---------- */

// een upload ligt eerst in quarantaine; pas na de scan ziet de klant hem
function scannen(data) {
  const nu = Date.now();
  for (const d of data.documenten) {
    if (d.status === 'quarantaine' && d.scanKlaar <= nu) {
      if (/eicar/i.test(d.naam)) { d.status = 'geblokkeerd'; d.scan = 'Malware gevonden (EICAR-testbestand). Niet vrijgegeven.'; }
      else { delete d.status; d.scan = 'Geen malware gevonden.'; }
    }
  }
}

function docStatus(doc, orgId) {
  if (doc.status) return doc.status;
  if (doc.vervalt && doc.vervalt < vandaag()) return 'verlopen';
  return (doc.beoordeling[orgId] && doc.beoordeling[orgId].status) || 'nieuw';
}

// alleen gedeeld, alleen van eigen leveranciers en nooit uit quarantaine
function docsVoor(data, orgId, levId = null) {
  const mijnLev = new Set(data.dossiers.filter((d) => d.orgId === orgId).map((d) => d.levId));
  return data.documenten.filter((doc) => !doc.status && doc.gedeeldMet.includes(orgId) &&
    mijnLev.has(doc.levId) && (!levId || doc.levId === levId));
}

function docVoorKlant(doc, orgId, data) {
  const lev = data.leveranciers.find((l) => l.id === doc.levId);
  return {
    id: doc.id, naam: doc.naam, categorie: doc.categorie, grootte: doc.grootte, geupload: doc.geupload,
    vervalt: doc.vervalt, dagen: dagenTot(doc.vervalt), status: docStatus(doc, orgId),
    beoordeling: doc.beoordeling[orgId] || null, leverancier: lev ? lev.naam : '', levId: doc.levId,
    dossierId: (data.dossiers.find((d) => d.orgId === orgId && d.levId === doc.levId) || {}).id,
    uitlezing: doc.uitlezing, scan: doc.scan || 'Geen malware gevonden.'
  };
}

function vereist(d, cat, docs) {
  const geldig = (cats) => docs.some((x) => cats.includes(x.categorie) && x.status !== 'verlopen' && x.status !== 'afgekeurd');
  const uit = [];
  if (cat === 'hoog' || cat === 'kritiek') uit.push({ naam: 'ISO 27001-certificaat of SOC 2-rapport', ok: geldig(['ISO-certificaat', 'SOC-rapport']) });
  if (cat === 'kritiek') uit.push({ naam: 'Incidentprocedure', ok: geldig(['Incidentprocedure']) });
  if (d.gegevens !== 'Geen' && cat !== 'laag') uit.push({ naam: 'Verwerkersovereenkomst', ok: geldig(['Verwerkersovereenkomst']), zacht: true });
  return uit;
}

/* ---------- vragenlijsten ---------- */

const vragenVoor = (data, vl) => data.vragen.filter((v) => vl.niveau === 'volledig' || v.niveau === 'basis');
const leeg = (a) => !a || a.waarde == null || a.waarde === '' || (Array.isArray(a.waarde) && !a.waarde.length);

function voortgang(data, vl) {
  const vragen = vragenVoor(data, vl);
  const ant = vl.antwoorden || {};
  const beantwoord = vragen.filter((v) => !leeg(ant[v.id])).length;
  const docs = vragen.filter((v) => v.type === 'document' && !leeg(ant[v.id])).length;
  return { totaal: vragen.length, beantwoord, open: vragen.length - beantwoord, documenten: docs };
}

// Regels, geen orakel: elke bevinding wijst naar de vraag en het antwoord
// waar ze vandaan komt, en wordt pas een actie als een mens dat besluit.
function bevindingen(data, vl) {
  if (!vl || !vl.antwoorden) return [];
  const uit = [];
  for (const v of vragenVoor(data, vl)) {
    const a = vl.antwoorden[v.id];
    const bron = { vraagId: v.id, vraag: v.tekst, antwoord: a ? a.waarde : null, toelichting: a ? a.toelichting : '' };
    const zet = (prioriteit, tekst, voorstel) => uit.push({ ...bron, onderwerp: v.onderwerp, prioriteit, tekst, voorstel });
    if (v.type === 'janee' && a && a.waarde === 'nee') zet('hoog', `Niet geregeld: ${v.onderwerp.toLowerCase()}.`, v.maatregel || `${v.onderwerp} inrichten en aantonen.`);
    if (v.type === 'janee' && a && a.waarde === 'gedeeltelijk') zet('gemiddeld', `Deels geregeld: ${v.onderwerp.toLowerCase()}.`, v.maatregel || `${v.onderwerp} volledig inrichten.`);
    if (v.id === 'q3' && a && Array.isArray(a.waarde) && a.waarde.includes('Geen')) zet('gemiddeld', 'Geen certificering of assurance-rapport.', 'Onafhankelijke toetsing laten uitvoeren of aanvullend bewijs opvragen.');
    if (v.id === 'q5' && a && ['Jaarlijks', 'Niet structureel'].includes(a.waarde)) zet('gemiddeld', `Toegangsrechten worden ${a.waarde.toLowerCase()} gecontroleerd; bij beheerderstoegang is per kwartaal het minimum.`, 'Toegangsreview minstens per kwartaal uitvoeren en het verslag delen.');
    if (v.id === 'q7' && a && Number(a.waarde) > 14) zet('hoog', `Kritieke updates pas na ${a.waarde} dagen geïnstalleerd.`, 'Kritieke beveiligingsupdates binnen 14 dagen installeren, of compenserende maatregelen beschrijven.');
    if (v.id === 'q11' && a && a.waarde && dagenTot(a.waarde) < -365) zet('gemiddeld', `De laatste hersteltest is ${-dagenTot(a.waarde)} dagen geleden.`, 'Een volledige hersteltest uitvoeren en het verslag aanleveren.');
    if (v.type === 'document' && leeg(a)) zet('laag', `Document ontbreekt: ${v.categorie.toLowerCase()}.`, `${v.categorie} aanleveren.`);
  }
  return uit;
}

// het voorstel voor de factor "ontbrekende maatregelen" op basis van de
// antwoorden: ja telt 0, gedeeltelijk 2, nee 4 — niet van toepassing telt niet
function maatregelenUit(data, vl) {
  if (!vl || !vl.antwoorden) return null;
  const punten = vragenVoor(data, vl).filter((v) => v.type === 'janee')
    .map((v) => (vl.antwoorden[v.id] || {}).waarde)
    .filter((w) => ['ja', 'gedeeltelijk', 'nee'].includes(w))
    .map((w) => ({ ja: 0, gedeeltelijk: 2, nee: 4 })[w]);
  if (!punten.length) return null;
  return Math.round(punten.reduce((a, b) => a + b, 0) / punten.length);
}

/* ---------- signaleringen ---------- */

function signaleringen(data, orgId) {
  const model = data.modellen[orgId];
  const uit = [];
  const naam = (levId) => (data.leveranciers.find((l) => l.id === levId) || {}).naam;
  const dossiers = data.dossiers.filter((d) => d.orgId === orgId && d.fase !== 'gearchiveerd');
  for (const doc of docsVoor(data, orgId)) {
    const n = dagenTot(doc.vervalt);
    const dos = dossiers.find((d) => d.levId === doc.levId);
    if (!dos || n == null) continue;
    if (n < 0) uit.push({ ernst: 'rood', soort: 'Verlopen', tekst: `${doc.categorie} van ${naam(doc.levId)} is ${-n} dagen geleden verlopen`, dossierId: dos.id, dagen: n });
    else if (n <= 90) uit.push({ ernst: 'oranje', soort: 'Verloopt', tekst: `${doc.categorie} van ${naam(doc.levId)} verloopt over ${n} dagen`, dossierId: dos.id, dagen: n });
  }
  for (const a of data.acties) {
    const dos = dossiers.find((d) => d.id === a.dossierId);
    if (!dos || !OPEN(a)) continue;
    const n = dagenTot(a.deadline);
    if (n < 0) uit.push({ ernst: 'rood', soort: 'Actie verlopen', tekst: `${a.id} bij ${naam(dos.levId)} is ${-n} dagen over de deadline`, dossierId: dos.id, dagen: n });
  }
  for (const vl of data.vragenlijsten) {
    const dos = dossiers.find((d) => d.id === vl.dossierId);
    if (!dos || vl.status !== 'uitgenodigd') continue;
    const n = -dagenTot(vl.verstuurd);
    if (n >= 7) uit.push({ ernst: 'oranje', soort: 'Vragenlijst', tekst: `${naam(dos.levId)} heeft de vragenlijst na ${n} dagen nog niet ingediend`, dossierId: dos.id, dagen: -n });
  }
  for (const d of dossiers) {
    const n = dagenTot(d.volgende);
    if (n != null && n < 0) uit.push({ ernst: 'rood', soort: 'Herbeoordeling', tekst: `Herbeoordeling van ${naam(d.levId)} is ${-n} dagen te laat`, dossierId: d.id, dagen: n });
    else if (n != null && n <= 30) uit.push({ ernst: 'oranje', soort: 'Herbeoordeling', tekst: `Herbeoordeling van ${naam(d.levId)} over ${n} dagen`, dossierId: d.id, dagen: n });
    const c = dagenTot(d.contract.einde);
    if (c != null && c >= 0 && c <= 90) uit.push({ ernst: 'oranje', soort: 'Contract', tekst: `Contract met ${naam(d.levId)} loopt over ${c} dagen af`, dossierId: d.id, dagen: c });
    const docs = docsVoor(data, orgId, d.levId).map((x) => docVoorKlant(x, orgId, data));
    for (const v of vereist(d, categorie(d, model), docs)) {
      if (!v.ok && !v.zacht) uit.push({ ernst: 'rood', soort: 'Bewijs ontbreekt', tekst: `${v.naam} ontbreekt voor ${naam(d.levId)}`, dossierId: d.id, dagen: 0 });
    }
  }
  const rang = { rood: 0, oranje: 1 };
  return uit.sort((a, b) => rang[a.ernst] - rang[b.ernst] || a.dagen - b.dagen);
}

/* ---------- samenvattingen ---------- */

function rij(data, d) {
  const model = data.modellen[d.orgId];
  const lev = data.leveranciers.find((l) => l.id === d.levId);
  const s = score(d, model);
  const vl = data.vragenlijsten.find((v) => v.dossierId === d.id);
  return {
    id: d.id, naam: lev.naam, kvk: lev.kvk, dienst: d.dienst, soort: d.soort, toegang: d.toegang, gegevens: d.gegevens,
    score: s, cat: categorie(d, model), berekend: catVan(s), override: d.override, fase: d.fase,
    laatste: d.laatste, volgende: d.volgende, contractEinde: d.contract.einde,
    openActies: data.acties.filter((a) => a.dossierId === d.id && OPEN(a)).length,
    vragenlijst: vl ? { status: vl.status, ...voortgang(data, vl) } : null
  };
}

function dossierVolledig(data, d) {
  const model = data.modellen[d.orgId];
  const lev = data.leveranciers.find((l) => l.id === d.levId);
  const vl = data.vragenlijsten.find((v) => v.dossierId === d.id) || null;
  const docs = docsVoor(data, d.orgId, d.levId).map((x) => docVoorKlant(x, d.orgId, data));
  const cat = categorie(d, model);
  const voorstel = vl && vl.status === 'ingediend' ? maatregelenUit(data, vl) : null;
  const bev = vl && vl.status !== 'uitgenodigd' ? bevindingen(data, vl) : [];
  const acties = data.acties.filter((a) => a.dossierId === d.id);
  for (const b of bev) b.actie = (acties.find((a) => a.bron && a.bron.vlId === vl.id && a.bron.vraagId === b.vraagId) || {}).id || null;
  return {
    dossier: { ...d, ...rij(data, d) },
    leverancier: lev,
    factoren: FACTOREN.map((f, i) => ({ ...f, waarde: d.f[i], gewicht: model[f.k], bijdrage: Math.round(model[f.k] * d.f[i] / 4 * 10) / 10 })),
    documenten: docs,
    vereist: vereist(d, cat, docs),
    vragenlijst: vl ? {
      id: vl.id, status: vl.status, niveau: vl.niveau, verstuurd: vl.verstuurd, ingediend: vl.ingediend,
      voortgang: voortgang(data, vl),
      // concepten van de leverancier blijven van de leverancier tot hij indient
      vragen: vl.status === 'uitgenodigd' || !vl.antwoorden ? null : vragenVoor(data, vl).map((v) => ({ ...v, antwoord: vl.antwoorden[v.id] || null }))
    } : null,
    voorstelMaatregelen: voorstel != null && voorstel !== d.f[4] ? { van: d.f[4], naar: voorstel } : null,
    bevindingen: bev,
    acties,
    historie: d.historie,
    audit: data.audit.filter((x) => x.orgId === d.orgId && x.dossierId === d.id).slice(0, 12)
  };
}

const csvCel = (v) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;            // geen formules laten uitvoeren in Excel
  return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};

/* ======================================================================= */

export async function keten({ actie, methode, invoer, data, url, res }) {
  if (!data.__klaar) { datums(data); data.__klaar = true; }
  scannen(data);

  const ik = data.gebruikers.find((g) => g.id === data.ingelogdAls) || null;

  /* ---- inloggen ---- */
  if (actie === 'inloggen' && methode === 'POST') {
    if (data.pogingen >= MAX_POGINGEN) return { fout: 'Te vaak mis. Het account is tijdelijk geblokkeerd; herstel de demo om opnieuw te beginnen.', status: 429 };
    const email = tekst(invoer.email, 200).toLowerCase();
    const g = data.gebruikers.find((x) => x.email === email);
    if (!g || g.wachtwoord !== String(invoer.wachtwoord || '')) {
      data.pogingen += 1;
      return { fout: 'Dat e-mailadres en wachtwoord horen niet bij elkaar.', resterend: MAX_POGINGEN - data.pogingen, status: 401 };
    }
    data.pogingen = 0;
    data.ingelogdAls = g.id;
    if (g.orgId) log(data, g.orgId, g.naam, 'Ingelogd');
    const org = data.organisaties.find((o) => o.id === g.orgId);
    return {
      ik: schoon(g),
      bewaking: g.rol === 'leverancier'
        ? 'Ingelogd als leverancier. Je ziet alleen je eigen vragenlijsten, documenten en acties — nooit de score die een klant je geeft.'
        : `Ingelogd bij ${org.naam}. Elke vraag aan de server wordt vanaf nu beperkt tot deze organisatie${g.rol === 'auditor' ? ', en alleen lezen' : ''}.`
    };
  }
  if (actie === 'uitloggen' && methode === 'POST') {
    if (ik && ik.orgId) log(data, ik.orgId, ik.naam, 'Uitgelogd');
    data.ingelogdAls = null;
    return { ik: null };
  }
  if (actie === 'ik') {
    if (!ik) return { ik: null };
    const org = data.organisaties.find((o) => o.id === ik.orgId) || null;
    const lev = data.leveranciers.find((l) => l.id === ik.levId) || null;
    return { ik: schoon(ik), org, leverancier: lev, aantalSignaleringen: org ? signaleringen(data, org.id).length : 0 };
  }

  if (!ik) return { fout: 'Je bent niet ingelogd.', bewaking: 'Geweigerd: geen sessie. Zonder inlog geeft de API niets prijs.', status: 401 };

  /* ================= leveranciersportaal ================= */
  if (actie.startsWith('lev/')) {
    if (ik.rol !== 'leverancier') return { fout: 'Dit deel is alleen voor leveranciers.', bewaking: `Geweigerd: rol ${ik.rol} heeft geen toegang tot het leveranciersportaal.`, status: 403 };
    return leverancier({ actie: actie.slice(4), methode, invoer, data, url, ik });
  }
  if (ik.rol === 'leverancier') {
    return { fout: 'Dit deel van het platform is voor opdrachtgevers.', bewaking: 'Geweigerd: een leverancier kan geen klantdossiers, scores of rapportages opvragen.', status: 403 };
  }

  /* ================= klantportaal ================= */
  const orgId = ik.orgId;
  const org = data.organisaties.find((o) => o.id === orgId);
  const model = data.modellen[orgId];

  if (methode === 'POST' && ik.rol === 'auditor') {
    log(data, orgId, ik.naam, `Wijziging geweigerd (${actie}) — alleen-lezen`);
    return { fout: 'Je hebt als auditor alleen-lezen toegang.', bewaking: `Geweigerd: rol auditor mag niets wijzigen. De poging staat in de auditlog.`, status: 403 };
  }

  // de enige manier om aan een dossier te komen: gezocht binnen je eigen organisatie
  const eigen = (id) => data.dossiers.find((d) => d.id === id && d.orgId === orgId) || null;
  const nietGevonden = (id) => {
    const bestaatElders = data.dossiers.some((d) => d.id === id && d.orgId !== orgId);
    if (bestaatElders) log(data, orgId, ik.naam, `Toegang geweigerd tot ${tekst(id, 20)} (buiten de organisatie)`);
    return {
      fout: `Dossier ${tekst(id, 20)} niet gevonden.`,
      bewaking: `Gezocht binnen ${org.naam} — daarbuiten kijkt de server niet. Of ${tekst(id, 20)} bij een andere klant bestaat, verraadt het antwoord niet: het is dezelfde melding als voor een nummer dat nergens bestaat.`,
      status: 404
    };
  };

  if (actie === 'dashboard') {
    const dossiers = data.dossiers.filter((d) => d.orgId === orgId && d.fase !== 'gearchiveerd');
    const rijen = dossiers.map((d) => rij(data, d));
    const sig = signaleringen(data, orgId);
    const docs = docsVoor(data, orgId).map((x) => docVoorKlant(x, orgId, data));
    const acties = data.acties.filter((a) => dossiers.some((d) => d.id === a.dossierId));
    const verdeling = Object.fromEntries(CATS.map((c) => [c, rijen.filter((r) => r.cat === c).length]));
    const beoordeeld = rijen.filter((r) => r.laatste && dagenTot(r.laatste) > -365).length;
    return {
      org, kpi: {
        totaal: rijen.length, kritiek: verdeling.kritiek, hoog: verdeling.hoog,
        openBeoordelingen: rijen.filter((r) => r.fase !== 'beoordeeld').length,
        verlopen: docs.filter((d) => d.status === 'verlopen').length,
        ontbrekend: sig.filter((s) => s.soort === 'Bewijs ontbreekt').length,
        openActies: acties.filter(OPEN).length,
        herbeoordelingen: rijen.filter((r) => dagenTot(r.volgende) <= 30).length,
        beoordeeldPct: Math.round(beoordeeld / Math.max(1, rijen.length) * 100)
      },
      verdeling,
      top: [...rijen].sort((a, b) => b.score - a.score).slice(0, 6),
      deadlines: acties.filter(OPEN).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 6)
        .map((a) => ({ ...a, naam: rijen.find((r) => r.id === a.dossierId).naam, dagen: dagenTot(a.deadline) })),
      signaleringen: sig.slice(0, 8), aantalSignaleringen: sig.length,
      activiteit: data.audit.filter((x) => x.orgId === orgId).slice(0, 8),
      bewaking: `De server telde alleen de ${rijen.length} leveranciers van ${org.naam}. Dossiers van andere klanten zijn niet eens ingelezen.`
    };
  }

  if (actie === 'signaleringen') return { signaleringen: signaleringen(data, orgId) };

  if (actie === 'leveranciers') {
    const archief = url.searchParams.get('archief') === '1';
    const rijen = data.dossiers.filter((d) => d.orgId === orgId && (archief || d.fase !== 'gearchiveerd')).map((d) => rij(data, d));
    return { rijen, soorten: [...new Set(rijen.map((r) => r.soort))].sort(), bewaking: `${rijen.length} dossiers, allemaal van ${org.naam}.` };
  }

  if (actie === 'dossier') {
    const id = url.searchParams.get('id');
    const d = eigen(id);
    if (!d) return nietGevonden(id);
    return { ...dossierVolledig(data, d), bewaking: `Toegestaan: ${d.id} hoort bij ${org.naam}.` };
  }

  if (actie === 'dossier/override' && methode === 'POST') {
    const d = eigen(invoer.id);
    if (!d) return nietGevonden(invoer.id);
    const nieuw = invoer.cat ? String(invoer.cat) : null;
    if (nieuw && !CATS.includes(nieuw)) return { fout: 'Onbekende risicocategorie.', status: 400 };
    const reden = tekst(invoer.reden, 400);
    if (reden.length < 10) return { fout: 'Leg vast waarom je afwijkt van de berekening (minstens tien tekens). Een afwijking zonder reden is bij een audit niet te verdedigen.', status: 400 };
    const s = score(d, model);
    const oud = categorie(d, model);
    d.override = nieuw;
    d.overrideReden = nieuw ? reden : null;
    d.historie.unshift({ op: vandaag(), door: ik.naam, score: s, cat: categorie(d, model), reden: (nieuw ? `Handmatig ${oud} → ${nieuw}: ` : 'Handmatige afwijking ingetrokken: ') + reden, override: nieuw });
    log(data, orgId, ik.naam, `Risicocategorie ${d.id} ${oud} → ${categorie(d, model)}`, d.id);
    return { ...dossierVolledig(data, d), bewaking: 'Opgeslagen. De vorige beoordeling is niet overschreven maar staat in de historie, met jouw naam en reden.' };
  }

  if (actie === 'dossier/factoren' && methode === 'POST') {
    const d = eigen(invoer.id);
    if (!d) return nietGevonden(invoer.id);
    const f = Array.isArray(invoer.f) ? invoer.f.map(Number) : [];
    if (f.length !== 6 || f.some((x) => !Number.isInteger(x) || x < 0 || x > 4)) return { fout: 'Elke factor is een geheel getal van 0 tot en met 4.', status: 400 };
    const reden = tekst(invoer.reden, 400);
    if (reden.length < 10) return { fout: 'Geef een reden voor de wijziging (minstens tien tekens).', status: 400 };
    const oud = score(d, model);
    d.f = f;
    d.historie.unshift({ op: vandaag(), door: ik.naam, score: score(d, model), cat: categorie(d, model), reden: `Factoren aangepast (${oud} → ${score(d, model)}): ${reden}` });
    log(data, orgId, ik.naam, `Risicofactoren ${d.id} aangepast`, d.id);
    return { ...dossierVolledig(data, d), bewaking: 'Opgeslagen en herleidbaar: oude score, nieuwe score, wie en waarom.' };
  }

  if (actie === 'dossier/nieuw' && methode === 'POST') {
    const naam = tekst(invoer.naam, 120);
    const kvk = tekst(invoer.kvk, 8).replace(/\D/g, '');
    if (naam.length < 2) return { fout: 'Vul de naam van de leverancier in.', status: 400 };
    if (kvk.length !== 8) return { fout: 'Een KvK-nummer heeft acht cijfers.', status: 400 };
    const keuze = (v, opties) => (opties.includes(v) ? v : null);
    const toegang = keuze(invoer.toegang, ['Geen toegang', 'Beperkte toegang', 'Beheerdersrechten']);
    const gegevens = keuze(invoer.gegevens, ['Geen', 'Persoonsgegevens', 'Bijzondere persoonsgegevens']);
    const krit = Number(invoer.kritikaliteit), afh = Number(invoer.afhankelijkheid);
    if (!toegang || !gegevens || ![0, 1, 2, 3, 4].includes(krit) || ![0, 1, 2, 3, 4].includes(afh)) return { fout: 'Beantwoord alle intakevragen.', status: 400 };

    // één algemeen profiel per leverancier, ook als hij voor meer klanten werkt
    let lev = data.leveranciers.find((l) => l.kvk === kvk);
    const bestond = !!lev;
    if (bestond && data.dossiers.some((d) => d.orgId === orgId && d.levId === lev.id && d.fase !== 'gearchiveerd')) {
      return { fout: `${lev.naam} staat al in jullie leveranciersbestand.`, status: 409 };
    }
    if (!lev) {
      lev = { id: 'l' + (++data.teller), naam, kvk, land: tekst(invoer.land, 40) || 'Nederland', website: tekst(invoer.website, 120) };
      data.leveranciers.push(lev);
    }
    const d = {
      id: 'LEV-' + String(++data.teller).padStart(4, '0'), orgId, levId: lev.id,
      dienst: tekst(invoer.dienst, 160) || 'Nog te beschrijven', soort: tekst(invoer.soort, 60) || 'Overig',
      toegang, gegevens, contract: { nr: tekst(invoer.contract, 40) || '—', einde: /^\d{4}-\d{2}-\d{2}$/.test(invoer.einde || '') ? invoer.einde : null },
      contact: { naam: tekst(invoer.contactNaam, 80), email: tekst(invoer.contactEmail, 120) },
      onder: invoer.onderaannemers ? ['Nog te inventariseren'] : [],
      f: [{ 'Geen toegang': 0, 'Beperkte toegang': 2, 'Beheerdersrechten': 4 }[toegang], { Geen: 0, Persoonsgegevens: 2, 'Bijzondere persoonsgegevens': 4 }[gegevens], krit, afh, 2, invoer.onderaannemers ? 2 : 0],
      override: null, laatste: null, volgende: plus(30), fase: 'nieuw', historie: []
    };
    const s = score(d, model);
    d.historie.push({ op: vandaag(), door: ik.naam, score: s, cat: catVan(s), reden: 'Eerste classificatie op basis van de intake. Maatregelen staan op "onbekend" (2) tot de vragenlijst binnen is.' });
    data.dossiers.push(d);
    log(data, orgId, ik.naam, `Leverancier ${lev.naam} toegevoegd als ${d.id}`, d.id);
    let uitnodiging = null;
    if (invoer.uitnodigen) uitnodiging = nodigUit(data, d, ik, model);
    return {
      id: d.id, score: s, cat: catVan(s), niveau: s >= 30 ? 'volledig' : 'basis', uitnodiging,
      bewaking: bestond
        ? `KvK ${kvk} bestond al als algemeen leveranciersprofiel. Jullie krijgen een eigen relatie en beoordeling; wat ${lev.naam} met andere klanten deelt, blijft afgeschermd tot de leverancier het ook met jullie deelt.`
        : `Nieuw leveranciersprofiel aangemaakt en gekoppeld aan ${org.naam}.`
    };
  }

  if (actie === 'dossier/uitnodigen' && methode === 'POST') {
    const d = eigen(invoer.id);
    if (!d) return nietGevonden(invoer.id);
    const bestaand = data.vragenlijsten.find((v) => v.dossierId === d.id && ['uitgenodigd', 'ingediend'].includes(v.status));
    if (bestaand) return { fout: `Er staat al een vragenlijst open (${bestaand.status}).`, status: 409 };
    const u = nodigUit(data, d, ik, model);
    return { ...dossierVolledig(data, d), bewaking: `Uitnodiging naar ${d.contact.email || 'de contactpersoon'}: een eenmalige link, 14 dagen geldig, alleen bruikbaar na inloggen als die leverancier. Vragenlijst: ${u.niveau} (${u.aantal} vragen), gekozen op het risicoprofiel.` };
  }

  if (actie === 'dossier/beoordelen' && methode === 'POST') {
    const d = eigen(invoer.id);
    if (!d) return nietGevonden(invoer.id);
    const vl = data.vragenlijsten.find((v) => v.dossierId === d.id && v.status === 'ingediend');
    if (!vl) return { fout: 'Er is geen ingediende vragenlijst om te beoordelen.', status: 409 };
    const notitie = tekst(invoer.notitie, 600);
    if (notitie.length < 10) return { fout: 'Schrijf een korte onderbouwing bij de beoordeling (minstens tien tekens).', status: 400 };
    const oudScore = score(d, model);
    const voorstel = maatregelenUit(data, vl);
    if (invoer.voorstelOvernemen && voorstel != null) d.f[4] = voorstel;
    const cat = categorie(d, model);
    vl.status = 'beoordeeld';
    vl.beoordeeld = vandaag();
    d.fase = 'beoordeeld';
    d.laatste = vandaag();
    d.volgende = plus({ kritiek: 182, hoog: 365, gemiddeld: 365, laag: 730 }[cat]);
    d.historie.unshift({ op: vandaag(), door: ik.naam, score: score(d, model), cat, reden: `Beoordeling afgerond (${oudScore} → ${score(d, model)}). ${notitie}` });
    log(data, orgId, ik.naam, `Beoordeling ${d.id} afgerond — volgende op ${d.volgende}`, d.id);
    return { ...dossierVolledig(data, d), bewaking: `Beoordeling vastgelegd. Herbeoordeling automatisch gepland op ${d.volgende} (${cat === 'kritiek' ? 'elk half jaar bij kritiek' : cat === 'laag' ? 'elke twee jaar bij laag risico' : 'jaarlijks'}).` };
  }

  if (actie === 'dossier/archiveren' && methode === 'POST') {
    const d = eigen(invoer.id);
    if (!d) return nietGevonden(invoer.id);
    d.fase = d.fase === 'gearchiveerd' ? 'beoordeeld' : 'gearchiveerd';
    log(data, orgId, ik.naam, `${d.id} ${d.fase === 'gearchiveerd' ? 'gearchiveerd' : 'teruggezet uit het archief'}`, d.id);
    return { ...dossierVolledig(data, d), bewaking: 'Gearchiveerd, niet verwijderd: de historie en documenten blijven bewaard volgens het bewaarbeleid.' };
  }

  if (actie === 'documenten') {
    const docs = docsVoor(data, orgId).map((x) => docVoorKlant(x, orgId, data)).sort((a, b) => b.geupload.localeCompare(a.geupload));
    const nietGedeeld = data.documenten.filter((x) => !x.gedeeldMet.includes(orgId) && data.dossiers.some((d) => d.orgId === orgId && d.levId === x.levId)).length;
    return { documenten: docs, bewaking: `${docs.length} documenten die leveranciers met ${org.naam} hebben gedeeld. ${nietGedeeld ? `Nog ${nietGedeeld} van jullie leveranciers bestaan wel, maar zijn niet gedeeld — die zie je dus niet.` : ''} Uploads in quarantaine tellen pas mee na de scan.` };
  }

  if (actie === 'document/beoordeel' && methode === 'POST') {
    const doc = docsVoor(data, orgId).find((x) => x.id === invoer.id);
    if (!doc) return { fout: 'Document niet gevonden.', bewaking: `Alleen documenten die met ${org.naam} gedeeld zijn, zijn op te vragen.`, status: 404 };
    const status = String(invoer.status || '');
    if (!['in behandeling', 'gecontroleerd', 'goedgekeurd', 'afgekeurd'].includes(status)) return { fout: 'Onbekende status.', status: 400 };
    const notitie = tekst(invoer.notitie, 400);
    if (status === 'afgekeurd' && notitie.length < 10) return { fout: 'Geef bij afkeuren aan wat er mist, dan weet de leverancier wat te doen.', status: 400 };
    doc.beoordeling[orgId] = { status, door: ik.naam, op: vandaag(), notitie };
    log(data, orgId, ik.naam, `Document ${doc.id} ${status}`, (data.dossiers.find((d) => d.orgId === orgId && d.levId === doc.levId) || {}).id);
    return { document: docVoorKlant(doc, orgId, data), bewaking: `Status vastgelegd voor ${org.naam} alleen. Een andere klant van deze leverancier beoordeelt hetzelfde document zelf.` };
  }

  if (actie === 'document/uitlezing' && methode === 'POST') {
    const doc = docsVoor(data, orgId).find((x) => x.id === invoer.id);
    if (!doc || !doc.uitlezing) return { fout: 'Geen voorstel gevonden voor dit document.', status: 404 };
    const u = doc.uitlezing;
    const vervalt = /^\d{4}-\d{2}-\d{2}$/.test(invoer.vervalt || '') ? invoer.vervalt : u.vervalt;
    u.bevestigd = true; u.door = ik.naam; u.vervalt = vervalt;
    doc.vervalt = vervalt;
    doc.beoordeling[orgId] = { status: 'gecontroleerd', door: ik.naam, op: vandaag(), notitie: 'Gegevens uit uitlezing bevestigd.' };
    log(data, orgId, ik.naam, `Uitlezing ${doc.id} bevestigd — vervalt ${vervalt}`);
    return { document: docVoorKlant(doc, orgId, data), bewaking: 'Bevestigd door een mens en pas nu opgeslagen. De vervaldatum wordt vanaf nu bewaakt. Of het certificaat echt is, controleer je bij de certificerende instelling — dat zegt de uitlezing niet.' };
  }

  if (actie === 'acties') {
    const mijn = data.dossiers.filter((d) => d.orgId === orgId);
    const acties = data.acties.filter((a) => mijn.some((d) => d.id === a.dossierId))
      .map((a) => ({ ...a, naam: data.leveranciers.find((l) => l.id === mijn.find((d) => d.id === a.dossierId).levId).naam, dagen: dagenTot(a.deadline) }))
      .sort((a, b) => a.deadline.localeCompare(b.deadline));
    return { acties, statussen: ACTIE_STATUS };
  }

  if (actie === 'actie/nieuw' && methode === 'POST') {
    const d = eigen(invoer.dossierId);
    if (!d) return nietGevonden(invoer.dossierId);
    const omschrijving = tekst(invoer.omschrijving, 300);
    if (omschrijving.length < 10) return { fout: 'Omschrijf de actie (minstens tien tekens).', status: 400 };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(invoer.deadline || '')) return { fout: 'Kies een deadline.', status: 400 };
    const prio = ['laag', 'gemiddeld', 'hoog', 'kritiek'].includes(invoer.prioriteit) ? invoer.prioriteit : 'gemiddeld';
    const a = {
      id: volgnummer(data, 'VA-'), dossierId: d.id, omschrijving, categorie: tekst(invoer.categorie, 60) || 'Algemeen', prioriteit: prio,
      verantwoordelijke: tekst(invoer.verantwoordelijke, 80) || d.contact.naam, deadline: invoer.deadline,
      bewijs: tekst(invoer.bewijs, 200) || 'Bewijs dat de maatregel is doorgevoerd', status: 'toegewezen',
      hercontrole: plus(dagenTot(invoer.deadline) + 7), opmerkingen: [],
      bron: invoer.bron && invoer.bron.vraagId ? { vlId: tekst(invoer.bron.vlId, 20), vraagId: tekst(invoer.bron.vraagId, 10) } : null
    };
    data.acties.push(a);
    log(data, orgId, ik.naam, `Verbeteractie ${a.id} aangemaakt`, d.id);
    return { actie: a, bewaking: `Actie ${a.id} vastgelegd en zichtbaar in het portaal van de leverancier. Zonder deze stap blijft een bevinding een voorstel.` };
  }

  if (actie === 'actie/status' && methode === 'POST') {
    const a = data.acties.find((x) => x.id === invoer.id && eigen(x.dossierId));
    if (!a) return { fout: 'Actie niet gevonden.', bewaking: `Gezocht binnen de acties van ${org.naam}.`, status: 404 };
    const status = String(invoer.status || '');
    if (!ACTIE_STATUS.includes(status)) return { fout: 'Onbekende status.', status: 400 };
    if (status === 'afgerond' && !a.bewijsDoc) return { fout: 'Een actie rond je af op bewijs. Er is nog niets aangeleverd — zet hem op "wacht op bewijs".', status: 409 };
    const opmerking = tekst(invoer.opmerking, 400);
    if (status === 'afgewezen' && opmerking.length < 10) return { fout: 'Geef aan waarom het bewijs niet volstaat.', status: 400 };
    const oud = a.status;
    a.status = status;
    if (opmerking) a.opmerkingen.push({ op: vandaag(), door: ik.naam, tekst: opmerking });
    if (status === 'afgewezen') { a.status = 'in uitvoering'; a.bewijsDoc = null; }
    log(data, orgId, ik.naam, `Actie ${a.id}: ${oud} → ${status}`, a.dossierId);
    return { actie: a, bewaking: status === 'afgewezen' ? 'Bewijs afgewezen; de actie staat weer open bij de leverancier, met jouw toelichting.' : `Status ${oud} → ${a.status} vastgelegd in de auditlog.` };
  }

  if (actie === 'model') {
    if (methode === 'POST') {
      const g = invoer.gewichten || {};
      const nieuw = Object.fromEntries(FACTOREN.map((f) => [f.k, Number(g[f.k])]));
      if (Object.values(nieuw).some((x) => !Number.isInteger(x) || x < 0 || x > 100)) return { fout: 'Elk gewicht is een heel getal van 0 tot 100.', status: 400 };
      const som = Object.values(nieuw).reduce((a, b) => a + b, 0);
      if (som !== 100) return { fout: `De gewichten tellen op tot ${som}%, dat moet 100% zijn.`, status: 400 };
      const voor = new Map(data.dossiers.filter((d) => d.orgId === orgId).map((d) => [d.id, [score(d, model), categorie(d, model)]]));
      data.modellen[orgId] = nieuw;
      let gewijzigd = 0;
      for (const d of data.dossiers.filter((x) => x.orgId === orgId)) {
        const [s, c] = voor.get(d.id);
        const ns = score(d, nieuw), nc = categorie(d, nieuw);
        if (s !== ns) {
          gewijzigd++;
          d.historie.unshift({ op: vandaag(), door: ik.naam, score: ns, cat: nc, reden: `Scoringsmodel aangepast: ${s} → ${ns}${c !== nc ? ` (${c} → ${nc})` : ''}.` });
        }
      }
      log(data, orgId, ik.naam, `Scoringsmodel aangepast (${gewijzigd} scores gewijzigd)`);
      return { model: nieuw, factoren: FACTOREN, gewijzigd, bewaking: `Model opgeslagen voor ${org.naam}. ${gewijzigd} dossiers kregen een andere score; bij elk staat het oude en nieuwe getal in de historie.` };
    }
    return { model, factoren: FACTOREN, voorbeelden: data.dossiers.filter((d) => d.orgId === orgId && d.fase !== 'gearchiveerd').map((d) => ({ id: d.id, naam: data.leveranciers.find((l) => l.id === d.levId).naam, f: d.f, override: d.override })) };
  }

  if (actie === 'audit') {
    return { audit: data.audit.filter((x) => x.orgId === orgId).slice(0, 200), bewaking: `Alleen de auditregels van ${org.naam}. Je kunt ze lezen, niet wijzigen of verwijderen — daar is geen route voor.` };
  }

  if (actie === 'rapport') {
    const dossiers = data.dossiers.filter((d) => d.orgId === orgId && d.fase !== 'gearchiveerd');
    const rijen = dossiers.map((d) => rij(data, d));
    const acties = data.acties.filter((a) => dossiers.some((d) => d.id === a.dossierId));
    log(data, orgId, ik.naam, 'Managementrapportage gegenereerd');
    return {
      org, gemaakt: new Date().toISOString(), model, factoren: FACTOREN,
      rijen: rijen.sort((a, b) => b.score - a.score),
      verdeling: Object.fromEntries(CATS.map((c) => [c, rijen.filter((r) => r.cat === c).length])),
      acties: acties.map((a) => ({ ...a, naam: rijen.find((r) => r.id === a.dossierId).naam, dagen: dagenTot(a.deadline) })),
      signaleringen: signaleringen(data, orgId)
    };
  }

  if (actie === 'export') {
    const soort = url.searchParams.get('soort') === 'acties' ? 'acties' : 'leveranciers';
    const dossiers = data.dossiers.filter((d) => d.orgId === orgId);
    let regels;
    if (soort === 'acties') {
      regels = [['Actie', 'Dossier', 'Leverancier', 'Omschrijving', 'Prioriteit', 'Status', 'Deadline', 'Verantwoordelijke']];
      for (const a of data.acties.filter((x) => dossiers.some((d) => d.id === x.dossierId))) {
        const d = dossiers.find((x) => x.id === a.dossierId);
        regels.push([a.id, a.dossierId, data.leveranciers.find((l) => l.id === d.levId).naam, a.omschrijving, a.prioriteit, a.status, a.deadline, a.verantwoordelijke]);
      }
    } else {
      regels = [['Dossier', 'Leverancier', 'KvK', 'Dienst', 'Soort', 'Score', 'Categorie', 'Handmatig', 'Fase', 'Laatste beoordeling', 'Volgende beoordeling', 'Open acties']];
      for (const r of dossiers.map((d) => rij(data, d))) regels.push([r.id, r.naam, r.kvk, r.dienst, r.soort, r.score, r.cat, r.override ? 'ja' : 'nee', r.fase, r.laatste || '', r.volgende || '', r.openActies]);
    }
    log(data, orgId, ik.naam, `Export ${soort} (${regels.length - 1} regels)`);
    // puntkomma's en een BOM: dan opent Excel hem in Nederland meteen goed
    const csv = '﻿' + regels.map((r) => r.map(csvCel).join(';')).join('\r\n');
    res.writeHead(200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${soort}-${vandaag()}.csv"`,
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff'
    }).end(csv);
    return undefined;
  }

  return { fout: 'Onbekende actie.', status: 404 };
}

function nodigUit(data, d, ik, model) {
  const niveau = score(d, model) >= 30 ? 'volledig' : 'basis';
  const vl = { id: volgnummer(data, 'VL-'), dossierId: d.id, niveau, status: 'uitgenodigd', verstuurd: vandaag(), ingediend: null, antwoorden: {} };
  data.vragenlijsten = data.vragenlijsten.filter((v) => !(v.dossierId === d.id && v.status === 'beoordeeld' && !v.antwoorden));
  data.vragenlijsten.push(vl);
  d.fase = 'vragenlijst uitstaand';
  log(data, d.orgId, ik.naam, `Uitnodiging vragenlijst (${niveau}) verstuurd`, d.id);
  return { id: vl.id, niveau, aantal: vragenVoor(data, vl).length };
}

/* ================= leveranciersportaal ================= */

function leverancier({ actie, methode, invoer, data, url, ik }) {
  const lev = data.leveranciers.find((l) => l.id === ik.levId);
  const wie = `${ik.naam} (leverancier)`;
  const orgNaam = (id) => (data.organisaties.find((o) => o.id === id) || {}).naam;
  const relaties = data.dossiers.filter((d) => d.levId === lev.id && d.fase !== 'gearchiveerd');
  const eigenVl = (id) => {
    const vl = data.vragenlijsten.find((v) => v.id === id);
    return vl && relaties.some((d) => d.id === vl.dossierId) ? vl : null;
  };
  const weiger = (id) => ({ fout: `Vragenlijst ${tekst(id, 20)} niet gevonden.`, bewaking: `Gezocht tussen de vragenlijsten van ${lev.naam}. Die van andere leveranciers bestaan voor jou niet.`, status: 404 });

  if (actie === 'overzicht') {
    return {
      leverancier: lev,
      relaties: relaties.map((d) => {
        const vl = data.vragenlijsten.filter((v) => v.dossierId === d.id).sort((a, b) => (b.verstuurd || '').localeCompare(a.verstuurd || ''))[0];
        return {
          dossierId: d.id, orgId: d.orgId, klant: orgNaam(d.orgId), dienst: d.dienst,
          vragenlijst: vl ? { id: vl.id, status: vl.status, verstuurd: vl.verstuurd, ingediend: vl.ingediend, niveau: vl.niveau, ...(vl.antwoorden ? voortgang(data, vl) : {}) } : null,
          openActies: data.acties.filter((a) => a.dossierId === d.id && OPEN(a)).length
        };
      }),
      documenten: data.documenten.filter((x) => x.levId === lev.id).map((x) => ({
        id: x.id, naam: x.naam, categorie: x.categorie, grootte: x.grootte, geupload: x.geupload, vervalt: x.vervalt,
        status: x.status || null, scan: x.scan || null, gedeeldMet: x.gedeeldMet,
        oordeel: Object.fromEntries(x.gedeeldMet.map((o) => [o, x.beoordeling[o] ? x.beoordeling[o].status : 'nieuw']))
      })),
      acties: data.acties.filter((a) => relaties.some((d) => d.id === a.dossierId)).map((a) => ({
        id: a.id, klant: orgNaam(relaties.find((d) => d.id === a.dossierId).orgId), omschrijving: a.omschrijving, prioriteit: a.prioriteit,
        deadline: a.deadline, dagen: dagenTot(a.deadline), bewijs: a.bewijs, status: a.status, bewijsDoc: a.bewijsDoc || null, opmerkingen: a.opmerkingen
      })),
      klanten: [...new Set(relaties.map((d) => d.orgId))].map((id) => ({ id, naam: orgNaam(id) })),
      bewaking: `Alles van ${lev.naam}, bij ${relaties.length} opdrachtgevers. Risicoscores en interne notities van die opdrachtgevers stuurt de server niet mee.`
    };
  }

  if (actie === 'vragenlijst') {
    const id = url.searchParams.get('id');
    const vl = eigenVl(id);
    if (!vl) return weiger(id);
    const d = relaties.find((x) => x.id === vl.dossierId);
    // eerdere antwoorden van deze leverancier zelf, uit andere vragenlijsten
    const eerder = data.vragenlijsten.filter((v) => v.id !== vl.id && v.antwoorden && ['ingediend', 'beoordeeld'].includes(v.status) && relaties.some((r) => r.id === v.dossierId));
    const vragen = vragenVoor(data, vl).map((v) => {
      let suggestie = null;
      for (const e of eerder) {
        const a = e.antwoorden[v.id];
        if (!leeg(a)) {
          suggestie = { waarde: a.waarde, toelichting: a.toelichting, bron: `Jouw antwoord aan ${orgNaam(relaties.find((r) => r.id === e.dossierId).orgId)}, ingediend op ${e.ingediend}` };
          break;
        }
      }
      if (v.type === 'document') {
        const doc = data.documenten.find((x) => x.levId === lev.id && x.categorie === v.categorie && !x.status);
        if (doc) suggestie = { waarde: doc.id, toelichting: '', bron: `Jouw document ${doc.naam}, geüpload op ${doc.geupload}` };
      }
      return { ...v, antwoord: (vl.antwoorden || {})[v.id] || null, suggestie };
    });
    return {
      vragenlijst: { id: vl.id, status: vl.status, niveau: vl.niveau, verstuurd: vl.verstuurd, ingediend: vl.ingediend, klant: orgNaam(d.orgId), orgId: d.orgId, dienst: d.dienst },
      vragen, voortgang: voortgang(data, vl),
      documenten: data.documenten.filter((x) => x.levId === lev.id && !x.status).map((x) => ({ id: x.id, naam: x.naam, categorie: x.categorie, gedeeld: x.gedeeldMet.includes(d.orgId) })),
      bewaking: `Toegestaan: ${vl.id} is aan ${lev.naam} gericht. Voorstellen komen uit je eigen eerdere antwoorden — ${orgNaam(d.orgId)} ziet ze pas als jij ze overneemt en indient.`
    };
  }

  if (actie === 'antwoord' && methode === 'POST') {
    const vl = eigenVl(invoer.id);
    if (!vl) return weiger(invoer.id);
    if (vl.status !== 'uitgenodigd') return { fout: 'Deze vragenlijst is al ingediend en kan niet meer worden gewijzigd.', status: 409 };
    const v = vragenVoor(data, vl).find((x) => x.id === invoer.vraagId);
    if (!v) return { fout: 'Onbekende vraag.', status: 400 };
    let w = invoer.waarde;
    if (v.type === 'janee' && w != null && !['ja', 'nee', 'gedeeltelijk', 'nvt'].includes(w)) return { fout: 'Kies ja, nee, gedeeltelijk of niet van toepassing.', status: 400 };
    if (v.type === 'een' && w != null && w !== '' && !v.opties.includes(w)) return { fout: 'Kies een van de opties.', status: 400 };
    if (v.type === 'meer') w = Array.isArray(w) ? w.filter((x) => v.opties.includes(x)) : [];
    if (v.type === 'getal') { if (w === '' || w == null) w = null; else { w = Number(w); if (!Number.isFinite(w) || w < 0 || w > 10000) return { fout: 'Vul een getal in.', status: 400 }; } }
    if (v.type === 'datum' && w && !/^\d{4}-\d{2}-\d{2}$/.test(w)) return { fout: 'Vul een geldige datum in.', status: 400 };
    if (v.type === 'tekst') w = tekst(w, 1000);
    if (v.type === 'document' && w) {
      const doc = data.documenten.find((x) => x.id === w && x.levId === lev.id && !x.status);
      if (!doc) return { fout: 'Dat document is niet van jou of nog niet vrijgegeven.', status: 400 };
      const orgId = relaties.find((r) => r.id === vl.dossierId).orgId;
      if (!doc.gedeeldMet.includes(orgId)) doc.gedeeldMet.push(orgId);
    }
    vl.antwoorden[v.id] = { waarde: w, toelichting: tekst(invoer.toelichting, 1000) };
    return { voortgang: voortgang(data, vl), antwoord: vl.antwoorden[v.id], bewaking: 'Concept opgeslagen. Je opdrachtgever ziet niets tot je indient.' };
  }

  if (actie === 'indienen' && methode === 'POST') {
    const vl = eigenVl(invoer.id);
    if (!vl) return weiger(invoer.id);
    if (vl.status !== 'uitgenodigd') return { fout: 'Deze vragenlijst is al ingediend.', status: 409 };
    const vragen = vragenVoor(data, vl);
    const open = vragen.filter((v) => leeg(vl.antwoorden[v.id]) && v.type !== 'document');
    const zonderUitleg = vragen.filter((v) => v.type === 'janee' && ['nee', 'gedeeltelijk'].includes((vl.antwoorden[v.id] || {}).waarde) && tekst((vl.antwoorden[v.id] || {}).toelichting).length < 5);
    if (open.length || zonderUitleg.length) {
      return { fout: (open.length ? `Nog ${open.length} vragen open. ` : '') + (zonderUitleg.length ? `Bij ${zonderUitleg.length} keer "nee" of "gedeeltelijk" ontbreekt een toelichting.` : ''), open: open.map((v) => v.id), zonderUitleg: zonderUitleg.map((v) => v.id), status: 400 };
    }
    const d = relaties.find((r) => r.id === vl.dossierId);
    vl.status = 'ingediend';
    vl.ingediend = vandaag();
    d.fase = 'beoordeling open';
    log(data, d.orgId, wie, `Vragenlijst ${vl.id} ingediend`, d.id);
    return { vragenlijst: { id: vl.id, status: vl.status }, bewaking: `Ingediend bij ${orgNaam(d.orgId)} en vergrendeld. Vanaf nu kan alleen de opdrachtgever het dossier verder brengen.` };
  }

  if (actie === 'upload' && methode === 'POST') {
    const naam = tekst(invoer.naam, 120).replace(/[\\/:*?"<>|]/g, '_');
    const ext = (naam.split('.').pop() || '').toLowerCase();
    const grootte = Number(invoer.grootte) || 0;
    if (!naam || !TOEGESTAAN.includes(ext)) return { fout: `Alleen ${TOEGESTAAN.join(', ')} zijn toegestaan.`, bewaking: `Geweigerd op extensie (.${ext || '?'}). In productie wordt daarnaast de echte inhoud gecontroleerd, niet alleen de naam.`, status: 400 };
    if (grootte <= 0 || grootte > MAX_BYTES) return { fout: 'Een bestand mag maximaal 25 MB zijn.', status: 400 };
    const categorie = DOC_CATS.includes(invoer.categorie) ? invoer.categorie : 'Overig bewijsstuk';
    const delen = [];
    let reden = '';
    if (invoer.vlId) {
      const vl = eigenVl(invoer.vlId);
      if (!vl) return weiger(invoer.vlId);
      delen.push(relaties.find((r) => r.id === vl.dossierId).orgId);
      reden = ` Gedeeld met ${orgNaam(delen[0])} omdat je het bij hun vragenlijst toevoegt.`;
    }
    const doc = {
      id: volgnummer(data, 'D-'), levId: lev.id, naam, categorie, grootte, geupload: vandaag(),
      vervalt: /^\d{4}-\d{2}-\d{2}$/.test(invoer.vervalt || '') ? invoer.vervalt : null,
      gedeeldMet: delen, beoordeling: {}, uitlezing: null, status: 'quarantaine', scanKlaar: Date.now() + 4000
    };
    data.documenten.push(doc);
    return { document: { id: doc.id, naam, status: 'quarantaine' }, bewaking: `In quarantaine gezet voor een malwarescan; pas daarna kan iemand hem openen.${reden || ' Nog met niemand gedeeld.'}` };
  }

  if (actie === 'delen' && methode === 'POST') {
    const doc = data.documenten.find((x) => x.id === invoer.docId && x.levId === lev.id);
    if (!doc) return { fout: 'Document niet gevonden.', bewaking: `Alleen documenten van ${lev.naam} kun je delen.`, status: 404 };
    if (doc.status) return { fout: 'Dit document is nog niet vrijgegeven na de scan.', status: 409 };
    const orgId = String(invoer.orgId || '');
    if (!relaties.some((r) => r.orgId === orgId)) return { fout: 'Je kunt alleen delen met je eigen opdrachtgevers.', bewaking: 'Geweigerd: geen leveranciersrelatie met die organisatie.', status: 403 };
    if (invoer.aan) { if (!doc.gedeeldMet.includes(orgId)) doc.gedeeldMet.push(orgId); }
    else doc.gedeeldMet = doc.gedeeldMet.filter((o) => o !== orgId);
    log(data, orgId, wie, `${lev.naam} ${invoer.aan ? 'deelde' : 'trok het delen in van'} ${doc.categorie.toLowerCase()} ${doc.id}`, (relaties.find((r) => r.orgId === orgId) || {}).id);
    return { gedeeldMet: doc.gedeeldMet, bewaking: invoer.aan ? `${orgNaam(orgId)} kan ${doc.naam} nu inzien. Dat staat in hun auditlog.` : `${orgNaam(orgId)} kan ${doc.naam} niet meer inzien. Hun eerdere oordeel blijft wel in hun historie.` };
  }

  if (actie === 'bewijs' && methode === 'POST') {
    const a = data.acties.find((x) => x.id === invoer.actieId && relaties.some((d) => d.id === x.dossierId));
    if (!a) return { fout: 'Actie niet gevonden.', bewaking: `Alleen acties die aan ${lev.naam} zijn toegewezen.`, status: 404 };
    if (!OPEN(a) || a.status === 'ter controle') return { fout: `Deze actie staat op "${a.status}".`, status: 409 };
    const doc = data.documenten.find((x) => x.id === invoer.docId && x.levId === lev.id && !x.status);
    if (!doc) return { fout: 'Kies een document van jezelf dat de scan heeft doorstaan.', status: 400 };
    const d = relaties.find((r) => r.id === a.dossierId);
    if (!doc.gedeeldMet.includes(d.orgId)) doc.gedeeldMet.push(d.orgId);
    a.bewijsDoc = doc.id;
    a.status = 'ter controle';
    const opm = tekst(invoer.opmerking, 400);
    a.opmerkingen.push({ op: vandaag(), door: ik.naam, tekst: opm || `Bewijs aangeleverd: ${doc.naam}` });
    log(data, d.orgId, wie, `Bewijs aangeleverd bij ${a.id}`, d.id);
    return { bewaking: `Bewijs gekoppeld en met ${orgNaam(d.orgId)} gedeeld. De actie staat nu ter controle bij hen.` };
  }

  return { fout: 'Onbekende actie.', status: 404 };
}
