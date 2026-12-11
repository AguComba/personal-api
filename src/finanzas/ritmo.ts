import { rangoDelMes } from '../dominio/fechas.ts'

// El ritmo del mes: cuánto llevo gastado día a día, contra el mes anterior a la
// misma altura. Responde "¿vengo bien?" a mitad de mes, que el resumen no puede:
// el resumen compara meses cerrados, y el mes en curso siempre parece barato.
//
// Puro, como `resumen.ts`: la consulta trae el egreso neto de cada día y esto lo
// acumula, que es donde están los bordes (meses de distinto largo, el mes en
// curso, reintegros que dejan un día en negativo).

/** El egreso neto de un día: lo gastado menos los reintegros de ese día. */
export type EgresoDelDia = { fecha: string; total: number }

export type DiaDelRitmo = {
  dia: number
  /** El acumulado del mes hasta ese día. `null` si el día todavía no pasó. */
  actual: number | null
  /** El acumulado del mes anterior. `null` si ese mes no tuvo ese día. */
  anterior: number | null
}

export type Ritmo = {
  mes: string
  mesAnterior: string
  /** El último día del mes que ya pasó: hoy en el mes en curso, el último en uno cerrado. */
  corte: number
  dias: DiaDelRitmo[]
  /** Lo acumulado hasta el corte. */
  actual: number
  /** Lo que el mes anterior llevaba acumulado al mismo día. */
  anteriorAlMismoDia: number
  /** El mes anterior completo. */
  anteriorTotal: number
}

const diasDe = (mes: string) => Number(rangoDelMes(mes).hasta.slice(8, 10))

/** Los acumulados día por día de un mes, del 1 al último. */
const acumular = (mes: string, egresos: EgresoDelDia[]): number[] => {
  const porDia = new Array<number>(diasDe(mes)).fill(0)

  for (const { fecha, total } of egresos) {
    if (fecha.slice(0, 7) !== mes) continue
    porDia[Number(fecha.slice(8, 10)) - 1] += total
  }

  let suma = 0
  return porDia.map((total) => {
    suma += total
    return suma
  })
}

/**
 * Arma el ritmo de `mes` contra `anterior`, sabiendo que hoy es `hoy`.
 *
 * El corte decide hasta dónde hay datos: un mes cerrado llega a su último día,
 * el mes en curso llega a hoy y un mes futuro no llega a ninguno. La comparación
 * se hace siempre **al mismo día**: el 10 de diciembre contra el 10 de
 * noviembre, no contra noviembre entero. Si el anterior es más corto (el 31 de
 * marzo contra febrero), se compara contra su último día.
 */
export const armarRitmo = (
  mes: string,
  anterior: string,
  hoy: string,
  egresosDelMes: EgresoDelDia[],
  egresosDelAnterior: EgresoDelDia[],
): Ritmo => {
  const delMes = acumular(mes, egresosDelMes)
  const delAnterior = acumular(anterior, egresosDelAnterior)

  const mesDeHoy = hoy.slice(0, 7)
  const corte = mes < mesDeHoy ? delMes.length : mes === mesDeHoy ? Number(hoy.slice(8, 10)) : 0

  const largo = Math.max(delMes.length, delAnterior.length)
  const dias = Array.from({ length: largo }, (_, i) => ({
    dia: i + 1,
    actual: i < corte && i < delMes.length ? delMes[i] : null,
    anterior: i < delAnterior.length ? delAnterior[i] : null,
  }))

  const alCorte = (acumulados: number[]) =>
    corte === 0 ? 0 : (acumulados[Math.min(corte, acumulados.length) - 1] ?? 0)

  return {
    mes,
    mesAnterior: anterior,
    corte,
    dias,
    actual: alCorte(delMes),
    anteriorAlMismoDia: alCorte(delAnterior),
    anteriorTotal: delAnterior.at(-1) ?? 0,
  }
}
