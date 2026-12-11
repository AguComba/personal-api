import { type Request, Router } from 'express'
import { z } from 'zod'
import { colorSchema } from '../dominio/colores.ts'
import { fechaCivil, mesActual, mesAnterior } from '../dominio/fechas.ts'
import { armarAhorros } from './ahorros.ts'
import {
  actualizarCategoria,
  actualizarCuenta,
  actualizarMovimiento,
  borrarCategoria,
  borrarCuenta,
  borrarMovimiento,
  crearCategoria,
  crearCuenta,
  crearMovimiento,
  datosDeCargaRapida,
  dolaresPorMes,
  egresosPorDia,
  listarCategorias,
  listarCuentas,
  listarMovimientos,
  type MovimientoInvalido,
  obtenerMovimiento,
  sembrar,
  totalesPorCategoria,
  totalesPorFondo,
  totalesPorMes,
} from './datos.ts'
import { dolaresSchema, montoOCeroSchema } from './dinero.ts'
import { compararMeses, construirResumen } from './resumen.ts'
import { armarRitmo } from './ritmo.ts'
import { armarTendencia, mesesHasta } from './tendencia.ts'

// El front copia estos esquemas a mano (el README es el contrato).

const NOMBRE_MAXIMO = 40
const DESCRIPCION_MAXIMA = 200

const nombreSchema = z.string().trim().min(1).max(NOMBRE_MAXIMO)
const tipoCuentaSchema = z.enum(['efectivo', 'debito', 'credito'])
const tipoCategoriaSchema = z.enum(['ingreso', 'egreso', 'ahorro'])
const descripcionSchema = z.string().trim().max(DESCRIPCION_MAXIMA)

// La fecha civil de un movimiento, `YYYY-MM-DD`: el mismo formato que devuelve
// un `<input type="date">` y el mismo que guarda la base, sin conversión.
const fechaSchema = z.iso.date()
const mesSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

const idSchema = z.coerce.number().int().positive()

const leerId = (req: Request) => idSchema.safeParse(req.params.id)

const cuentaNuevaSchema = z.object({ nombre: nombreSchema, tipo: tipoCuentaSchema })

const cambiosCuentaSchema = z.object({
  nombre: nombreSchema.optional(),
  tipo: tipoCuentaSchema.optional(),
  activa: z.boolean().optional(),
})

// `tipo` no está y no es un olvido: cambiarlo daría vuelta el signo de meses ya
// cerrados. Ver `actualizarCategoria` en datos.ts.
const categoriaNuevaSchema = z.object({
  nombre: nombreSchema,
  tipo: tipoCategoriaSchema,
  color: colorSchema.optional(),
})

const cambiosCategoriaSchema = z.object({
  nombre: nombreSchema.optional(),
  color: colorSchema.optional(),
})

// El monto viaja en centavos y **siempre positivo**: el signo lo da el tipo de
// la categoría (RNF-D1), y `reintegro` lo invierte en una de egreso (en una de
// ahorro es un retiro). Sin `fecha` se toma hoy en Córdoba, que es lo que hace
// la carga rápida de RF-F2.
//
// El 0 y `dolares` pasan acá y los filtra `datos.ts`, que es donde se sabe si
// la categoría es de ahorro: monto 0 solo en un saldo inicial, y `dolares`
// obligatorio en ahorro y prohibido en el resto.
const movimientoNuevoSchema = z.object({
  monto: montoOCeroSchema,
  fecha: fechaSchema.optional(),
  descripcion: descripcionSchema.optional(),
  cuentaId: z.int().positive(),
  categoriaId: z.int().positive(),
  reintegro: z.boolean().optional(),
  dolares: dolaresSchema.nullable().optional(),
})

// Todos opcionales: el `PATCH` es parcial y lo que no viene no se toca.
// `descripcion` acepta `null` porque vaciarla es una edición válida.
const cambiosMovimientoSchema = z.object({
  monto: montoOCeroSchema.optional(),
  fecha: fechaSchema.optional(),
  descripcion: descripcionSchema.nullable().optional(),
  cuentaId: z.int().positive().optional(),
  categoriaId: z.int().positive().optional(),
  reintegro: z.boolean().optional(),
  dolares: dolaresSchema.nullable().optional(),
})

const filtrosMovimientosSchema = z.object({
  mes: mesSchema.optional(),
  cuenta: idSchema.optional(),
  categoria: idSchema.optional(),
  q: z.string().trim().max(100).optional(),
})

const filtrosCuentasSchema = z.object({ incluirInactivas: z.stringbool().default(false) })
const filtrosCategoriasSchema = z.object({ tipo: tipoCategoriaSchema.optional() })
const filtroMesSchema = z.object({ mes: mesSchema.optional() })
const filtroTendenciaSchema = z.object({
  hasta: mesSchema.optional(),
  meses: z.coerce.number().int().min(2).max(12).default(6),
})
const filtroAhorrosSchema = z.object({
  hasta: mesSchema.optional(),
  meses: z.coerce.number().int().min(2).max(24).default(12),
})
const borradoCategoriaSchema = z.object({ reasignarA: idSchema.optional() })

/** El 400 de cada motivo por el que `datos.ts` rechaza un movimiento. */
const ERROR_DE_MOVIMIENTO: Record<MovimientoInvalido, string> = {
  'referencia-invalida': 'La cuenta o la categoría no existe',
  'reintegro-invalido': 'Un reintegro va en una categoría de egreso o de ahorro',
  'dolares-invalido': 'Los dólares van en las categorías de ahorro, y solo ahí',
  'monto-invalido': 'El monto 0 solo vale en un movimiento de ahorro',
}

const esInvalido = (resultado: unknown): resultado is MovimientoInvalido =>
  typeof resultado === 'string' && resultado in ERROR_DE_MOVIMIENTO

export const rutasFinanzas = Router()

// ─── Carga rápida y semilla (RF-F2) ─────────────────────────────────────────

rutasFinanzas.get('/rapido', (_req, res) => {
  res.json(datosDeCargaRapida(fechaCivil(new Date())))
})

rutasFinanzas.post('/semilla', (_req, res) => {
  const resultado = sembrar()
  if (resultado === 'ya-hay-datos') {
    res.status(409).json({ error: 'Ya hay cuentas o categorías' })
    return
  }

  res.status(201).json(resultado)
})

// ─── Cuentas (RF-F3) ────────────────────────────────────────────────────────

rutasFinanzas.get('/cuentas', (req, res) => {
  const filtros = filtrosCuentasSchema.safeParse(req.query)
  if (!filtros.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(listarCuentas(filtros.data))
})

rutasFinanzas.post('/cuentas', (req, res) => {
  const cuerpo = cuentaNuevaSchema.safeParse(req.body)
  if (!cuerpo.success) {
    res.status(400).json({ error: 'Cuenta inválida' })
    return
  }

  res.status(201).json(crearCuenta(cuerpo.data))
})

rutasFinanzas.patch('/cuentas/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const cambios = cambiosCuentaSchema.safeParse(req.body)
  if (!cambios.success) {
    res.status(400).json({ error: 'Cambios inválidos' })
    return
  }

  const cuenta = actualizarCuenta(id.data, cambios.data)
  if (!cuenta) {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  res.json(cuenta)
})

rutasFinanzas.delete('/cuentas/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const resultado = borrarCuenta(id.data)
  if (resultado === 'no-existe') {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  // La salida no es borrar sino desactivar: la historia de la cuenta se queda.
  if (resultado !== 'ok') {
    res.status(409).json({ error: 'La cuenta tiene movimientos', movimientos: resultado.enUso })
    return
  }

  res.status(204).end()
})

// ─── Categorías (RF-F3) ─────────────────────────────────────────────────────

rutasFinanzas.get('/categorias', (req, res) => {
  const filtros = filtrosCategoriasSchema.safeParse(req.query)
  if (!filtros.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  res.json(listarCategorias(filtros.data))
})

rutasFinanzas.post('/categorias', (req, res) => {
  const cuerpo = categoriaNuevaSchema.safeParse(req.body)
  if (!cuerpo.success) {
    res.status(400).json({ error: 'Categoría inválida' })
    return
  }

  res.status(201).json(crearCategoria(cuerpo.data))
})

rutasFinanzas.patch('/categorias/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const cambios = cambiosCategoriaSchema.safeParse(req.body)
  if (!cambios.success) {
    res.status(400).json({ error: 'Cambios inválidos' })
    return
  }

  const categoria = actualizarCategoria(id.data, cambios.data)
  if (!categoria) {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  res.json(categoria)
})

rutasFinanzas.delete('/categorias/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const query = borradoCategoriaSchema.safeParse(req.query)
  if (!query.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const resultado = borrarCategoria(id.data, query.data.reasignarA)
  if (resultado === 'no-existe') {
    res.status(404).json({ error: 'No encontrada' })
    return
  }

  // Otro tipo, ella misma o inexistente: mover egresos a una categoría de
  // ingreso daría vuelta el signo de todos.
  if (resultado === 'destino-invalido') {
    res.status(400).json({ error: 'La categoría destino no sirve' })
    return
  }

  if (resultado !== 'ok') {
    res.status(409).json({ error: 'La categoría tiene movimientos', movimientos: resultado.enUso })
    return
  }

  res.status(204).end()
})

// ─── Movimientos (RF-F1, RF-F4, RF-F6) ──────────────────────────────────────

rutasFinanzas.get('/movimientos', (req, res) => {
  const filtros = filtrosMovimientosSchema.safeParse(req.query)
  if (!filtros.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const { mes, cuenta, categoria, q } = filtros.data

  // Sin `q`, el mes por defecto es el actual, como siempre (la CLI cuenta con
  // eso). Con `q` y sin mes, se busca en todo el historial.
  const buscando = Boolean(q)
  res.json(
    listarMovimientos({
      mes: mes ?? (buscando ? undefined : mesActual(new Date())),
      cuenta,
      categoria,
      q: q || undefined,
    }),
  )
})

rutasFinanzas.post('/movimientos', (req, res) => {
  const cuerpo = movimientoNuevoSchema.safeParse(req.body)
  if (!cuerpo.success) {
    res.status(400).json({ error: 'Movimiento inválido' })
    return
  }

  const movimiento = crearMovimiento({
    ...cuerpo.data,
    fecha: cuerpo.data.fecha ?? fechaCivil(new Date()),
  })

  if (esInvalido(movimiento)) {
    res.status(400).json({ error: ERROR_DE_MOVIMIENTO[movimiento] })
    return
  }

  res.status(201).json(movimiento)
})

rutasFinanzas.get('/movimientos/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const movimiento = obtenerMovimiento(id.data)
  if (!movimiento) {
    res.status(404).json({ error: 'No encontrado' })
    return
  }

  res.json(movimiento)
})

rutasFinanzas.patch('/movimientos/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  const cambios = cambiosMovimientoSchema.safeParse(req.body)
  if (!cambios.success) {
    res.status(400).json({ error: 'Cambios inválidos' })
    return
  }

  const movimiento = actualizarMovimiento(id.data, cambios.data)
  if (esInvalido(movimiento)) {
    res.status(400).json({ error: ERROR_DE_MOVIMIENTO[movimiento] })
    return
  }

  if (!movimiento) {
    res.status(404).json({ error: 'No encontrado' })
    return
  }

  res.json(movimiento)
})

rutasFinanzas.delete('/movimientos/:id', (req, res) => {
  const id = leerId(req)
  if (!id.success) {
    res.status(400).json({ error: 'Id inválido' })
    return
  }

  if (!borrarMovimiento(id.data)) {
    res.status(404).json({ error: 'No encontrado' })
    return
  }

  res.status(204).end()
})

// ─── Resumen y comparativa (RF-F5, RF-F7) ───────────────────────────────────

rutasFinanzas.get('/resumen', (req, res) => {
  const filtro = filtroMesSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const mes = filtro.data.mes ?? mesActual(new Date())

  res.json(construirResumen(mes, totalesPorCategoria(mes)))
})

rutasFinanzas.get('/comparativa', (req, res) => {
  const filtro = filtroMesSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const mes = filtro.data.mes ?? mesActual(new Date())
  const anterior = mesAnterior(mes)

  res.json(compararMeses(mes, anterior, totalesPorCategoria(mes), totalesPorCategoria(anterior)))
})

// ─── Tendencia y ritmo ──────────────────────────────────────────────────────

rutasFinanzas.get('/tendencia', (req, res) => {
  const filtro = filtroTendenciaSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const meses = mesesHasta(filtro.data.hasta ?? mesActual(new Date()), filtro.data.meses)

  res.json(armarTendencia(meses, totalesPorMes(meses[0], meses[meses.length - 1])))
})

rutasFinanzas.get('/ritmo', (req, res) => {
  const filtro = filtroMesSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const hoy = fechaCivil(new Date())
  const mes = filtro.data.mes ?? mesActual(new Date())
  const anterior = mesAnterior(mes)

  res.json(armarRitmo(mes, anterior, hoy, egresosPorDia(mes), egresosPorDia(anterior)))
})

// ─── Ahorros (RF-F11) ───────────────────────────────────────────────────────

rutasFinanzas.get('/ahorros', (req, res) => {
  const filtro = filtroAhorrosSchema.safeParse(req.query)
  if (!filtro.success) {
    res.status(400).json({ error: 'Filtros inválidos' })
    return
  }

  const meses = mesesHasta(filtro.data.hasta ?? mesActual(new Date()), filtro.data.meses)

  res.json(armarAhorros(meses, totalesPorFondo(), dolaresPorMes()))
})
