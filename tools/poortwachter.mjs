// De poortwachter.
//
// In zeven dagen kwamen er 5302 verzoeken binnen, waarvan er 3159 een 404
// kregen. Dat was geen bezoek: dat waren geautomatiseerde inbraakpogingen die
// een lijstje afgaan — /.env, /.git/config, /.aws/credentials, /wp-config.php,
// /secrets.json. Ze vonden niets, want de server geeft alleen uit wat op een
// lijst staat. Maar ze kosten wel rekentijd, ze vervuilen je cijfers, en de
// sitescan is voor zo'n programma een gratis meetdienst.
//
// Drie maatregelen, in volgorde van hoe grof ze zijn:
//
//  1. Wie herhaald naar iets vraagt dat deze site nooit gehad heeft, mag een
//     uur niet meer binnen. Niet elke 404 telt: een verwijderde projectpagina
//     blijft gewoon een 404 zonder gevolgen, anders zou Google zichzelf
//     buitensluiten door een oud adres opnieuw op te halen.
//
//  2. De sitescan vraagt om een bewijsje dat je de contactpagina echt geopend
//     hebt. Dat bewijs is een kort geldig koekje dat de server meegeeft bij
//     die pagina. Een bezoeker merkt er niets van; een programma dat zomaar
//     /api/scan aanroept heeft het niet.
//
//  3. En er zit een dak op: zoveel scans per bezoeker per dag, en zoveel voor
//     de hele site per dag. Ook als iemand met honderd adressen tegelijk komt.
//
// Wat hier NIET gebeurt: zoekmachines weren. Google, Bing en de rest vragen
// alleen naar pagina's die echt bestaan, dus ze lopen geen van deze regels in.
// Dat is met opzet — die moeten er juist in.
import crypto from 'node:crypto';

/* Het geheim waarmee de bewijsjes worden ondertekend. Vers bij elke start:
   er hoeft niets voor ingesteld te worden, en een herstart maakt hooguit de
   bewijsjes van dat moment ongeldig. Die zijn binnen twee uur toch verlopen. */
const GEHEIM = crypto.randomBytes(32);

const MINUUT = 60 * 1000;
const UUR = 60 * MINUUT;

/* ---------- 1. de strafbank ---------- */

const VENSTER = 10 * MINUUT;    // waarbinnen de pogingen geteld worden
const GRENS = 8;                // zoveel verdachte verzoeken mag je doen
const STRAF = UUR;              // en dan ben je zo lang niet welkom

const pogingen = new Map();     // ip -> [tijdstip, ...]
const strafbank = new Map();    // ip -> tot wanneer

/* Paden die deze site nooit gehad heeft. Alles wat echt bestaat of ooit
   bestaan heeft zit onder deze mappen; een verwijderd project blijft dus een
   gewone 404 en kost niemand een strafpunt. */
const BEKEND = ['werk/', 'img/', 'contact/', 'beheer/', 'herbstreatment'];

export function verdacht(rel) {
  const pad = String(rel || '').replace(/\\/g, '/');
  if (pad === 'index.html' || pad === 'robots.txt' || pad === 'sitemap.xml') return false;
  if (pad.startsWith('.well-known/')) return false;   // certificaten en dergelijke
  return !BEKEND.some((b) => pad.startsWith(b));
}

export function vanIP(req) {
  const doorgegeven = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return doorgegeven || req.socket.remoteAddress || 'onbekend';
}

/** Zit dit adres in de strafbank? Zo ja, handel het verzoek hier af. */
export function geweerd(req, res) {
  const ip = vanIP(req);
  const tot = strafbank.get(ip);
  if (!tot) return false;
  if (Date.now() > tot) { strafbank.delete(ip); return false; }

  // Kort antwoord, geen bestand van schijf, geen pagina opbouwen. Precies
  // genoeg zodat een mens die hier per ongeluk belandt weet wat er is.
  res.writeHead(403, {
    'content-type': 'text/plain; charset=utf-8',
    'retry-after': String(Math.ceil((tot - Date.now()) / 1000)),
    'cache-control': 'no-store'
  }).end('Te veel verzoeken naar adressen die hier niet bestaan. Over een uur mag het weer.\n');
  tellen.geweerd++;
  return true;
}

/** Een verzoek naar iets dat hier nooit geweest is. */
export function strafpunt(req, rel) {
  if (!verdacht(rel)) return;
  const ip = vanIP(req);
  const nu = Date.now();
  const eerder = (pogingen.get(ip) || []).filter((t) => nu - t < VENSTER);
  eerder.push(nu);
  pogingen.set(ip, eerder);
  tellen.verdacht++;

  if (eerder.length >= GRENS) {
    strafbank.set(ip, nu + STRAF);
    pogingen.delete(ip);
    tellen.straffen++;
    console.log(`poortwachter: ${ip} een uur geweerd na ${GRENS} verzoeken naar niet-bestaande adressen`);
  }
  if (pogingen.size > 5000) pogingen.clear();
  if (strafbank.size > 5000) strafbank.clear();
}

/* ---------- 2. het bewijsje voor de sitescan ---------- */

const BEWIJS_GELDIG = 2 * UUR;
const BEWIJS_MINIMAAL = 1500;   // wie binnen anderhalve seconde al scant, typt niet

const b64 = (b) => Buffer.from(b).toString('base64url');

function tekenen(tijd, ip) {
  return crypto.createHmac('sha256', GEHEIM).update(tijd + '|' + ip).digest('base64url');
}

/** Meegeven bij de contactpagina. Pad is /api/scan, dus de browser stuurt het
 *  alleen daarheen terug en nergens anders. */
export function bewijsZetten(req, res, koppen) {
  const ip = vanIP(req);
  const tijd = String(Date.now());
  const veilig = String(req.headers['x-forwarded-proto'] || '').includes('https');
  koppen['set-cookie'] =
    `bewijs=${b64(tijd)}.${tekenen(tijd, ip)}; Path=/api/scan; Max-Age=${BEWIJS_GELDIG / 1000};` +
    ` HttpOnly; SameSite=Strict${veilig ? '; Secure' : ''}`;
  return koppen;
}

function bewijsLezen(req) {
  const rauw = String(req.headers.cookie || '');
  const stuk = rauw.split(';').map((s) => s.trim()).find((s) => s.startsWith('bewijs='));
  return stuk ? stuk.slice(7) : '';
}

function bewijsGoed(req) {
  const koekje = bewijsLezen(req);
  if (!koekje.includes('.')) return false;
  const [deel, handtekening] = koekje.split('.');
  let tijd;
  try { tijd = Buffer.from(deel, 'base64url').toString('utf8'); } catch { return false; }
  if (!/^\d+$/.test(tijd)) return false;

  const verwacht = Buffer.from(tekenen(tijd, vanIP(req)), 'utf8');
  const gekregen = Buffer.from(handtekening, 'utf8');
  if (verwacht.length !== gekregen.length) return false;
  if (!crypto.timingSafeEqual(verwacht, gekregen)) return false;

  const oud = Date.now() - Number(tijd);
  return oud >= BEWIJS_MINIMAAL && oud <= BEWIJS_GELDIG;
}

/* Een bezoeker die koekjes heeft uitgezet krijgt geen bewijs. Die willen we
   niet buitensluiten, dus er is een tweede deur: het verzoek moet dan wel van
   onze eigen contactpagina komen. Die twee koppen zet een browser zelf en
   kunnen vanuit een pagina niet vervalst worden — een los programma kan ze wel
   meesturen, en daarom hoort bij die deur een krappere limiet. */
function vanOnzePagina(req) {
  const vanaf = String(req.headers['sec-fetch-site'] || '');
  const verwijzer = String(req.headers.referer || '');
  return vanaf === 'same-origin' && /\/contact\/?($|[?#])/.test(verwijzer);
}

/* ---------- 3. het dak ---------- */

const PER_IP_VENSTER = 10 * MINUUT;
const PER_IP_MAX = 12;          // met bewijs
const KRAP_MAX = 4;             // zonder bewijs, wel vanaf onze eigen pagina
const PER_IP_PER_DAG = 40;
const HELE_SITE_PER_DAG = 400;

const scans = new Map();        // ip -> [tijdstip, ...] van vandaag
let dagTeller = 0;
let dagStart = Date.now();

const tellen = { verdacht: 0, straffen: 0, geweerd: 0, scans: 0, scansGeweigerd: 0 };

function nieuweDag() {
  if (Date.now() - dagStart < 24 * UUR) return;
  dagStart = Date.now();
  dagTeller = 0;
  scans.clear();
}

/**
 * Mag dit adres nu scannen?
 * @returns {{mag: true} | {mag: false, reden: string, status: number}}
 */
export function magScannen(req) {
  nieuweDag();
  const ip = vanIP(req);
  const nu = Date.now();

  const metBewijs = bewijsGoed(req);
  if (!metBewijs && !vanOnzePagina(req)) {
    tellen.scansGeweigerd++;
    return {
      mag: false,
      status: 403,
      reden: 'Open de contactpagina in je browser en start de scan daarvandaan. ' +
        'Lukt het daar ook niet, dan staan koekjes uit — mail me dan even, dan kijk ik mee.'
    };
  }

  if (dagTeller >= HELE_SITE_PER_DAG) {
    tellen.scansGeweigerd++;
    return { mag: false, status: 429, reden: 'De scan is vandaag te vaak gebruikt. Morgen kan het weer.' };
  }

  const vandaag = scans.get(ip) || [];
  if (vandaag.length >= PER_IP_PER_DAG) {
    tellen.scansGeweigerd++;
    return { mag: false, status: 429, reden: 'Je hebt er vandaag al veel gedaan. Morgen mag het weer.' };
  }

  const recent = vandaag.filter((t) => nu - t < PER_IP_VENSTER);
  const grens = metBewijs ? PER_IP_MAX : KRAP_MAX;
  if (recent.length >= grens) {
    tellen.scansGeweigerd++;
    return { mag: false, status: 429, reden: 'Je hebt er net een paar achter elkaar gedaan. Over tien minuten mag het weer.' };
  }

  vandaag.push(nu);
  scans.set(ip, vandaag);
  dagTeller++;
  tellen.scans++;
  if (scans.size > 5000) scans.clear();
  return { mag: true };
}

/** Voor een overzicht later: wat heeft de poortwachter vandaag gedaan. */
export function cijfers() {
  return {
    ...tellen,
    nuGeweerd: strafbank.size,
    scansVandaag: dagTeller,
    sindsUren: Math.round((Date.now() - dagStart) / UUR * 10) / 10
  };
}
