// Zonnestand (vereenvoudigde astronomische formules) en tijd in Europe/Amsterdam.
const RAD = Math.PI / 180;

// Geeft hoogte en azimut (vanaf noord, met de klok mee) in radialen.
export function zonnestand(datum, lat, lon) {
  const d = datum.getTime() / 86400000 - 10957.5; // dagen sinds J2000
  const M = RAD * (357.5291 + 0.98560028 * d);
  const L = M + RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M) + 102.9372) + Math.PI;
  const e = RAD * 23.4397;
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const H = RAD * (280.16 + 360.9856235 * d) + lon * RAD - ra;
  const phi = lat * RAD;
  const hoogte = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H));
  const azimut = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { hoogte, azimut };
}

const delen = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Amsterdam', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
});

function offsetMinuten(t) {
  const p = Object.fromEntries(delen.formatToParts(t).map(x => [x.type, Number(x.value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60000) * 60000) / 60000;
}

// "2026-06-21" + 14.5 (Nederlandse tijd) -> Date
export function nlTijd(dag, uur) {
  const [j, m, d] = dag.split('-').map(Number);
  const gok = Date.UTC(j, m - 1, d) + uur * 3600000;
  return new Date(gok - offsetMinuten(gok - 3600000) * 60000);
}

export function nuInNederland() {
  const p = Object.fromEntries(delen.formatToParts(Date.now()).map(x => [x.type, x.value]));
  return {
    dag: `${p.year}-${p.month.padStart(2, '0')}-${p.day.padStart(2, '0')}`,
    uur: Number(p.hour) + Number(p.minute) / 60
  };
}

export const uurTekst = u => {
  const min = Math.round(u * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};

export function opEnOnder(dag, lat, lon) {
  let op = null, onder = null, vorige = null;
  for (let m = 0; m <= 1440; m += 4) {
    const boven = zonnestand(nlTijd(dag, m / 60), lat, lon).hoogte > -0.0145;
    if (vorige === false && boven) op = m / 60;
    if (vorige === true && !boven) onder = m / 60;
    vorige = boven;
  }
  return { op, onder };
}
