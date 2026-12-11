import { z } from 'zod'
import type { Color } from '../dominio/colores.ts'
import type { TipoCategoria } from '../finanzas/resumen.ts'

// El dominio de los vínculos (RF-N7, RF-T6, RF-X2), sin nada que toque la base:
// los tipos que se pueden vincular, la forma canónica de un par y de qué lado
// del vínculo quedó una entidad.
//
// **Un vínculo no tiene dirección.** `link` guarda un origen y un destino
// porque una tabla necesita dos columnas, pero para la UI la relación es una
// sola y se ve desde los dos lados. Todo este archivo existe para que eso sea
// cierto en la base y no una convención que se cumpla a veces.

/**
 * Lo que se puede vincular. Son las tres entidades que el usuario abre en una
 * pantalla propia: RF-N7 nombra nota, tarea y transacción, y RF-T6 la vuelta.
 *
 * Un tag no está: no tiene detalle donde mostrar el otro lado del vínculo, y
 * para agrupar notas ya está el tag mismo.
 */
export const TIPOS = ['nota', 'tarea', 'movimiento'] as const

export const tipoEntidadSchema = z.enum(TIPOS)

export type TipoEntidad = (typeof TIPOS)[number]

/** A qué apunta un extremo del vínculo. */
export type Referencia = { tipo: TipoEntidad; id: number }

export const esLaMisma = (a: Referencia, b: Referencia) => a.tipo === b.tipo && a.id === b.id

/**
 * El par en su forma canónica: primero el tipo alfabéticamente y, dentro del
 * mismo tipo, el id más chico.
 *
 * Es lo que hace que "la nota 3 con la tarea 7" y "la tarea 7 con la nota 3"
 * sean **la misma fila**. Sin esto, vincular desde un lado y después desde el
 * otro dejaría dos vínculos para una relación que en pantalla es una sola, y el
 * índice único de `link` no podría detectarlo: para SQLite serían dos filas
 * distintas.
 */
export const ordenarPar = (a: Referencia, b: Referencia): [Referencia, Referencia] =>
  a.tipo < b.tipo || (a.tipo === b.tipo && a.id <= b.id) ? [a, b] : [b, a]

/**
 * El otro extremo de un vínculo visto desde `ref`.
 *
 * Como el par se guarda ordenado, una entidad puede estar de cualquiera de los
 * dos lados: lo que se muestra en su detalle es siempre el lado en el que no
 * está. Los vínculos de una entidad consigo misma no existen —la ruta los
 * rechaza—, así que no hay caso ambiguo.
 */
export const otroExtremo = (
  fila: { sourceType: string; sourceId: number; targetType: string; targetId: number },
  ref: Referencia,
): Referencia =>
  fila.sourceType === ref.tipo && fila.sourceId === ref.id
    ? { tipo: fila.targetType as TipoEntidad, id: fila.targetId }
    : { tipo: fila.sourceType as TipoEntidad, id: fila.sourceId }

/** La clave con la que se indexa una referencia en un `Map`. */
export const claveDe = ({ tipo, id }: Referencia) => `${tipo}:${id}`

/**
 * Lo que viaja de la entidad del otro lado: lo justo para dibujar una fila y
 * llegar a su pantalla.
 *
 * **No es la entidad completa.** Un vínculo se lee de reojo —"esto era la nota
 * de la mudanza"— y traer el contenido de la nota o los joins del movimiento
 * sería pagar el detalle entero de tres entidades por cada fila de una lista.
 * Lo que hace falta es el ícono del módulo (que lo da `tipo`), un texto y el
 * estado que cambia cómo se dibuja: archivada, completada, el signo del monto.
 */
export type Vinculado =
  | { tipo: 'nota'; id: number; titulo: string; archivada: boolean }
  | {
      tipo: 'tarea'
      id: number
      titulo: string
      fecha: string | null
      completadaEn: string | null
    }
  | {
      tipo: 'movimiento'
      id: number
      monto: number
      fecha: string
      descripcion: string | null
      reintegro: boolean
      categoria: { nombre: string; tipo: TipoCategoria; color: Color }
    }

/** Un vínculo visto desde una entidad: el id es el de la fila, para borrarlo. */
export type Vinculo = { id: number; entidad: Vinculado }
