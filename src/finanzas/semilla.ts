// La base arranca sin una sola cuenta ni categoría, y sin ellas la carga rápida
// (RF-F2) no puede hacer nada. Este es el set con el que se sale de ahí.
//
// No va como `INSERT` en una migración: una migración es esquema, se aplica una
// sola vez y no se puede repetir ni deshacer, así que en una base ya en uso
// ensuciaría datos reales. Tampoco se crea sola al arrancar, porque recrearía lo
// que se borró a propósito. Se dispara desde el estado vacío de la pantalla y
// después se edita todo desde el ABM (RF-F3).

export const CUENTAS_INICIALES = [
  { name: 'Efectivo', type: 'efectivo' },
  { name: 'Débito', type: 'debito' },
  { name: 'Tarjeta', type: 'credito' },
] as const

// El color no se elige acá: sale de `colorPorNombre` al sembrar, igual que el de
// los tags. Es estable, así que el mismo nombre cae siempre en el mismo color, y
// el ABM lo deja cambiar después — a diferencia de `tag.color`, `category.color`
// sí es elegible (sistema-de-diseno.md §3.3).
export const CATEGORIAS_INICIALES = [
  { name: 'Supermercado', kind: 'egreso' },
  { name: 'Comida afuera', kind: 'egreso' },
  { name: 'Transporte', kind: 'egreso' },
  { name: 'Servicios', kind: 'egreso' },
  { name: 'Salud', kind: 'egreso' },
  { name: 'Ocio', kind: 'egreso' },
  { name: 'Hogar', kind: 'egreso' },
  { name: 'Otros', kind: 'egreso' },
  { name: 'Sueldo', kind: 'ingreso' },
  { name: 'Otros ingresos', kind: 'ingreso' },
] as const
