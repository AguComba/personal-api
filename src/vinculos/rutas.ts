import { type Request, Router } from 'express'
import { z } from 'zod'
import { borrarVinculo, buscarCandidatos, crearVinculo, listarVinculos } from './datos.ts'
import { esLaMisma, tipoEntidadSchema } from './vinculos.ts'

// El front copia estos esquemas a mano (el README es el contrato).

const CONSULTA_MAXIMA = 200

const idSchema = z.coerce.number().int().positive()

const leerId = (req: Request) => idSchema.safeParse(req.params.id)

/** Un extremo del vínculo. El tipo es una lista cerrada: ver `vinculos.ts`. */
const referenciaSchema = z.object({ tipo: tipoEntidadSchema, id: z.int().positive() })

const filtroSchema = z.object({ tipo: tipoEntidadSchema, id: idSchema })

const candidatosSchema = z.object({ q: z.string().trim().max(CONSULTA_MAXIMA).optional() })

const vinculoNuevoSchema = z.object({ origen: referenciaSchema, destino: referenciaSchema })

export const rutasVinculos = Router()

/**
 * Lo que se puede elegir para vincular (RF-N7: nota, tarea o transacción).
 *
 * Va antes que el resto por costumbre del proyecto, aunque acá no compita con
 * ningún `/:id`: los verbos son distintos.
 */
rutasVinculos.get('/candidatos', (req, res) => {
  const filtro = candidatosSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(buscarCandidatos(filtro.data.q))
})

/** RF-X2: los vínculos de una entidad, vistos desde ella. */
rutasVinculos.get('/', (req, res) => {
  const filtro = filtroSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(listarVinculos(filtro.data))
})

/**
 * Vincula dos entidades.
 *
 * **Vincular lo ya vinculado devuelve `200` con el vínculo que ya existía**, no
 * un `409`: para el usuario tocar dos veces el mismo resultado no es un error
 * que haya que contarle. El `201` queda para el vínculo que se creó de verdad.
 *
 * Un vínculo de una entidad consigo misma sí es un `400`: no significa nada y
 * dejaría una fila que se muestra a sí misma de los dos lados.
 */
rutasVinculos.post('/', (req, res) => {
  const cuerpo = vinculoNuevoSchema.safeParse(req.body)
  if (!cuerpo.success) {
    res.status(400).json({ error: 'Vínculo inválido' })
    return
  }

  const { origen, destino } = cuerpo.data

  if (esLaMisma(origen, destino)) {
    res.status(400).json({ error: 'No se puede vincular algo consigo mismo' })
    return
  }

  const resultado = crearVinculo(origen, destino)

  // `link` no tiene foreign keys —es polimórfica—, así que esto no lo frena la
  // base: se verifica en la transacción y sale como 400 y no como 500.
  if (resultado === 'no-existe') {
    res.status(400).json({ error: 'La entidad no existe' })
    return
  }

  res.status(resultado.nuevo ? 201 : 200).json(resultado.vinculo)
})

rutasVinculos.delete('/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  if (!borrarVinculo(id.data)) {
    res.status(404).json({ error: 'No encontrado' })
    return
  }

  res.status(204).end()
})
