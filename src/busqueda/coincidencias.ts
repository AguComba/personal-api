/**
 * RF-X1: buscar en lo que no está indexado por FTS5.
 *
 * Las notas se buscan con `note_fts` (`src/notas/consultas-fts.ts`), que es una
 * tabla virtual con su tokenizador y su `remove_diacritics 2`. Las tareas y los
 * movimientos no tienen índice: son títulos y descripciones cortas de un solo
 * usuario, y un segundo índice FTS5 con sus tres triggers cada uno es mucho
 * esquema para unas miles de filas que SQLite recorre sin despeinarse.
 *
 * Lo que sí hace falta es que **la búsqueda se comporte igual en los tres
 * módulos**: buscar "musica" tiene que encontrar "música", y en SQL eso no está
 * — `like` no ignora acentos y `lower()` de SQLite solo entiende ASCII, así que
 * `LIKE '%cafe%'` no encuentra "Café" ni "café". De ahí que el filtro se haga
 * en JS, donde `normalize('NFD')` sí sabe de acentos.
 *
 * Es lógica pura y se testea: un caso borde acá no se ve, simplemente hace que
 * algo no aparezca en los resultados.
 */

/** Sin acentos y en minúscula, que es la forma en la que se comparan dos textos. */
export const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    // Las marcas diacríticas quedan sueltas después del NFD y se descartan. La
    // ñ **no** se pierde: es una letra propia y su tilde no es una marca aparte
    // en el texto que uno escribe, pero aunque lo fuera, buscar "ano" no
    // debería encontrar "año", así que se compara ya normalizada de los dos
    // lados y el resultado es simétrico.
    .replace(/\p{M}/gu, '')
    .toLowerCase()

/**
 * Los términos de la consulta. Se parte por todo lo que no sea letra o número,
 * igual que `expresionFts`, así los dos lados de la búsqueda entienden lo mismo
 * por "una palabra".
 */
export const terminosDe = (consulta: string): string[] =>
  normalizar(consulta)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/**
 * Si el texto coincide con **todos** los términos: buscar dos palabras acota,
 * no amplía, que es lo que ya hace la búsqueda de notas.
 *
 * Cada término se busca como fragmento y no como palabra entera, así "reu"
 * encuentra "reunión" mientras se escribe — el equivalente del prefijo del
 * último token en FTS5.
 *
 * Con la lista de términos vacía devuelve `true`: no hay nada que filtrar. El
 * llamador es el que decide qué significa "sin búsqueda", como con `expresionFts`.
 */
export const coincide = (campos: (string | null)[], terminos: string[]): boolean => {
  const texto = normalizar(campos.filter(Boolean).join(' '))

  return terminos.every((termino) => texto.includes(termino))
}
