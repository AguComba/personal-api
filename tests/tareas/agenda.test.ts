import { describe, expect, it } from 'vitest'
import { armarAgenda, type Tarea } from '../../src/tareas/agenda.ts'

// RF-T3. Lo que se prueba acá es dónde cae el corte del día: es lo único de la
// agenda que puede fallar sin que se note, porque una tarea mal agrupada sigue
// apareciendo, solo que en el montón que no es.

const tarea = (parcial: Partial<Tarea> & { id: number }): Tarea => ({
  titulo: `Tarea ${parcial.id}`,
  descripcion: null,
  fecha: null,
  completadaEn: null,
  creadaEn: '2026-08-01T12:00:00.000Z',
  ...parcial,
})

const HOY = '2026-08-31'

describe('armarAgenda', () => {
  it('reparte las pendientes en vencidas, hoy, próximas y sin fecha', () => {
    const agenda = armarAgenda(
      [
        tarea({ id: 1, fecha: '2026-08-30' }),
        tarea({ id: 2, fecha: HOY }),
        tarea({ id: 3, fecha: '2026-09-01' }),
        tarea({ id: 4 }),
      ],
      HOY,
    )

    expect(agenda.vencidas.map((t) => t.id)).toEqual([1])
    expect(agenda.deHoy.map((t) => t.id)).toEqual([2])
    expect(agenda.proximas.map((t) => t.id)).toEqual([3])
    expect(agenda.sinFecha.map((t) => t.id)).toEqual([4])
    expect(agenda.hoy).toBe(HOY)
  })

  it('la de hoy no está vencida', () => {
    // El caso borde de RF-T3: una tarea vence al terminar el día, no al empezar.
    const agenda = armarAgenda([tarea({ id: 1, fecha: HOY })], HOY)

    expect(agenda.vencidas).toEqual([])
    expect(agenda.deHoy).toHaveLength(1)
  })

  it('ordena las vencidas de la más vieja a la más nueva', () => {
    const agenda = armarAgenda(
      [
        tarea({ id: 1, fecha: '2026-08-29' }),
        tarea({ id: 2, fecha: '2026-07-15' }),
        tarea({ id: 3, fecha: '2026-08-30' }),
      ],
      HOY,
    )

    expect(agenda.vencidas.map((t) => t.id)).toEqual([2, 1, 3])
  })

  it('ordena las próximas por fecha y desempata por id', () => {
    const agenda = armarAgenda(
      [
        tarea({ id: 7, fecha: '2026-09-10' }),
        tarea({ id: 5, fecha: '2026-09-02' }),
        tarea({ id: 3, fecha: '2026-09-02' }),
      ],
      HOY,
    )

    expect(agenda.proximas.map((t) => t.id)).toEqual([3, 5, 7])
  })

  it('pone lo último anotado arriba de las que no tienen fecha', () => {
    const agenda = armarAgenda(
      [
        tarea({ id: 1, creadaEn: '2026-08-01T10:00:00.000Z' }),
        tarea({ id: 2, creadaEn: '2026-08-20T10:00:00.000Z' }),
      ],
      HOY,
    )

    expect(agenda.sinFecha.map((t) => t.id)).toEqual([2, 1])
  })
})

describe('armarAgenda con completadas', () => {
  it('saca de los pendientes lo que ya está completado', () => {
    const agenda = armarAgenda(
      [tarea({ id: 1, fecha: '2026-08-20', completadaEn: '2026-08-31T14:00:00.000Z' })],
      HOY,
    )

    expect(agenda.vencidas).toEqual([])
    expect(agenda.completadas.map((t) => t.id)).toEqual([1])
  })

  it('cuenta el día de Córdoba y no el de UTC', () => {
    // El motivo por el que la consulta trae desde ayer: completada a las 22:30
    // del 31 acá, `completed_at` ya dice 1 de septiembre en UTC. Cortando por el
    // texto, la tarea desaparecería de la agenda apenas se la completa y no
    // habría forma de revertirla (RF-T2).
    const agenda = armarAgenda([tarea({ id: 1, completadaEn: '2026-09-01T01:30:00.000Z' })], HOY)

    expect(agenda.completadas.map((t) => t.id)).toEqual([1])
  })

  it('deja afuera lo que se completó ayer', () => {
    const agenda = armarAgenda([tarea({ id: 1, completadaEn: '2026-08-30T18:00:00.000Z' })], HOY)

    expect(agenda.completadas).toEqual([])
    expect(agenda.sinFecha).toEqual([])
  })

  it('ordena las completadas con la última arriba', () => {
    const agenda = armarAgenda(
      [
        tarea({ id: 1, completadaEn: '2026-08-31T09:00:00.000Z' }),
        tarea({ id: 2, completadaEn: '2026-08-31T18:00:00.000Z' }),
      ],
      HOY,
    )

    expect(agenda.completadas.map((t) => t.id)).toEqual([2, 1])
  })
})
