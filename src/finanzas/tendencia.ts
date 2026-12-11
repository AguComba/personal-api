import { mesAnterior } from '../dominio/fechas.ts'
import type { TipoCategoria } from './resumen.ts'

// La tendencia de varios meses: ingresos, egresos y balance, mes a mes.
//
// Mismo reparto que `resumen.ts`: **SQL agrupa, esto arma**. La consulta de
// `datos.ts` devuelve un total por mes y por tipo, y solo trae los meses que
// tuvieron movimientos. Completar los huecos con ceros y ordenar es justo lo que
// falla en silencio (un mes vacío que desaparece del gráfico y corre a los
// demás), así que vive acá y se prueba.

/** Lo que devuelve el `GROUP BY` de `totalesPorMes`: neto de reintegros. */
export type TotalDeMes = { mes: string; tipo: TipoCategoria; total: number }

export type MesDeTendencia = {
  mes: string
  ingresos: number
  egresos: number
  balance: number
  /** Lo mismo que en el resumen: el ahorro no es egreso ni toca el balance. */
  ahorro: number
  disponible: number
}

/** Los `cantidad` meses que terminan en `hasta`, del más viejo al más nuevo. */
export const mesesHasta = (hasta: string, cantidad: number): string[] => {
  const meses = [hasta]
  while (meses.length < cantidad) meses.unshift(mesAnterior(meses[0]))
  return meses
}

/**
 * Un renglón por mes pedido, **también los vacíos**: un mes sin movimientos es
 * un dato (no gasté nada) y no un hueco que el gráfico tenga que adivinar.
 *
 * Los totales que caen fuera de `meses` se ignoran.
 */
export const armarTendencia = (meses: string[], totales: TotalDeMes[]): MesDeTendencia[] => {
  const vacio = (): Record<TipoCategoria, number> => ({ ingreso: 0, egreso: 0, ahorro: 0 })
  const porMes = new Map(meses.map((mes) => [mes, vacio()]))

  for (const { mes, tipo, total } of totales) {
    const acumulado = porMes.get(mes)
    if (acumulado) acumulado[tipo] += total
  }

  return meses.map((mes) => {
    const { ingreso, egreso, ahorro } = porMes.get(mes) ?? vacio()
    const balance = ingreso - egreso

    return {
      mes,
      ingresos: ingreso,
      egresos: egreso,
      balance,
      ahorro,
      disponible: balance - ahorro,
    }
  })
}
