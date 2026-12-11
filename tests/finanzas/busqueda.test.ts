import { describe, expect, it } from 'vitest'
import { coincide, terminosDe } from '../../src/finanzas/busqueda.ts'

describe('búsqueda de movimientos', () => {
  it('ignora mayúsculas y acentos', () => {
    expect(coincide('Café con medialunas', terminosDe('CAFE'))).toBe(true)
  })

  it('exige todos los términos, en cualquier orden', () => {
    const texto = 'Uber al centro Transporte Efectivo'

    expect(coincide(texto, terminosDe('efectivo uber'))).toBe(true)
    expect(coincide(texto, terminosDe('uber débito'))).toBe(false)
  })

  it('una consulta en blanco no tiene términos', () => {
    expect(terminosDe('   ')).toEqual([])
  })
})
