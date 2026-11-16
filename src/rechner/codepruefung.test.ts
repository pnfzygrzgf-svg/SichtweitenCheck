// Codeprüfung 16.11.2026 (Fable, Befunde SC1–SC10, Bericht SichtweitenCheck/Review_2026-11-15/Code_SichtweitenCheck.md): konstruierte Fälle
// aus den Nachweisen. Lage in Metern um O, Achsen wie in bordarm.test.ts.
import { describe, expect, it } from 'vitest'
import { wgs, type P } from '../geo'
import { rechneKnoten } from './rechnen'
import { radwegNeben, veloStreifenMitte } from './velo'

const O: P = [2600000, 1200000]
const lv = (x: number, y: number): P => [O[0] + x, O[1] + y]
const ll = (x: number, y: number): [number, number] => wgs(O[0] + x, O[1] + y)
const rel = (p: P) => [p[0] - O[0], p[1] - O[1]]

describe('SC1: Trottoirnase vor der Mündung wird nicht gerade überfahren', () => {
  // T-Knoten: Hauptstrasse West–Ost (y −3 … 3), Zufahrt von Süden (x −2,5 … 2,5); Trottoirnase am rechten Rand der Zufahrt (Osten) von
  // y −12 bis zur Ecke, Rand tiefe m weiter innen
  const W = 400
  const weg = (id: number, knoten: [number, number, number][], tags: Record<string, string>) =>
    ({ id, tags, knoten: knoten.map(k => k[0]), geom: knoten.map(k => ll(k[1], k[2])) })
  const osm = () => ({
    wege: [weg(1, [[10, -W, 0], [12, 0, 0], [13, W, 0]], { highway: 'unclassified', name: 'Hauptstrasse', maxspeed: '30' }),
      weg(2, [[12, 0, 0], [20, 0, -W]], { highway: 'residential', name: 'Nebenstrasse', maxspeed: '30' })],
    tram: [], uebergaenge: [], ampeln: [], relationen: [], querungen: [], vortritt: [],
  })
  const flaeche = (art: string, ring: P[]) => ({ art, kanton: 'BE', qualitaet: 'AV93', bfs: 351, ringe: [ring] })
  const av = (tiefe: number) => {
    const xn = 2.5 - tiefe
    const ost: P[] = [lv(2.5, -W), lv(2.5, -13), lv(xn, -12), lv(xn, -3)]
    return [flaeche('Strasse_Weg', [lv(-W, -3), lv(-2.5, -3), lv(-2.5, -W), ...ost, lv(W, -3), lv(W, 3), lv(-W, 3)]),
      flaeche('Trottoir', [lv(-W, -3), lv(-2.5, -3), lv(-2.5, -W), lv(-5.5, -W), lv(-5.5, -6), lv(-W, -6)]),
      flaeche('Trottoir', [...ost, lv(W, -3), lv(W, -6), lv(5.5, -6), lv(5.5, -W)]),
      flaeche('Trottoir', [lv(-W, 3), lv(W, 3), lv(W, 6), lv(-W, 6)])]
  }
  for (const tiefe of [0.8, 1.0, 1.2, 1.4, 1.5]) it(`Nase ${tiefe} m: Achse an D mindestens 0,90 m vom Nasenrand (2e34bcf: bis 0,64 m auf dem Trottoir)`, () => {
    const e = rechneKnoten(osm() as never, av(tiefe) as never, { knoten: 12, zufahrt: '2:0:1' }).ergebnis!
    expect(2.5 - tiefe - rel(e.Dachse)[0]).toBeGreaterThanOrEqual(0.9)
  })
})

describe('SC6: in OSM geteilter Radweg zählt als ein Radweg', () => {
  const ml: P[] = [lv(0, 0), lv(-200, 0)]
  const rw = (id: number, x0: number, x1: number) => ({ id, tags: { highway: 'cycleway' }, linie: [lv(x0, -4.5), lv(x1, -4.5)] })
  it('geteilt bei 17 m (knotennahes Stück 13–17 m mit 2 Treffern): Radweg wie ungeteilt', () => {
    expect(radwegNeben(ml, 3, 3, [rw(50, -13, -60)])).not.toBeNull()
    const r = radwegNeben(ml, 3, 3, [rw(50, -13, -17), rw(51, -17, -60)])
    expect(r).not.toBeNull()
    expect(r!.id).toBe(51)
  })
})

describe('SC9: Velostreifen in Mittellage', () => {
  it('cycleway:lanes mit «lane» nicht ganz rechts: Mittellage; ganz rechts bzw. ohne Tag: nicht', () => {
    expect(veloStreifenMitte({ 'cycleway:lanes': 'no|lane|no|no' }, false)).toBe(true)
    expect(veloStreifenMitte({ 'cycleway:lanes': 'no|no|lane' }, false)).toBe(false)
    expect(veloStreifenMitte({}, false)).toBe(false)
    expect(veloStreifenMitte({ 'cycleway:lanes:backward': 'lane|no', 'cycleway:lanes:forward': 'no|lane' }, true)).toBe(true)
  })
})
