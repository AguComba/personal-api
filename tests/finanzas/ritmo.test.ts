import { describe, expect, it } from 'vitest'
import { armarRitmo } from '../../src/finanzas/ritmo.ts'

describe('armarRitmo', () => {
  it('en el mes en curso corta en hoy y compara contra el mismo día del anterior', () => {
    const ritmo = armarRitmo(
      '2026-12',
      '2026-11',
      '2026-12-10',
      [
        { fecha: '2026-12-01', total: 1_000_00 },
        { fecha: '2026-12-09', total: 500_00 },
      ],
      [
        { fecha: '2026-11-05', total: 2_000_00 },
        { fecha: '2026-11-20', total: 3_000_00 },
      ],
    )

    expect(ritmo.corte).toBe(10)
    expect(ritmo.actual).toBe(1_500_00)
    expect(ritmo.anteriorAlMismoDia).toBe(2_000_00)
    expect(ritmo.anteriorTotal).toBe(5_000_00)

    // Diciembre tiene 31 días y noviembre 30.
    expect(ritmo.dias).toHaveLength(31)
    expect(ritmo.dias[0]).toEqual({ dia: 1, actual: 1_000_00, anterior: 0 })
    expect(ritmo.dias[9]).toEqual({ dia: 10, actual: 1_500_00, anterior: 2_000_00 })
    // Lo que todavía no pasó va en null, no en el último acumulado.
    expect(ritmo.dias[10].actual).toBeNull()
    // El 31 de noviembre no existe.
    expect(ritmo.dias[30]).toEqual({ dia: 31, actual: null, anterior: null })
  })

  it('un mes cerrado llega a su último día', () => {
    const ritmo = armarRitmo('2026-11', '2026-10', '2026-12-10', [], [])

    expect(ritmo.corte).toBe(30)
    expect(ritmo.dias.slice(0, 30).every((d) => d.actual === 0)).toBe(true)
    // Octubre tiene 31 días: el 31 de noviembre queda en null.
    expect(ritmo.dias[30].actual).toBeNull()
  })

  it('un mes futuro no tiene días pasados', () => {
    const ritmo = armarRitmo('2027-01', '2026-12', '2026-12-10', [], [])

    expect(ritmo.corte).toBe(0)
    expect(ritmo.actual).toBe(0)
    expect(ritmo.anteriorAlMismoDia).toBe(0)
  })

  it('contra un mes más corto compara con su último día', () => {
    const ritmo = armarRitmo(
      '2027-03',
      '2027-02',
      '2027-03-31',
      [],
      [{ fecha: '2027-02-28', total: 900_00 }],
    )

    expect(ritmo.anteriorAlMismoDia).toBe(900_00)
  })

  it('un reintegro baja el acumulado', () => {
    const ritmo = armarRitmo(
      '2026-11',
      '2026-10',
      '2026-12-01',
      [
        { fecha: '2026-11-02', total: 1_000_00 },
        { fecha: '2026-11-03', total: -400_00 },
      ],
      [],
    )

    expect(ritmo.dias[2].actual).toBe(600_00)
  })
})
