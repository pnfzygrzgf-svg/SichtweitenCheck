// Ausrundung am Achsanfang (Bildprüfung 14.11.2026): Die Parallele zum Bord der Zufahrt folgt am Knoten der Eckausrundung; die Achse soll
// erst dort beginnen, wo sie gerade weiterläuft (der Aufrufer verlängert sie von dort gerade zum Knoten). Lage in Metern, Linie vom Knoten weg.
// Beispiel 7209686 (Zufahrt 5089952): die Achse dreht auf den ersten 10 m um rund 37°, danach gerade.

import { describe, expect, it } from 'vitest'
import type { P } from '../geo'
import { geradeAbAnfang, ZUF_AUSRUNDUNG_MAX_M } from './hauptachsen'

/** Linie je 1 m: zuerst bogen m mit gleichmässiger Drehung um grad, dann gerade m geradeaus */
function linie(bogen: number, grad: number, gerade: number): P[] {
  const out: P[] = [[0, 0]]
  let w = 0, p: P = [0, 0]
  for (let i = 0; i < bogen + gerade; i++) {
    if (i < bogen) w += (grad / bogen) * Math.PI / 180
    p = [p[0] + Math.sin(w), p[1] + Math.cos(w)]
    out.push(p)
  }
  return out
}

describe('geradeAbAnfang: Ausrundung am Achsanfang', () => {
  it('Ausrundung 37° auf 10 m, danach gerade: die Achse beginnt am Ende der Ausrundung (rund 10 m)', () => {
    const g = geradeAbAnfang(linie(10, 37, 30))
    expect(g).toBeGreaterThanOrEqual(8)
    expect(g).toBeLessThanOrEqual(11)
  })
  it('gerade Linie: keine Ausrundung (0)', () => {
    expect(geradeAbAnfang(linie(0, 0, 40))).toBe(0)
  })
  it('Zufahrt im Bogen (R rund 40 m auf 40 m): nirgends gerade, keine Ausrundung (0)', () => {
    expect(geradeAbAnfang(linie(40, 57, 0))).toBe(0)
  })
  it(`Bogen länger als ${ZUF_AUSRUNDUNG_MAX_M} m: die Zufahrt biegt selbst, keine Ausrundung (0)`, () => {
    expect(geradeAbAnfang(linie(25, 40, 30))).toBe(0)
  })
  it('zu kurze Linie (unter 13 m): keine Ausrundung (0)', () => {
    expect(geradeAbAnfang(linie(5, 30, 5))).toBe(0)
  })
})
