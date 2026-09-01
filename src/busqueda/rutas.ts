import { Router } from 'express'
import { z } from 'zod'
import { buscar } from './datos.ts'

// El front copia estos esquemas a mano (el README es el contrato).

const CONSULTA_MAXIMA = 200

const filtroSchema = z.object({ q: z.string().trim().max(CONSULTA_MAXIMA).default('') })

export const rutasBusqueda = Router()

/** RF-X1: notas y tareas, en una sola petición. */
rutasBusqueda.get('/', (req, res) => {
  const filtro = filtroSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(buscar(filtro.data.q))
})
