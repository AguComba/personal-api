import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { armarZip } from '../../src/export/zip.ts'

// El ZIP de RF-X3 se escribe byte a byte y nadie lo revisa a ojo: si un offset
// queda mal, el archivo se descarga igual y el error aparece recién al abrirlo,
// que es exactamente cuando uno confiaba en tener sus datos.
//
// El test lo lee como lo lee un descompresor: entra por el final, busca el
// directorio central y desde ahí ubica cada archivo. Si los offsets están mal,
// no encuentra nada.

const FIN = 22

/** Lo mismo que hace un descompresor: del fin del directorio central para atrás. */
const leer = (zip: Buffer) => {
  const fin = zip.length - FIN

  expect(zip.readUInt32LE(fin)).toBe(0x06054b50)

  const entradas = zip.readUInt16LE(fin + 10)
  const archivos: { nombre: string; contenido: string; crc: number }[] = []

  let central = zip.readUInt32LE(fin + 16)

  for (let i = 0; i < entradas; i++) {
    expect(zip.readUInt32LE(central)).toBe(0x02014b50)

    const largoNombre = zip.readUInt16LE(central + 28)
    const local = zip.readUInt32LE(central + 42)

    // El encabezado local tiene que estar donde el directorio central dice.
    expect(zip.readUInt32LE(local)).toBe(0x04034b50)

    const largoNombreLocal = zip.readUInt16LE(local + 26)
    const largoExtra = zip.readUInt16LE(local + 28)
    const datos = local + 30 + largoNombreLocal + largoExtra
    const tamanio = zip.readUInt32LE(local + 22)

    archivos.push({
      nombre: zip.subarray(local + 30, local + 30 + largoNombreLocal).toString('utf8'),
      contenido: zip.subarray(datos, datos + tamanio).toString('utf8'),
      crc: zip.readUInt32LE(local + 14),
    })

    central += 46 + largoNombre
  }

  return archivos
}

describe('armarZip', () => {
  const archivos = [
    { nombre: '0001-mudanza.md', contenido: '# Cajas\n', fecha: new Date(2026, 7, 15, 10, 30) },
    { nombre: '0002-café.md', contenido: 'Con acento y ñ.\n', fecha: new Date(2026, 7, 16, 9, 0) },
  ]

  it('se puede leer entrando por el final, como un descompresor', () => {
    expect(leer(armarZip(archivos))).toEqual([
      { nombre: '0001-mudanza.md', contenido: '# Cajas\n', crc: crc32('# Cajas\n') },
      {
        nombre: '0002-café.md',
        contenido: 'Con acento y ñ.\n',
        crc: crc32('Con acento y ñ.\n'),
      },
    ])
  })

  it('marca los nombres como UTF-8', () => {
    // Sin el bit 11, el descompresor lee el nombre en la tabla de códigos de
    // DOS y "café" llega con la tilde rota.
    expect(armarZip(archivos).readUInt16LE(6)).toBe(0x0800)
  })

  it('guarda sin comprimir, con los dos tamaños iguales', () => {
    const zip = armarZip([archivos[0]])
    const bytes = Buffer.byteLength(archivos[0].contenido)

    expect(zip.readUInt16LE(8)).toBe(0)
    expect(zip.readUInt32LE(18)).toBe(bytes)
    expect(zip.readUInt32LE(22)).toBe(bytes)
  })

  it('un export sin notas sigue siendo un ZIP válido', () => {
    // Es el primer día de uso de la app: la descarga tiene que abrir vacía y no
    // dar un archivo corrupto.
    const zip = armarZip([])

    expect(zip).toHaveLength(FIN)
    expect(leer(zip)).toEqual([])
  })
})
