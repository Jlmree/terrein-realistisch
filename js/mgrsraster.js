// MGRS-rasterlaag (UTM-zones 31U en 32U) voor Leaflet.
import * as L from 'leaflet';
import { naarUTM, vanUTM, naarMGRS } from './geo.js';

// UTM-zones in beeld (de uitzonderingen bij Noorwegen en Spitsbergen zijn niet meegenomen)
const zonesTussen = (west, oost) => {
  const uit = [];
  for (let zone = Math.floor((west + 180) / 6) + 1; zone <= Math.floor((oost + 180) / 6) + 1; zone++) {
    if (zone >= 1 && zone <= 60) uit.push({ zone, west: (zone - 1) * 6 - 180, oost: zone * 6 - 180 });
  }
  return uit;
};

export function maakMgrsRaster(kaart) {
  const laag = L.layerGroup();
  let aan = false;

  const stapVoorZoom = z => (z >= 16 ? 100 : z >= 12 ? 1000 : z >= 9 ? 10000 : 100000);

  function teken() {
    laag.clearLayers();
    if (!aan) return;
    const b = kaart.getBounds().pad(0.05);
    const stap = stapVoorZoom(kaart.getZoom());
    for (const { zone, west, oost } of zonesTussen(b.getWest(), b.getEast())) {
      const w = Math.max(b.getWest(), west);
      const o = Math.min(b.getEast(), oost);
      if (w >= o) continue;
      const pts = [[b.getSouth(), w], [b.getSouth(), o], [b.getNorth(), w], [b.getNorth(), o]].map(([la, lo]) => naarUTM(zone, la, lo));
      const e0 = Math.floor(Math.min(...pts.map(p => p[0])) / stap) * stap;
      const e1 = Math.ceil(Math.max(...pts.map(p => p[0])) / stap) * stap;
      const n0 = Math.floor(Math.min(...pts.map(p => p[1])) / stap) * stap;
      const n1 = Math.ceil(Math.max(...pts.map(p => p[1])) / stap) * stap;
      if ((e1 - e0) / stap > 80 || (n1 - n0) / stap > 80) continue;

      const lijn = (van, tot, punt, dik) => {
        const stukken = [[]];
        for (let i = 0; i <= 24; i++) {
          const p = punt(van + (tot - van) * i / 24);
          if (p.lon >= west && p.lon <= oost) stukken.at(-1).push([p.lat, p.lon]);
          else if (stukken.at(-1).length) stukken.push([]);
        }
        for (const s of stukken) {
          if (s.length > 1) L.polyline(s, { color: '#7a1fa2', weight: dik ? 2 : 1, opacity: 0.75, interactive: false }).addTo(laag);
        }
      };
      const dikBij = stap === 100000 ? 100000 : stap * 10;
      for (let e = e0; e <= e1; e += stap) lijn(n0, n1, n => vanUTM(zone, e, n), e % dikBij === 0);
      for (let n = n0; n <= n1; n += stap) lijn(e0, e1, e => vanUTM(zone, e, n), n % dikBij === 0);

      // Labels in het midden van elk vak
      if ((e1 - e0) / stap > 20 || (n1 - n0) / stap > 20) continue;
      for (let e = e0; e < e1; e += stap) {
        for (let n = n0; n < n1; n += stap) {
          const p = vanUTM(zone, e + stap / 2, n + stap / 2);
          if (p.lon < west || p.lon > oost || !b.contains([p.lat, p.lon])) continue;
          const cijfers = Math.round(Math.log10(100000 / stap));
          const delen = naarMGRS(p.lat, p.lon, cijfers || 1).split(' ');
          const tekst = cijfers ? `${delen[2]} ${delen[3]}` : `${delen[0]} ${delen[1]}`;
          L.marker([p.lat, p.lon], {
            interactive: false,
            icon: L.divIcon({ className: 'mgrslabel', html: tekst, iconSize: [60, 14] })
          }).addTo(laag);
        }
      }
    }
  }

  kaart.on('moveend', teken);
  return {
    zet(v) {
      aan = v;
      if (v) laag.addTo(kaart); else laag.remove();
      teken();
    }
  };
}
