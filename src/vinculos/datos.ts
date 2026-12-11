import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { coincide, terminosDe } from '../busqueda/coincidencias.ts'
import { db } from '../db/index.ts'
import { category, link, note, task, transaction } from '../db/schema.ts'
import type { Color } from '../dominio/colores.ts'
import type { TipoCategoria } from '../finanzas/resumen.ts'
import { expresionFts } from '../notas/consultas-fts.ts'
import {
  claveDe,
  ordenarPar,
  otroExtremo,
  type Referencia,
  type TipoEntidad,
  type Vinculado,
  type Vinculo,
} from './vinculos.ts'

// Todo lo que toca la base de los vínculos. `rutas.ts` valida y traduce a HTTP;
// acá adentro no hay `req` ni `res`.
//
// Dos cosas mandan sobre el resto del archivo:
//
// - **`link` no tiene foreign keys** (alcance §4): es polimórfica y no puede
//   tenerlas. Eso significa que nadie garantiza que el otro extremo exista, así
//   que se verifica al crear y se vuelve a mirar al leer.
// - **El par se guarda ordenado** (`ordenarPar`), y por eso el índice único
//   `link_par_idx` alcanza para que vincular dos veces lo mismo —desde un lado
//   y desde el otro— no deje dos filas.

/** La conexión dentro de una transacción abierta. Drizzle no la exporta con nombre. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

type Conexion = Tx | typeof db

/** Cuántos candidatos ofrece el selector por cada tipo. */
const CANDIDATOS_POR_TIPO = 5

const columnasNota = { id: note.id, titulo: note.title, archivada: note.archived }

const columnasTarea = {
  id: task.id,
  titulo: task.title,
  descripcion: task.description,
  fecha: task.dueDate,
  completadaEn: task.completedAt,
  creadaEn: task.createdAt,
}

const columnasMovimiento = {
  id: transaction.id,
  monto: transaction.amount,
  fecha: transaction.date,
  descripcion: transaction.description,
  reintegro: transaction.refund,
  categoriaNombre: category.name,
  categoriaTipo: category.kind,
  categoriaColor: category.color,
}

type FilaMovimiento = {
  id: number
  monto: number
  fecha: string
  descripcion: string | null
  reintegro: boolean
  categoriaNombre: string
  categoriaTipo: TipoCategoria
  categoriaColor: Color
}

const armarMovimiento = (fila: FilaMovimiento): Vinculado => ({
  tipo: 'movimiento',
  id: fila.id,
  monto: fila.monto,
  fecha: fila.fecha,
  descripcion: fila.descripcion,
  reintegro: fila.reintegro,
  categoria: { nombre: fila.categoriaNombre, tipo: fila.categoriaTipo, color: fila.categoriaColor },
})

const movimientosCon = (conexion: Conexion) =>
  conexion
    .select(columnasMovimiento)
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))

// ─── Existencia ─────────────────────────────────────────────────────────────

/**
 * Si la entidad de un extremo existe. Sin FK esto no lo comprueba la base: un
 * vínculo a una nota borrada se insertaría igual y aparecería como una fila
 * vacía del otro lado.
 */
const existe = (conexion: Conexion, { tipo, id }: Referencia): boolean => {
  if (tipo === 'nota')
    return Boolean(conexion.select({ id: note.id }).from(note).where(eq(note.id, id)).get())
  if (tipo === 'tarea')
    return Boolean(conexion.select({ id: task.id }).from(task).where(eq(task.id, id)).get())

  return Boolean(
    conexion.select({ id: transaction.id }).from(transaction).where(eq(transaction.id, id)).get(),
  )
}

// ─── Resolución del otro extremo ────────────────────────────────────────────

/**
 * Las entidades de varias referencias de una, en tres consultas y no en una por
 * vínculo.
 *
 * Lo que no aparece en el mapa es un vínculo huérfano: la entidad se borró y la
 * fila de `link` quedó. No debería pasar —los tres módulos borran sus vínculos
 * al borrar— pero sin FK que lo garantice, leer es el lugar donde se nota, y lo
 * que corresponde ahí es no mostrarlo.
 */
const resolver = (refs: Referencia[]): Map<string, Vinculado> => {
  const porTipo = (tipo: TipoEntidad) => refs.filter((ref) => ref.tipo === tipo).map(({ id }) => id)

  const entidades: Vinculado[] = []

  const notas = porTipo('nota')
  if (notas.length > 0) {
    entidades.push(
      ...db
        .select(columnasNota)
        .from(note)
        .where(inArray(note.id, notas))
        .all()
        .map((fila) => ({ tipo: 'nota' as const, ...fila })),
    )
  }

  const tareas = porTipo('tarea')
  if (tareas.length > 0) {
    entidades.push(
      ...db
        .select(columnasTarea)
        .from(task)
        .where(inArray(task.id, tareas))
        .all()
        .map(({ descripcion: _descripcion, creadaEn: _creadaEn, ...fila }) => ({
          tipo: 'tarea' as const,
          ...fila,
        })),
    )
  }

  const movimientos = porTipo('movimiento')
  if (movimientos.length > 0) {
    entidades.push(
      ...movimientosCon(db).where(inArray(transaction.id, movimientos)).all().map(armarMovimiento),
    )
  }

  return new Map(entidades.map((entidad) => [claveDe(entidad), entidad]))
}

// ─── Lectura (RF-X2) ────────────────────────────────────────────────────────

/**
 * Los vínculos de una entidad, mirados desde ella: lo que devuelve cada fila es
 * el **otro** extremo.
 *
 * La consulta pregunta por los dos lados porque el par está ordenado y una nota
 * puede haber quedado de cualquiera de los dos: es para lo que están los dos
 * índices de `link`.
 *
 * El orden es el último vinculado arriba. Los tres tipos van mezclados y no
 * agrupados: lo que distingue a cada fila es su ícono, y agrupar de a dos o
 * tres filas agrega encabezados sin ordenar nada.
 */
export const listarVinculos = (ref: Referencia): Vinculo[] => {
  const filas = db
    .select()
    .from(link)
    .where(
      or(
        and(eq(link.sourceType, ref.tipo), eq(link.sourceId, ref.id)),
        and(eq(link.targetType, ref.tipo), eq(link.targetId, ref.id)),
      ),
    )
    .orderBy(desc(link.id))
    .all()

  const otros = filas.map((fila) => otroExtremo(fila, ref))
  const entidades = resolver(otros)

  return filas.flatMap((fila, i) => {
    const entidad = entidades.get(claveDe(otros[i]))

    return entidad ? [{ id: fila.id, entidad }] : []
  })
}

// ─── Escritura (RF-N7, RF-T6) ───────────────────────────────────────────────

/**
 * Vincula dos entidades. Devuelve el vínculo visto desde `origen`, es decir con
 * `destino` del otro lado, que es lo que la pantalla que lo pidió tiene que
 * agregar a su lista.
 *
 * **Vincular lo ya vinculado no es un error**: devuelve el vínculo que ya
 * existía. Para el usuario tocar dos veces el mismo resultado no es una falla
 * que haya que contarle, y el `onConflictDoNothing` contra `link_par_idx` es lo
 * que hace que no queden dos filas.
 */
export const crearVinculo = (
  origen: Referencia,
  destino: Referencia,
): { vinculo: Vinculo; nuevo: boolean } | 'no-existe' =>
  db.transaction((tx) => {
    if (!existe(tx, origen) || !existe(tx, destino)) return 'no-existe' as const

    const [a, b] = ordenarPar(origen, destino)
    const par = {
      sourceType: a.tipo,
      sourceId: a.id,
      targetType: b.tipo,
      targetId: b.id,
    }

    const insertada = tx
      .insert(link)
      .values(par)
      .onConflictDoNothing()
      .returning({ id: link.id })
      .get()

    const id =
      insertada?.id ??
      // Ya estaba: el índice único frenó el insert y hay que ir a buscar cuál es.
      tx
        .select({ id: link.id })
        .from(link)
        .where(
          and(
            eq(link.sourceType, par.sourceType),
            eq(link.sourceId, par.sourceId),
            eq(link.targetType, par.targetType),
            eq(link.targetId, par.targetId),
          ),
        )
        .get()?.id

    if (id === undefined) return 'no-existe' as const

    const entidad = resolver([destino]).get(claveDe(destino))
    if (!entidad) return 'no-existe' as const

    return { vinculo: { id, entidad }, nuevo: insertada !== undefined }
  })

export const borrarVinculo = (id: number): boolean =>
  Boolean(db.delete(link).where(eq(link.id, id)).returning({ id: link.id }).get())

/**
 * Los vínculos de una entidad que se está borrando.
 *
 * Va acá y la llaman los tres módulos desde su propio borrado, dentro de la
 * misma transacción: `link` no tiene foreign keys —no puede tenerlas, apunta a
 * tres tablas— así que no hay `on delete cascade` que limpie esto solo. Sin
 * esta llamada, borrar una nota deja vínculos apuntando a un id que se va a
 * reusar, y el vínculo reaparece en otra nota.
 */
export const borrarVinculosDe = (conexion: Conexion, { tipo, id }: Referencia) => {
  conexion
    .delete(link)
    .where(
      or(
        and(eq(link.sourceType, tipo), eq(link.sourceId, id)),
        and(eq(link.targetType, tipo), eq(link.targetId, id)),
      ),
    )
    .run()
}

// ─── Candidatos del selector ────────────────────────────────────────────────

/**
 * Lo que se puede elegir para vincular. Es el buscador del selector, no el
 * global de RF-X1: acá sí entran los movimientos, porque RF-N7 nombra a la
 * transacción como uno de los tres destinos de un vínculo.
 *
 * **Sin texto devuelve lo último de cada tipo**, no una lista vacía: el caso
 * común es vincular la nota que estoy escribiendo con la tarea que acabo de
 * anotar o el gasto que acabo de cargar, y esos ya están arriba de todo.
 *
 * Las notas se buscan por FTS5 y los otros dos filtrando en JS: no tienen
 * índice de texto y no lo necesitan (ver `busqueda/coincidencias.ts`).
 */
export const buscarCandidatos = (q?: string): Vinculado[] => {
  const terminos = q ? terminosDe(q) : []
  const buscando = terminos.length > 0
  const expresion = q ? expresionFts(q) : null

  const notas: Vinculado[] = (
    expresion
      ? db
          .all<{ id: number; titulo: string; archivada: number }>(
            sql`
              select n.id as id, n.title as titulo, n.archived as archivada
              from note_fts
              join note n on n.id = note_fts.rowid
              where note_fts match ${expresion}
              order by rank
              limit ${CANDIDATOS_POR_TIPO}
            `,
          )
          .map((fila) => ({ ...fila, archivada: Boolean(fila.archivada) }))
      : db
          .select(columnasNota)
          .from(note)
          .where(eq(note.archived, false))
          .orderBy(desc(note.updatedAt))
          .limit(CANDIDATOS_POR_TIPO)
          .all()
  ).map((fila) => ({ tipo: 'nota' as const, ...fila }))

  const tareas: Vinculado[] = db
    .select(columnasTarea)
    .from(task)
    .all()
    .filter((fila) => (buscando ? coincide([fila.titulo, fila.descripcion], terminos) : true))
    // Sin búsqueda, lo último anotado; con búsqueda, lo pendiente antes que lo
    // hecho: vincular algo a una tarea ya completada es lo raro.
    .sort(
      (a, b) =>
        Number(a.completadaEn !== null) - Number(b.completadaEn !== null) ||
        b.creadaEn.localeCompare(a.creadaEn) ||
        b.id - a.id,
    )
    .slice(0, CANDIDATOS_POR_TIPO)
    .map(({ descripcion: _descripcion, creadaEn: _creadaEn, ...fila }) => ({
      tipo: 'tarea' as const,
      ...fila,
    }))

  const movimientos: Vinculado[] = movimientosCon(db)
    .orderBy(desc(transaction.date), desc(transaction.id))
    .all()
    .filter((fila) =>
      buscando ? coincide([fila.descripcion, fila.categoriaNombre], terminos) : true,
    )
    .slice(0, CANDIDATOS_POR_TIPO)
    .map(armarMovimiento)

  return [...notas, ...tareas, ...movimientos]
}
