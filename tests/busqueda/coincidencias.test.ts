import { describe, expect, it } from 'vitest'
import { coincide, normalizar, terminosDe } from '../../src/busqueda/coincidencias.ts'

// RF-X1 sobre lo que no indexa FTS5. Es el equivalente de `consultas-fts.ts` del
// otro lado de la búsqueda, y se testea por lo mismo: un caso borde acá no da un
// error, hace que algo no aparezca y no hay forma de notarlo.

describe('normalizar', () => {
  it('saca los acentos, que es lo que SQL no puede hacer', () => {
    // `like` no ignora acentos y `lower()` de SQLite solo entiende ASCII: sin
    // esto, buscar "cafe" no encuentra "Café" y la mitad del español falla.
    expect(normalizar('Café')).toBe('cafe')
    expect(normalizar('MÚSICA')).toBe('musica')
  })

  it('conserva la ñ', () => {
    // Se compara normalizado de los dos lados, así que "año" se encuentra
    // escribiendo "año" — y no escribiendo "ano", que es otra palabra.
    expect(normalizar('Año')).toBe('año')
  })
})

describe('terminosDe', () => {
  it('parte por todo lo que no sea letra o número', () => {
    expect(terminosDe('pagar el alquiler')).toEqual(['pagar', 'el', 'alquiler'])
    expect(terminosDe('reunión: 10/9')).toEqual(['reunion', '10', '9'])
  })

  it('sin nada que buscar devuelve la lista vacía', () => {
    expect(terminosDe('')).toEqual([])
    expect(terminosDe('   ')).toEqual([])
    expect(terminosDe('*** ---')).toEqual([])
  })
})

describe('coincide', () => {
  const terminos = terminosDe('alq')

  it('busca por fragmento, para encontrar mientras se escribe', () => {
    expect(coincide(['Pagar el alquiler'], terminos)).toBe(true)
  })

  it('mira todos los campos, no solo el título', () => {
    expect(coincide(['Pagar', 'antes del 10, alquiler'], terminos)).toBe(true)
  })

  it('ignora los campos vacíos', () => {
    expect(coincide(['Alquiler', null], terminos)).toBe(true)
    expect(coincide([null], terminos)).toBe(false)
  })

  it('exige todos los términos: buscar dos palabras acota', () => {
    expect(coincide(['Pagar el alquiler'], terminosDe('pagar alquiler'))).toBe(true)
    expect(coincide(['Pagar el alquiler'], terminosDe('pagar luz'))).toBe(false)
  })

  it('encuentra sin acentos lo que se escribió con acentos', () => {
    expect(coincide(['Comprar café'], terminosDe('cafe'))).toBe(true)
    expect(coincide(['Comprar cafe'], terminosDe('café'))).toBe(true)
  })
})
