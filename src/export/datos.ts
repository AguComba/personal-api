import { asc, eq } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { account, category, link, note, noteTag, tag, task, transaction } from '../db/schema.ts'
import type { NotaExportable } from './markdown.ts'

// RF-X3 y el principio P5 del alcance: los datos son míos y portables. Todo lo
// que toca la base del export vive acá; `rutas.ts` arma la descarga.
//
// **El export sale con los nombres de la API, no con los de las columnas.** Es
// el mismo vocabulario que ve el front y el que usa el README; que adentro la
// columna se llame `due_date` es detalle de SQLite y no algo que el usuario
// tenga que aprender para leer su propio archivo.

/** Sube cuando cambie la forma del archivo. Lo primero que mira quien lo lea. */
const VERSION = 1

/** Los tags de todas las notas de una: es un export, no una nota. */
const tagsPorNota = () => {
  const porNota = new Map<number, string[]>()

  const filas = db
    .select({ noteId: noteTag.noteId, nombre: tag.name })
    .from(noteTag)
    .innerJoin(tag, eq(tag.id, noteTag.tagId))
    .orderBy(asc(tag.name))
    .all()

  for (const { noteId, nombre } of filas) {
    const nombres = porNota.get(noteId)
    if (nombres) nombres.push(nombre)
    else porNota.set(noteId, [nombre])
  }

  return porNota
}

/**
 * Las notas con sus tags, ordenadas por id. **Van también las archivadas**: un
 * export parcial no sirve de backup, que es para lo que uno lo baja.
 */
export const notasParaExportar = (): NotaExportable[] => {
  const tags = tagsPorNota()

  return db
    .select()
    .from(note)
    .orderBy(asc(note.id))
    .all()
    .map((fila) => ({
      id: fila.id,
      titulo: fila.title,
      contenido: fila.content,
      creadaEn: fila.createdAt,
      modificadaEn: fila.updatedAt,
      archivada: fila.archived,
      tags: tags.get(fila.id) ?? [],
    }))
}

/**
 * La base entera en un objeto, listo para `JSON.stringify`.
 *
 * Las relaciones viajan como ids y las tablas van completas: es un volcado, no
 * un informe. Con esto solo se puede reconstruir todo, que es exactamente lo
 * que P5 promete.
 */
export const volcarBase = (generadoEn: string) => ({
  version: VERSION,
  generadoEn,
  notas: notasParaExportar(),
  tags: db
    .select({ id: tag.id, nombre: tag.name, color: tag.color })
    .from(tag)
    .orderBy(asc(tag.name))
    .all(),
  tareas: db
    .select({
      id: task.id,
      titulo: task.title,
      descripcion: task.description,
      fecha: task.dueDate,
      completadaEn: task.completedAt,
      creadaEn: task.createdAt,
    })
    .from(task)
    .orderBy(asc(task.id))
    .all(),
  cuentas: db
    .select({ id: account.id, nombre: account.name, tipo: account.type, activa: account.active })
    .from(account)
    .orderBy(asc(account.id))
    .all(),
  categorias: db
    .select({
      id: category.id,
      nombre: category.name,
      tipo: category.kind,
      color: category.color,
    })
    .from(category)
    .orderBy(asc(category.id))
    .all(),
  movimientos: db
    .select({
      id: transaction.id,
      // Centavos, como en la base (RNF-D1). Convertirlos a pesos acá sería
      // meter un float en el archivo que existe justamente para no perder nada.
      monto: transaction.amount,
      fecha: transaction.date,
      descripcion: transaction.description,
      reintegro: transaction.refund,
      cuentaId: transaction.accountId,
      categoriaId: transaction.categoryId,
    })
    .from(transaction)
    .orderBy(asc(transaction.id))
    .all(),
  vinculos: db
    .select()
    .from(link)
    .orderBy(asc(link.id))
    .all()
    .map((fila) => ({
      id: fila.id,
      origen: { tipo: fila.sourceType, id: fila.sourceId },
      destino: { tipo: fila.targetType, id: fila.targetId },
      creadoEn: fila.createdAt,
    })),
})
