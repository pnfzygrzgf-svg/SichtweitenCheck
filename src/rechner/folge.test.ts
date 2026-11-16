// Nebenbefund des Nutzers 16.11.2026 (Knoten 308075535): die Fahrlinie auf dem anschliessenden Weg muss auf der AV-Fahrbahn liegen
import { describe, it, expect } from 'vitest'
import { folgeVersatz } from './rechnen'
import type { P } from '../geo'

describe('folgeVersatz', () => {
  // Weg nach Norden auf E 0; Fahrbahn E −3 bis E 3 (links der Laufrichtung = Westen = negative E)
  const folge: P[] = [[0, 0], [0, 50]]
  const auf = (p: P) => p[0] >= -3 && p[0] <= 3
  it('behält einen Versatz auf der Fahrbahn', () => {
    expect(folgeVersatz(folge, 1, { auf, abstand: 1.5 })).toBe(1)
  })
  it('legt eine Linie neben der Fahrbahn (Garten) auf die Fahrbahn, 1,50 m vom Rand', () => {
    expect(folgeVersatz(folge, 4, { auf, abstand: 1.5 })).toBeCloseTo(1.5, 6)
  })
  it('ohne Fahrbahn in der AV bleibt der Versatz', () => {
    expect(folgeVersatz(folge, 4, { auf: () => false, abstand: 1.5 })).toBe(4)
  })
})
