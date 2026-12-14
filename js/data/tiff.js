// Kleine GeoTIFF-lezer voor de AHN-rasters van PDOK (float32, strips, deflate, predictor 1 of 3).

async function inflate(bytes) {
  const stroom = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stroom).arrayBuffer());
}

export async function leesTiff(buffer) {
  const dv = new DataView(buffer);
  if (dv.getUint16(0) !== 0x4949) throw new Error('Onverwacht antwoord van de hoogtedienst.');
  const ifd = dv.getUint32(4, true);
  const tags = {};
  for (let i = 0; i < dv.getUint16(ifd, true); i++) {
    const e = ifd + 2 + i * 12;
    const tag = dv.getUint16(e, true);
    const type = dv.getUint16(e + 2, true);
    const n = dv.getUint32(e + 4, true);
    const grootte = { 2: 1, 3: 2, 4: 4 }[type];
    if (!grootte) continue;
    const start = n * grootte <= 4 ? e + 8 : dv.getUint32(e + 8, true);
    tags[tag] = Array.from({ length: n }, (_, k) =>
      type === 3 ? dv.getUint16(start + k * 2, true)
        : type === 4 ? dv.getUint32(start + k * 4, true)
          : dv.getUint8(start + k));
  }
  const breedte = tags[256][0];
  const hoogte = tags[257][0];
  const compressie = tags[259]?.[0] ?? 1;
  const predictor = tags[317]?.[0] ?? 1;
  const rijenPerStrip = tags[278]?.[0] ?? hoogte;
  if (tags[258][0] !== 32 || !tags[273] || (compressie !== 1 && compressie !== 8) || predictor === 2) {
    throw new Error('Dit hoogteraster heeft een niet-ondersteund formaat.');
  }
  const nodata = tags[42113] ? parseFloat(String.fromCharCode(...tags[42113])) : NaN;

  const uit = new Float32Array(breedte * hoogte);
  const uitBytes = new Uint8Array(uit.buffer);
  for (let s = 0; s < tags[273].length; s++) {
    let data = new Uint8Array(buffer, tags[273][s], tags[279][s]);
    if (compressie === 8) data = await inflate(data);
    const rijen = Math.min(rijenPerStrip, hoogte - s * rijenPerStrip);
    const basis = s * rijenPerStrip * breedte * 4;
    if (predictor === 1) {
      uitBytes.set(data.subarray(0, rijen * breedte * 4), basis);
      continue;
    }
    // Floating-point predictor: eerst verschillen optellen, dan de bytevlakken samenvoegen.
    const rij = breedte * 4;
    for (let r = 0; r < rijen; r++) {
      const o = r * rij;
      for (let i = 1; i < rij; i++) data[o + i] = (data[o + i] + data[o + i - 1]) & 255;
      for (let x = 0; x < breedte; x++) {
        const d = basis + o + x * 4;
        uitBytes[d + 3] = data[o + x];
        uitBytes[d + 2] = data[o + breedte + x];
        uitBytes[d + 1] = data[o + breedte * 2 + x];
        uitBytes[d] = data[o + breedte * 3 + x];
      }
    }
  }
  // Ontbrekende waarden als NaN
  for (let i = 0; i < uit.length; i++) {
    const v = uit[i];
    if (!(v > -50 && v < 500) || v === nodata) uit[i] = NaN;
  }
  return { breedte, hoogte, data: uit };
}
