// Coördinaten: RD (EPSG:28992), WGS84, UTM en MGRS.
import proj4 from 'proj4';
import * as mgrsNs from 'mgrs';

const mgrs = mgrsNs.default ?? mgrsNs;

proj4.defs('EPSG:28992',
  '+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 ' +
  '+ellps=bessel +towgs84=565.4171,50.3319,465.5524,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs');
for (let z = 1; z <= 60; z++) proj4.defs(`UTM${z}`, `+proj=utm +zone=${z} +datum=WGS84 +units=m +no_defs`);

// Vlak assenstelsel in meters rond een punt (x = oost, y = noord), voor buiten Nederland.
export function lokaal(lat, lon) {
  return proj4('WGS84', `+proj=tmerc +lat_0=${lat} +lon_0=${lon} +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`);
}
export const binnenRD = (x, y) => x > 10000 && x < 280000 && y > 306000 && y < 620000;

export const naarRD = (lat, lon) => proj4('WGS84', 'EPSG:28992', [lon, lat]);
export const vanRD = (x, y) => {
  const [lon, lat] = proj4('EPSG:28992', 'WGS84', [x, y]);
  return { lat, lon };
};
export const naarUTM = (zone, lat, lon) => proj4('WGS84', `UTM${zone}`, [lon, lat]);
export const vanUTM = (zone, e, n) => {
  const [lon, lat] = proj4(`UTM${zone}`, 'WGS84', [e, n]);
  return { lat, lon };
};

export const naarMGRS = (lat, lon, nauwkeurigheid = 4) => {
  const s = mgrs.forward([lon, lat], nauwkeurigheid);
  const m = s.match(/^(\d{1,2}[C-X])([A-Z]{2})(\d*)$/);
  if (!m) return s;
  const h = m[3].length / 2;
  return `${m[1]} ${m[2]} ${m[3].slice(0, h)} ${m[3].slice(h)}`.trim();
};

// Herkent MGRS-invoer zoals "32U LD 123 456". Geeft null als het geen MGRS is.
export function leesMGRS(tekst) {
  const s = tekst.toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^(\d{1,2}[C-X][A-HJ-NP-Z]{2})(\d*)$/);
  if (!m) return null;
  if (m[2].length % 2 !== 0 || m[2].length > 10) {
    throw new Error('MGRS: geef voor oost en noord evenveel cijfers op.');
  }
  const [lon, lat] = mgrs.toPoint(s);
  return { lat, lon, cijfers: m[2].length / 2 };
}

// Meridiaanconvergentie van RD (graden): verschil tussen RD-noord en het echte noorden.
export const convergentie = (lat, lon) => (lon - 5.38763888888889) * Math.sin(lat * Math.PI / 180);
