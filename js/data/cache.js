// Opgehaalde data per gebied bewaren in IndexedDB.
const VERSIE = 2;
const MAX_GEBIEDEN = 6;

function open() {
  return new Promise((ok, fout) => {
    const r = indexedDB.open('terrein-realistisch', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('gebieden');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fout(r.error);
  });
}

const klaar = req => new Promise((ok, fout) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fout(req.error);
});

export const sleutel = (g, kwaliteit) => `v${VERSIE}:${g.europa ? `${g.lat.toFixed(5)}:${g.lon.toFixed(5)}` : `${g.cx}:${g.cy}`}:${g.maat}:${kwaliteit}`;

export async function lees(k) {
  try {
    const db = await open();
    return await klaar(db.transaction('gebieden').objectStore('gebieden').get(k));
  } catch {
    return undefined;
  }
}

export async function bewaar(k, data) {
  try {
    const db = await open();
    const opslag = () => db.transaction('gebieden', 'readwrite').objectStore('gebieden');
    const sleutels = await klaar(opslag().getAllKeys());
    const tijden = [];
    for (const s of sleutels) tijden.push([s, (await klaar(opslag().get(s)))?.bewaard ?? 0]);
    tijden.sort((a, b) => a[1] - b[1]);
    for (const [s] of tijden.slice(0, Math.max(0, tijden.length - MAX_GEBIEDEN + 1))) await klaar(opslag().delete(s));
    await klaar(opslag().put({ ...data, bewaard: Date.now() }, k));
  } catch (e) {
    console.warn('Cache niet beschikbaar', e);
  }
}
