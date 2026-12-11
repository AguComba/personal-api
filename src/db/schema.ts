import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { COLORES } from '../dominio/colores.ts'

// El modelo de finanzas del alcance §4. Notas, tags, tareas y vínculos (`note`,
// `tag`, `note_tag`, `task`, `link` y la tabla FTS5 `note_fts`) se retiraron en
// la etapa 6 con la migración `0006_retirar_modulos`: la app quedó solo con
// finanzas.
//
// Convenciones (alcance §4):
// - Los montos son enteros en centavos (RNF-D1). Nunca `real`.
// - Las fechas son texto ISO 8601 (RNF-D2). `transaction.date` guarda la fecha
//   civil `YYYY-MM-DD`. La timezone fija America/Argentina/Cordoba se aplica al
//   formatear, no al guardar.
// - Los borrados son físicos (RNF-D3).

export const account = sqliteTable('account', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  // `text` con enum, no un enum de TS: `erasableSyntaxOnly` no lo dejaría pasar.
  type: text('type', { enum: ['efectivo', 'debito', 'credito'] }).notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
})

export const category = sqliteTable('category', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  // `ahorro` es un fondo: lo que va ahí sale de lo disponible sin ser un gasto.
  // Ver `amount_usd` en `transaction`.
  kind: text('kind', { enum: ['ingreso', 'egreso', 'ahorro'] }).notNull(),
  color: text('color', { enum: COLORES }).notNull(),
})

export const transaction = sqliteTable(
  'transaction',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    // Centavos (RNF-D1).
    amount: integer('amount').notNull(),
    date: text('date').notNull(),
    description: text('description'),
    accountId: integer('account_id')
      .notNull()
      .references(() => account.id),
    categoryId: integer('category_id')
      .notNull()
      .references(() => category.id),
    // Un reintegro es plata que vuelve por un gasto: va en la categoría de
    // **egreso** que devuelve y resta de ella, en vez de contar como ingreso.
    // Así el karting que pagué entero y me devolvieron en parte cuesta lo que
    // puse de verdad, y no infla los ingresos y los egresos a la vez. Solo vale
    // con categorías de egreso: lo verifica `crearMovimiento`.
    //
    // En una categoría de **ahorro** el mismo flag es un **retiro**: plata que
    // sale del fondo y vuelve a lo disponible. Es la misma idea —plata que
    // vuelve— y por eso no es una columna aparte.
    refund: integer('refund', { mode: 'boolean' }).notNull().default(false),
    // Centavos de dólar: los dólares que entraron al fondo (o salieron, en un
    // retiro). Solo en categorías de ahorro, y ahí es obligatorio; en el resto,
    // `null`. Lo verifica `crearMovimiento`.
    //
    // `amount` sigue siendo pesos: los que dejaron de estar disponibles al
    // comprar los dólares. Son dos números y no una cotización a propósito: no
    // se convierte nada, y múltiples monedas sigue fuera de alcance (§6).
    amountUsd: integer('amount_usd'),
  },
  (t) => [
    index('transaction_date_idx').on(t.date),
    index('transaction_account_id_idx').on(t.accountId),
    // No es por los GROUP BY del resumen (RF-F5, RF-F7): con unos miles de filas
    // al año SQLite los escanea igual. Es porque con `foreign_keys = ON` cada
    // borrado o cambio de una `category` recorre `transaction` entera para
    // verificar la restricción, y el ABM cuenta los movimientos de cada
    // categoría cada vez que se abre.
    index('transaction_category_id_idx').on(t.categoryId),
  ],
)
