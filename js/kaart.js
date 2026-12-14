// Stap 1: gebied kiezen op de kaart.
import * as L from 'leaflet';
import { naarRD, vanRD, naarMGRS, leesMGRS } from './geo.js';
import { maakMgrsRaster } from './mgrsraster.js';

const PDOK = 'https://service.pdok.nl';

export function maakKaart(bijGenereren) {
  const $ = id => document.getElementById(id);
  const bewaard = JSON.parse(localStorage.getItem('tr-keuze') || 'null');
  const kaart = L.map('kaart', { zoomControl: false, minZoom: 7, maxZoom: 19 })
    .setView(bewaard ? [bewaard.lat, bewaard.lon] : [52.772, 6.236], bewaard ? 15 : 14);
  L.control.zoom({ position: 'topleft' }).addTo(kaart);
  L.control.scale({ imperial: false, position: 'topright' }).addTo(kaart);

  const topo = L.tileLayer(`${PDOK}/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png`,
    { maxZoom: 19, attribution: 'Kaartgegevens © Kadaster (BRT), CC BY 4.0' }).addTo(kaart);
  const lucht = L.tileLayer(`${PDOK}/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg`,
    { maxZoom: 19, attribution: 'Luchtfoto © Beeldmateriaal.nl / PDOK, CC BY 4.0' });
  const raster = maakMgrsRaster(kaart);
  L.control.layers({ 'Topokaart (BRT)': topo, 'Luchtfoto': lucht }, {}, { position: 'topright' }).addTo(kaart);

  let midden = null;
  let maat = bewaard?.maat ?? 500;
  let kader = null;
  let punt = null;

  function hoeken() {
    const [x, y] = midden.rd;
    const h = maat / 2;
    return [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]].map(([a, b]) => {
      const p = vanRD(a, b);
      return [p.lat, p.lon];
    });
  }

  function teken() {
    $('grootte').value = maat;
    $('grootteTekst').textContent = `${maat} m`;
    $('waarschuwing').hidden = maat <= 1000;
    if (!midden) return;
    const pts = hoeken();
    if (!kader) {
      kader = L.polygon(pts, { color: '#e8590c', weight: 2, fillOpacity: 0.08, interactive: false }).addTo(kaart);
      kader.bindTooltip('', { permanent: true, direction: 'center', className: 'maatlabel' });
      punt = L.circleMarker([midden.lat, midden.lon], { radius: 4, color: '#e8590c', fillOpacity: 1, interactive: false }).addTo(kaart);
    } else {
      kader.setLatLngs(pts);
      punt.setLatLng([midden.lat, midden.lon]);
    }
    kader.setTooltipContent(`${maat} × ${maat} m`);
    kader.getTooltip().setLatLng(pts[2].map((v, i) => (v + pts[3][i]) / 2));
    $('kiesInfo').textContent = `Midden: ${naarMGRS(midden.lat, midden.lon)}`;
    $('genereer').disabled = false;
    localStorage.setItem('tr-keuze', JSON.stringify({ lat: midden.lat, lon: midden.lon, maat }));
  }

  function kies(lat, lon) {
    midden = { lat, lon, rd: naarRD(lat, lon) };
    const [x, y] = midden.rd;
    if (x < 10000 || x > 280000 || y < 306000 || y > 620000) {
      midden = null;
      $('kiesInfo').textContent = 'Dit punt ligt buiten Nederland; kies een punt binnen Nederland.';
      $('genereer').disabled = true;
      return;
    }
    teken();
  }

  kaart.on('click', e => kies(e.latlng.lat, e.latlng.lng));
  $('grootte').addEventListener('input', e => { maat = Number(e.target.value); teken(); });
  for (const knop of document.querySelectorAll('[data-maat]')) {
    knop.addEventListener('click', () => { maat = Number(knop.dataset.maat); teken(); });
  }
  $('mgrsAan').addEventListener('change', e => raster.zet(e.target.checked));
  $('genereer').addEventListener('click', () => {
    const [x, y] = midden.rd.map(Math.round);
    bijGenereren({ cx: x, cy: y, maat, lat: midden.lat, lon: midden.lon });
  });

  // Zoeken: eerst MGRS proberen, anders de PDOK Locatieserver.
  const lijst = $('zoekResultaten');
  $('zoekForm').addEventListener('submit', async e => {
    e.preventDefault();
    const q = $('zoekVeld').value.trim();
    lijst.hidden = true;
    if (!q) return;
    try {
      const m = leesMGRS(q);
      if (m) {
        kaart.setView([m.lat, m.lon], [9, 12, 14, 17, 18, 19][m.cijfers]);
        kies(m.lat, m.lon);
        return;
      }
      const url = `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?rows=6&q=${encodeURIComponent(q)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Zoekdienst gaf fout ${res.status}.`);
      const docs = (await res.json()).response.docs;
      toonResultaten(docs);
    } catch (err) {
      toonBericht(err.message.startsWith('MGRS') || err.message.startsWith('Zoekdienst')
        ? err.message : 'Zoeken mislukt. Controleer de invoer en je internetverbinding.');
    }
  });

  function toonBericht(tekst) {
    lijst.replaceChildren(Object.assign(document.createElement('li'), { textContent: tekst }));
    lijst.hidden = false;
  }

  function toonResultaten(docs) {
    if (!docs.length) return toonBericht('Niets gevonden.');
    lijst.replaceChildren(...docs.map(d => {
      const li = Object.assign(document.createElement('li'), { textContent: d.weergavenaam });
      li.addEventListener('click', () => {
        const [lon, lat] = d.centroide_ll.match(/[\d.]+/g).map(Number);
        kaart.setView([lat, lon], d.type === 'woonplaats' || d.type === 'gemeente' ? 14 : 17);
        kies(lat, lon);
        lijst.hidden = true;
      });
      return li;
    }));
    lijst.hidden = false;
  }
  kaart.on('click movestart', () => { lijst.hidden = true; });
  for (const id of ['zoekForm', 'kiesPaneel']) {
    L.DomEvent.disableClickPropagation($(id));
    L.DomEvent.disableScrollPropagation($(id));
  }

  teken();
  if (bewaard) kies(bewaard.lat, bewaard.lon);
  return { verversen: () => kaart.invalidateSize() };
}
