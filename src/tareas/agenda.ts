import { fechaCivil } from '../dominio/fechas.ts'

// RF-T3: la vista de lista, que no es un listado sino cuatro montones —vencidas,
// hoy, próximas y sin fecha—. Acá se arman, y acá se ordenan.
//
// El reparto es el mismo que el de `finanzas/resumen.ts`: **SQL trae, esto
// agrupa.** Con las tareas pendientes de un solo usuario no hay volumen que
// justifique cuatro consultas, y en cambio sí hay dos casos que fallan callados
// y que ordenados así se pueden probar sin abrir la base:
//
// - **Dónde cae el corte del día.** "Vencida" es `fecha < hoy` con el hoy de
//   Córdoba, no el de UTC: a las 22:30 del 31 de agosto acá, en UTC ya es
//   septiembre, y la tarea de mañana aparecería como la de hoy.
// - **Qué es "completada hoy".** `completed_at` es un instante, no una fecha
//   civil: hay que traerlo a Córdoba antes de compararlo con el día.
//
// Nada de este archivo tiene efectos: `datos.ts` abre la base al importarse y un
// test que lo tocara necesitaría un `.env`.

export type Tarea = {
  id: number
  titulo: string
  descripcion: string | null
  fecha: string | null
  completadaEn: string | null
  creadaEn: string
}

export type Agenda = {
  /** El día que era en Córdoba cuando se armó. Es contra este que se agrupó. */
  hoy: string
  vencidas: Tarea[]
  deHoy: Tarea[]
  proximas: Tarea[]
  sinFecha: Tarea[]
  /** Las que se completaron hoy: es lo que hace alcanzable el revertir de RF-T2. */
  completadas: Tarea[]
}

const porFecha = (a: Tarea, b: Tarea) => (a.fecha ?? '').localeCompare(b.fecha ?? '') || a.id - b.id

/** Lo último anotado va arriba: sin fecha, el orden que queda es el de llegada. */
const porCreacionDesc = (a: Tarea, b: Tarea) => b.creadaEn.localeCompare(a.creadaEn) || b.id - a.id

const porCompletadaDesc = (a: Tarea, b: Tarea) =>
  (b.completadaEn ?? '').localeCompare(a.completadaEn ?? '') || b.id - a.id

/**
 * `tareas` es un superconjunto: las pendientes y las completadas desde ayer.
 * El corte fino de "completada hoy" lo hace esta función, porque el de SQL no
 * puede — compara texto ISO en UTC y el día civil de Córdoba empieza tres horas
 * después.
 */
export const armarAgenda = (tareas: Tarea[], hoy: string): Agenda => {
  const agenda: Agenda = {
    hoy,
    vencidas: [],
    deHoy: [],
    proximas: [],
    sinFecha: [],
    completadas: [],
  }

  for (const tarea of tareas) {
    if (tarea.completadaEn !== null) {
      if (fechaCivil(new Date(tarea.completadaEn)) === hoy) agenda.completadas.push(tarea)
      continue
    }

    if (tarea.fecha === null) agenda.sinFecha.push(tarea)
    else if (tarea.fecha < hoy) agenda.vencidas.push(tarea)
    else if (tarea.fecha === hoy) agenda.deHoy.push(tarea)
    else agenda.proximas.push(tarea)
  }

  // Las vencidas de la más vieja a la más nueva: la que más tiempo lleva
  // esperando es la que hay que ver primero.
  agenda.vencidas.sort(porFecha)
  agenda.deHoy.sort((a, b) => a.id - b.id)
  agenda.proximas.sort(porFecha)
  agenda.sinFecha.sort(porCreacionDesc)
  agenda.completadas.sort(porCompletadaDesc)

  return agenda
}
