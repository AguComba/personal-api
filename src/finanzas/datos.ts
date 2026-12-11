import { and, asc, count, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { account, category, transaction } from '../db/schema.ts'
import { type Color, colorPorNombre } from '../dominio/colores.ts'
import { rangoDelMes, restarDias } from '../dominio/fechas.ts'
import type { DolaresDelMes, TotalDeFondo } from './ahorros.ts'
import { coincide, terminosDe } from './busqueda.ts'
import type { TipoCategoria, TotalDeCategoria } from './resumen.ts'
import type { EgresoDelDia } from './ritmo.ts'
import { CATEGORIAS_INICIALES, CUENTAS_INICIALES } from './semilla.ts'
import type { TotalDeMes } from './tendencia.ts'

export type { TipoCategoria, TotalDeCategoria }

// Todo lo que toca la base del módulo de finanzas. `rutas.ts` valida y traduce a
// HTTP; acá adentro no hay `req` ni `res`.
//
// Dos reglas que se repiten en todo el archivo:
//
// - **Los montos son enteros en centavos y siempre positivos** (RNF-D1). El
//   signo lo da `category.kind`, no el número: un monto con signo duplicaría el
//   tipo y dejaría existir un egreso positivo que ninguna validación barata
//   detecta. La única excepción es `refund`: un reintegro va en una categoría
//   de egreso y **suma**, porque es plata de ese gasto que vuelve. Es un flag
//   explícito y no un monto negativo por el mismo motivo. En una categoría de
//   **ahorro** el mismo flag es un retiro: plata que sale del fondo y vuelve.
// - **Antes de borrar o de insertar se verifica, dentro de la misma
//   transacción.** Con `foreign_keys = ON` una FK que falla sale como excepción
//   y termina en un 500 genérico; lo que hay que devolver es un 409 o un 400 que
//   diga qué pasó.

/** La conexión dentro de una transacción abierta. Drizzle no la exporta con nombre. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Cuántas categorías ofrece la carga rápida. Ocho entran en pantalla sin scroll. */
const CATEGORIAS_RAPIDAS = 8

/** La ventana que define "categoría reciente" en RF-F2. */
const DIAS_RECIENTES = 90

export type TipoCuenta = (typeof account.$inferSelect)['type']

export type Cuenta = {
  id: number
  nombre: string
  tipo: TipoCuenta
  activa: boolean
  movimientos: number
}

export type Categoria = {
  id: number
  nombre: string
  tipo: TipoCategoria
  color: Color
  movimientos: number
}

export type Movimiento = {
  id: number
  monto: number
  fecha: string
  descripcion: string | null
  reintegro: boolean
  /** Centavos de dólar. Solo en movimientos de ahorro; en el resto, `null`. */
  dolares: number | null
  cuenta: { id: number; nombre: string }
  categoria: { id: number; nombre: string; tipo: TipoCategoria; color: Color }
}

const contarPorCuenta = (tx: Tx, id: number) =>
  tx.select({ n: count() }).from(transaction).where(eq(transaction.accountId, id)).get()?.n ?? 0

const contarPorCategoria = (tx: Tx, id: number) =>
  tx.select({ n: count() }).from(transaction).where(eq(transaction.categoryId, id)).get()?.n ?? 0

// ─── Cuentas (RF-F3) ────────────────────────────────────────────────────────

const columnasCuenta = {
  id: account.id,
  nombre: account.name,
  tipo: account.type,
  activa: account.active,
}

export const listarCuentas = ({ incluirInactivas }: { incluirInactivas: boolean }): Cuenta[] =>
  db
    .select({ ...columnasCuenta, movimientos: count(transaction.id) })
    .from(account)
    .leftJoin(transaction, eq(transaction.accountId, account.id))
    .where(incluirInactivas ? undefined : eq(account.active, true))
    .groupBy(account.id)
    .orderBy(asc(account.name))
    .all()

export const crearCuenta = ({ nombre, tipo }: { nombre: string; tipo: TipoCuenta }): Cuenta => {
  const fila = db.insert(account).values({ name: nombre, type: tipo }).returning().get()

  return { id: fila.id, nombre: fila.name, tipo: fila.type, activa: fila.active, movimientos: 0 }
}

export const actualizarCuenta = (
  id: number,
  cambios: { nombre?: string; tipo?: TipoCuenta; activa?: boolean },
): Cuenta | null =>
  db.transaction((tx) => {
    const { nombre, tipo, activa } = cambios

    const fila = tx
      .update(account)
      .set({
        ...(nombre !== undefined && { name: nombre }),
        ...(tipo !== undefined && { type: tipo }),
        ...(activa !== undefined && { active: activa }),
      })
      .where(eq(account.id, id))
      .returning()
      .get()

    if (!fila) return null

    return {
      id: fila.id,
      nombre: fila.name,
      tipo: fila.type,
      activa: fila.active,
      movimientos: contarPorCuenta(tx, id),
    }
  })

/**
 * El borrado es físico (RNF-D3), pero solo si la cuenta no tiene historia: los
 * movimientos apuntan a ella con una FK `not null` y no hay dónde moverlos.
 *
 * La salida para una cuenta con movimientos no es borrarla sino **desactivarla**
 * (`activa: false`), que es justo para lo que existe `account.active`: una
 * tarjeta que di de baja conserva lo que gasté con ella y deja de aparecer en
 * los selectores.
 */
export const borrarCuenta = (id: number): 'ok' | 'no-existe' | { enUso: number } =>
  db.transaction((tx) => {
    const existe = tx.select({ id: account.id }).from(account).where(eq(account.id, id)).get()
    if (!existe) return 'no-existe'

    const enUso = contarPorCuenta(tx, id)
    if (enUso > 0) return { enUso }

    tx.delete(account).where(eq(account.id, id)).run()

    return 'ok'
  })

// ─── Categorías (RF-F3) ─────────────────────────────────────────────────────

const columnasCategoria = {
  id: category.id,
  nombre: category.name,
  tipo: category.kind,
  color: category.color,
}

export const listarCategorias = ({ tipo }: { tipo?: TipoCategoria }): Categoria[] =>
  db
    .select({ ...columnasCategoria, movimientos: count(transaction.id) })
    .from(category)
    .leftJoin(transaction, eq(transaction.categoryId, category.id))
    .where(tipo ? eq(category.kind, tipo) : undefined)
    .groupBy(category.id)
    .orderBy(asc(category.kind), asc(category.name))
    .all()

export const crearCategoria = ({
  nombre,
  tipo,
  color,
}: {
  nombre: string
  tipo: TipoCategoria
  color?: Color
}): Categoria => {
  const fila = db
    .insert(category)
    .values({ name: nombre, kind: tipo, color: color ?? colorPorNombre(nombre) })
    .returning()
    .get()

  return { id: fila.id, nombre: fila.name, tipo: fila.kind, color: fila.color, movimientos: 0 }
}

/**
 * `tipo` no se puede cambiar y no es un olvido: dar vuelta el `kind` de una
 * categoría con movimientos daría vuelta el signo de meses ya cerrados, y el
 * balance de marzo cambiaría solo. Si el tipo está mal y no hay movimientos, la
 * categoría se borra y se crea de nuevo.
 */
export const actualizarCategoria = (
  id: number,
  cambios: { nombre?: string; color?: Color },
): Categoria | null =>
  db.transaction((tx) => {
    const { nombre, color } = cambios

    const fila = tx
      .update(category)
      .set({
        ...(nombre !== undefined && { name: nombre }),
        ...(color !== undefined && { color }),
      })
      .where(eq(category.id, id))
      .returning()
      .get()

    if (!fila) return null

    return {
      id: fila.id,
      nombre: fila.name,
      tipo: fila.kind,
      color: fila.color,
      movimientos: contarPorCategoria(tx, id),
    }
  })

/**
 * Con movimientos y sin destino, devuelve cuántos son para que el ABM ofrezca la
 * salida: mover los movimientos a otra categoría y recién ahí borrar. Es lo que
 * hace falta para fusionar "Súper" con "Supermercado".
 *
 * El destino tiene que ser del mismo tipo. Mandar egresos a una categoría de
 * ingreso daría vuelta el signo de todos ellos, que es el mismo motivo por el
 * que `tipo` es inmutable.
 */
export const borrarCategoria = (
  id: number,
  reasignarA?: number,
): 'ok' | 'no-existe' | 'destino-invalido' | { enUso: number } =>
  db.transaction((tx) => {
    const origen = tx.select().from(category).where(eq(category.id, id)).get()
    if (!origen) return 'no-existe'

    const enUso = contarPorCategoria(tx, id)

    if (enUso > 0) {
      if (reasignarA === undefined) return { enUso }

      const destino = tx.select().from(category).where(eq(category.id, reasignarA)).get()
      if (!destino || destino.id === id || destino.kind !== origen.kind) return 'destino-invalido'

      tx.update(transaction)
        .set({ categoryId: reasignarA })
        .where(eq(transaction.categoryId, id))
        .run()
    }

    tx.delete(category).where(eq(category.id, id)).run()

    return 'ok'
  })

// ─── Movimientos (RF-F1, RF-F4, RF-F6) ──────────────────────────────────────

const columnasMovimiento = {
  id: transaction.id,
  monto: transaction.amount,
  fecha: transaction.date,
  descripcion: transaction.description,
  reintegro: transaction.refund,
  dolares: transaction.amountUsd,
  cuentaId: account.id,
  cuentaNombre: account.name,
  categoriaId: category.id,
  categoriaNombre: category.name,
  categoriaTipo: category.kind,
  categoriaColor: category.color,
}

type FilaMovimiento = { [K in keyof typeof columnasMovimiento]: unknown } & {
  id: number
  monto: number
  fecha: string
  descripcion: string | null
  reintegro: boolean
  dolares: number | null
  cuentaId: number
  cuentaNombre: string
  categoriaId: number
  categoriaNombre: string
  categoriaTipo: TipoCategoria
  categoriaColor: Color
}

const armarMovimiento = (fila: FilaMovimiento): Movimiento => ({
  id: fila.id,
  monto: fila.monto,
  fecha: fila.fecha,
  descripcion: fila.descripcion,
  reintegro: fila.reintegro,
  dolares: fila.dolares,
  cuenta: { id: fila.cuentaId, nombre: fila.cuentaNombre },
  categoria: {
    id: fila.categoriaId,
    nombre: fila.categoriaNombre,
    tipo: fila.categoriaTipo,
    color: fila.categoriaColor,
  },
})

/** Un movimiento con sus dos joins, dentro o fuera de una transacción abierta. */
const leerMovimiento = (conexion: Tx | typeof db, id: number): Movimiento | null => {
  const fila = conexion
    .select(columnasMovimiento)
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(eq(transaction.id, id))
    .get()

  return fila ? armarMovimiento(fila) : null
}

/** El tope de una búsqueda sin mes: alcanza para encontrar y no para traer todo. */
const RESULTADOS_MAXIMOS = 200

/**
 * RF-F4: el mes entero, filtrable por cuenta, categoría y texto.
 *
 * El filtro de mes compara `YYYY-MM-DD` como texto. Es correcto —el formato
 * está ordenado— y usa el índice `transaction_date_idx` sin convertir nada a
 * `Date`, así que no hay ninguna zona horaria en el camino.
 *
 * Con `q`, el mes es opcional: sin mes se busca en todo el historial, porque lo
 * que se busca por nombre ("karting") casi nunca se sabe de qué mes era. El
 * texto se filtra en JS (ver `busqueda.ts`) contra la descripción, la categoría
 * y la cuenta, y una búsqueda sin mes corta en `RESULTADOS_MAXIMOS`.
 *
 * El desempate por `id` desc importa: dentro de un mismo día, lo último cargado
 * va arriba, que es donde uno lo busca.
 */
export const listarMovimientos = ({
  mes,
  cuenta,
  categoria,
  q,
}: {
  mes?: string
  cuenta?: number
  categoria?: number
  q?: string
}): Movimiento[] => {
  const rango = mes ? rangoDelMes(mes) : undefined

  const movimientos = db
    .select(columnasMovimiento)
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(
      and(
        rango ? gte(transaction.date, rango.desde) : undefined,
        rango ? lte(transaction.date, rango.hasta) : undefined,
        cuenta ? eq(transaction.accountId, cuenta) : undefined,
        categoria ? eq(transaction.categoryId, categoria) : undefined,
      ),
    )
    .orderBy(desc(transaction.date), desc(transaction.id))
    .all()
    .map(armarMovimiento)

  const terminos = q ? terminosDe(q) : []
  if (terminos.length === 0) return movimientos

  const encontrados = movimientos.filter((m) =>
    coincide(`${m.descripcion ?? ''} ${m.categoria.nombre} ${m.cuenta.nombre}`, terminos),
  )

  return mes ? encontrados : encontrados.slice(0, RESULTADOS_MAXIMOS)
}

export const obtenerMovimiento = (id: number): Movimiento | null => leerMovimiento(db, id)

/** Por qué un movimiento no se puede guardar. Cada uno es un 400 distinto. */
export type MovimientoInvalido =
  | 'referencia-invalida'
  | 'reintegro-invalido'
  | 'dolares-invalido'
  | 'monto-invalido'

/**
 * Si el movimiento, **tal como quedaría guardado**, es coherente:
 *
 * - La cuenta y la categoría existen. Una cuenta inactiva se acepta a
 *   propósito: sirve para cargar un gasto viejo de una tarjeta que ya di de
 *   baja. Lo que no la ofrece son los selectores.
 * - Un reintegro va en una categoría de egreso o de ahorro (donde es un
 *   retiro). Un reintegro de "Sueldo" no significa nada: sería un ingreso que
 *   resta de los ingresos, o sea un egreso escrito al revés.
 * - Un movimiento de ahorro lleva dólares, y uno que no es de ahorro no. Si no,
 *   el fondo sumaría dólares que nadie compró, o un gasto arrastraría dólares
 *   que el total de ahorros no ve.
 * - Monto 0 solo en ahorro: es el saldo inicial de un fondo, dólares que ya
 *   tenía y por los que este mes no salió ningún peso. Un gasto de $ 0 es un
 *   tipeo.
 */
const revisarMovimiento = (
  tx: Tx,
  { cuentaId, categoriaId, reintegro, dolares, monto }: EstadoDeMovimiento,
): 'ok' | MovimientoInvalido => {
  const cuenta = tx.select({ id: account.id }).from(account).where(eq(account.id, cuentaId)).get()
  const categoria = tx
    .select({ tipo: category.kind })
    .from(category)
    .where(eq(category.id, categoriaId))
    .get()

  if (!cuenta || !categoria) return 'referencia-invalida'
  if (reintegro && categoria.tipo === 'ingreso') return 'reintegro-invalido'

  const esAhorro = categoria.tipo === 'ahorro'
  if (esAhorro !== (dolares !== null)) return 'dolares-invalido'
  if (monto === 0 && !esAhorro) return 'monto-invalido'

  return 'ok'
}

type EstadoDeMovimiento = {
  monto: number
  cuentaId: number
  categoriaId: number
  reintegro: boolean
  dolares: number | null
}

export const crearMovimiento = (datos: {
  monto: number
  fecha: string
  descripcion?: string
  cuentaId: number
  categoriaId: number
  reintegro?: boolean
  dolares?: number | null
}): Movimiento | MovimientoInvalido =>
  db.transaction((tx) => {
    const reintegro = datos.reintegro ?? false
    const dolares = datos.dolares ?? null

    const revision = revisarMovimiento(tx, { ...datos, reintegro, dolares })
    if (revision !== 'ok') return revision

    const { id } = tx
      .insert(transaction)
      .values({
        amount: datos.monto,
        date: datos.fecha,
        description: datos.descripcion ?? null,
        accountId: datos.cuentaId,
        categoryId: datos.categoriaId,
        refund: reintegro,
        amountUsd: dolares,
      })
      .returning({ id: transaction.id })
      .get()

    return leerMovimiento(tx, id) as Movimiento
  })

export const actualizarMovimiento = (
  id: number,
  cambios: {
    monto?: number
    fecha?: string
    descripcion?: string | null
    cuentaId?: number
    categoriaId?: number
    reintegro?: boolean
    dolares?: number | null
  },
): Movimiento | null | MovimientoInvalido =>
  db.transaction((tx) => {
    const actual = tx.select().from(transaction).where(eq(transaction.id, id)).get()
    if (!actual) return null

    const { monto, fecha, descripcion, cuentaId, categoriaId, reintegro, dolares } = cambios

    // Se revisa el estado **resultante**, no solo lo que viene: pasar un
    // reintegro a una categoría de ingreso sin tocar `reintegro`, o un aporte a
    // una de egreso sin vaciar `dolares`, también lo dejaría inválido.
    const revision = revisarMovimiento(tx, {
      monto: monto ?? actual.amount,
      cuentaId: cuentaId ?? actual.accountId,
      categoriaId: categoriaId ?? actual.categoryId,
      reintegro: reintegro ?? actual.refund,
      dolares: dolares === undefined ? actual.amountUsd : dolares,
    })
    if (revision !== 'ok') return revision

    tx.update(transaction)
      .set({
        ...(monto !== undefined && { amount: monto }),
        ...(fecha !== undefined && { date: fecha }),
        ...(descripcion !== undefined && { description: descripcion }),
        ...(cuentaId !== undefined && { accountId: cuentaId }),
        ...(categoriaId !== undefined && { categoryId: categoriaId }),
        ...(reintegro !== undefined && { refund: reintegro }),
        ...(dolares !== undefined && { amountUsd: dolares }),
      })
      .where(eq(transaction.id, id))
      .run()

    return leerMovimiento(tx, id) as Movimiento
  })

export const borrarMovimiento = (id: number): boolean =>
  db.delete(transaction).where(eq(transaction.id, id)).returning({ id: transaction.id }).get() !==
  undefined

// ─── Carga rápida (RF-F2) ───────────────────────────────────────────────────

/**
 * Lo que necesita la pantalla más importante del módulo, en una sola petición.
 *
 * Las dos cosas que la definen —la cuenta por defecto y las categorías
 * recientes— **se derivan de los movimientos**, no se guardan. Una columna
 * `esPorDefecto` habría que acordarse de cambiarla y terminaría no coincidiendo
 * con la cuenta que uso de verdad; derivada, se corrige sola.
 *
 * La cuenta por defecto es la del **último movimiento cargado**, y "último" es
 * `max(id)`, no `max(date)`: `transaction` no tiene `created_at`, y cargar un
 * gasto con fecha del mes pasado no debería cambiar la cuenta que se ofrece.
 */
export const datosDeCargaRapida = (
  hoy: string,
): { cuentaPorDefecto: number | null; cuentas: Cuenta[]; categorias: Categoria[] } => {
  const cuentas = listarCuentas({ incluirInactivas: false })

  const ultima = db
    .select({ id: transaction.accountId })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(eq(account.active, true))
    .orderBy(desc(transaction.id))
    .limit(1)
    .get()

  const desde = restarDias(hoy, DIAS_RECIENTES)

  // El uso reciente ordena, pero lo que se devuelve es el total de movimientos:
  // el `count` condicional evita tener que restringir el `leftJoin`, que es
  // donde se cuela el error clásico —la condición en el `where` lo degrada a
  // `inner` y desaparecen las categorías que hace rato no se usan—.
  const recientes = sql<number>`count(case when ${transaction.date} >= ${desde} then 1 end)`

  const categorias = db
    .select({ ...columnasCategoria, movimientos: count(transaction.id) })
    .from(category)
    .leftJoin(transaction, eq(transaction.categoryId, category.id))
    .where(eq(category.kind, 'egreso'))
    .groupBy(category.id)
    .orderBy(desc(recientes), asc(category.name))
    .limit(CATEGORIAS_RAPIDAS)
    .all()

  return {
    // Sin movimientos todavía, la primera cuenta por nombre. Sin cuentas, `null`,
    // que es lo que dispara el estado vacío con el botón de semilla.
    cuentaPorDefecto: ultima?.id ?? cuentas[0]?.id ?? null,
    cuentas,
    categorias,
  }
}

// ─── Resumen y comparativa (RF-F5, RF-F7) ───────────────────────────────────

/** El total neto de un movimiento: un reintegro resta de su categoría. */
const montoNeto = sql<number>`sum(case when ${transaction.refund} then -${transaction.amount} else ${transaction.amount} end)`

/**
 * Los totales de un mes, agrupados por categoría. Es lo único que hace SQL del
 * resumen: los porcentajes, el balance y la comparación entre dos meses son
 * lógica pura y viven en `resumen.ts`, donde se pueden probar.
 *
 * El total es **neto de reintegros**: lo que volvió resta de la categoría del
 * gasto. Si el reintegro cae en un mes con menos gasto que lo devuelto, la
 * categoría queda negativa ese mes, y es correcto: ese mes la categoría me
 * dejó plata a favor.
 *
 * `innerJoin` desde `transaction`: una categoría sin movimientos ese mes no
 * aparece, que es lo correcto para un desglose mensual.
 */
export const totalesPorCategoria = (mes: string): TotalDeCategoria[] => {
  const { desde, hasta } = rangoDelMes(mes)

  return db
    .select({
      ...columnasCategoria,
      total: montoNeto,
    })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(and(gte(transaction.date, desde), lte(transaction.date, hasta)))
    .groupBy(category.id)
    .all()
}

// ─── Tendencia y ritmo ──────────────────────────────────────────────────────

/**
 * Los totales por mes y por tipo entre dos meses inclusive, netos de
 * reintegros con la misma regla que `totalesPorCategoria`. Solo trae los meses
 * con movimientos: los vacíos los completa `armarTendencia`.
 */
export const totalesPorMes = (desde: string, hasta: string): TotalDeMes[] => {
  const mes = sql<string>`substr(${transaction.date}, 1, 7)`

  return db
    .select({ mes, tipo: category.kind, total: montoNeto })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(
      and(
        gte(transaction.date, rangoDelMes(desde).desde),
        lte(transaction.date, rangoDelMes(hasta).hasta),
      ),
    )
    .groupBy(mes, category.kind)
    .all()
}

/** El egreso neto de cada día del mes que tuvo alguno. Lo acumula `armarRitmo`. */
export const egresosPorDia = (mes: string): EgresoDelDia[] => {
  const { desde, hasta } = rangoDelMes(mes)

  return db
    .select({ fecha: transaction.date, total: montoNeto })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(
      and(eq(category.kind, 'egreso'), gte(transaction.date, desde), lte(transaction.date, hasta)),
    )
    .groupBy(transaction.date)
    .all()
}

// ─── Ahorros (RF-F11) ───────────────────────────────────────────────────────

/** Los dólares netos: un retiro resta del fondo, igual que un reintegro. */
const dolaresNetos = sql<number>`coalesce(sum(case when ${transaction.refund} then -${transaction.amountUsd} else ${transaction.amountUsd} end), 0)`

/** Una columna de los aportes que costaron pesos: ni retiros ni saldo inicial. */
const deAportesConPesos = (columna: typeof transaction.amount | typeof transaction.amountUsd) =>
  sql<number>`coalesce(sum(case when not ${transaction.refund} and ${transaction.amount} > 0 then ${columna} end), 0)`

/**
 * Cada fondo de ahorro con sus dólares de toda la historia. `leftJoin` desde
 * `category`: un fondo recién creado, sin aportes, aparece en 0 en vez de
 * desaparecer.
 */
export const totalesPorFondo = (): TotalDeFondo[] =>
  db
    .select({
      id: category.id,
      nombre: category.name,
      color: category.color,
      dolares: dolaresNetos,
      pesosComprados: deAportesConPesos(transaction.amount),
      dolaresComprados: deAportesConPesos(transaction.amountUsd),
    })
    .from(category)
    .leftJoin(transaction, eq(transaction.categoryId, category.id))
    .where(eq(category.kind, 'ahorro'))
    .groupBy(category.id)
    .all()

/**
 * Los dólares netos de cada mes con movimientos de ahorro, de **toda** la
 * historia: el acumulado de `armarAhorros` arranca con lo anterior a la ventana.
 * Son unas pocas filas por año, no hace falta acotarlas.
 */
export const dolaresPorMes = (): DolaresDelMes[] => {
  const mes = sql<string>`substr(${transaction.date}, 1, 7)`

  return db
    .select({ mes, dolares: dolaresNetos })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(eq(category.kind, 'ahorro'))
    .groupBy(mes)
    .all()
}

// ─── Semilla ────────────────────────────────────────────────────────────────

/** Idempotente: con algo cargado no hace nada, para no duplicar ni pisar. */
export const sembrar = (): { cuentas: number; categorias: number } | 'ya-hay-datos' =>
  db.transaction((tx) => {
    const hayCuentas = tx.select({ id: account.id }).from(account).limit(1).get()
    const hayCategorias = tx.select({ id: category.id }).from(category).limit(1).get()
    if (hayCuentas || hayCategorias) return 'ya-hay-datos'

    tx.insert(account)
      .values([...CUENTAS_INICIALES])
      .run()
    tx.insert(category)
      .values(CATEGORIAS_INICIALES.map((c) => ({ ...c, color: colorPorNombre(c.name) })))
      .run()

    return { cuentas: CUENTAS_INICIALES.length, categorias: CATEGORIAS_INICIALES.length }
  })
