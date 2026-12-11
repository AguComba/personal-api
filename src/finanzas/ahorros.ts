import type { Color } from '../dominio/colores.ts'

// RF-F11: cuántos dólares hay ahorrados, en qué fondo y cómo fueron creciendo.
//
// Mismo reparto que `resumen.ts` y `tendencia.ts`: **SQL agrupa, esto arma**.
// El acumulado mes a mes y el dólar promedio son justo las cuentas que dan un
// número razonable y equivocado sin que se note, así que viven acá y se prueban.
//
// Todo en **centavos de dólar**, salvo `dolarPromedio`, que es en centavos de
// peso por dólar. No hay cotización en ningún lado: se cuenta cuántos dólares
// hay, no cuánto valen hoy (múltiples monedas sigue fuera, alcance §6).

/** Lo que devuelve el `GROUP BY` de `totalesPorFondo`, con los fondos vacíos en 0. */
export type TotalDeFondo = {
  id: number
  nombre: string
  color: Color
  /** Neto: aportes menos retiros. */
  dolares: number
  /** Pesos y dólares de los aportes que costaron pesos (sin el saldo inicial). */
  pesosComprados: number
  dolaresComprados: number
}

/** Lo que devuelve el `GROUP BY` de `dolaresPorMes`: neto, de todos los fondos. */
export type DolaresDelMes = { mes: string; dolares: number }

export type Fondo = {
  id: number
  nombre: string
  color: Color
  dolares: number
  dolarPromedio: number | null
}

export type MesDeAhorro = {
  mes: string
  /** Lo que entró (o salió, si es negativo) ese mes. */
  aportado: number
  /** Lo que había ahorrado al cierre de ese mes. */
  acumulado: number
}

export type Ahorros = {
  dolares: number
  fondos: Fondo[]
  meses: MesDeAhorro[]
}

/**
 * Cuántos pesos costó cada dólar, en promedio, en centavos de peso.
 *
 * Solo cuenta los aportes que costaron pesos: el saldo inicial (monto 0) son
 * dólares que ya tenía, y meterlos en la cuenta bajaría el promedio a algo que
 * nunca pagué. Los retiros tampoco: vender no cambia a cuánto compré. Sin
 * ningún aporte con pesos, `null`, no 0: no hay promedio de nada.
 */
export const dolarPromedio = (pesos: number, dolares: number): number | null =>
  dolares > 0 ? Math.round((pesos * 100) / dolares) : null

/**
 * Los fondos con su total y, por cada mes pedido, lo aportado y el acumulado.
 *
 * El acumulado **arranca con todo lo anterior a la ventana**: con doce meses a
 * la vista, el primero no empieza en cero, empieza en lo que ya había. Por eso
 * `porMes` trae la historia entera y no solo los meses pedidos.
 */
export const armarAhorros = (
  meses: string[],
  fondos: TotalDeFondo[],
  porMes: DolaresDelMes[],
): Ahorros => {
  const aportadoEn = new Map(porMes.map(({ mes, dolares }) => [mes, dolares]))

  // Los meses tienen el formato `YYYY-MM`, así que compararlos como texto los
  // ordena bien.
  let acumulado = porMes.reduce(
    (suma, { mes, dolares }) => (mes < meses[0] ? suma + dolares : suma),
    0,
  )

  const evolucion = meses.map((mes) => {
    const aportado = aportadoEn.get(mes) ?? 0
    acumulado += aportado
    return { mes, aportado, acumulado }
  })

  return {
    dolares: fondos.reduce((suma, fondo) => suma + fondo.dolares, 0),
    fondos: fondos
      .map(({ id, nombre, color, dolares, pesosComprados, dolaresComprados }) => ({
        id,
        nombre,
        color,
        dolares,
        // Con el fondo vacío no hay dólares de los que decir a cuánto se
        // compraron: el promedio de lo que ya se vendió solo confunde.
        dolarPromedio: dolares > 0 ? dolarPromedio(pesosComprados, dolaresComprados) : null,
      }))
      .sort((a, b) => b.dolares - a.dolares || a.nombre.localeCompare(b.nombre)),
    meses: evolucion,
  }
}
