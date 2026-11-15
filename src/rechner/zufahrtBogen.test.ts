// Bildprüfung 15.11.2026 (Meldung des Nutzers): an der Gutenbergstrasse 282774210 und der Sulgenbachstrasse 132704429 stimmte die
// Zufahrtsachse seit 3A (901dca8) nicht mehr; online (0.9.9) war sie richtig. Die Zufahrt biegt zwischen dem Knoten und dem Ende der
// Mündung (19,3 bzw. 16,7 m); die gerade Verlängerung aus der Richtung nach dem Bogen lag 23° bzw. 17° neben der Sehne der OSM-Linie,
// D 5,2 m neben 0.9.9 (Sulgenbachstrasse mit der Ausrundung auf dem Trottoir). Neu: Sperre geradeZumKnoten (ZUF_SEHNE_GRAD), über die
// Mündung folgt die Achse der Form der OSM-Linie im Abstand am ersten Bordpunkt danach.
//
// Testdaten (testdaten/knoten_<id>_osm.json bzw. _av.json, abgerufen am 15.11.2026 wie die App: overpassAbfrageKnoten(id, 300), WFS LCSF
// ±150 m, Eigenschaften auf Art, Kanton, Qualitaet, BFSNr gekürzt; © OpenStreetMap-Mitwirkende (ODbL), AV Kanton Bern über geodienste.ch).
// Rechnung ohne Handeingaben, Parkfelder und Tempo aus dem Geoportal. Werte von 0.9.9 (3636813) mit denselben Daten in einer Kopie des
// Commits gerechnet.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { lv95, dist, type P } from '../geo'
import { osmParsen } from '../daten/osm'
import { avParsen, type GeoJson } from '../daten/av'
import { rechneKnoten } from './rechnen'
import { geradeZumKnoten, ZUF_SEHNE_GRAD } from './hauptachsen'
import type { Ergebnis } from './typen'

const lesen = (n: string) => JSON.parse(readFileSync(new URL(`./testdaten/${n}`, import.meta.url), 'utf8'))
function rechne(id: number, zufahrt: string): Ergebnis {
  const roh = lesen(`knoten_${id}_osm.json`)
  const el = roh.elements.find((x: { type: string; id: number }) => x.type === 'node' && x.id === id)
  const osm = osmParsen(roh), av = avParsen(lesen(`knoten_${id}_av.json`) as GeoJson)
  const r = rechneKnoten(osm, av, { knoten: id, zufahrt, avZentrum: lv95(el.lat, el.lon) as P })
  expect(r.meldungen).toEqual([])
  return r.ergebnis!
}
const K = (e: Ergebnis, r: string) => e.richtungen.find(x => x.richtung === r)!

describe('geradeZumKnoten: gerade Verlängerung nur, wo die Zufahrt selbst gerade läuft', () => {
  // Linien vom Knoten weg (Lage in Metern), Gerade nach Norden ab der Station s0 = 19
  const gerade: P[] = [[0, 19], [0, 40]]
  it('OSM-Linie gerade nach Norden: Gerade gilt', () => {
    expect(geradeZumKnoten(gerade, [[0, 0], [0, 40]], 19)).toBe(true)
  })
  it('OSM-Linie am Knoten 3 m daneben (Sehne 9°, Cäcilienstrasse 282774166 rund 11°): Gerade gilt', () => {
    expect(geradeZumKnoten(gerade, [[3, 0], [0, 19], [0, 40]], 19)).toBe(true)
  })
  it(`Zufahrt biegt: Sehne der OSM-Linie bis 19 m 20° neben der Geraden (> ${ZUF_SEHNE_GRAD}°): Gerade gilt nicht`, () => {
    const w = 20 * Math.PI / 180
    expect(geradeZumKnoten(gerade, [[-19 * Math.sin(w) / Math.cos(w), 0], [0, 19], [0, 40]], 19)).toBe(false)
  })
  it('ohne Verlängerung (s0 = 0): gilt', () => {
    expect(geradeZumKnoten(gerade, [[5, 0], [0, 40]], 0)).toBe(true)
  })
})

describe('Zufahrt im Bogen über die Mündung (Meldung 15.11.2026)', () => {
  it('Gutenbergstrasse 282774210, Zufahrt 25922990: D 1,6 m und K rechts 2,0 m neben 0.9.9 (b410738: 5,2 bzw. 12,6 m), Achse der OSM-Form ' +
    'entlang, erfüllt wie 0.9.9', () => {
    const e = rechne(282774210, '25922990:24:-1')
    expect(dist(e.D, [2599649.67, 1199058.71])).toBeLessThan(2.0)
    expect(dist(K(e, 'rechts').K, [2599655.45, 1199048.77])).toBeLessThan(2.5)
    expect(K(e, 'rechts').status).toBe('erfuellt')
    expect(e.herleitung?.[0]).toContain('die Zufahrt biegt dort) der Form der OSM-Linie entlang')
  })
  it('Sulgenbachstrasse 132704429, Zufahrt 13996550: D 0,3 m und K rechts 0,9 m neben 0.9.9 (b410738: D 5,2 m auf dem Trottoir), ' +
    'erfüllt wie 0.9.9', () => {
    const e = rechne(132704429, '13996550:0:1')
    expect(dist(e.D, [2599617.21, 1199023.44])).toBeLessThan(1.0)
    expect(dist(K(e, 'rechts').K, [2599616.8, 1199035.26])).toBeLessThan(1.5)
    expect(K(e, 'rechts').status).toBe('erfuellt')
    expect(e.herleitung?.[0]).toContain('der Form der OSM-Linie entlang')
  })
})
