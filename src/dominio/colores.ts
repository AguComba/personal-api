import { z } from 'zod'

/**
 * Los colores de `category.color` son una lista cerrada de slugs,
 * no hex libres (documentacion/sistema-de-diseno.md).
 *
 * El motivo es el modo oscuro: un hex elegido sobre fondo blanco se apaga sobre
 * zinc-950 y no hay forma de arreglarlo sin recalcularlo. Guardando el slug, el
 * front decide el valor por tema.
 *
 * `as const` y no un enum de TS: `erasableSyntaxOnly` no dejaría pasar el enum.
 */
export const COLORES = [
  'rojo',
  'ambar',
  'verde',
  'teal',
  'azul',
  'violeta',
  'rosa',
  'gris',
] as const

export const colorSchema = z.enum(COLORES)

export type Color = z.infer<typeof colorSchema>

/**
 * El color por defecto de una categoría nueva, derivado del nombre: la misma
 * categoría cae siempre en el mismo color sin consultar las que ya existen.
 * Nació para los tags creados al vuelo (RF-N3, retirado en la etapa 6) y quedó
 * para la carga rápida, que crea categorías sin preguntar el color.
 *
 * Es un djb2 recortado: no necesita ser criptográfico, solo estable.
 */
export const colorPorNombre = (nombre: string): Color => {
  let hash = 5381
  for (let i = 0; i < nombre.length; i++) {
    hash = (hash * 33 + nombre.charCodeAt(i)) % 0xffffffff
  }

  return COLORES[hash % COLORES.length]
}
