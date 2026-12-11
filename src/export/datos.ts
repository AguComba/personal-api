import { asc } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { account, category, transaction } from '../db/schema.ts'

// RF-X3 y el principio P5 del alcance: los datos son míos y portables. Todo lo
// que toca la base del export vive acá; `rutas.ts` arma la descarga.
//
// **El export sale con los nombres de la API, no con los de las columnas.** Es
// el mismo vocabulario que ve el front y el que usa el README; que adentro la
// columna se llame `category_id` es detalle de SQLite y no algo que el usuario
// tenga que aprender para leer su propio archivo.
//
// La versión 2 es la de la etapa 6: con notas, tareas y vínculos retirados, el
// archivo trae solo cuentas, categorías y movimientos. La 3 suma los ahorros:
// el tipo de categoría `ahorro` y `dolares` en cada movimiento.

/** Sube cuando cambie la forma del archivo. Lo primero que mira quien lo lea. */
const VERSION = 3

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
      // Centavos de dólar, solo en movimientos de ahorro.
      dolares: transaction.amountUsd,
      cuentaId: transaction.accountId,
      categoriaId: transaction.categoryId,
    })
    .from(transaction)
    .orderBy(asc(transaction.id))
    .all(),
})
