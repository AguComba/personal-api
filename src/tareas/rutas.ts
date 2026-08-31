import { type Request, Router } from 'express'
import { z } from 'zod'
import { fechaCivil, mesActual } from '../dominio/fechas.ts'
import {
  actualizarTarea,
  borrarTarea,
  crearTarea,
  listarDelMes,
  obtenerAgenda,
  obtenerTarea,
} from './datos.ts'

// El front copia estos esquemas a mano (el README es el contrato).

const TITULO_MAXIMO = 200
const DESCRIPCION_MAXIMA = 2_000

// El título es obligatorio y es lo único que lo es: RF-T1 pide poder anotar un
// pendiente sin definir nada más. La descripción y la fecha llegan después, o
// nunca.
const tituloSchema = z.string().trim().min(1).max(TITULO_MAXIMO)
const descripcionSchema = z.string().trim().max(DESCRIPCION_MAXIMA)

// La fecha civil de una tarea, `YYYY-MM-DD`: el mismo formato que devuelve un
// `<input type="date">` y el mismo que guarda la base, sin conversión.
const fechaSchema = z.iso.date()
const mesSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

const idSchema = z.coerce.number().int().positive()

const leerId = (req: Request) => idSchema.safeParse(req.params.id)

const tareaNuevaSchema = z.object({
  titulo: tituloSchema,
  descripcion: descripcionSchema.nullish(),
  fecha: fechaSchema.nullish(),
})

// Todos opcionales: el `PATCH` es parcial y lo que no viene no se toca.
// `descripcion` y `fecha` aceptan `null` porque vaciarlas es una edición válida
// — quitarle la fecha a una tarea la manda de vuelta a los pendientes sin fecha.
//
// `completada` es un booleano y no un instante a propósito: el `completed_at` lo
// pone el servidor. Ver `actualizarTarea` en datos.ts.
const cambiosSchema = z.object({
  titulo: tituloSchema.optional(),
  descripcion: descripcionSchema.nullable().optional(),
  fecha: fechaSchema.nullable().optional(),
  completada: z.boolean().optional(),
})

const filtroMesSchema = z.object({ mes: mesSchema.optional() })

export const rutasTareas = Router()

// ─── Agenda (RF-T3) ─────────────────────────────────────────────────────────

// Va antes que `/:id` o el router leería "agenda" como un id y contestaría 400.
rutasTareas.get('/agenda', (_req, res) => {
  res.json(obtenerAgenda(fechaCivil(new Date())))
})

// ─── Tareas (RF-T1, RF-T2, RF-T4, RF-T5) ────────────────────────────────────

/** El mes del calendario. Sin `mes`, el mes en curso en Córdoba. */
rutasTareas.get('/', (req, res) => {
  const filtro = filtroMesSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(listarDelMes(filtro.data.mes ?? mesActual(new Date())))
})

rutasTareas.post('/', (req, res) => {
  const cuerpo = tareaNuevaSchema.safeParse(req.body)
  if (!cuerpo.success) {
    res.status(400).json({ error: 'Tarea inválida' })
    return
  }

  res.status(201).json(crearTarea(cuerpo.data))
})

rutasTareas.get('/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const tarea = obtenerTarea(id.data)
  if (!tarea) {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  res.json(tarea)
})

rutasTareas.patch('/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const cambios = cambiosSchema.safeParse(req.body)
  if (!cambios.success) {
    res.status(400).json({ error: 'Cambios inválidos' })
    return
  }

  const tarea = actualizarTarea(id.data, cambios.data)
  if (!tarea) {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  res.json(tarea)
})

rutasTareas.delete('/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  if (!borrarTarea(id.data)) {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  res.status(204).end()
})
