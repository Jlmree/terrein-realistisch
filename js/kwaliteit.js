// Kwaliteitsniveaus. Grote gebieden schalen het detail automatisch mee.
export const KWALITEIT = {
  laag: { segmenten: 256, foto: 2048, schaduw: 1024, pixelRatio: 1, ao: false, bloom: false, msaa: 0, objecten: 0.45, gras: 0 },
  middel: { segmenten: 384, foto: 3072, schaduw: 2048, pixelRatio: 1.35, ao: true, bloom: true, msaa: 2, objecten: 0.75, gras: 0.5 },
  hoog: { segmenten: 768, foto: 4096, schaduw: 4096, pixelRatio: 2, ao: true, bloom: true, msaa: 4, objecten: 1, gras: 1 }
};

export const isMobiel = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);

export function huidigeKwaliteit() {
  const k = localStorage.getItem('tr-kwaliteit');
  if (k && KWALITEIT[k]) return k;
  return isMobiel() ? 'middel' : 'hoog';
}

// windkracht voor het water: 0 = spiegelglad, 1 = ruw
export const huidigeWind = () => Number(localStorage.getItem('tr-wind') ?? 0.45);

export const huidigeVersterking = () => localStorage.getItem('tr-hoogte') ?? 'auto';
