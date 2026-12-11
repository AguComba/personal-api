import { describe, expect, it } from 'vitest'
import {
  compararMeses,
  construirResumen,
  type TotalDeCategoria,
} from '../../src/finanzas/resumen.ts'

const egreso = (id: number, nombre: string, total: number): TotalDeCategoria => ({
  id,
  nombre,
  tipo: 'egreso',
  color: 'rojo',
  total,
})

const ingreso = (id: number, nombre: string, total: number): TotalDeCategoria => ({
  id,
  nombre,
  tipo: 'ingreso',
  color: 'verde',
  total,
})

const ahorro = (id: number, nombre: string, total: number): TotalDeCategoria => ({
  id,
  nombre,
  tipo: 'ahorro',
  color: 'azul',
  total,
})

describe('construirResumen', () => {
  it('separa los totales por tipo y saca el balance', () => {
    const resumen = construirResumen('2026-08', [
      ingreso(1, 'Sueldo', 100_000_00),
      egreso(2, 'Supermercado', 30_000_00),
      egreso(3, 'Transporte', 10_000_00),
    ])

    expect(resumen.ingresos).toBe(100_000_00)
    expect(resumen.egresos).toBe(40_000_00)
    expect(resumen.balance).toBe(60_000_00)
  })

  it('deja el balance en negativo cuando se gastó de más', () => {
    // El único caso donde el listado pinta un número de rojo, así que tiene que
    // salir con signo y no en valor absoluto.
    const resumen = construirResumen('2026-08', [
      ingreso(1, 'Sueldo', 10_000_00),
      egreso(2, 'Supermercado', 25_000_00),
    ])

    expect(resumen.balance).toBe(-15_000_00)
  })

  it('devuelve ceros con un mes vacío, no NaN', () => {
    expect(construirResumen('2026-08', [])).toEqual({
      mes: '2026-08',
      ingresos: 0,
      egresos: 0,
      balance: 0,
      ahorro: 0,
      disponible: 0,
      categorias: [],
    })
  })

  it('calcula el porcentaje contra el total del propio tipo', () => {
    // Medir una categoría de ingreso contra los egresos no significa nada: las
    // dos barras llegan a 100 cada una por su lado.
    const { categorias } = construirResumen('2026-08', [
      ingreso(1, 'Sueldo', 100_000_00),
      egreso(2, 'Supermercado', 30_000_00),
      egreso(3, 'Transporte', 10_000_00),
    ])

    const porNombre = new Map(categorias.map((c) => [c.nombre, c.porcentaje]))

    expect(porNombre.get('Sueldo')).toBe(100)
    expect(porNombre.get('Supermercado')).toBe(75)
    expect(porNombre.get('Transporte')).toBe(25)
  })

  it('no divide por cero si el total del tipo es cero', () => {
    const { categorias } = construirResumen('2026-08', [egreso(1, 'Supermercado', 0)])

    expect(categorias[0].porcentaje).toBe(0)
  })

  it('ordena de mayor a menor', () => {
    const { categorias } = construirResumen('2026-08', [
      egreso(1, 'Transporte', 10_000_00),
      egreso(2, 'Supermercado', 30_000_00),
      ingreso(3, 'Sueldo', 100_000_00),
    ])

    expect(categorias.map((c) => c.nombre)).toEqual(['Sueldo', 'Supermercado', 'Transporte'])
  })

  describe('con una categoría negativa por un reintegro', () => {
    // Karting: gasté 10.000 y me devolvieron 40.000 de lo de un mes anterior.
    const totales = [
      ingreso(1, 'Sueldo', 100_000_00),
      egreso(2, 'Supermercado', 30_000_00),
      egreso(3, 'Transporte', 10_000_00),
      egreso(4, 'Karting', -30_000_00),
    ]

    it('descuenta lo devuelto de los egresos y no lo cuenta como ingreso', () => {
      const resumen = construirResumen('2026-08', totales)

      expect(resumen.ingresos).toBe(100_000_00)
      expect(resumen.egresos).toBe(10_000_00)
      expect(resumen.balance).toBe(90_000_00)
    })

    it('mide los porcentajes contra las positivas y deja la negativa en 0', () => {
      // Contra el neto (10.000), Supermercado daría 300%.
      const porNombre = new Map(
        construirResumen('2026-08', totales).categorias.map((c) => [c.nombre, c.porcentaje]),
      )

      expect(porNombre.get('Supermercado')).toBe(75)
      expect(porNombre.get('Transporte')).toBe(25)
      expect(porNombre.get('Karting')).toBe(0)
    })

    it('la manda al final del desglose', () => {
      const { categorias } = construirResumen('2026-08', totales)

      expect(categorias.at(-1)?.nombre).toBe('Karting')
    })
  })
})

describe('construirResumen con ahorro', () => {
  const totales = [
    ingreso(1, 'Sueldo', 100_000_00),
    egreso(2, 'Supermercado', 30_000_00),
    ahorro(3, 'Dólares', 50_000_00),
  ]

  it('no cuenta el ahorro como egreso ni lo descuenta del balance', () => {
    const resumen = construirResumen('2026-12', totales)

    expect(resumen.egresos).toBe(30_000_00)
    expect(resumen.balance).toBe(70_000_00)
  })

  it('lo descuenta de lo disponible', () => {
    const resumen = construirResumen('2026-12', totales)

    expect(resumen.ahorro).toBe(50_000_00)
    expect(resumen.disponible).toBe(20_000_00)
  })

  it('con más retiros que aportes, el ahorro queda negativo y suma a lo disponible', () => {
    const resumen = construirResumen('2026-12', [
      ingreso(1, 'Sueldo', 100_000_00),
      ahorro(3, 'Dólares', -10_000_00),
    ])

    expect(resumen.ahorro).toBe(-10_000_00)
    expect(resumen.disponible).toBe(110_000_00)
  })

  it('mide el porcentaje de un fondo contra el ahorro, no contra los egresos', () => {
    const resumen = construirResumen('2026-12', [...totales, ahorro(4, 'Viaje', 50_000_00)])
    const porNombre = new Map(resumen.categorias.map((c) => [c.nombre, c.porcentaje]))

    expect(porNombre.get('Dólares')).toBe(50)
    expect(porNombre.get('Viaje')).toBe(50)
    expect(porNombre.get('Supermercado')).toBe(100)
  })
})

describe('compararMeses', () => {
  it('cruza las categorías que están en los dos meses', () => {
    const { categorias } = compararMeses(
      '2026-08',
      '2026-07',
      [egreso(1, 'Supermercado', 30_000_00)],
      [egreso(1, 'Supermercado', 20_000_00)],
    )

    expect(categorias).toHaveLength(1)
    expect(categorias[0]).toMatchObject({
      actual: 30_000_00,
      anterior: 20_000_00,
      diferencia: 10_000_00,
      variacion: 50,
    })
  })

  it('incluye una categoría que solo está en el mes actual', () => {
    // Es la unión de los dos meses, no la intersección: gastar en algo nuevo es
    // justo lo que la comparativa tiene que mostrar.
    const { categorias } = compararMeses('2026-08', '2026-07', [egreso(1, 'Ocio', 5_000_00)], [])

    expect(categorias[0]).toMatchObject({ actual: 5_000_00, anterior: 0 })
  })

  it('incluye una categoría que solo está en el mes anterior', () => {
    const { categorias } = compararMeses('2026-08', '2026-07', [], [egreso(1, 'Ocio', 5_000_00)])

    expect(categorias[0]).toMatchObject({ actual: 0, anterior: 5_000_00, diferencia: -5_000_00 })
  })

  it('deja la variación en null cuando el mes anterior fue cero', () => {
    // No existe el porcentaje de aumento sobre nada: "+100%" sería mentir.
    const { categorias } = compararMeses('2026-08', '2026-07', [egreso(1, 'Ocio', 5_000_00)], [])

    expect(categorias[0].variacion).toBe(null)
  })

  it('deja la variación en null cuando el mes anterior quedó negativo', () => {
    // Un reintegro dejó la categoría en -10.000: un porcentaje contra eso daría
    // vuelta el sentido del cambio.
    const { categorias } = compararMeses(
      '2026-08',
      '2026-07',
      [egreso(1, 'Karting', 5_000_00)],
      [egreso(1, 'Karting', -10_000_00)],
    )

    expect(categorias[0]).toMatchObject({ diferencia: 15_000_00, variacion: null })
  })

  it('da variación cero cuando se gastó lo mismo', () => {
    const { categorias } = compararMeses(
      '2026-08',
      '2026-07',
      [egreso(1, 'Supermercado', 30_000_00)],
      [egreso(1, 'Supermercado', 30_000_00)],
    )

    expect(categorias[0]).toMatchObject({ diferencia: 0, variacion: 0 })
  })

  it('no duplica una categoría al unir los dos meses', () => {
    const { categorias } = compararMeses(
      '2026-08',
      '2026-07',
      [egreso(1, 'Supermercado', 1), egreso(2, 'Ocio', 1)],
      [egreso(1, 'Supermercado', 1), egreso(3, 'Salud', 1)],
    )

    expect(categorias.map((c) => c.id).sort()).toEqual([1, 2, 3])
  })

  it('ordena por diferencia absoluta: lo que más se movió primero', () => {
    const { categorias } = compararMeses(
      '2026-08',
      '2026-07',
      [egreso(1, 'Supermercado', 11_000_00), egreso(2, 'Ocio', 1_000_00)],
      [egreso(1, 'Supermercado', 10_000_00), egreso(2, 'Ocio', 9_000_00)],
    )

    // Ocio bajó 8.000 y Supermercado subió 1.000: lo que más se movió es Ocio,
    // aunque haya sido para abajo.
    expect(categorias.map((c) => c.nombre)).toEqual(['Ocio', 'Supermercado'])
  })

  it('devuelve los dos meses que comparó', () => {
    const comparativa = compararMeses('2026-01', '2025-12', [], [])

    expect(comparativa).toEqual({ mes: '2026-01', mesAnterior: '2025-12', categorias: [] })
  })
})
