import { z } from 'zod'

// La unidad de RNF-D1: los montos son enteros en centavos, nunca `float`. Este
// archivo es la definición de esa unidad y el único lugar del proyecto donde un
// bug corrompe plata sin que se note. De ahí que sea puro y que se teste.
//
// `web/src/finanzas/dinero.ts` es una copia a mano de este archivo, igual que
// `dominio/colores.ts`: los dos repos son independientes a propósito (alcance
// §3) y `web/` no tiene infraestructura de tests. El original vive acá porque
// acá se puede probar.

/** $999.999.999,99. Más que eso es un error de tipeo, no un gasto. */
export const MONTO_MAXIMO = 999_999_999_99

/** El monto que viaja por la API: centavos, entero y **siempre positivo**. */
export const montoSchema = z.int().positive().max(MONTO_MAXIMO)

/**
 * Lo mismo, pero acepta 0. Solo vale en un movimiento de ahorro: el saldo
 * inicial de un fondo son dólares que ya tenía, y por ellos este mes no salió
 * ningún peso. Que el 0 sea de ahorro y de nada más lo verifica `datos.ts`, que
 * es donde se conoce el tipo de la categoría.
 */
export const montoOCeroSchema = z.int().nonnegative().max(MONTO_MAXIMO)

/** Centavos de dólar: la misma unidad y el mismo tope que los pesos. */
export const dolaresSchema = montoSchema

/**
 * La parte entera, con o sin puntos de miles.
 *
 * Los grupos se validan (`1.234.567`, no `1.23.456`): un separador mal puesto
 * es un tipeo, y aceptarlo callado convierte 12,34 en 1.234.
 */
const parteEntera = (texto: string): number | null => {
  if (texto === '') return 0
  if (/^\d+$/.test(texto)) return Number(texto)
  if (!/^\d{1,3}(\.\d{3})+$/.test(texto)) return null

  return Number(texto.replaceAll('.', ''))
}

/**
 * Lo que se escribe en el campo de monto, a centavos. `null` si no es un monto.
 *
 * Todo es aritmética entera: `parseFloat('19.99') * 100` da 1998.9999999999998
 * y redondearlo esconde el problema en vez de resolverlo.
 *
 * El formato es el argentino: la coma separa decimales y el punto, miles. Sin
 * coma, un punto seguido de tres dígitos son miles (`1.234` = mil doscientos
 * treinta y cuatro) y seguido de uno o dos, decimales (`12.50` = doce cincuenta),
 * que es lo que escribe cualquiera que venga de un teclado numérico.
 *
 * Más de dos decimales devuelve `null` y no redondea: nadie quiere que la app
 * decida sola cuánto gastó.
 */
export const aCentavos = (texto: string): number | null => {
  const limpio = texto.replace(/[\s $]/g, '')
  if (limpio === '' || !/^[\d.,]+$/.test(limpio)) return null

  const porComa = limpio.split(',')
  if (porComa.length > 2) return null

  let enteroTexto: string
  let decimalesTexto: string

  if (porComa.length === 2) {
    enteroTexto = porComa[0]
    decimalesTexto = porComa[1]
  } else {
    const porPunto = limpio.split('.')
    const ultimo = porPunto[porPunto.length - 1]

    if (porPunto.length > 1 && ultimo.length !== 3) {
      enteroTexto = porPunto.slice(0, -1).join('.')
      decimalesTexto = ultimo
    } else {
      enteroTexto = limpio
      decimalesTexto = ''
    }
  }

  if (decimalesTexto.length > 2) return null

  const entero = parteEntera(enteroTexto)
  if (entero === null) return null

  const centavos = entero * 100 + Number(decimalesTexto.padEnd(2, '0'))

  return centavos > 0 && centavos <= MONTO_MAXIMO ? centavos : null
}

// Se construye una sola vez: armar un `Intl.NumberFormat` por fila del listado
// es el gasto más caro de una pantalla que solo muestra números.
const formateador = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' })

/**
 * Centavos a pesos para mostrar. El signo no sale del monto —que siempre es
 * positivo— sino del tipo de la categoría, así que se pasa aparte.
 */
export const formatearMonto = (centavos: number, { signo = 1 }: { signo?: -1 | 1 } = {}): string =>
  // Sin el `|| 0` un egreso de cero se formatea como "-$ 0,00": `-0` es un
  // número distinto de `0` para `Intl`, aunque no para `===`.
  formateador.format((signo * centavos) / 100 || 0)
