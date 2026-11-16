// ── Achsen am Knoten: Mittellinien der Arme, Querschnitt aus der AV, Fahrstreifenachsen, Kreuzungspunkt K (E0) ──
//
// Mittellinie eines Arms: OSM-Weg vom Knoten weg, an Wegenden weiter auf dem Weg mit der kleinsten Richtungsänderung bis 45°,
// sonst gerade verlängert (OsmAchsen.spur aus fgsCheck). Querschnitt: AV-Fahrbahn quer zur Mittellinie (Fahrbahn.sehne), Median
// über einen Abschnitt ausserhalb der Einmündung; dazu die Ränder je Stelle bis zum Ende der Mittellinie
// (fahrstreifen.randProfil), damit die Achsen der AV-Fahrbahn folgen, auch wenn die OSM-Linie schräg zu ihr liegt (versetztVariabel).
// Konvention: u = Richtung der Mittellinie vom Knoten weg; seitliche Lage positiv nach links von u. Der Verkehr, der auf einem
// Arm zum Knoten fährt, fährt in Richtung −u; sein rechter Fahrbahnrand liegt darum links von u (Rechtsverkehr).
// Fahrstreifenachse der vortrittsberechtigten Fahrzeuge (VSS 40 273, Ziffer 10, Abb. 1): Fahrzeugmitte d = 1,50 m vom rechten
// Fahrbahnrand. Nach links liegt sie auf der nahen, nach rechts auf der fernen Fahrbahnhälfte; das ergibt sich hier von selbst,
// weil der Verkehr jeweils vom Arm her kommt.
// Parkstreifen (Folgeauftrag E2a, Regel aus fgsCheck fahrstreifenmitte): liegen Parkfelder auf der Fahrbahn am rechten
// Rand, läuft die Achse d neben dem Parkstreifen statt neben dem AV-Rand (Abzug regional 1,90 m bzw. 2,00 m, durchgehend, auch in
// Lücken). Prüfpunkte PARK_SONDE_M innerhalb des Rands, je QUER_SCHRITT_M; ein Prüfpunkt trifft, wenn ein Feld höchstens
// PARK_SONDE_RADIUS_M entfernt ist (ParkRaster.trifft). Seit 31.10.2026 zählen Parkfelder aller Klassen. Abweichend von fgsCheck (mindestens 2 Treffer) braucht es Treffer an
// mindestens 2 Feldern bzw. PARK_EIN_FELD_TREFFER an einem Feld (Längsparkierung, Streifen aus OSM, Feld für zwei Fahrzeuge):
// ein einzelnes Feld von 5 m trifft bei 2 m Abstand schon 2 bis 3 Prüfpunkte und soll die Achse nicht verschieben.
// Kreuzungspunkt K (Ziffer 4): Schnitt der Achse des Zufahrtsstreifens mit der Fahrstreifenachse; beide Achsen sind dafür über
// den Knoten hinaus gerade verlängert (VERLAENGERUNG_M).
// AV-Bord (Plan AV-Geometrie A7, 13.11.2026): liefert das Bordmodell (bordarm.ts) den Rand eines Arms, gilt er statt der Sehnen quer zur
// OSM-Linie: Ränder je Stelle aus der Führungslinie, Breite senkrecht zum Bord (querschnitt mit bord); Fahrstreifen-, Velo- und
// Überholachse sowie der Rand für B als Parallelen zur Führungslinie (amRand); Parkierungssonden am gemessenen Rand (sondenRechts).
// In Lücken des Bords («Rand unbekannt») und ohne Bord rechnet alles wie bisher aus dem Randprofil («aus OSM geschätzt»).

import { type P, add, dist, dot, einheit, links, sub, median, segSchnitt } from '../geo'
import { bordBis, type ArmBord, type Seite } from './bordarm'
import type { OsmNetz } from './netz'
import type { Fahrbahn } from './flaechen'
import { SEHNE_HALB } from './flaechen'
import { OsmAchsen, type SpurEnde, type SpurWechsel } from './achsen'
import { teilungsFortsetzung, einbahnTeilung } from './knoten'
import { punkteAufSpur } from './spur'
import { streckeLaenge } from './netz'
import { osmBreite, PARK_MIN_TREFFER, PARK_SONDE_M, randProfilEntlang, profilBei, bezugsBreite, type RandProfil } from './fahrstreifen'
import type { ArmInfo } from './typen'
import type { ParkRaster } from './hindernisse'
import { abstandPunkt } from './poly'

/** VSS 40 273 Ziffer 10 (Abb. 1): Abstand Mitte Motorfahrzeug – rechter Fahrbahnrand */
export const D_MFZ_M = 1.5
/** Achsen über den Knoten hinaus gerade verlängert, damit sich Zufahrtsachse und Fahrstreifenachse sicher schneiden */
export const VERLAENGERUNG_M = 30
/** Querschnitt der vortrittsberechtigten Strasse: Median der AV-Sehnen von QUER_VON_M bis QUER_BIS_M ab dem Knoten */
export const QUER_VON_M = 6
export const QUER_BIS_M = 40
export const QUER_SCHRITT_M = 2
export const QUER_MIN = 3
/** Annahme (Beispiel Hubelmattstrasse/Loryplatz): stösst die AV-Fahrbahn an mehr als diesem Anteil der Querschnittstellen
 *  an die Suchgrenze (kein Rand innert SEHNE_HALB: Platz oder Kreuzungsfläche neben dem Arm), gilt der AV-Querschnitt nicht, auch wenn
 *  einzelne Sehnen einen fernen Rand treffen (z. B. den Rand der nächsten Strasse jenseits des Platzes); Breite bzw. Lage aus OSM */
export const SEHNE_OFFEN_ANTEIL = 0.5
/** ohne AV-Querschnitt und ohne OSM-Breite angenommene Fahrbahnbreite (Annahme E0) */
export const BREITE_ANNAHME_M = 6.0

/** Teilung der Fahrbahn auf der Mittellinie eines Arms (Beispiel Knoten 282773328): ab ab [m ab dem Knoten] folgt die
 *  Linie am OSM-Knoten «knoten» der zuführenden Einbahn wid */
export interface ArmTeilung { ab: number; knoten: number; wid: number }
/** Mittellinie eines Arms mit dem Ende der OSM-Linie (SpurEnde), den Teilungen und den Stellen, ab denen die Fahrbahn eine andere ist
 *  (abschnitte, Bogenlänge: Teilung in zwei Einbahnen bzw. Zusammenführung zweier Einbahnen; dort beginnt im Querschnitt ein eigenes
 *  Randprofil) */
export interface ArmLinie { linie: P[]; ende: SpurEnde | null; teilungen: ArmTeilung[]; abschnitte: number[] }
/** ArmLinie aus dem Ergebnis von OsmAchsen.spurMitEnde: Teilungen = Wechsel nach vorzug; Zusammenführung = Wechsel von einer der
 *  beiden Einbahnen auf den Weg mit beiden Richtungen an einer Einbahnteilung, nur nach einer Teilung (ein Arm, der am Knoten schon
 *  Einbahn ist, rechnet wie bisher mit einem Randprofil) */
export function armLinieAus(netz: OsmNetz, r: { linie: P[]; ende: SpurEnde | null; wechsel: SpurWechsel[] }): ArmLinie {
  const zusammen = (w: SpurWechsel) => {
    const t = netz.P.has(w.knoten) ? einbahnTeilung(netz, w.knoten) : null
    return !!t && t.beide[0] === w.nach && (t.zu[0] === w.von || t.weg[0] === w.von)
  }
  const erste = r.wechsel.findIndex(w => w.vorgabe)
  return { linie: r.linie, ende: r.ende, teilungen: r.wechsel.filter(w => w.vorgabe).map(w => ({ ab: w.ab, knoten: w.knoten, wid: w.nach })),
    abschnitte: erste < 0 ? [] : r.wechsel.filter((w, k) => w.vorgabe || (k > erste && zusammen(w))).map(w => w.ab) }
}

/** Mittellinie eines Arms vom Knoten weg bis laenge (Netz, an Wegenden bis 45° weiter, sonst gerade; an einer Teilung in zwei
 *  Einbahnen auf der zuführenden, armMittellinieMitEnde) */
export function armMittellinie(netz: OsmNetz, achsen: OsmAchsen, arm: Pick<ArmInfo, 'wid' | 'i' | 'sd' | 'richtung'>, laenge: number): P[] {
  return armMittellinieMitEnde(netz, achsen, arm, laenge).linie
}
/** wie armMittellinie, dazu die Stelle, ab der die Linie gerade verlängert ist (SpurEnde; null: folgt bis laenge den OSM-Wegen bzw. Weg
 *  ohne Achse). Beispiel Knoten 282773328: teilt sich die Fahrbahn des Arms in zwei Einbahnen (einbahnTeilung), folgt die
 *  Linie der zuführenden Einbahn, denn auf ihr kommt der Verkehr zum Knoten (Fahrzeuge mit Vortritt und die wartenden auf der
 *  Zufahrt); teilungen: wo und auf welchen Weg. seite 'weg': die Linie der Gegenrichtung (wegführende Einbahn), für Rand, Trottoir und
 *  Radweg auf der Seite des Verkehrs vom Knoten weg */
export function armMittellinieMitEnde(netz: OsmNetz, achsen: OsmAchsen, arm: Pick<ArmInfo, 'wid' | 'i' | 'sd' | 'richtung'>,
  laenge: number, seite: 'zu' | 'weg' = 'zu'): ArmLinie {
  const idx = achsen.linien.findIndex(l => l.wid === arm.wid)
  if (idx < 0) {
    const p0 = netz.p(netz.w(arm.wid).nds[arm.i])
    return { linie: [p0, add(p0, arm.richtung, laenge)], ende: null, teilungen: [], abschnitte: [] }
  }
  const start: [number, number, number] = arm.sd > 0 ? [idx, arm.i, 0] : [idx, arm.i - 1, 1]
  return armLinieAus(netz, achsen.spurMitEnde(start, arm.richtung, laenge, teilungsFortsetzung(netz, seite)))
}

/** Polylinie ab ihrem Anfang in Schritten neu abtasten und seitlich versetzen (positiv nach links der Laufrichtung) */
export function versetzt(linie: P[], versatz: number, schritt = 1): P[] {
  return versetztVariabel(linie, () => versatz, schritt)
}

/** wie versetzt, aber mit seitlicher Lage je Bogenlänge s der Linie (Achse folgt der AV-Fahrbahn) */
export function versetztVariabel(linie: P[], versatz: (s: number) => number, schritt = 1): P[] {
  const L = streckeLaenge(linie)
  const ab: number[] = []
  for (let s = 0; s < L - 1e-9; s += schritt) ab.push(s)
  ab.push(L)
  return punkteAufSpur(linie, ab).map(([q, t], i) => add(q, links(t), versatz(ab[i])))
}

/** Mündungsbereich der Zufahrt glätten (Beispiel Jolimontstrasse / Gruberstrasse): kurze Knickstücke der OSM-Linie
 *  direkt am Knoten (1 bis 3 m lange Segmente mit abweichender Richtung) stellten D, F_B und die Verlängerung schief, weil die
 *  Tangente an D aus diesen Stücken kam. Die ersten MUENDUNG_BIS_M der Linie werden durch eine Gerade ersetzt, deren Richtung
 *  die mittlere Richtung zwischen MUENDUNG_VON_M und MUENDUNG_BIS_M ist, verankert am Punkt bei MUENDUNG_BIS_M (ab dort folgt
 *  die Linie wieder der OSM-Geometrie, in 1-m-Schritten abgetastet). Kurze Linien bleiben unverändert. */
export const MUENDUNG_VON_M = 2
export const MUENDUNG_BIS_M = 12
/** Übergang von der Geraden zurück auf die OSM-Linie (linear gemischt), damit die seitlich versetzte Achse keinen Sprung macht */
export const MUENDUNG_UEBERGANG_M = 8
export function muendungGeglaettet(linie: P[]): P[] {
  const L = streckeLaenge(linie)
  if (linie.length < 2 || L <= MUENDUNG_BIS_M + 1) return linie
  const [[a], [b]] = punkteAufSpur(linie, [MUENDUNG_VON_M, MUENDUNG_BIS_M])
  if (dist(a, b) < 1e-6) return linie
  const u = einheit(sub(b, a))
  const ab: number[] = []
  for (let s = MUENDUNG_BIS_M; s < L - 1e-9; s += 1) ab.push(s)
  ab.push(L)
  const rest = punkteAufSpur(linie, ab).map(([q], k) => {
    const w = Math.min(1, (ab[k] - MUENDUNG_BIS_M) / MUENDUNG_UEBERGANG_M)        // 0 bei b (Gerade) … 1 ab dem Ende des Übergangs
    const gerade = add(b, u, ab[k] - MUENDUNG_BIS_M)
    return [gerade[0] * (1 - w) + q[0] * w, gerade[1] * (1 - w) + q[1] * w] as P
  })
  return [add(b, u, -MUENDUNG_BIS_M), ...rest]
}

/** Polylinie am Anfang gerade um m verlängern (Richtung der ersten 3 m) */
export function mitVerlaengerung(linie: P[], m = VERLAENGERUNG_M): P[] {
  const q = punkteAufSpur(linie, [Math.min(3, streckeLaenge(linie))])
  const t = einheit(sub(q.length ? q[0][0] : linie[1], linie[0]))
  return [add(linie[0], t, -m), ...linie]
}

export interface Schnitt { p: P; sa: number; sb: number }

/** alle Schnitte der Polylinien a und b mit Bogenlänge auf beiden */
export function schnitte(a: P[], b: P[]): Schnitt[] {
  const out: Schnitt[] = []
  let sa = 0
  for (let i = 0; i < a.length - 1; i++) {
    const la = dist(a[i], a[i + 1])
    let sb = 0
    for (let k = 0; k < b.length - 1; k++) {
      const lb = dist(b[k], b[k + 1])
      const x = segSchnitt(a[i], a[i + 1], b[k], b[k + 1])
      if (x) out.push({ p: add(a[i], sub(a[i + 1], a[i]), x[0]), sa: sa + la * x[0], sb: sb + lb * x[1] })
      sb += lb
    }
    sa += la
  }
  return out
}

/** Schnitt von a und b, der p am nächsten liegt */
export function schnittBei(a: P[], b: P[], p: P): Schnitt | null {
  const s = schnitte(a, b)
  return s.length ? s.reduce((x, y) => (dist(y.p, p) < dist(x.p, p) ? y : x)) : null
}

/** Lotfusspunkt von p auf die Polylinie: Bogenlänge und Punkt */
export function lot(linie: P[], p: P): { s: number; p: P } {
  let best = { s: 0, p: linie[0], d: Infinity }, acc = 0
  for (let k = 0; k < linie.length - 1; k++) {
    const a = linie[k], v = sub(linie[k + 1], a), l = Math.hypot(v[0], v[1])
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (l * l))) : 0
    const q = add(a, v, t), d = dist(p, q)
    if (d < best.d) best = { s: acc + l * t, p: q, d }
    acc += l
  }
  return { s: best.s, p: best.p }
}

/** Polylinie ab der Bogenlänge s (Anfang interpoliert) */
export function abBogen(linie: P[], s: number): P[] {
  let acc = 0
  for (let k = 0; k < linie.length - 1; k++) {
    const l = dist(linie[k], linie[k + 1])
    if (acc + l >= s && l > 0) {
      const f = (s - acc) / l
      return [add(linie[k], sub(linie[k + 1], linie[k]), f), ...linie.slice(k + 1)]
    }
    acc += l
  }
  return [linie[linie.length - 1]]
}

export interface Querschnitt {
  links: number           // Abstand Mittellinie – Fahrbahnrand links von u [m]
  rechts: number          // Abstand Mittellinie – Fahrbahnrand rechts von u [m]
  quelle: string
  annahme: boolean
  /** Ränder je Stelle (Sehne nach links von u: profil.rechts = Rand links von u, profil.links = Rand rechts
   *  von u), ab QUER_VON_M bis zum Ende der Mittellinie; fehlt ohne genügend AV-Querschnitte (dann gilt der Median) */
  profil?: RandProfil
  /** AV-Bord des Arms (A7): Führungslinie und gemessener Rand je Seite; profil dann ab dem Knoten aus der Führungslinie (Lage auf der
   *  Achsnormalen), in Lücken zwischen den Bordstellen linear, eine Seite ganz ohne Bord aus den Sehnen wie bisher */
  bord?: ArmBord
  /** Seiten (links/rechts von u), deren Rand aus dem Bord kommt */
  bordSeiten?: Record<Seite, boolean>
  /** Fahrbahnbreite senkrecht zum Bord (Median der Querschnitte des Bordmodells von bis bis); fehlt ohne Bord auf beiden Seiten */
  breite?: number
}

/** Fahrbahnbreite eines Querschnitts: senkrecht zum Bord, sonst Summe der Abstände zur Mittellinie */
export function fahrbahnBreite(qs: Querschnitt): number {
  return qs.breite ?? qs.links + qs.rechts
}

/** Abstand Mittellinie – Fahrbahnrand links von u bei der Bogenlänge s (Profil, sonst Median) */
export function randLinksBei(qs: Querschnitt, s: number): number {
  return qs.profil ? profilBei(qs.profil.s, qs.profil.rechts, s) : qs.links
}
/** Abstand Mittellinie – Fahrbahnrand rechts von u bei der Bogenlänge s (Profil, sonst Median) */
export function randRechtsBei(qs: Querschnitt, s: number): number {
  return qs.profil ? profilBei(qs.profil.s, qs.profil.links, s) : qs.rechts
}

/**
 * Querschnitt eines Arms aus der AV: Median der Sehnen quer zur Mittellinie von von bis bis (ab dem Knoten). Sehnen, die an die
 * Suchlänge stossen (Einmündung, Platz), zählen nicht. Ohne AV: Breite aus OSM (width, lanes), sonst BREITE_ANNAHME_M.
 * Dazu die Ränder je Stelle von von bis zum Ende der Mittellinie (randProfil, Bezugsbreite = Median), damit
 * Fahrstreifen-, Velo- und Überholachse sowie der Rand der AV-Fahrbahn folgen, wenn die OSM-Linie schräg zu ihr liegt.
 * abschnitte (Beispiel Knoten 282773328; ArmLinie.abschnitte): ab jeder dieser Stellen ist die Fahrbahn eine andere (Teilung
 * in zwei Einbahnen, Zusammenführung): dort beginnt ein eigenes Randprofil mit eigener Bezugsbreite, sonst verwürfe es die schmalere
 * bzw. breitere Fahrbahn als Ausreisser. Abschnitte ohne Randprofil überbrückt profilBei (vor dem ersten gültigen konstant).
 * bord (A7): AV-Bord des Arms auf derselben Mittellinie (bordarm.armBord); hat eine Seite an mindestens QUER_MIN Stellen von von bis bis
 * eine Führungslinie, kommt ihr Rand aus dem Bord (querschnittBord).
 */
export function querschnitt(netz: OsmNetz, fahrbahn: Fahrbahn, mittellinie: P[], wid: number, von = QUER_VON_M, bis = QUER_BIS_M,
  abschnitte: number[] = [], bord: ArmBord | null = null): Querschnitt {
  const alt = querschnittSehnen(netz, fahrbahn, mittellinie, wid, von, bis, abschnitte)
  if (!bord) return alt
  // Teilung der Fahrbahn: der Bord gilt bis zur ersten Teilung, dahinter wie bisher die Sehnen je Abschnitt (bordBis)
  const teilung = abschnitte.length ? Math.min(...abschnitte) : Infinity
  return querschnittBord(alt, bordBis(bord, teilung), mittellinie, von, bis, teilung)
}

const f1q = (x: number) => x.toFixed(1).replace('.', ',')
/**
 * Querschnitt aus dem AV-Bord (A7). Je Stelle ab dem Knoten (QUER_SCHRITT_M) die Lage der Führungslinie auf der Achsnormalen; in Lücken
 * zwischen Bordstellen linear (davor und danach konstant, wie profilBei), eine Seite mit weniger als QUER_MIN Bordstellen von von bis
 * bis ganz aus den Sehnen (alt). Breite = Median der Querschnitte des Bordmodells von von bis bis (senkrecht zum Bord, gemessener Rand).
 * links/rechts = Median der Lagen von von bis bis (wie bisher auf der Achsnormalen). Ohne Bord auf beiden Seiten: alt.
 */
export function querschnittBord(alt: Querschnitt, bord: ArmBord, mittellinie: P[], von = QUER_VON_M, bis = QUER_BIS_M,
  teilung = Infinity): Querschnitt {
  const L = streckeLaenge(mittellinie)
  const st: number[] = []
  for (let s = 0; s <= L + 1e-9; s += QUER_SCHRITT_M) st.push(s)
  if (L - st[st.length - 1] > 1e-6) st.push(L)
  const imFenster = (s: number) => s >= von - 1e-9 && s <= bis + 1e-9
  // Lage je Stelle: Abstand zum Rand links von u bzw. rechts von u (positiv), null ohne Führungslinie
  const lagen = (X: Seite) => st.map(s => { const f = bord.fuehrung(X, s); return f ? Math.abs(f.quer) : null })
  const roh: Record<Seite, (number | null)[]> = { links: lagen('links'), rechts: lagen('rechts') }
  const ok: Record<Seite, boolean> = { links: false, rechts: false }
  for (const X of ['links', 'rechts'] as const) ok[X] = roh[X].filter((x, i) => x !== null && imFenster(st[i])).length >= QUER_MIN
  if (!ok.links && !ok.rechts) return alt
  const fuellen = (X: Seite, altBei: (s: number) => number): number[] => {
    if (!ok[X]) return st.map(altBei)
    const s0 = st.filter((_, i) => roh[X][i] !== null), w0 = roh[X].filter((x): x is number => x !== null)
    return st.map((s, i) => roh[X][i] ?? (s > teilung + 1e-9 ? altBei(s) : profilBei(s0, w0, s)))
  }
  const li = fuellen('links', s => randLinksBei(alt, s)), re = fuellen('rechts', s => randRechtsBei(alt, s))
  const fenster = st.map((_, i) => i).filter(i => imFenster(st[i]))
  const breiten = ok.links && ok.rechts ? fenster.map(i => bord.breite(st[i])).filter((b): b is number => b !== null) : []
  const breite = breiten.length >= QUER_MIN ? median(breiten) : undefined
  const nBord = st.filter((_, i) => (ok.links && roh.links[i] !== null) || (ok.rechts && roh.rechts[i] !== null)).length
  const profil: RandProfil = { s: st, rechts: li, links: re, n: nBord, verworfen: 0, breite: breite ?? median(fenster.map(i => li[i] + re[i])) }
  const lueckenL = ok.links ? roh.links.filter((x, i) => x === null && imFenster(st[i]) && st[i] <= teilung).length : 0
  const lueckenR = ok.rechts ? roh.rechts.filter((x, i) => x === null && imFenster(st[i]) && st[i] <= teilung).length : 0
  const teile = [breite !== undefined ? `Fahrbahn ${f1q(breite)} m senkrecht zum Bord, Median aus ${breiten.length} Querschnitten` : '',
    ok.links && ok.rechts ? 'Ränder je Stelle aus dem Bord' : `ein Rand aus dem Bord, der andere ohne AV-Bord aus OSM geschätzt (${alt.quelle})`,
    lueckenL + lueckenR ? 'Lücken im Bord (Rand unbekannt) aus der OSM-Linie geschätzt' : '',
    teilung < Infinity ? `ab der Teilung der Fahrbahn nach ${Math.round(teilung)} m aus den AV-Sehnen wie bisher` : '', 'Lage folgt der Fahrbahn'].filter(x => x)
  return { links: median(fenster.map(i => li[i])), rechts: median(fenster.map(i => re[i])), quelle: `AV-Bord (${teile.join('; ')})`,
    annahme: alt.annahme && !(ok.links && ok.rechts), profil, bord, bordSeiten: ok, ...(breite !== undefined ? { breite } : {}) }
}

/** Querschnitt aus den Sehnen quer zur Mittellinie (bis A7 die einzige Rechnung; ohne Bord weiterhin) */
function querschnittSehnen(netz: OsmNetz, fahrbahn: Fahrbahn, mittellinie: P[], wid: number, von: number, bis: number,
  abschnitte: number[]): Querschnitt {
  const ab: number[] = []
  for (let s = von; s <= bis + 1e-9; s += QUER_SCHRITT_M) ab.push(s)
  const li: number[] = [], re: number[] = [], sGut: number[] = []
  let gemessen = 0
  punkteAufSpur(mittellinie, ab).forEach(([q, t], k) => {
    const sh = fahrbahn.sehne(q, links(t))
    if (sh) gemessen++
    if (!sh || Math.max(sh[0], sh[1]) >= SEHNE_HALB - 0.5) return
    li.push(sh[0]); re.push(sh[1]); sGut.push(ab[k])
  })
  const offen = gemessen - li.length
  const platz = offen > SEHNE_OFFEN_ANTEIL * gemessen
  const platzText = platz ? ` (AV: an ${offen} von ${gemessen} Stellen kein Fahrbahnrand innert ${String(SEHNE_HALB).replace('.', ',')} m, ` +
    'Platz oder Kreuzungsfläche neben dem Arm)' : ''
  if (li.length >= QUER_MIN && !platz) {
    const l = median(li), r = median(re)
    const L = streckeLaenge(mittellinie)
    // Abschnitte: Beginn je Abschnitt (der erste bei von)
    const anfaenge = [von, ...[...abschnitte].filter(x => x > von + 1e-9 && x < L).sort((x, y) => x - y)]
    const teile: RandProfil[] = []
    for (let k = 0; k < anfaenge.length; k++) {
      const bisK = k + 1 < anfaenge.length ? anfaenge[k + 1] : L + 1e-9
      const abP: number[] = []
      for (let s = anfaenge[k]; s < bisK - 1e-9 || (k + 1 === anfaenge.length && s <= L + 1e-9); s += QUER_SCHRITT_M) abP.push(s)
      // Bezugsbreite im ersten Abschnitt: die am besten gestützte Breite der Sehnen von von bis bis (bezugsBreite), nicht ihr Median l + r
      // (Mündungen); in den übrigen die eigene (randProfil)
      const brK = li.map((x, i) => x + re[i]).filter((_, i) => sGut[i] < bisK)
      const p = abP.length ? randProfilEntlang(fahrbahn, mittellinie, abP, k === 0 ? (brK.length ? bezugsBreite(brK) : null) : null) : null
      if (p) teile.push(p)
    }
    const profil: RandProfil | null = !teile.length ? null : teile.length === 1 ? teile[0] : { ...teile[0], s: teile.flatMap(p => p.s),
      rechts: teile.flatMap(p => p.rechts), links: teile.flatMap(p => p.links), n: teile.reduce((x, p) => x + p.n, 0),
      verworfen: teile.reduce((x, p) => x + p.verworfen, 0), ersetzt: teile.reduce((x, p) => x + (p.ersetzt ?? 0), 0) }
    return { links: l, rechts: r, quelle: `AV-Querschnitt (Median aus ${li.length} Sehnen${profil ? `; Ränder je Stelle aus ${profil.n} ` +
      `Sehnen${teile.length > 1 ? ` in ${teile.length} Abschnitten (Fahrbahn geteilt)` : ''}, Lage folgt der Fahrbahn` : ''})`,
      annahme: false, ...(profil ? { profil } : {}) }
  }
  const [b, , q] = osmBreite(netz.w(wid).t)
  if (b !== null) return { links: b / 2, rechts: b / 2, quelle: `ohne AV-Querschnitt${platzText}: Breite aus OSM (${q}), Mitte am OSM-Weg`, annahme: true }
  return { links: BREITE_ANNAHME_M / 2, rechts: BREITE_ANNAHME_M / 2,
    quelle: `ohne AV-Querschnitt${platzText} und OSM-Breite: Fahrbahn ${String(BREITE_ANNAHME_M).replace('.', ',')} m angenommen, Mitte am OSM-Weg`, annahme: true }
}

/** Fahrstreifenachse des Verkehrs, der auf dem Arm zum Knoten fährt: d vom rechten Rand (links von u), vom Knoten weg */
export function fahrstreifenAchse(mittellinie: P[], qs: Querschnitt, d = D_MFZ_M): P[] {
  return amRand(mittellinie, qs, 'links', () => d)
}

/**
 * Linie im Abstand abstand(s) vom Rand der Seite (links bzw. rechts von u) zur Fahrbahn hin, vom Knoten weg je schritt (A7): mit Bord
 * die Parallele zur Führungslinie (Punkt der Führungslinie auf der Achsnormalen bei s plus abstand senkrecht zum Bord), in Lücken des
 * Bords und ohne Bord wie bisher die Mittellinie, um das Randprofil weniger abstand versetzt (versetztVariabel). Ein negativer Abstand
 * liegt ausserhalb der Fahrbahn (z. B. Aussenkante eines Radwegs).
 * Beispiel: Rand links von u auf N 3, OSM-Linie 5° schief, abstand 1,50 → alle Punkte auf N 1,50 (nicht 3 − 1,50 / cos 5°).
 */
export function amRand(mittellinie: P[], qs: Querschnitt, seite: Seite, abstand: (s: number) => number, schritt = 1): P[] {
  const sg = seite === 'links' ? 1 : -1
  const randBei = (s: number) => (seite === 'links' ? randLinksBei(qs, s) : randRechtsBei(qs, s))
  const bord = qs.bord && qs.bordSeiten?.[seite] ? qs.bord : null
  if (!bord) return versetztVariabel(mittellinie, s => sg * (randBei(s) - abstand(s)), schritt)
  const L = streckeLaenge(mittellinie)
  const ab: number[] = []
  for (let s = 0; s < L - 1e-9; s += schritt) ab.push(s)
  ab.push(L)
  return punkteAufSpur(mittellinie, ab).map(([q, t], i) => {
    const s = ab[i], f = bord.fuehrung(seite, s)
    return f ? add(f.p, f.innen, abstand(s)) : add(q, links(t), sg * (randBei(s) - abstand(s)))
  })
}

/** Annahme (3A, 14.11.2026): die Achse wird über die Mündung am Achsanfang nur gerade verlängert, wenn der linke Bord dort höchstens so viel
 *  von der Richtung des rechten Bords nach der Mündung abweicht (die Strasse läuft gerade weiter) */
export const ZUF_PARALLEL_GRAD = 10
/** Länge, über die die Richtung des rechten Bords nach der Mündung bestimmt wird */
const ZUF_RICHTUNG_M = 5

/** Annahme (Bildprüfung 14.11.2026): Am Achsanfang folgt die Parallele zum Bord der Eckausrundung in die Vortrittsstrasse; die Achse läuft
 *  erst dort gerade weiter, wo ihre Richtung über ZUF_LOKAL_M höchstens so viel von der Richtung danach (ZUF_REFERENZ_M) abweicht */
export const ZUF_GERADE_GRAD = 3
/** längste Ausrundung am Achsanfang, die gerade weitergeführt wird (weiter weg biegt die Zufahrt selbst) */
export const ZUF_AUSRUNDUNG_MAX_M = 15
const ZUF_LOKAL_M = 3, ZUF_REFERENZ_M = 10

/** Achse des Zufahrtsstreifens am AV-Bord (3A): Linie und Station, bis zu der die Achse über die Mündung am Achsanfang gerade verlängert ist
 *  (0: nicht verlängert, wie amRand); geradeAb: Station ab dem Knoten, ab der sie nach der Ausrundung gerade läuft (0: keine Ausrundung);
 *  osmBis: biegt die Zufahrt über die Mündung, folgt die Achse bis zu dieser Station der Form der OSM-Linie (sonst nicht gesetzt) */
export interface ZufahrtAmBord { linie: P[]; verlaengerungBis: number; geradeAb: number; osmBis?: number }

/** Richtung der Linie zwischen den Bogenlängen s0 und s1 */
function richtungZwischen(linie: P[], s0: number, s1: number): P | null {
  const q = punkteAufSpur(linie, [s0, s1])
  if (q.length < 2 || dist(q[0][0], q[1][0]) < 1e-6) return null
  return einheit(sub(q[1][0], q[0][0]))
}

/** Annahme (Bildprüfung 15.11.2026): die gerade Verlängerung zum Knoten liegt höchstens so weit neben der Sehne der OSM-Linie über die
 *  ersetzte Strecke. Gemessen an 40 Knoten: wo die Zufahrt gerade läuft höchstens 11° (Cäcilienstrasse 282774166, die OSM-Linie liegt am
 *  Knoten rund 3 m neben der Zufahrt; mit 0,5 m Versatz bzw. 1° Drehung höchstens 12,5°), wo sie biegt 16° bis 27° */
export const ZUF_SEHNE_GRAD = 14

/** Sperre der geraden Verlängerung zum Knoten (Bildprüfung 15.11.2026): die Gerade ab dem Anfang der Linie (Richtung wie mitVerlaengerung,
 *  erste 3 m) ersetzt die Zufahrt zwischen dem Knoten und der Station s0; sie gilt nur, wenn sie höchstens ZUF_SEHNE_GRAD neben der Sehne
 *  der Mittellinie (OSM) von 0 bis s0 liegt, die Zufahrt dort also selbst gerade läuft. Beispiele: Gutenbergstrasse 282774210 (Zufahrt
 *  25922990) biegt hinter dem Knoten, die Mündung reicht bis 19,3 m, die Gerade aus der Richtung nach dem Bogen lag 23° neben der Sehne
 *  und zielte 44° neben die bisherige Achse (D 5,2 m neben 0.9.9); Sulgenbachstrasse 132704429 (Zufahrt 13996550) 17° neben der Sehne,
 *  mit der Ausrundung D auf dem Trottoir. Die Richtung vor Ort (anderer Bord, OSM auf denselben Stationen) zeigt das nicht, weil beide
 *  Borde und die OSM-Linie dem Bogen folgen */
export function geradeZumKnoten(linie: P[], mittellinie: P[], s0: number): boolean {
  if (s0 <= 0) return true
  const dz = richtungZwischen(linie, 0, Math.min(3, streckeLaenge(linie))), dm = richtungZwischen(mittellinie, 0, s0)
  return !!dz && !!dm && dz[0] * dm[0] + dz[1] * dm[1] >= Math.cos(ZUF_SEHNE_GRAD * Math.PI / 180)
}

/** Bogenlänge ab dem Anfang der Linie, ab der sie gerade weiterläuft (Richtung über ZUF_LOKAL_M höchstens ZUF_GERADE_GRAD neben der über
 *  die ZUF_REFERENZ_M danach); 0, wenn sie am Anfang schon gerade ist oder innert ZUF_AUSRUNDUNG_MAX_M nirgends */
export function geradeAbAnfang(linie: P[]): number {
  const L = streckeLaenge(linie), cosMax = Math.cos(ZUF_GERADE_GRAD * Math.PI / 180)
  for (let s = 0; s <= ZUF_AUSRUNDUNG_MAX_M && s + ZUF_LOKAL_M + ZUF_REFERENZ_M <= L; s++) {
    const lok = richtungZwischen(linie, s, s + ZUF_LOKAL_M), ref = richtungZwischen(linie, s + ZUF_LOKAL_M, s + ZUF_LOKAL_M + ZUF_REFERENZ_M)
    if (!lok || !ref) return 0
    if (lok[0] * ref[0] + lok[1] * ref[1] >= cosMax) return s
  }
  return 0
}

/** Ausrundung am Achsanfang (Bildprüfung 14.11.2026): die Achse beginnt dort, wo sie gerade weiterläuft; der Aufrufer verlängert sie von
 *  dort gerade zum Knoten (mitVerlaengerung). Beispiele: 7209686 (Zufahrt 5089952) zielte die Verlängerung 37° neben die Zufahrt, K rechts
 *  6,4 m neben 0.9.9; 2860577444 (Zufahrt 25674702) 14°, die Achse schnitt die Fahrlinie von rechts nicht, K rechts 12,2 m daneben.
 *  Nur wenn der gerade Teil höchstens ZUF_PARALLEL_GRAD neben der Richtung der Mittellinie (OSM) auf denselben Stationen liegt (nur die
 *  Richtung, nicht die Lage): an der Rosenbühlgasse 2960338314 (Zufahrt 561808255) weitet sich die Gasse trichterförmig, der gerade Bordteil
 *  dahinter liegt 16° schräg zur Gasse, D läge am Gegenrand. Der andere Bord taugt dafür nicht: neben einer Insel (2860577444) liegt er 17°
 *  schräg */
/** Annahme (Codeprüfung 16.11.2026, SC1): so weit darf die Parallele zum Bord vor dem geraden Teil innerhalb der Geraden liegen, damit die
 *  Ausrundung noch gerade überfahren wird (Messrauschen der AV); mehr ist eine Trottoirnase */
export const ZUF_NASE_TOL_M = 0.2
function ohneAusrundung(z: { linie: P[]; verlaengerungBis: number }, mittellinie: P[]): ZufahrtAmBord {
  const ohne = geradeRichtung({ ...z, geradeAb: 0 })
  const g = geradeAbAnfang(z.linie)
  if (g <= 0) return ohne
  const s0 = z.verlaengerungBis + g
  const dz = richtungZwischen(z.linie, g, g + ZUF_REFERENZ_M), dm = richtungZwischen(mittellinie, s0, s0 + ZUF_REFERENZ_M)
  if (!dz || !dm || dz[0] * dm[0] + dz[1] * dm[1] < Math.cos(ZUF_PARALLEL_GRAD * Math.PI / 180)) return ohne
  // Codeprüfung 16.11.2026 (SC1): nur eine Ausrundung nach aussen (Eckausrundung) wird gerade überfahren. Liegt die Parallele zum Bord vor
  // dem geraden Teil mehr als ZUF_NASE_TOL_M innerhalb der Geraden (Trottoirnase vor der Mündung), führte die Gerade durch die Nase und
  // Achse bzw. D lagen auf dem Trottoir (Kehrgasse 3522071543; konstruiert Nase 1,2–1,5 m: 0,25–0,64 m auf dem Trottoir)
  const qg = punkteAufSpur(z.linie, [g])
  if (qg.length) {
    const nAussen = links(dz)
    for (let s = 0; s < g; s += 0.5) {
      const q = punkteAufSpur(z.linie, [s])
      if (q.length && dot(sub(q[0][0], qg[0][0]), nAussen) < -ZUF_NASE_TOL_M) return ohne
    }
  }
  const linie = abBogen(z.linie, g)
  if (linie.length < 2) return ohne
  const mit = geradeRichtung({ linie, verlaengerungBis: z.verlaengerungBis, geradeAb: s0 })
  return geradeZumKnoten(mit.linie, mittellinie, s0) ? mit : ohne
}

/** Annahme (Bildprüfung 15.11.2026): ein Knickstück am Anfang der Geraden zum Knoten, kürzer als ZUF_KNICK_M und mehr als ZUF_KNICK_GRAD
 *  neben der Richtung der ZUF_LOKAL_M danach, gehört noch zur Ausrundung bzw. Mündung */
export const ZUF_KNICK_M = 1
export const ZUF_KNICK_GRAD = 10

/** Knickstück am Anfang der Geraden zum Knoten weglassen (Bildprüfung 15.11.2026): der Aufrufer verlängert die Achse aus der Richtung ihrer
 *  ersten 3 m (mitVerlaengerung) ab ihrem ersten Punkt. Beispiel Freiburgstrasse 282772935 (Zufahrt 25922829): erstes Stück 0,4 m mit 196°,
 *  danach 183°; die Gerade begann neben der Bordparallelen und zielte 185°, D 0,23 m zu nahe am Bord (Auto auf dem Trottoir). Nur mit
 *  gerader Verlängerung (verlaengerungBis bzw. geradeAb), sonst unverändert */
function geradeRichtung(z: ZufahrtAmBord): ZufahrtAmBord {
  if (!(z.verlaengerungBis || z.geradeAb) || z.linie.length < 3) return z
  const l0 = dist(z.linie[0], z.linie[1])
  if (l0 >= ZUF_KNICK_M || streckeLaenge(z.linie) < l0 + ZUF_LOKAL_M) return z
  const d0 = einheit(sub(z.linie[1], z.linie[0])), d1 = richtungZwischen(z.linie, l0, l0 + ZUF_LOKAL_M)
  if (!d1 || d0[0] * d1[0] + d0[1] * d1[1] >= Math.cos(ZUF_KNICK_GRAD * Math.PI / 180)) return z
  return { ...z, linie: z.linie.slice(1) }
}

/** Ende der Einmündung am Achsanfang einer Seite (Abweichung «einmuendung» ohne Anschlusspunkt davor, Führung als Verlängerung des
 *  Bausteins verbunden), Station ab dem Knoten; 0 ohne */
function muendungAmAnfang(bord: ArmBord, seite: Seite): number {
  const k0 = bord.knotenStation
  return Math.max(0, ...bord.modell.abweichungen.filter(a => a.seite === seite && a.art === 'einmuendung' && a.von === null && a.verbunden &&
    a.s0 <= k0 + 1).map(a => a.s1 - k0))
}

/**
 * Achse des Zufahrtsstreifens am AV-Bord (3A, 14.11.2026): wie amRand (Parallele zur Führungslinie rechts, Seite links von u, in Lücken aus
 * dem Randprofil). Über die Einmündung am Achsanfang zieht der Baustein die Führung rechts als Verlängerung schräg zum Achsanfang; diese
 * Schräge ist kein Bord. Läuft die Strasse dort gerade weiter (linker Bord zwischen seiner eigenen Mündung und dem Ende der rechten höchstens
 * ZUF_PARALLEL_GRAD neben der Richtung des rechten Bords danach), beginnt die Achse am ersten Bordpunkt nach der Mündung und der Aufrufer
 * verlängert sie gerade zum Knoten (mitVerlaengerung). Biegt die Strasse (durchgehende Strasse in der Kurve), bleibt sie wie amRand.
 * Beispiel 282774166 (Zufahrt 52985434): der Bord rechts biegt rund 20 m vor dem Knoten in die Eckausrundung; vorher schnitt die Normale der
 * OSM-Linie die Schräge, und D wanderte mit 0,5 m OSM-Versatz um 0,68 m. Gegenbeispiel 568814986 (Zufahrt 135171872): rechts mündet der
 * Westarm, die Strasse biegt nach Süden; gerade verlängert läge D 28 m daneben.
 */
/** Annahme (Bildprüfung 15.11.2026, Regel R1 der Zweitprüfung; Wohlenstrasse 282773673): so viel darf sich die gerade verlängerte Achse
 *  dem gemessenen linken Bord zum Knoten hin nähern. An den 220 Vergleichsknoten sonst höchstens 0,17 m, an der Wohlenstrasse 0,52 m (der
 *  rechte Bord läuft dort 6° schräg, die Gerade trägt das bis in den Gegenstreifen) */
export const ZUF_LINKS_NAEHER_MAX_M = 0.35
/** Mindestzahl gemessener Stationen des linken Bords auf der konstruierten Strecke für die Prüfung */
const ZUF_LINKS_MIN_STATIONEN = 3
// Abstand von p zur Geraden durch die ersten beiden Punkte der Linie (die Achse ist über die Mündung gerade verlängert; die Linie selbst
// beginnt erst am Ende der Verlängerung)
function abstandZurGeraden(linie: readonly P[], p: P): number {
  const d = einheit(sub(linie[1], linie[0]))
  return Math.abs(dot(sub(p, linie[0]), links(d)))
}
/** R1: Der gemessene linke Bord (Seite «rechts» des Querschnitts) auf der konstruierten Strecke 0 bis bis widerspricht der Geraden, wenn sich
 *  die Achse ihm zum Knoten hin um mehr als ZUF_LINKS_NAEHER_MAX_M nähert (Abstand an der fernsten Station gegen den kleinsten davor) */
function linkerBordWiderspricht(linie: readonly P[], bord: ArmBord, qs: Querschnitt, bis: number): boolean {
  if (!qs.bordSeiten?.rechts) return false
  const a: number[] = []
  for (let s = 0; s <= bis + 1e-9; s++) { const l = bord.fuehrung('rechts', s); if (l) a.push(abstandZurGeraden(linie, l.p)) }
  if (a.length < ZUF_LINKS_MIN_STATIONEN) return false
  return a[a.length - 1] - Math.min(...a.slice(0, -1)) > ZUF_LINKS_NAEHER_MAX_M
}

export function zufahrtAmBord(mittellinie: P[], qs: Querschnitt, abstand: number): ZufahrtAmBord {
  const entlang = amRand(mittellinie, qs, 'links', () => abstand)
  const bord = qs.bord && qs.bordSeiten?.links ? qs.bord : null
  const bis = bord ? muendungAmAnfang(bord, 'links') : 0
  if (!bord || bis <= 0) return ohneAusrundung({ linie: entlang, verlaengerungBis: 0 }, mittellinie)
  const f0 = bord.fuehrung('links', bis), f1 = bord.fuehrung('links', bis + ZUF_RICHTUNG_M)
  if (!f0 || !f1) return ohneAusrundung({ linie: entlang, verlaengerungBis: 0 }, mittellinie)
  const d = einheit(sub(f1.p, f0.p)), cosMax = Math.cos(ZUF_PARALLEL_GRAD * Math.PI / 180)
  for (let s = Math.ceil(muendungAmAnfang(bord, 'rechts')); s < bis; s++) {
    const l = qs.bordSeiten?.rechts ? bord.fuehrung('rechts', s) : null
    if (l && l.d[0] * d[0] + l.d[1] * d[1] < cosMax) return ohneAusrundung({ linie: entlang, verlaengerungBis: 0 }, mittellinie)
  }
  // amRand liefert je 1 m ab s 0 bis L (der letzte Punkt bei L); mindestens zwei Punkte bleiben
  const L = streckeLaenge(mittellinie)
  const rest = entlang.filter((_, i) => Math.min(i, L) >= bis - 1e-9)
  // Bildprüfung 15.11.2026: die Gerade gilt nur, wenn die Zufahrt zwischen dem Knoten und dem Anfang der Geraden (nach Mündung und
  // Ausrundung) selbst gerade läuft (geradeZumKnoten); geprüft wird das Ergebnis, die Ausrundung kann die Richtung nach der Mündung noch
  // richtigstellen (7209686: Mündung bis 2,1 m in der Ausrundung, Gerade ab 12,1 m)
  const mit = rest.length >= 2 ? ohneAusrundung({ linie: rest, verlaengerungBis: bis }, mittellinie) : null
  if (mit && (mit.geradeAb || mit.verlaengerungBis) && geradeZumKnoten(mit.linie, mittellinie, mit.geradeAb || mit.verlaengerungBis)
    && !linkerBordWiderspricht(mit.linie, bord, qs, mit.geradeAb || mit.verlaengerungBis)) return mit
  // Die Zufahrt biegt über die Mündung: die Achse folgt dort der Form der Mittellinie (OSM) im Abstand, den sie am ersten Bordpunkt nach der
  // Mündung hat (osmBis). Die Lage kommt so aus dem Bord und nicht aus dem OSM-Knoten: die Schräge des Bausteins zum Achsanfang verschob D an
  // der Gutenbergstrasse 282774210 mit 0,5 m OSM-Versatz um 1,5 m, so 0,2 m (0.9.9 ebenfalls 0,2 m); D 1,6 m, K 2,0 m neben 0.9.9
  if (rest.length >= 2) {
    const i0 = entlang.length - rest.length, s0 = Math.min(i0, L)
    const q = punkteAufSpur(mittellinie, [s0])
    if (q.length) {
      const lage = dot(sub(rest[0], q[0][0]), links(q[0][1]))
      return { linie: [...versetztVariabel(mittellinie, () => lage).slice(0, i0), ...rest], verlaengerungBis: 0, geradeAb: 0, osmBis: s0 }
    }
  }
  return ohneAusrundung({ linie: entlang, verlaengerungBis: 0 }, mittellinie)
}

/** Meter (je 1 m) von von bis bis, an denen die Linie amRand der Seite ohne AV-Bord liegt (Lücke bzw. ganze Seite «aus OSM geschätzt»);
 *  0 ohne Bord am Arm (dann rechnet der Arm durchgehend wie bisher) */
export function randOhneBord(qs: Querschnitt, seite: Seite, von: number, bis: number): number {
  if (!qs.bord) return 0
  if (!qs.bordSeiten?.[seite]) return Math.max(0, Math.floor(bis - von + 1e-9) + 1)
  return qs.bord.luecke(seite, von, bis)
}

/** Fahrbahnmitte je Stelle: mit Bord auf beiden Seiten die Mitte der beiden Punkte der Führungslinien, sonst aus dem Randprofil */
export function fahrbahnMitte(mittellinie: P[], qs: Querschnitt): P[] {
  const bord = qs.bord && qs.bordSeiten?.links && qs.bordSeiten.rechts ? qs.bord : null
  const alt = (q: P, t: P, s: number) => add(q, links(t), (randLinksBei(qs, s) - randRechtsBei(qs, s)) / 2)
  if (!bord) return versetztVariabel(mittellinie, s => (randLinksBei(qs, s) - randRechtsBei(qs, s)) / 2)
  const L = streckeLaenge(mittellinie)
  const ab: number[] = []
  for (let s = 0; s < L - 1e-9; s += 1) ab.push(s)
  ab.push(L)
  return punkteAufSpur(mittellinie, ab).map(([q, t], i) => {
    const l = bord.fuehrung('links', ab[i]), r = bord.fuehrung('rechts', ab[i])
    return l && r ? [(l.p[0] + r.p[0]) / 2, (l.p[1] + r.p[1]) / 2] as P : alt(q, t, ab[i])
  })
}

// ---------------------------------------------------------------- Parkstreifen am rechten Rand (Abzug)
/** Prüfpunkt trifft ein Feld, wenn es höchstens so weit entfernt ist (wie ParkRaster.trifft) */
export const PARK_SONDE_RADIUS_M = 0.4
/** Treffer an einem einzigen Feld, ab denen es als Parkstreifen gilt (rund 8 m bei 2 m Abstand der Prüfpunkte) */
export const PARK_EIN_FELD_TREFFER = 4

export interface ParkStreifen {
  ids?: string[]             // nur die Felder eines tatsächlich erkannten Parkstreifens
  abzug: number               // 0 bzw. regionaler Parkstreifenabzug [m]
  treffer: number             // Prüfpunkte auf einem Parkfeld (alle Klassen)
  punkte: number              // Prüfpunkte gesamt
  felder: number              // verschiedene getroffene Felder
}
export const KEIN_PARKSTREIFEN: ParkStreifen = { abzug: 0, treffer: 0, punkte: 0, felder: 0 }

/** Parkstreifen aus Prüfpunkten (je einer PARK_SONDE_M innerhalb des Rands) gegen die Parkfelder (ParkRaster.parkAlle, alle Klassen) */
export function parkStreifen(sonden: P[], park: ParkRaster | null): ParkStreifen {
  if (!park || park.leer || !sonden.length) return { ...KEIN_PARKSTREIFEN, punkte: sonden.length }
  const r = PARK_SONDE_RADIUS_M
  const jeFeld = new Map<string, number>()
  let treffer = 0
  for (const p of sonden) {
    const hier = park.felder.filter(f => p[0] >= f.env[0] - r && p[0] <= f.env[2] + r && p[1] >= f.env[1] - r && p[1] <= f.env[3] + r &&
      abstandPunkt([f.poly], p) <= r)
    if (!hier.length) continue
    treffer++
    for (const f of hier) jeFeld.set(f.id, (jeFeld.get(f.id) ?? 0) + 1)
  }
  const streifen = treffer >= PARK_MIN_TREFFER && (jeFeld.size >= 2 || Math.max(0, ...jeFeld.values()) >= PARK_EIN_FELD_TREFFER)
  return { abzug: streifen ? park.streifenBreiteM : 0, treffer, punkte: sonden.length, felder: jeFeld.size,
    ...(streifen ? { ids: [...jeFeld.keys()] } : {}) }
}

/** Prüfpunkte am rechten Rand des Verkehrs zum Knoten (links von u, Abstand qs.links) entlang der Mittellinie von 0 bis bis; mit Bord
 *  (A7) PARK_SONDE_M senkrecht innerhalb des gemessenen Rands, wo er fehlt (Einmündung, Lücke) wie bisher aus dem Randprofil */
export function sondenRechts(mittellinie: P[], qs: Querschnitt, bis: number): P[] {
  const ab: number[] = []
  for (let s = 0; s <= bis + 1e-9; s += QUER_SCHRITT_M) ab.push(s)
  const bord = qs.bord && qs.bordSeiten?.links ? qs.bord : null
  return punkteAufSpur(mittellinie, ab).map(([q, t], i) => {
    const r = bord?.rand('links', ab[i])
    return r ? add(r.p, r.innen, PARK_SONDE_M) : add(q, links(t), randLinksBei(qs, ab[i]) - PARK_SONDE_M)
  })
}

const f2 = (x: number) => x.toFixed(2).replace('.', ',')
/** Text zum Parkstreifen, z. B. «Abzug 1,90 m für Parkstreifen rechts (12 von 27 Prüfpunkten, 3 Felder)» */
export function parkStreifenText(ps: ParkStreifen): string {
  const z = `${ps.treffer} von ${ps.punkte} Prüfpunkten${ps.treffer ? `, ${ps.felder} ${ps.felder === 1 ? 'Feld' : 'Felder'}` : ''}`
  return ps.abzug ? `Abzug ${f2(ps.abzug)} m für Parkstreifen rechts (${z})` : `kein Parkstreifen rechts (${z})`
}
