import { describe, expect, it } from 'vitest'
import { aCentavos, formatearMonto, MONTO_MAXIMO } from '../../src/finanzas/dinero.ts'

// Alcance §6: la lógica de finanzas se testea. Este archivo es el motivo de esa
// regla — todo lo de acá falla en silencio, con un número que parece razonable.

describe('aCentavos', () => {
  it('lee un monto sin decimales', () => {
    expect(aCentavos('1234')).toBe(123400)
  })

  it('lee la coma como separador decimal', () => {
    expect(aCentavos('12,50')).toBe(1250)
    expect(aCentavos('12,5')).toBe(1250)
  })

  it('no pierde el centavo por el float', () => {
    // El caso que justifica todo el archivo: `parseFloat('19.99') * 100` da
    // 1998.9999999999998 y `Math.round` lo taparía en vez de resolverlo.
    expect(aCentavos('19,99')).toBe(1999)
    expect(aCentavos('0,29')).toBe(29)
  })

  it('lee el punto como decimal cuando quedan uno o dos dígitos', () => {
    // Es lo que sale de un teclado numérico, donde el punto está más a mano.
    expect(aCentavos('12.50')).toBe(1250)
    expect(aCentavos('12.5')).toBe(1250)
  })

  it('lee el punto como separador de miles cuando quedan tres dígitos', () => {
    // El caso ambiguo, resuelto a favor del formato argentino y congelado acá:
    // '1.234' son mil doscientos treinta y cuatro pesos, no un peso con
    // veintitrés centavos.
    expect(aCentavos('1.234')).toBe(123400)
    expect(aCentavos('1.234.567')).toBe(123456700)
  })

  it('combina miles y decimales', () => {
    expect(aCentavos('1.234,56')).toBe(123456)
  })

  it('ignora el signo peso y los espacios', () => {
    expect(aCentavos('$ 1.234,56')).toBe(123456)
    expect(aCentavos('  10  ')).toBe(1000)
  })

  it('acepta que falte la parte entera', () => {
    expect(aCentavos(',50')).toBe(50)
  })

  it('rechaza más de dos decimales en vez de redondear', () => {
    // Redondear sería decidir por el usuario cuánto gastó.
    expect(aCentavos('1,234')).toBe(null)
    expect(aCentavos('12.345678')).toBe(null)
  })

  it('rechaza los separadores mal puestos', () => {
    // Un grupo de miles incompleto es un tipeo: aceptarlo callado convertiría
    // doce con treinta y cuatro en mil doscientos treinta y cuatro.
    expect(aCentavos('1.23.456')).toBe(null)
    expect(aCentavos('1,2,3')).toBe(null)
  })

  it('rechaza lo que no es un monto', () => {
    expect(aCentavos('')).toBe(null)
    expect(aCentavos('   ')).toBe(null)
    expect(aCentavos('abc')).toBe(null)
    expect(aCentavos('12a')).toBe(null)
    expect(aCentavos('.')).toBe(null)
  })

  it('rechaza el cero y los negativos', () => {
    // El monto viaja siempre positivo: el signo lo da el tipo de la categoría.
    expect(aCentavos('0')).toBe(null)
    expect(aCentavos('0,00')).toBe(null)
    expect(aCentavos('-5')).toBe(null)
  })

  it('rechaza lo que se pasa del tope', () => {
    expect(aCentavos('999999999,99')).toBe(MONTO_MAXIMO)
    expect(aCentavos('1000000000')).toBe(null)
  })
})

describe('formatearMonto', () => {
  // El separador entre el símbolo y la cifra es un espacio duro (U+00A0), no un
  // espacio común. Escrito como ' ' para que se vea que está.
  it('formatea centavos como pesos', () => {
    expect(formatearMonto(123456)).toBe('$ 1.234,56')
    expect(formatearMonto(0)).toBe('$ 0,00')
    expect(formatearMonto(29)).toBe('$ 0,29')
  })

  it('pone el signo que le pasan, no el del monto', () => {
    expect(formatearMonto(123456, { signo: -1 })).toBe('-$ 1.234,56')
  })

  it('no inventa un cero negativo', () => {
    // `-0` es un número distinto de `0` para Intl, aunque no para `===`.
    expect(formatearMonto(0, { signo: -1 })).toBe('$ 0,00')
  })

  it('va y vuelve sin perder nada', () => {
    for (const texto of ['1', '19,99', '1.234,56', '999999999,99']) {
      const centavos = aCentavos(texto)
      expect(centavos).not.toBe(null)
      expect(aCentavos(formatearMonto(centavos as number))).toBe(centavos)
    }
  })
})
