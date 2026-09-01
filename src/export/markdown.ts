import { normalizar } from '../busqueda/coincidencias.ts'

// RF-X3, la mitad de Markdown: una nota es un `.md` con su metadato arriba, que
// es lo que entienden Obsidian, Logseq y cualquier editor de texto. Es lógica
// pura y por eso está separada de la consulta.

/** Un nombre de archivo largo lo recorta el sistema de archivos igual. */
const LARGO_SLUG = 60

/**
 * El título convertido en algo que se pueda escribir en cualquier sistema de
 * archivos: sin acentos, sin espacios y sin ninguno de los caracteres que
 * Windows prohíbe.
 *
 * **Va precedido del id**, y no es decorativo: dos notas pueden llamarse igual
 * —o no llamarse de ninguna manera, que con autoguardado es el estado normal de
 * una nota recién empezada— y dos archivos con el mismo nombre en un ZIP es un
 * archivo pisado. El id además deja el orden del listado en el del explorador.
 */
export const nombreDeArchivo = (id: number, titulo: string) => {
  const slug = normalizar(titulo)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LARGO_SLUG)
    .replace(/-+$/, '')

  return `${String(id).padStart(4, '0')}${slug ? `-${slug}` : ''}.md`
}

/**
 * Un escalar de YAML entre comillas dobles. Solo hay que escapar la barra y la
 * comilla; con eso, cualquier título es un valor válido.
 */
const texto = (valor: string) => `"${valor.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

export type NotaExportable = {
  id: number
  titulo: string
  contenido: string
  creadaEn: string
  modificadaEn: string
  archivada: boolean
  tags: string[]
}

/**
 * La nota entera: frontmatter YAML y abajo el Markdown tal como está guardado.
 *
 * El contenido no se toca —es Markdown desde el principio (RF-N1), no hay nada
 * que convertir— y el título va **solo en el frontmatter**, sin repetirlo como
 * encabezado: la nota puede empezar con el suyo propio y quedarían dos.
 */
export const notaComoMarkdown = (nota: NotaExportable) => {
  const frontmatter = [
    '---',
    `titulo: ${texto(nota.titulo)}`,
    `creada: ${nota.creadaEn}`,
    `modificada: ${nota.modificadaEn}`,
    `archivada: ${nota.archivada}`,
    `tags: [${nota.tags.map(texto).join(', ')}]`,
    '---',
  ].join('\n')

  return `${frontmatter}\n\n${nota.contenido.trimEnd()}\n`
}
