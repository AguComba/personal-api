import { describe, expect, it } from 'vitest'
import { ordenarPar, otroExtremo, type Referencia } from '../../src/vinculos/vinculos.ts'

// Un vínculo no tiene dirección: la nota 3 con la tarea 7 es la misma relación
// que la tarea 7 con la nota 3. Estas dos funciones son las que hacen que eso
// sea cierto en la base, y las dos fallan callado — de un lado quedarían dos
// filas para un solo vínculo, del otro se mostraría la entidad equivocada.

const nota: Referencia = { tipo: 'nota', id: 3 }
const tarea: Referencia = { tipo: 'tarea', id: 7 }

describe('ordenarPar', () => {
  it('devuelve el mismo par se lo pida desde donde se lo pida', () => {
    // Es lo único que hace que `link_par_idx` pueda detectar el duplicado: para
    // SQLite, (nota,3,tarea,7) y (tarea,7,nota,3) son dos filas distintas.
    expect(ordenarPar(nota, tarea)).toEqual([nota, tarea])
    expect(ordenarPar(tarea, nota)).toEqual([nota, tarea])
  })

  it('ordena por tipo antes que por id', () => {
    expect(ordenarPar({ tipo: 'tarea', id: 1 }, { tipo: 'movimiento', id: 99 })).toEqual([
      { tipo: 'movimiento', id: 99 },
      { tipo: 'tarea', id: 1 },
    ])
  })

  it('dentro del mismo tipo, el id más chico primero', () => {
    const notaVieja: Referencia = { tipo: 'nota', id: 2 }

    expect(ordenarPar(nota, notaVieja)).toEqual([notaVieja, nota])
    expect(ordenarPar(notaVieja, nota)).toEqual([notaVieja, nota])
  })
})

describe('otroExtremo', () => {
  const fila = { sourceType: 'nota', sourceId: 3, targetType: 'tarea', targetId: 7 }

  it('desde el origen devuelve el destino', () => {
    expect(otroExtremo(fila, nota)).toEqual(tarea)
  })

  it('desde el destino devuelve el origen', () => {
    // El caso que importa: como el par se guarda ordenado, la tarea 7 va a
    // encontrarse a sí misma del lado del destino la mitad de las veces.
    expect(otroExtremo(fila, tarea)).toEqual(nota)
  })

  it('no confunde dos entidades con el mismo id y distinto tipo', () => {
    const entreNotas = { sourceType: 'nota', sourceId: 3, targetType: 'nota', targetId: 7 }

    // La tarea 3 no está en este vínculo; lo que no puede pasar es que se la
    // tome por la nota 3 y devuelva el extremo equivocado.
    expect(otroExtremo(entreNotas, { tipo: 'nota', id: 3 })).toEqual({ tipo: 'nota', id: 7 })
    expect(otroExtremo(entreNotas, { tipo: 'nota', id: 7 })).toEqual({ tipo: 'nota', id: 3 })
  })
})
