import { describe, expect, it } from 'vitest'
import { armarAhorros, dolarPromedio, type TotalDeFondo } from '../../src/finanzas/ahorros.ts'

const fondo = (id: number, nombre: string, datos: Partial<TotalDeFondo> = {}): TotalDeFondo => ({
  id,
  nombre,
  color: 'azul',
  dolares: 0,
  pesosComprados: 0,
  dolaresComprados: 0,
  ...datos,
})

describe('dolarPromedio', () => {
  it('da los centavos de peso que costó cada dólar', () => {
    // $ 1.200.000 por US$ 1.000: $ 1.200 el dólar.
    expect(dolarPromedio(1_200_000_00, 1_000_00)).toBe(1_200_00)
  })

  it('redondea al centavo', () => {
    // $ 1.000 por US$ 3: $ 333,333… el dólar.
    expect(dolarPromedio(1_000_00, 3_00)).toBe(333_33)
  })

  it('es null sin dólares comprados con pesos, no 0 ni NaN', () => {
    expect(dolarPromedio(0, 0)).toBeNull()
  })
})

describe('armarAhorros', () => {
  it('arranca el acumulado con lo anterior a la ventana', () => {
    // El saldo inicial de US$ 5.000 se cargó en septiembre, antes de los meses
    // pedidos: el primero no puede empezar en cero.
    const { meses } = armarAhorros(
      ['2026-11', '2026-12'],
      [],
      [
        { mes: '2026-09', dolares: 5_000_00 },
        { mes: '2026-11', dolares: 300_00 },
        { mes: '2026-12', dolares: 200_00 },
      ],
    )

    expect(meses).toEqual([
      { mes: '2026-11', aportado: 300_00, acumulado: 5_300_00 },
      { mes: '2026-12', aportado: 200_00, acumulado: 5_500_00 },
    ])
  })

  it('completa con ceros los meses sin movimientos', () => {
    const { meses } = armarAhorros(
      ['2026-10', '2026-11', '2026-12'],
      [],
      [{ mes: '2026-10', dolares: 100_00 }],
    )

    expect(meses.map((m) => m.acumulado)).toEqual([100_00, 100_00, 100_00])
    expect(meses.map((m) => m.aportado)).toEqual([100_00, 0, 0])
  })

  it('un retiro baja el acumulado', () => {
    const { meses } = armarAhorros(
      ['2026-11', '2026-12'],
      [],
      [
        { mes: '2026-11', dolares: 1_000_00 },
        { mes: '2026-12', dolares: -400_00 },
      ],
    )

    expect(meses.at(-1)).toEqual({ mes: '2026-12', aportado: -400_00, acumulado: 600_00 })
  })

  it('suma los fondos y los ordena por dólares', () => {
    const ahorros = armarAhorros(
      ['2026-12'],
      [
        fondo(1, 'Viaje', { dolares: 500_00 }),
        fondo(2, 'Dólares', { dolares: 4_000_00 }),
        fondo(3, 'Nuevo'),
      ],
      [],
    )

    expect(ahorros.dolares).toBe(4_500_00)
    expect(ahorros.fondos.map((f) => f.nombre)).toEqual(['Dólares', 'Viaje', 'Nuevo'])
  })

  it('deja el dólar promedio en null en un fondo vacío, aunque haya compras', () => {
    // Compré US$ 100 a $ 30 y los vendí todos: no queda nada de qué promediar.
    const { fondos } = armarAhorros(
      ['2026-12'],
      [fondo(1, 'Dólares', { dolares: 0, pesosComprados: 3_000_00, dolaresComprados: 100_00 })],
      [],
    )

    expect(fondos[0].dolarPromedio).toBeNull()
  })

  it('deja el dólar promedio en null en un fondo que solo tiene saldo inicial', () => {
    const { fondos } = armarAhorros(['2026-12'], [fondo(1, 'Dólares', { dolares: 5_000_00 })], [])

    expect(fondos[0].dolarPromedio).toBeNull()
  })
})
