# Terrein Realistisch

Kies een vierkant stuk van Europa op de kaart en bekijk het als 3D-omgeving met echte hoogtes,
gebouwen met dakvormen en zonlicht op de werkelijke positie.

**Live:** https://jlmree.github.io/terrein-realistisch/

## Gebruik

1. Tik op de kaart om het middelpunt te kiezen, of zoek op plaatsnaam of MGRS (bijv. `32U LD 1350 5050`).
2. Kies de zijde van het vierkant (100 – 2000 m) en druk op **Genereer 3D**.
3. Draai, zoom en kantel. Met de schuifregelaars kies je datum en tijdstip (zon, schemering en nacht).
4. **Loopmodus**: op ooghoogte rondlopen met de joystick of WASD/pijltjes (Shift = sneller); slepen om rond te kijken.
5. **Instellingen**: kwaliteit Laag/Middel/Hoog (op mobiel standaard Middel), maquetteblok, nevel, scherptediepte, hoogtelijnen en de wind op het water. "Hoogteverschillen"
   versterkt het reliëf; in vlak gebied gebeurt dat in Nederland automatisch (tot 3×), omdat Nederland op ware
   schaal nauwelijks als reliëf te zien is. Zee en meren krijgen golven en
   schuim; kanalen en sloten blijven rustig. Op "Hoog" (niet op mobiel) spiegelt het water de omgeving.

Met **Screenshot** en **Export .glb** bewaar je het beeld of het hele model.

Bomen staan waar het AHN hoogte boven het maaiveld meet en in de bosvlakken van de BGT. Soort, vorm,
gevels, ramen en lantaarnpalen zijn procedureel en dus een benadering, niet de werkelijke situatie.

Opgehaalde data wordt per gebied in de browser bewaard (IndexedDB), zodat hetzelfde gebied snel weer opent.

## Lokaal draaien

Er is geen build-stap. Start een eenvoudige webserver in deze map en open http://localhost:8765:

```
python -m http.server 8765
```

## Opbouw

| Pad | Inhoud |
| --- | --- |
| `index.html`, `css/` | interface |
| `js/kaart.js`, `js/mgrsraster.js` | gebied kiezen, zoeken, MGRS-raster |
| `js/data/` | ophalen van open data, GeoTIFF-lezer, cache |
| `js/scene/` | 3D-weergave: terrein, gebouwen, water, begroeiing, straatverlichting, licht |
| `js/lopen.js` | loopmodus |
| `js/zon.js` | zonnestand |
| `js/export.js` | screenshot en `.glb`-export |

Bibliotheken (via importmap, van jsDelivr): [Three.js](https://threejs.org) (MIT),
[Leaflet](https://leafletjs.com) (BSD-2), [proj4js](https://github.com/proj4js/proj4js) (MIT),
[mgrs](https://github.com/proj4js/mgrs) (MIT).

## Databronnen en licenties

Er zijn geen API-sleutels nodig. Coördinaten worden in RD (EPSG:28992) verwerkt.

| Data | Dienst | Licentie en bronvermelding |
| --- | --- | --- |
| AHN (hoogte, DTM en DSM, 0,5 m) | [PDOK WCS](https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&request=GetCapabilities) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/deed.nl). Bron: Actueel Hoogtebestand Nederland. |
| Luchtfoto (Actueel_orthoHR) | [PDOK WMS/WMTS](https://service.pdok.nl/hwh/luchtfotorgb/wms/v1_0?service=WMS&request=GetCapabilities) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.nl). Bron: Beeldmateriaal Nederland / PDOK. |
| BRT-achtergrondkaart | [PDOK WMTS](https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.nl). Bron: Kadaster. |
| 3DBAG (gebouwen LoD2.2) | [api.3dbag.nl](https://api.3dbag.nl) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). © 3DBAG door de 3D geoinformation research group (TU Delft) en 3DGI, [docs.3dbag.nl/copyright](https://docs.3dbag.nl/en/copyright/). |
| BAG (terugval voor gebouwcontouren) | [PDOK OGC API](https://api.pdok.nl/kadaster/bag/ogc/v2) | [Public Domain Mark](https://creativecommons.org/publicdomain/mark/1.0/deed.nl). Bron: Kadaster. |
| BGT (terreintypen) | [PDOK OGC API](https://api.pdok.nl/kadaster/bgt/ogc/v1) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.nl). Bron: Kadaster en bronhouders BGT. |
| Plaatsnamen zoeken | [PDOK Locatieserver](https://api.pdok.nl/bzk/locatieserver/search/v3_1/ui/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.nl). Bron: Kadaster e.a. |

### Artillerie

Met de knop **Artillerie** tik je een doel aan en zie (en hoor) je de inslagen: houwitser, mortier,
luchtexplosie, rook of vliegtuigbommen van 250 tot 900 kg (afgeworpen door een straaljager), in filmstijl. De schade blijft:
uitgegraven kraters, ingestorte huizen, afgebroken en verschroeide bomen en branden die doorwoeden.
"Herstel terrein" bouwt het gebied opnieuw op. Het is een visuele simulatie, geen ballistische
berekening: effecten en spreiding zijn op het oog gekozen.

### Aanval afslaan

Met **Verdedigen** kies je eerst zelf waar je basis komt: schuif de kaart onder het kruis of tik op de plek. Vijandelijke voertuigen rijden
daarna in vijf golven over de wegen en bruggen naar die basis. Kies onderin mortier, houwitser of
vliegtuigbom en tik op een voertuig of op de grond. Een rode pijl aan de rand wijst naar aanvallers buiten
beeld; tik erop om die kant op te kijken. Met ← pauzeer je of ga je terug. Drie niveaus: op makkelijk mikt
het vuur vooruit op het aangetikte voertuig, op moeilijk moet je dat zelf doen.

### Buiten Nederland

Minder gedetailleerd: hoogte op ongeveer 30 m, geen scherpe luchtfoto (de grond wordt uit de kaart
geschilderd en met satellietkleur gemengd), bruggen recht van oever tot oever, gebouwen met geschatte hoogte en dakvorm, en bomen op basis
van bosvlakken. De tijd in de schuifregelaar is Nederlandse tijd.

| Data | Dienst | Licentie en bronvermelding |
| --- | --- | --- |
| Hoogte | [Terrain Tiles op AWS](https://registry.opendata.aws/terrain-tiles/) | Open data, [vereiste bronvermelding](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) (o.a. SRTM, EU-DEM). |
| Gebouwen, wegen, water, landgebruik | [OpenFreeMap](https://openfreemap.org) | © [OpenStreetMap](https://www.openstreetmap.org/copyright)-bijdragers (ODbL), © OpenMapTiles. |
| Satellietkleur | [Sentinel-2 cloudless 2016, EOX](https://s2maps.eu) | CC BY 4.0. Bevat aangepaste Copernicus Sentinel-gegevens. |
| Wereldkaart | [OpenStreetMap](https://www.openstreetmap.org) | © OpenStreetMap-bijdragers. |
| Plaatsnamen zoeken | [Nominatim](https://nominatim.org) | © OpenStreetMap-bijdragers (ODbL). Je zoekterm gaat naar deze dienst. |

Gebruik je screenshots of geëxporteerde modellen verder, neem dan deze bronvermelding over.
