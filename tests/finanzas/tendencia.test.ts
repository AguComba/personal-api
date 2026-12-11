import { describe, expect, it } from 'vitest'
import { armarTendencia, mesesHasta } from '../../src/finanzas/tendencia.ts'

describe('mesesHasta', () => {
  it('devuelve los meses del más viejo al más nuevo, cruzando el año', () => {
    expect(mesesHasta('2027-02', 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('con uno solo devuelve ese mes', () => {
    expect(mesesHasta('2026-08', 1)).toEqual(['2026-08'])
  })
})

describe('armarTendencia', () => {
  it('completa con ceros los meses sin movimientos y no los saltea', () => {
    const tendencia = armarTendencia(
      ['2026-10', '2026-11', '2026-12'],
      [
        { mes: '2026-10', tipo: 'ingreso', total: 100_000_00 },
        { mes: '2026-10', tipo: 'egreso', total: 40_000_00 },
        { mes: '2026-12', tipo: 'egreso', total: 5_000_00 },
      ],
    )

    const sinAhorro = { ahorro: 0 }

    expect(tendencia).toEqual([
      {
        mes: '2026-10',
        ingresos: 100_000_00,
        egresos: 40_000_00,
        balance: 60_000_00,
        ...sinAhorro,
        disponible: 60_000_00,
      },
      { mes: '2026-11', ingresos: 0, egresos: 0, balance: 0, ...sinAhorro, disponible: 0 },
      {
        mes: '2026-12',
        ingresos: 0,
        egresos: 5_000_00,
        balance: -5_000_00,
        ...sinAhorro,
        disponible: -5_000_00,
      },
    ])
  })

  it('respeta un egreso neto negativo (reintegros mayores que lo gastado)', () => {
    const [mes] = armarTendencia(
      ['2026-09'],
      [{ mes: '2026-09', tipo: 'egreso', total: -2_000_00 }],
    )

    expect(mes.egresos).toBe(-2_000_00)
    expect(mes.balance).toBe(2_000_00)
  })

  it('ignora los totales de meses que no se pidieron', () => {
    const tendencia = armarTendencia(['2026-09'], [{ mes: '2026-08', tipo: 'egreso', total: 1 }])

    expect(tendencia).toEqual([
      { mes: '2026-09', ingresos: 0, egresos: 0, balance: 0, ahorro: 0, disponible: 0 },
    ])
  })

  it('separa el ahorro: no es egreso, no toca el balance y sale de lo disponible', () => {
    const [mes] = armarTendencia(
      ['2026-12'],
      [
        { mes: '2026-12', tipo: 'ingreso', total: 100_000_00 },
        { mes: '2026-12', tipo: 'egreso', total: 30_000_00 },
        { mes: '2026-12', tipo: 'ahorro', total: 50_000_00 },
      ],
    )

    expect(mes).toEqual({
      mes: '2026-12',
      ingresos: 100_000_00,
      egresos: 30_000_00,
      balance: 70_000_00,
      ahorro: 50_000_00,
      disponible: 20_000_00,
    })
  })
})
