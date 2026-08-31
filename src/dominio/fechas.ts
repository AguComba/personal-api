// Las **fechas civiles** (`YYYY-MM-DD`) del proyecto: no son instantes. Un gasto
// pasó el 15 de agosto, no a las 03:00 UTC del 16, y una tarea vence ese día
// entero. RNF-D2 fija la zona en America/Argentina/Cordoba y dice que se aplica
// al leer y al escribir, no al guardar.
//
// Vive en `dominio/` y no adentro de un módulo porque `transaction.date` y
// `task.due_date` guardan exactamente el mismo formato y se cortan por mes con
// las mismas funciones. Entró con finanzas (etapa 3) y subió acá al llegar
// tareas (etapa 4), que si no tendría que importar del módulo de al lado.
//
// Todo acá es puro y el instante entra **como parámetro**, nunca `new Date()`
// adentro: es la misma regla que ya cumple el pomodoro y es lo único que hace
// que los casos de fin de mes se puedan probar.
//
// El backend no tiene `date-fns` (el front sí) y no hace falta: `Intl` ya trae
// la base de zonas horarias y esto son cinco funciones (stack.md §7, pregunta 3).

const ZONA = 'America/Argentina/Cordoba'

const enZona = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * El día que era en Córdoba en ese instante.
 *
 * Es la diferencia que importa: a las 22:30 del 31 de agosto acá, en UTC ya es
 * septiembre. Tomar la fecha en UTC mandaría el gasto al mes siguiente.
 */
export const fechaCivil = (instante: Date): string => {
  // `formatToParts` y no `format`: el orden y los separadores de un locale son
  // detalle de presentación y podrían cambiar; los `type` no.
  const partes = new Map(enZona.formatToParts(instante).map(({ type, value }) => [type, value]))

  return `${partes.get('year')}-${partes.get('month')}-${partes.get('day')}`
}

/** El mes de una fecha civil: `'2026-08-15'` → `'2026-08'`. */
export const mesDe = (fecha: string): string => fecha.slice(0, 7)

/** El mes en curso en Córdoba. */
export const mesActual = (instante: Date): string => mesDe(fechaCivil(instante))

/**
 * El primer y el último día de un mes, para filtrar `transaction.date`.
 *
 * Comparar `YYYY-MM-DD` como texto es correcto —el formato está ordenado— y usa
 * el índice `transaction_date_idx`. No hay conversión a `Date` en el medio, así
 * que tampoco hay zona horaria de la que preocuparse.
 */
export const rangoDelMes = (mes: string): { desde: string; hasta: string } => {
  const anio = Number(mes.slice(0, 4))
  const numero = Number(mes.slice(5, 7))

  // El día 0 del mes siguiente es el último del mes pedido, bisiestos incluidos.
  // En UTC porque acá no hay instante: es aritmética de calendario.
  const ultimo = new Date(Date.UTC(anio, numero, 0)).getUTCDate()

  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

/**
 * Corre una fecha civil hacia atrás: la ventana de "categorías recientes" de
 * RF-F2 y el borde inferior de las tareas completadas hoy (RF-T2).
 *
 * La aritmética va en UTC a propósito: los dos extremos son fechas civiles, no
 * instantes, así que no hay zona de la que preocuparse y `Date.UTC` normaliza
 * los desbordes de mes solo.
 */
export const restarDias = (fecha: string, dias: number): string => {
  const anio = Number(fecha.slice(0, 4))
  const mes = Number(fecha.slice(5, 7))
  const dia = Number(fecha.slice(8, 10))

  return new Date(Date.UTC(anio, mes - 1, dia - dias)).toISOString().slice(0, 10)
}

/** El mes anterior, cruzando el año. Es lo que compara RF-F7. */
export const mesAnterior = (mes: string): string => {
  const anio = Number(mes.slice(0, 4))
  const numero = Number(mes.slice(5, 7))

  return numero === 1 ? `${anio - 1}-12` : `${anio}-${String(numero - 1).padStart(2, '0')}`
}
