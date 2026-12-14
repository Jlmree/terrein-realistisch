// Stap 1: gebied kiezen op de kaart.
import * as L from 'leaflet';
import { naarRD, vanRD, naarMGRS, leesMGRS, lokaal, binnenRD } from './geo.js';
import { maakMgrsRaster } from './mgrsraster.js';

const PDOK = 'https://service.pdok.nl';

export function maakKaart(bijGenereren) {
  const $ = id => document.getElementById(id);
  const bewaard = JSON.parse(localStorage.getItem('tr-keuze') || 'null');
  const kaart = L.map('kaart', { zoomControl: false, minZoom: 4, maxZoom: 19 })
    .setView(bewaard ? [bewaard.lat, bewaard.lon] : [52.772, 6.236], bewaard ? 15 : 14);
  L.control.zoom({ position: 'topleft' }).addTo(kaart);
  L.control.scale({ imperial: false, position: 'topright' }).addTo(kaart);

  const topo = L.tileLayer(`${PDOK}/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png`,
    { maxZoom: 19, attribution: 'Kaartgegevens © Kadaster (BRT), CC BY 4.0' }).addTo(kaart);
  const lucht = L.tileLayer(`${PDOK}/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg`,
    { maxZoom: 19, attribution: 'Luchtfoto © Beeldmateriaal.nl / PDOK, CC BY 4.0' });
  const wereld = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19, attribution: '© OpenStreetMap-bijdragers' });
  const raster = maakMgrsRaster(kaart);
  // buiten Nederland is de BRT-kaart leeg: dan vanzelf de wereldkaart tonen
  let automatisch = false;
  const kiesAchtergrond = () => {
    const c = kaart.getCenter();
    const inNL = c.lat > 50.7 && c.lat < 53.6 && c.lng > 3.3 && c.lng < 7.3;
    if (!inNL && kaart.hasLayer(topo)) {
      kaart.removeLayer(topo);
      wereld.addTo(kaart);
      automatisch = true;
    } else if (inNL && automatisch && kaart.hasLayer(wereld)) {
      kaart.removeLayer(wereld);
      topo.addTo(kaart);
      automatisch = false;
    }
  };
  kaart.on('moveend', kiesAchtergrond);
  kiesAchtergrond();
  L.control.layers({ 'Topokaart (BRT)': topo, 'Luchtfoto (Nederland)': lucht, 'Wereldkaart (OpenStreetMap)': wereld }, {}, { position: 'topright' }).addTo(kaart);

  let midden = null;
  let maat = bewaard?.maat ?? 500;
  let kader = null;
  let punt = null;

  function hoeken() {
    const h = maat / 2;
    const punten = [[-h, -h], [h, -h], [h, h], [-h, h]];
    if (midden.europa) {
      const proj = lokaal(midden.lat, midden.lon);
      return punten.map(p => proj.inverse(p).reverse());
    }
    const [x, y] = midden.rd;
    return punten.map(([a, b]) => {
      const p = vanRD(x + a, y + b);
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
    if (lat < 34 || lat > 72 || lon < -25 || lon > 45) {
      midden = null;
      $('kiesInfo').textContent = 'Dit punt ligt buiten Europa; kies een punt binnen Europa.';
      $('genereer').disabled = true;
      return;
    }
    const rd = naarRD(lat, lon);
    midden = { lat, lon, rd, europa: !binnenRD(...rd) };
    teken();
  }

  kaart.on('click', e => kies(e.latlng.lat, e.latlng.lng));
  $('grootte').addEventListener('input', e => { maat = Number(e.target.value); teken(); });
  for (const knop of document.querySelectorAll('[data-maat]')) {
    knop.addEventListener('click', () => { maat = Number(knop.dataset.maat); teken(); });
  }
  $('mgrsAan').addEventListener('change', e => raster.zet(e.target.checked));
  $('genereer').addEventListener('click', () => {
    const [x, y] = midden.europa ? [0, 0] : midden.rd.map(Math.round);
    bijGenereren({ cx: x, cy: y, maat, lat: midden.lat, lon: midden.lon, europa: midden.europa });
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
      const docs = await zoekPlaats(q);
      toonResultaten(docs);
    } catch (err) {
      toonBericht(err.message.startsWith('MGRS') || err.message.startsWith('Zoekdienst')
        ? err.message : 'Zoeken mislukt. Controleer de invoer en je internetverbinding.');
    }
  });

  // Nederland via PDOK, de rest van Europa via Nominatim (OpenStreetMap)
  async function zoekPlaats(q) {
    const vraag = async url => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Zoekdienst gaf fout ${res.status}.`);
      return res.json();
    };
    const [nl, europa] = await Promise.allSettled([
      vraag(`https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?rows=4&q=${encodeURIComponent(q)}`),
      vraag(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=nl&viewbox=-25,72,45,34&bounded=1&q=${encodeURIComponent(q)}`)
    ]);
    if (nl.status === 'rejected' && europa.status === 'rejected') throw nl.reason;
    const buiten = (europa.value ?? []).filter(r => !/Nederland$/.test(r.display_name)).map(r => ({
      weergavenaam: r.display_name, lat: Number(r.lat), lon: Number(r.lon), stad: /city|town|village|municipality/.test(r.addresstype)
    }));
    const binnen = (nl.value?.response.docs ?? []).map(d => {
      const [lon, lat] = d.centroide_ll.match(/[\d.]+/g).map(Number);
      return { weergavenaam: d.weergavenaam, lat, lon, stad: d.type === 'woonplaats' || d.type === 'gemeente' };
    });
    // exacte naam buiten Nederland eerst
    const naam = q.toLowerCase();
    const exact = buiten.filter(r => r.weergavenaam.toLowerCase().startsWith(naam + ','));
    const nlExact = binnen.some(r => r.weergavenaam.toLowerCase().startsWith(naam));
    return nlExact ? [...binnen, ...buiten] : [...exact, ...binnen.slice(0, 3), ...buiten.filter(r => !exact.includes(r))];
  }

  function toonBericht(tekst) {
    lijst.replaceChildren(Object.assign(document.createElement('li'), { textContent: tekst }));
    lijst.hidden = false;
  }

  function toonResultaten(docs) {
    if (!docs.length) return toonBericht('Niets gevonden.');
    lijst.replaceChildren(...docs.map(d => {
      const li = Object.assign(document.createElement('li'), { textContent: d.weergavenaam });
      li.addEventListener('click', () => {
        kaart.setView([d.lat, d.lon], d.stad ? 14 : 16);
        kies(d.lat, d.lon);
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
