import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { task } from '../db/schema.ts'
import { rangoDelMes, restarDias } from '../dominio/fechas.ts'
import { borrarVinculosDe } from '../vinculos/datos.ts'
import { type Agenda, armarAgenda, type Tarea } from './agenda.ts'

// Todo lo que toca la base del módulo de tareas. `rutas.ts` valida y traduce a
// HTTP; acá adentro no hay `req` ni `res`.
//
// El driver es síncrono (better-sqlite3), así que las consultas se cierran con
// `.all()` / `.get()` / `.run()`.
//
// Una sola entidad para tareas y eventos (alcance §4): con `due_date` la tarea
// aparece en el calendario, sin él, en la lista de pendientes. No hay tabla de
// eventos ni un `tipo` que los distinga.

export type { Agenda, Tarea }

const columnas = {
  id: task.id,
  titulo: task.title,
  descripcion: task.description,
  fecha: task.dueDate,
  completadaEn: task.completedAt,
  creadaEn: task.createdAt,
}

/**
 * RF-T3. La consulta trae de más a propósito: todas las pendientes y todo lo
 * completado desde ayer. El corte de "completada hoy" lo hace `armarAgenda`,
 * porque `completed_at` es un instante en UTC y el día civil de Córdoba empieza
 * tres horas más tarde — comparar el texto contra `hoy` acá dejaría afuera lo
 * que se completó después de las 21.
 *
 * Comparar `completed_at` (un ISO completo) contra una fecha suelta funciona:
 * el formato está ordenado y `'2026-08-31T04:00:00.000Z' >= '2026-08-30'`.
 */
export const obtenerAgenda = (hoy: string): Agenda => {
  const tareas = db
    .select(columnas)
    .from(task)
    .where(or(isNull(task.completedAt), gte(task.completedAt, restarDias(hoy, 1))))
    .all()

  return armarAgenda(tareas, hoy)
}

/**
 * RF-T4: las tareas de un mes, ubicadas en su día. Las completadas van también
 * —el calendario es la única vista donde queda la historia— y el front las
 * distingue por `completadaEn`.
 *
 * Las que no tienen fecha no están en ningún día, así que no aparecen: se ven
 * en la agenda.
 */
export const listarDelMes = (mes: string): Tarea[] => {
  const { desde, hasta } = rangoDelMes(mes)

  return db
    .select(columnas)
    .from(task)
    .where(and(gte(task.dueDate, desde), lte(task.dueDate, hasta)))
    .orderBy(asc(task.dueDate), asc(task.id))
    .all()
}

export const obtenerTarea = (id: number): Tarea | null =>
  db.select(columnas).from(task).where(eq(task.id, id)).get() ?? null

export const crearTarea = ({
  titulo,
  descripcion,
  fecha,
}: {
  titulo: string
  descripcion?: string | null
  fecha?: string | null
}): Tarea =>
  db
    .insert(task)
    .values({ title: titulo, description: descripcion ?? null, dueDate: fecha ?? null })
    .returning(columnas)
    .get()

/**
 * El `PATCH` es parcial: lo que no viene, no se toca. `descripcion` y `fecha`
 * aceptan `null` porque vaciarlas es una edición válida —quitarle la fecha a una
 * tarea la devuelve a los pendientes sin fecha, que es la mitad de RF-T5—, y por
 * eso se distingue `undefined` (no vino) de `null` (vino vacío).
 *
 * **`completada` llega como booleano y el instante lo pone el servidor.** Es la
 * diferencia con el resto de los campos: si el cliente mandara `completadaEn`,
 * el reloj del celular decidiría en qué día cae la tarea completada, y con eso
 * se rompe el "completadas hoy" de la agenda.
 */
export const actualizarTarea = (
  id: number,
  cambios: {
    titulo?: string
    descripcion?: string | null
    fecha?: string | null
    completada?: boolean
  },
): Tarea | null => {
  const { titulo, descripcion, fecha, completada } = cambios

  const fila = db
    .update(task)
    .set({
      ...(titulo !== undefined && { title: titulo }),
      ...(descripcion !== undefined && { description: descripcion }),
      ...(fecha !== undefined && { dueDate: fecha }),
      ...(completada !== undefined && {
        completedAt: completada ? new Date().toISOString() : null,
      }),
    })
    .where(eq(task.id, id))
    .returning(columnas)
    .get()

  return fila ?? null
}

/**
 * Borrado físico, a diferencia de una nota. RNF-D3 nombra a las tareas junto a
 * las notas, pero el modelo de §4 no le dio a `task` ninguna columna donde
 * archivar: lo que una tarea tiene es `completed_at`, que es el estado que se
 * revierte (RF-T2). Una tarea borrada es una que no había que hacer, y no hay
 * pantalla en v1 que la vuelva a mostrar. Si alguna vez hace falta, es una
 * columna y una migración.
 *
 * Los vínculos de la tarea (RF-T6) se borran a mano y en la misma transacción:
 * `link` es polimórfica y no puede tener foreign keys, así que no hay
 * `on delete cascade` que los limpie solo.
 */
export const borrarTarea = (id: number): boolean =>
  db.transaction((tx) => {
    const borrada = tx.delete(task).where(eq(task.id, id)).returning({ id: task.id }).get()
    if (!borrada) return false

    borrarVinculosDe(tx, { tipo: 'tarea', id })

    return true
  })
