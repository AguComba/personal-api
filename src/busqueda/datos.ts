import { db } from '../db/index.ts'
import { task } from '../db/schema.ts'
import { listarNotas, type NotaEnLista } from '../notas/datos.ts'
import type { Tarea } from '../tareas/agenda.ts'
import { coincide, terminosDe } from './coincidencias.ts'

// RF-X1: la búsqueda global. `rutas.ts` valida y traduce a HTTP; acá adentro no
// hay `req` ni `res`.
//
// **Busca sobre notas y tareas, no sobre movimientos** (alcance §5.6). Un gasto
// no se busca por texto sino por mes, cuenta y categoría, que es lo que hace el
// listado de finanzas; el buscador del selector de vínculos sí los ofrece, y
// por eso vive en `vinculos/datos.ts` y no acá.

/** El tope por tipo. Nadie mira el resultado 21 de una búsqueda. */
const LIMITE = 20

const columnas = {
  id: task.id,
  titulo: task.title,
  descripcion: task.description,
  fecha: task.dueDate,
  completadaEn: task.completedAt,
  creadaEn: task.createdAt,
}

export type Resultados = { q: string; notas: NotaEnLista[]; tareas: Tarea[] }

/**
 * Lo pendiente antes que lo hecho, y dentro de cada montón lo que vence primero.
 * Es el mismo criterio de la agenda: lo que todavía hay que hacer manda.
 */
const porRelevancia = (a: Tarea, b: Tarea) =>
  Number(a.completadaEn !== null) - Number(b.completadaEn !== null) ||
  // Sin fecha al final: una tarea sin fecha no es más urgente que una fechada.
  (a.fecha ?? '9999-12-31').localeCompare(b.fecha ?? '9999-12-31') ||
  b.id - a.id

/**
 * Las notas las busca FTS5 —el mismo índice y el mismo tokenizador que RF-N5,
 * con sus extractos resaltados— y las tareas, un filtro en JS: no tienen índice
 * de texto y no lo necesitan (ver `coincidencias.ts`).
 *
 * **La búsqueda alcanza a las archivadas**, como en el listado de notas: RF-N6
 * dice que archivar saca del listado y no del alcance de la búsqueda. Cada
 * resultado dice si lo está.
 *
 * Una consulta de la que no queda ningún término —vacía, o solo símbolos— no
 * devuelve todo: devuelve nada. Es lo contrario del listado, donde "sin filtro"
 * significa "todo": acá no hay una lista que mostrar de entrada.
 */
export const buscar = (q: string): Resultados => {
  const terminos = terminosDe(q)
  if (terminos.length === 0) return { q, notas: [], tareas: [] }

  const notas = listarNotas({ q, archivadas: false }).slice(0, LIMITE)

  const tareas = db
    .select(columnas)
    .from(task)
    .all()
    .filter((tarea) => coincide([tarea.titulo, tarea.descripcion], terminos))
    .sort(porRelevancia)
    .slice(0, LIMITE)

  return { q, notas, tareas }
}
