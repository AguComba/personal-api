// La búsqueda por texto del listado de movimientos.
//
// Se filtra en JS y no con `LIKE`: el `LIKE` de SQLite ignora mayúsculas solo en
// ASCII y no sabe nada de acentos, y "cafe" tiene que encontrar "Café". Con unos
// miles de movimientos al año, traerlos y filtrarlos acá es instantáneo.

/** Minúsculas y sin acentos: la forma en que se comparan consulta y texto. */
export const normalizar = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Las palabras de la consulta, normalizadas y sin vacías. */
export const terminosDe = (consulta: string): string[] =>
  normalizar(consulta).split(/\s+/).filter(Boolean)

/**
 * Si el texto contiene **todos** los términos, en cualquier orden: "uber
 * efectivo" encuentra el viaje pagado en efectivo, no todo lo que diga uber.
 */
export const coincide = (texto: string, terminos: string[]): boolean => {
  const normalizado = normalizar(texto)
  return terminos.every((termino) => normalizado.includes(termino))
}
