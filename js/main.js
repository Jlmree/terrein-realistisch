// Verbindt kaart, data, 3D-weergave en bediening.
import { maakKaart } from './kaart.js';
import { haalHoogte, vulGaten, haalLuchtfoto, haalGebouwen, haalTerreintypen } from './data/ophalen.js';
import * as cache from './data/cache.js';
import { haalEuropa } from './data/europa.js';
import { Viewer } from './scene/viewer.js';
import { KWALITEIT, isMobiel, huidigeKwaliteit, huidigeWind, huidigeVersterking } from './kwaliteit.js';
import { Lopen } from './lopen.js';
import { zonnestand, nlTijd, nuInNederland, uurTekst, opEnOnder } from './zon.js';
import { convergentie, naarMGRS, vanRD, lokaal } from './geo.js';
import { download, exporteerGlb } from './export.js';
import { Verdediging } from './verdediging.js';

const $ = id => document.getElementById(id);

// Na een update kan de browser nog de oude pagina uit zijn geheugen tonen terwijl de code al
// nieuw is. Dan ontbreken er onderdelen: haal alles eenmalig vers op.
if (!$('vizier') && !sessionStorage.getItem('tr-ververst')) {
  sessionStorage.setItem('tr-ververst', '1');
  await Promise.all([location.pathname, 'css/stijl.css'].map(u => fetch(u, { cache: 'reload' })));
  location.reload();
  await new Promise(() => {});
}
if ($('vizier')) sessionStorage.removeItem('tr-ververst');

const STAPPEN = [
  ['hoogte', 'Hoogte (AHN)'],
  ['luchtfoto', 'Luchtfoto'],
  ['gebouwen', 'Gebouwen (3DBAG)'],
  ['terreintypen', 'Terreintypen (BGT)'],
  ['terrein', 'Terrein opbouwen'],
  ['objecten', 'Objecten plaatsen']
];

let viewer = null;
let gebied = null;
let bezig = false;
let lopen = null;
let spel = null;

const kaart = maakKaart(g => laad(g));

// --- Laadbalk ---------------------------------------------------------------
function maakLaadlijst() {
  $('laadStappen').replaceChildren(...STAPPEN.map(([id, naam]) => {
    const li = document.createElement('li');
    li.id = `stap-${id}`;
    li.append(Object.assign(document.createElement('span'), { textContent: naam }), document.createElement('span'));
    return li;
  }));
  $('laadbalk').value = 0;
  $('laadFout').hidden = $('laadSluit').hidden = true;
}

function meld(id, status, detail) {
  const li = $(`stap-${id}`);
  if (status) li.className = status;
  li.lastChild.textContent = status === 'klaar' ? '✓' : detail ?? (status === 'bezig' ? '…' : '');
  $('laadbalk').value = document.querySelectorAll('#laadStappen li.klaar').length / STAPPEN.length * 100;
}

async function stap(id, werk) {
  meld(id, 'bezig');
  const uit = await werk(d => meld(id, null, d));
  meld(id, 'klaar');
  return uit;
}

async function haalData(g, kwaliteit) {
  const sleutel = cache.sleutel(g, kwaliteit);
  const bewaard = await cache.lees(sleutel);
  if (bewaard) {
    for (const id of ['hoogte', 'luchtfoto', 'gebouwen', 'terreintypen']) meld(id, 'klaar');
    return bewaard;
  }
  const q = KWALITEIT[kwaliteit];
  // 0,5 m bij kleine gebieden, grover bij grote
  const n = Math.min(Math.round(g.maat * 2), q.segmenten + 1);
  const europees = async () => {
    const data = await haalEuropa(g, n, Math.min(q.foto, 2048), stap);
    await cache.bewaar(sleutel, data);
    return data;
  };
  if (g.europa) return europees();
  const [hoogte, foto, gebouwen, typen] = await Promise.all([
    stap('hoogte', async () => {
      const [dtm, dsm] = await Promise.all([haalHoogte(g, 'dtm_05m', n), haalHoogte(g, 'dsm_05m', n)]);
      const ruw = Float32Array.from(dtm);
      vulGaten(dtm, n);
      for (let i = 0; i < dsm.length; i++) if (Number.isNaN(dsm[i])) dsm[i] = dtm[i];
      return { dtm, dsm, ruw };
    }),
    stap('luchtfoto', () => haalLuchtfoto(g, q.foto)),
    stap('gebouwen', m => haalGebouwen(g, m)),
    stap('terreintypen', m => haalTerreintypen(g, m).catch(e => { console.warn(e); return null; }))
  ]);
  // Net over de grens: geen Nederlandse hoogte en geen BGT, dan de Europese bronnen.
  if (typen && !typen.length && hoogte.ruw.every(Number.isNaN)) {
    g.europa = true;
    g.cx = g.cy = 0;
    maakLaadlijst();
    return europees();
  }
  const data = {
    ...g, n, dtm: hoogte.dtm, dsm: hoogte.dsm, foto, gebouwen,
    typen: typen && typen.filter(t => t.laag !== 'brug'),
    bruggen: typen?.filter(t => t.laag === 'brug') ?? []
  };
  // alleen volledige resultaten bewaren
  if (typen && gebouwen.lod22) await cache.bewaar(sleutel, data);
  return data;
}

async function laad(g) {
  if (bezig) return;
  bezig = true;
  gebied = g;
  maakLaadlijst();
  $('laden').hidden = false;
  try {
    const kwaliteit = huidigeKwaliteit();
    const data = await haalData(g, kwaliteit);
    if (data.bron === 'europa') Object.assign(g, { europa: true, cx: 0, cy: 0 });
    $('bron').textContent = data.bron === 'europa'
      ? '© OpenStreetMap-bijdragers · OpenFreeMap · © OpenMapTiles · Terrain Tiles (Mapzen) · Sentinel-2 cloudless 2016 by EOX (CC BY 4.0)'
      : '© Kadaster / PDOK · AHN · 3DBAG (TU Delft, CC BY 4.0)';
    $('kaartScherm').hidden = true;
    $('scherm3d').hidden = false;
    if (!viewer) viewer = new Viewer($('canvas3d'), kwaliteit);
    else if (viewer.kwaliteitNaam !== kwaliteit) viewer.zetKwaliteit(kwaliteit);
    lopen ??= new Lopen(viewer, $('joystick'), $('knuppel'));
    spel ??= new Verdediging(viewer);
    stopSpel();
    zetLopen(false);
    viewer.stop();
    viewer.pasMaat();
    await viewer.bouw(data, meld);
    zetTijd();
    $('loopKnop').hidden = false;
    $('lijnTekst').textContent = `Hoogtelijnen (om de ${String(viewer.lijnAfstand).replace('.', ',')} m)`;
    viewer.lijnen.value = $('hoogtelijnen').checked ? 1 : 0;
    viewer.artillerie.geluid.aan = $('geluid').checked;
    $('doelTekst').textContent = 'Tik op het terrein om te vuren.';
    viewer.start();
    $('laden').hidden = true;
    window.__viewer = viewer;
  } catch (e) {
    console.error(e);
    $('laadFout').textContent = e.name === 'Error' ? e.message : `Er ging iets mis bij het opbouwen: ${e.message}`;
    $('laadFout').hidden = $('laadSluit').hidden = false;
  } finally {
    bezig = false;
  }
}

function zetLopen(aan) {
  lopen?.zet(aan);
  $('loopKnop').classList.toggle('actief', aan);
  $('loopKnop').textContent = aan ? 'Stop lopen' : 'Loopmodus';
}
$('loopKnop').addEventListener('click', e => { zetLopen(!lopen.actief); e.target.blur(); });

function naarKaart() {
  stopSpel();
  zetLopen(false);
  viewer?.stop();
  $('scherm3d').hidden = $('laden').hidden = true;
  $('kaartScherm').hidden = false;
  kaart.verversen();
}

// --- Tijd en zon ------------------------------------------------------------
const nu = nuInNederland();
$('datum').value = nu.dag;
// start overdag, ook als het nu donker is
$('uur').value = nu.uur > 11 && nu.uur < 15 ? nu.uur : 13;
let tijdGepland = false;

function zetTijd() {
  const dag = $('datum').value || nu.dag;
  const uur = Number($('uur').value);
  $('uurTekst').textContent = uurTekst(uur);
  if (!viewer?.data) return;
  const { hoogte, azimut } = zonnestand(nlTijd(dag, uur), gebied.lat, gebied.lon);
  viewer.licht.zetZon(hoogte, azimut - (gebied.europa ? 0 : convergentie(gebied.lat, gebied.lon)) * Math.PI / 180);
  const { op, onder } = opEnOnder(dag, gebied.lat, gebied.lon);
  $('zonInfo').textContent = `Zon op ${op == null ? '–' : uurTekst(op)} · onder ${onder == null ? '–' : uurTekst(onder)} · ${Math.round(hoogte * 180 / Math.PI)}°${gebied.europa ? ' · NL-tijd' : ''}${viewer.factor > 1 ? ` · hoogte ${String(viewer.factor).replace('.', ',')}×` : ''}`;
}

function planTijd() {
  if (tijdGepland) return;
  tijdGepland = true;
  requestAnimationFrame(() => { tijdGepland = false; zetTijd(); });
}
$('uur').addEventListener('input', planTijd);
$('datum').addEventListener('change', planTijd);
zetTijd();

// --- Knoppen ----------------------------------------------------------------
$('terug').addEventListener('click', naarKaart);
$('laadSluit').addEventListener('click', naarKaart);
$('instelKnop').addEventListener('click', () => { $('instellingen').hidden = !$('instellingen').hidden; });
$('kwaliteit').value = huidigeKwaliteit();
$('kwaliteit').addEventListener('change', e => {
  localStorage.setItem('tr-kwaliteit', e.target.value);
  $('instellingen').hidden = true;
  laad(gebied); // detailniveau van data en objecten opnieuw opbouwen
});
$('hoogteKeuze').value = huidigeVersterking();
$('hoogteKeuze').addEventListener('change', e => {
  localStorage.setItem('tr-hoogte', e.target.value);
  $('instellingen').hidden = true;
  laad(gebied);
});
$('hoogtelijnen').addEventListener('change', e => { viewer.lijnen.value = e.target.checked ? 1 : 0; });
$('wind').value = huidigeWind();
$('wind').addEventListener('input', e => {
  localStorage.setItem('tr-wind', e.target.value);
  viewer?.water?.zetWind(Number(e.target.value));
});
$('maquette').addEventListener('change', e => viewer.zetMaquette(e.target.checked));
$('mist').addEventListener('change', e => viewer.licht.zetMist(e.target.checked));
$('dof').addEventListener('change', e => viewer.zetDof(e.target.checked));

const bestandsnaam = ext => `terrein-${naarMGRS(gebied.lat, gebied.lon).replace(/ /g, '')}-${gebied.maat}m.${ext}`;
$('screenshot').addEventListener('click', async () => download(await viewer.screenshot(), bestandsnaam('png')));
$('exporteer').addEventListener('click', async e => {
  const knop = e.target;
  knop.disabled = true;
  knop.textContent = 'Exporteren…';
  try {
    await exporteerGlb(viewer, bestandsnaam('glb'));
  } catch (err) {
    console.error(err);
    alert(`Exporteren mislukt: ${err.message}`);
  }
  knop.disabled = false;
  knop.textContent = 'Export .glb';
});

// --- Artillerie -------------------------------------------------------------
$('artKnop').addEventListener('click', () => {
  const aan = $('vuurPaneel').hidden;
  $('vuurPaneel').hidden = !aan;
  $('artKnop').classList.toggle('actief', aan);
  $('instellingen').hidden = true;
});
$('geluid').addEventListener('change', e => { if (viewer) viewer.artillerie.geluid.aan = e.target.checked; });
// bommen vallen in een reeks van hooguit acht
$('munitie').addEventListener('change', e => {
  const bom = e.target.value.startsWith('mk');
  const namen = bom ? ['1 bom', 'Reeks van 4', 'Reeks van 8'] : ['1 schot', '6 granaten', '18 granaten'];
  const waarden = bom ? [1, 4, 8] : [1, 6, 18];
  [...$('salvo').options].forEach((o, i) => { o.textContent = namen[i]; o.value = waarden[i]; });
});
$('wisInslagen').addEventListener('click', () => laad(gebied));

function mgrsVan(punt) {
  const p = gebied.europa
    ? (([lon, lat]) => ({ lat, lon }))(lokaal(gebied.lat, gebied.lon).inverse([punt.x, -punt.z]))
    : vanRD(gebied.cx + punt.x, gebied.cy - punt.z);
  return naarMGRS(p.lat, p.lon);
}

// Een korte tik (geen sleep- of knijpbeweging) is een vuuropdracht.
let tik = null;
$('canvas3d').addEventListener('pointerdown', e => {
  tik = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
});
$('canvas3d').addEventListener('pointermove', e => {
  if (tik && e.isPrimary && Math.hypot(e.clientX - tik.x, e.clientY - tik.y) > 24) opnieuwMikken();
});
$('canvas3d').addEventListener('pointerup', e => {
  const begin = tik;
  tik = null;
  if (!begin || !e.isPrimary || ($('vuurPaneel').hidden && !spel?.actief) || bezig) return;
  const plek = spel?.fase === 'plek'; // daar mag een tik wat slordiger zijn
  if (Math.hypot(e.clientX - begin.x, e.clientY - begin.y) > (plek ? 18 : 9) || performance.now() - begin.t > (plek ? 900 : 450)) return;
  if (spel?.fase === 'spel') return spel.tik(e.clientX, e.clientY);
  if (spel?.fase === 'plek') return plaatsBasis(e.clientX, e.clientY);
  const doel = viewer.richtpunt(e.clientX, e.clientY);
  if (!doel) return;
  viewer.artillerie.vuurMissie(doel, $('munitie').value, Number($('salvo').value));
  $('doelTekst').textContent = `Doel: ${mgrsVan(doel)}`;
});

// --- Aanval afslaan ---------------------------------------------------------
function stopSpel() {
  spel?.stop();
  document.body.classList.remove('spel');
  for (const id of ['spelPlek', 'vizier', 'hud', 'spelMenu']) $(id).hidden = true;
  $('tijdPaneel').hidden = false;
}

// stap 1: basis aanwijzen
function kiesBasis() {
  if (bezig) return;
  zetLopen(false);
  stopSpel();
  $('vuurPaneel').hidden = $('instellingen').hidden = true;
  $('artKnop').classList.remove('actief');
  $('tijdPaneel').hidden = true;
  document.body.classList.add('spel');
  spel.kiesPlek($('spelNiveau').value);
  spel.bijEinde = (titel, tekst) => toonMenu(titel, tekst, false);
  $('plekTekst').textContent = 'Schuif de kaart tot het kruis op de goede plek staat, of tik op de kaart.';
  $('spelBegin').textContent = 'Start hier';
  $('spelPlek').hidden = $('vizier').hidden = false;
}

// zet de basis op een schermpositie; geeft true als het gelukt is
function plaatsBasis(x, y) {
  try {
    const doel = viewer.richtpunt(x, y);
    const fout = doel ? spel.zetBasis(doel) : 'Daar is geen grond. Schuif de kaart.';
    $('plekTekst').textContent = fout ?? `Basis op ${mgrsVan(spel.post)}.`;
    if (fout) return false;
    $('spelBegin').textContent = 'Start';
    $('vizier').hidden = true;
    return true;
  } catch (e) {
    // zichtbaar maken, zodat een fout op de telefoon niet stil blijft
    console.error(e);
    $('plekTekst').textContent = `Er ging iets mis: ${e.message}`;
    return false;
  }
}

// wie na het tikken weer gaat schuiven, mikt opnieuw met het kruis
function opnieuwMikken() {
  if (spel?.fase !== 'plek' || !spel.post) return;
  spel.wisBasis();
  $('spelBegin').textContent = 'Start hier';
  $('vizier').hidden = false;
}

// stap 2: spelen, met zo min mogelijk op het scherm
function beginSpel() {
  if (!spel.start($('spelNiveau').value)) return;
  viewer.artillerie.geluid.aan = $('geluid').checked;
  viewer.artillerie.geluid.klaar();
  $('spelPlek').hidden = $('vizier').hidden = true;
  $('hud').hidden = false;
}

function toonMenu(titel, tekst, verder) {
  $('menuTitel').textContent = titel;
  $('menuTekst').textContent = tekst;
  $('menuVerder').hidden = !verder;
  $('spelMenu').hidden = false;
}

// opnieuw beginnen: eerst het terrein herstellen
async function herbegin(zelfdeBasis) {
  const basis = spel.post?.clone();
  stopSpel();
  await laad(gebied);
  kiesBasis();
  if (zelfdeBasis && basis && !spel.zetBasis(basis)) beginSpel();
}

function verlaatSpel() {
  stopSpel();
  if (document.fullscreenElement) document.exitFullscreen();
}

$('spelKnop').addEventListener('click', kiesBasis);
$('plekTerug').addEventListener('click', verlaatSpel);
$('spelBegin').addEventListener('click', () => {
  // op de telefoon ook de adresbalk weg
  if (!spel.post) {
    const r = $('canvas3d').getBoundingClientRect();
    if (!plaatsBasis(r.left + r.width / 2, r.top + r.height / 2)) return;
  }
  if (isMobiel()) document.documentElement.requestFullscreen?.().catch(() => {});
  beginSpel();
});
$('hudTerug').addEventListener('click', () => {
  if (spel.klaar) return verlaatSpel();
  spel.pauzeer(true);
  toonMenu('Pauze', '', true);
});
$('menuVerder').addEventListener('click', () => { $('spelMenu').hidden = true; spel.pauzeer(false); });
$('menuOpnieuw').addEventListener('click', () => herbegin(true));
$('menuBasis').addEventListener('click', () => herbegin(false));
$('menuStop').addEventListener('click', verlaatSpel);
$('spelKijk').addEventListener('click', () => spel.wisselZicht());
for (const knop of document.querySelectorAll('[data-wapen]')) {
  knop.addEventListener('click', () => spel.kies(knop.dataset.wapen));
}
