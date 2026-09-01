import { describe, expect, it } from 'vitest'
import { nombreDeArchivo, notaComoMarkdown } from '../../src/export/markdown.ts'

// RF-X3. Se testea porque las dos formas de fallar son silenciosas: un nombre
// repetido pisa una nota adentro del ZIP, y un frontmatter mal escapado hace
// que el editor del otro lado no abra el archivo.

describe('nombreDeArchivo', () => {
  it('lleva el id adelante para que dos notas no se pisen', () => {
    // Con autoguardado, "sin título" es el estado normal de una nota recién
    // empezada: sin el id, dos de esas serían el mismo archivo.
    expect(nombreDeArchivo(7, 'Mudanza')).toBe('0007-mudanza.md')
    expect(nombreDeArchivo(8, 'Mudanza')).toBe('0008-mudanza.md')
    expect(nombreDeArchivo(9, '')).toBe('0009.md')
  })

  it('saca acentos y todo lo que un sistema de archivos no acepta', () => {
    expect(nombreDeArchivo(1, 'Reunión: presupuesto 2026/2027')).toBe(
      '0001-reunion-presupuesto-2026-2027.md',
    )
    expect(nombreDeArchivo(2, '  ¿Qué compré?  ')).toBe('0002-que-compre.md')
  })

  it('no deja un guión colgando al recortar un título largo', () => {
    const nombre = nombreDeArchivo(3, `${'a'.repeat(59)} algo más`)

    expect(nombre).toBe(`0003-${'a'.repeat(59)}.md`)
  })
})

describe('notaComoMarkdown', () => {
  const nota = {
    id: 1,
    titulo: 'Mudanza',
    contenido: '# Cajas\n\nComprar cinta.\n\n\n',
    creadaEn: '2026-08-01T12:00:00.000Z',
    modificadaEn: '2026-08-02T12:00:00.000Z',
    archivada: false,
    tags: ['casa', 'plata'],
  }

  it('escribe el frontmatter y deja el contenido tal cual', () => {
    expect(notaComoMarkdown(nota)).toBe(
      [
        '---',
        'titulo: "Mudanza"',
        'creada: 2026-08-01T12:00:00.000Z',
        'modificada: 2026-08-02T12:00:00.000Z',
        'archivada: false',
        'tags: ["casa", "plata"]',
        '---',
        '',
        '# Cajas',
        '',
        'Comprar cinta.',
        '',
      ].join('\n'),
    )
  })

  it('escapa las comillas y las barras del título', () => {
    // Sin esto el YAML queda roto y el archivo no abre en ningún editor.
    const conComillas = notaComoMarkdown({ ...nota, titulo: 'El "libro" de C:\\casa' })

    expect(conComillas).toContain('titulo: "El \\"libro\\" de C:\\\\casa"')
  })

  it('una nota sin tags deja la lista vacía y no la saca', () => {
    expect(notaComoMarkdown({ ...nota, tags: [] })).toContain('tags: []')
  })
})
