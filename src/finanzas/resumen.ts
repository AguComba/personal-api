import type { category } from '../db/schema.ts'
import type { Color } from '../dominio/colores.ts'

// RF-F5 (resumen mensual) y RF-F7 (comparativa contra el mes anterior).
//
// El reparto es a propósito: **SQL agrupa, esto arma**. Sumar en JS obligaría a
// traer todas las filas del mes, que es peor en todo; pero los porcentajes, la
// unión de las categorías de dos meses y las divisiones por cero son justo lo
// que falla en silencio con un número que parece razonable, así que viven acá,
// puras y probadas.
//
// Los tipos compartidos con `datos.ts` se declaran de este lado y no al revés:
// `datos.ts` abre la base al importarse, y un test que lo tocara necesitaría un
// `.env`. Nada de este archivo tiene efectos.

export type TipoCategoria = (typeof category.$inferSelect)['kind']

/** Lo que devuelve el `GROUP BY` de `totalesPorCategoria`. */
export type TotalDeCategoria = {
  id: number
  nombre: string
  tipo: TipoCategoria
  color: Color
  total: number
}

export type CategoriaDelResumen = TotalDeCategoria & { porcentaje: number }

export type Resumen = {
  mes: string
  ingresos: number
  egresos: number
  balance: number
  categorias: CategoriaDelResumen[]
}

export type CategoriaComparada = {
  id: number
  nombre: string
  tipo: TipoCategoria
  color: Color
  actual: number
  anterior: number
  diferencia: number
  variacion: number | null
}

export type Comparativa = {
  mes: string
  mesAnterior: string
  categorias: CategoriaComparada[]
}

const sumar = (totales: TotalDeCategoria[], tipo: TipoCategoria) =>
  totales.reduce((suma, fila) => (fila.tipo === tipo ? suma + fila.total : suma), 0)

/** Lo mismo, pero solo con las categorías que quedaron en positivo. */
const sumarPositivos = (totales: TotalDeCategoria[], tipo: TipoCategoria) =>
  totales.reduce(
    (suma, fila) => (fila.tipo === tipo && fila.total > 0 ? suma + fila.total : suma),
    0,
  )

/**
 * RF-F5: ingresos, egresos, balance y el desglose por categoría.
 *
 * El porcentaje es **contra el total de su propio tipo**, no contra la suma de
 * todo: una categoría de ingreso medida contra los egresos no significa nada, y
 * las dos barras tienen que llegar a 100 cada una por separado.
 *
 * Con reintegros, una categoría de egreso puede cerrar el mes **negativa**: me
 * devolvieron más de lo que gasté ahí ese mes. `egresos` la descuenta —es plata
 * que volvió—, pero el porcentaje se mide contra la suma de las positivas y la
 * negativa va en 0%. Medido contra el neto, las demás sumarían más de 100 y la
 * negativa tendría una barra de largo negativo.
 */
export const construirResumen = (mes: string, totales: TotalDeCategoria[]): Resumen => {
  const ingresos = sumar(totales, 'ingreso')
  const egresos = sumar(totales, 'egreso')
  const base = {
    ingreso: sumarPositivos(totales, 'ingreso'),
    egreso: sumarPositivos(totales, 'egreso'),
  }

  const categorias = totales
    .map((fila) => ({
      ...fila,
      // Un mes sin movimientos de ese tipo da 0, no `NaN`: la barra queda vacía
      // en vez de romper la pantalla.
      porcentaje:
        base[fila.tipo] > 0 && fila.total > 0
          ? Math.round((fila.total * 100) / base[fila.tipo])
          : 0,
    }))
    .sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre))

  return { mes, ingresos, egresos, balance: ingresos - egresos, categorias }
}

/**
 * RF-F7: cada categoría con lo del mes y lo del anterior.
 *
 * Es la **unión** de los dos meses, no la intersección: una categoría en la que
 * este mes gasté y el anterior no es exactamente lo que la comparativa tiene que
 * mostrar. Las que faltan de un lado van en 0.
 *
 * `variacion` es `null` —y no infinito ni 100— cuando el mes anterior fue 0: no
 * existe el porcentaje de aumento sobre nada, y decir "+100%" sería mentir.
 *
 * Ordena por diferencia **absoluta**: lo que más se movió primero, para arriba o
 * para abajo, que es lo que se está buscando al abrir la pantalla.
 */
export const compararMeses = (
  mes: string,
  anterior: string,
  actuales: TotalDeCategoria[],
  anteriores: TotalDeCategoria[],
): Comparativa => {
  type Acumulado = Omit<TotalDeCategoria, 'total'> & { actual: number; anterior: number }

  const porId = new Map<number, Acumulado>()

  const asentar = (filas: TotalDeCategoria[], esActual: boolean) => {
    for (const { total, ...datos } of filas) {
      const previa = porId.get(datos.id)

      porId.set(datos.id, {
        ...datos,
        actual: esActual ? total : (previa?.actual ?? 0),
        anterior: esActual ? (previa?.anterior ?? 0) : total,
      })
    }
  }

  asentar(actuales, true)
  asentar(anteriores, false)

  const categorias = [...porId.values()]
    .map((fila) => ({
      ...fila,
      diferencia: fila.actual - fila.anterior,
      // Con reintegros el mes anterior puede haber quedado negativo, y un
      // porcentaje contra un número negativo da vuelta el sentido: también va
      // en `null`.
      variacion:
        fila.anterior > 0
          ? Math.round(((fila.actual - fila.anterior) * 100) / fila.anterior)
          : null,
    }))
    .sort(
      (a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia) || a.nombre.localeCompare(b.nombre),
    )

  return { mes, mesAnterior: anterior, categorias }
}
