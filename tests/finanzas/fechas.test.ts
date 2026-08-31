import { describe, expect, it } from 'vitest'
import {
  fechaCivil,
  mesActual,
  mesAnterior,
  mesDe,
  rangoDelMes,
  restarDias,
} from '../../src/finanzas/fechas.ts'

describe('fechaCivil', () => {
  it('devuelve el día que era en Córdoba, no en UTC', () => {
    // El motivo entero del archivo: a las 22:30 del 31 de diciembre acá, en UTC
    // ya es año nuevo. Tomar la fecha en UTC mandaría el gasto al año siguiente.
    expect(fechaCivil(new Date('2026-01-01T02:00:00Z'))).toBe('2025-12-31')
  })

  it('no se adelanta con una fecha local de noche', () => {
    expect(fechaCivil(new Date('2026-08-15T23:30:00-03:00'))).toBe('2026-08-15')
  })

  it('rellena mes y día con cero', () => {
    expect(fechaCivil(new Date('2026-03-05T15:00:00-03:00'))).toBe('2026-03-05')
  })
})

describe('mesDe', () => {
  it('recorta la fecha civil al mes', () => {
    expect(mesDe('2026-08-15')).toBe('2026-08')
  })
})

describe('mesActual', () => {
  it('usa la zona de Córdoba, igual que fechaCivil', () => {
    expect(mesActual(new Date('2026-09-01T02:00:00Z'))).toBe('2026-08')
  })
})

describe('rangoDelMes', () => {
  it('cubre el mes entero', () => {
    expect(rangoDelMes('2026-08')).toEqual({ desde: '2026-08-01', hasta: '2026-08-31' })
  })

  it('sabe cuántos días tiene febrero', () => {
    expect(rangoDelMes('2026-02').hasta).toBe('2026-02-28')
    expect(rangoDelMes('2028-02').hasta).toBe('2028-02-29')
  })

  it('cierra bien los meses de 30 y el de diciembre', () => {
    expect(rangoDelMes('2026-04').hasta).toBe('2026-04-30')
    expect(rangoDelMes('2026-12').hasta).toBe('2026-12-31')
  })
})

describe('restarDias', () => {
  it('retrocede dentro del mes', () => {
    expect(restarDias('2026-08-15', 10)).toBe('2026-08-05')
  })

  it('cruza el mes y el año', () => {
    expect(restarDias('2026-03-05', 90)).toBe('2025-12-05')
    expect(restarDias('2026-01-01', 1)).toBe('2025-12-31')
  })

  it('cuenta bien el febrero bisiesto', () => {
    expect(restarDias('2028-03-01', 1)).toBe('2028-02-29')
  })
})

describe('mesAnterior', () => {
  it('retrocede dentro del año', () => {
    expect(mesAnterior('2026-08')).toBe('2026-07')
  })

  it('cruza el año', () => {
    expect(mesAnterior('2026-01')).toBe('2025-12')
  })

  it('conserva el cero adelante', () => {
    expect(mesAnterior('2026-03')).toBe('2026-02')
  })
})
