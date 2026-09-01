import { crc32 } from 'node:zlib'

/**
 * Un ZIP sin comprimir, escrito a mano.
 *
 * RF-X3 pide las notas como archivos `.md`, y varios archivos en una descarga
 * son un ZIP. La alternativa era una dependencia (`archiver`, `jszip`), y las
 * cuatro preguntas de stack.md §7 la descartan: el formato son tres estructuras
 * de campos fijos, entra en cien líneas y no hay nada que mantener — el ZIP de
 * 1989 no va a cambiar.
 *
 * Todo va **almacenado** (método 0) y no comprimido: son archivos de texto de
 * unos kilobytes que se abren una vez para pasarlos a otro lado, y evitar el
 * `deflate` deja el formato en lo que se puede escribir sin equivocarse. Como
 * consecuencia tampoco hace falta zip64: la base entera no llega a 4 GB.
 *
 * Las tres piezas, en este orden:
 * 1. Un **encabezado local** + el contenido, por archivo.
 * 2. El **directorio central**, que repite los encabezados con el offset de cada uno.
 * 3. El **fin del directorio central**, que dice cuántas entradas hay y dónde empieza.
 *
 * El lector va al final, lee el fin del directorio y desde ahí ubica todo: por
 * eso los offsets tienen que ser exactos y se llevan mientras se escribe.
 */

const FIRMA_LOCAL = 0x04034b50
const FIRMA_CENTRAL = 0x02014b50
const FIRMA_FIN = 0x06054b50

/** 2.0: es la versión que introdujo lo único que se usa acá. */
const VERSION = 20

/** Bit 11: el nombre del archivo va en UTF-8 y no en la tabla de códigos de DOS. */
const BANDERA_UTF8 = 0x0800

/** Método 0: almacenado, sin comprimir. */
const SIN_COMPRIMIR = 0

const LARGO_LOCAL = 30
const LARGO_CENTRAL = 46
const LARGO_FIN = 22

export type ArchivoZip = {
  nombre: string
  contenido: string
  /** La fecha de modificación que va a ver el explorador de archivos. */
  fecha: Date
}

/**
 * La fecha en el formato de MS-DOS, que es lo que guarda un ZIP: dos enteros de
 * 16 bits con los campos empaquetados en bits. El año arranca en 1980 y los
 * segundos van de a dos, que es toda la precisión que el formato tiene.
 *
 * Se lee en hora local a propósito: el ZIP no guarda zona, y lo que uno espera
 * al descomprimir es la hora que veía en la app.
 */
const fechaDos = (fecha: Date) => {
  const anio = Math.max(fecha.getFullYear(), 1980)

  return {
    dia: ((anio - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate(),
    hora: (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | Math.floor(fecha.getSeconds() / 2),
  }
}

export const armarZip = (archivos: ArchivoZip[]): Buffer => {
  const locales: Buffer[] = []
  const centrales: Buffer[] = []

  // Dónde empieza el encabezado local de la entrada que viene. El directorio
  // central lo repite por cada archivo y es lo que hace que un ZIP se pueda
  // leer sin recorrerlo entero.
  let offset = 0

  for (const { nombre, contenido, fecha } of archivos) {
    const nombreBytes = Buffer.from(nombre, 'utf8')
    const datos = Buffer.from(contenido, 'utf8')
    const { dia, hora } = fechaDos(fecha)
    const suma = crc32(datos)

    const local = Buffer.alloc(LARGO_LOCAL)
    local.writeUInt32LE(FIRMA_LOCAL, 0)
    local.writeUInt16LE(VERSION, 4)
    local.writeUInt16LE(BANDERA_UTF8, 6)
    local.writeUInt16LE(SIN_COMPRIMIR, 8)
    local.writeUInt16LE(hora, 10)
    local.writeUInt16LE(dia, 12)
    local.writeUInt32LE(suma, 14)
    // Sin comprimir, los dos tamaños son el mismo.
    local.writeUInt32LE(datos.length, 18)
    local.writeUInt32LE(datos.length, 22)
    local.writeUInt16LE(nombreBytes.length, 26)
    local.writeUInt16LE(0, 28) // sin campo extra

    locales.push(local, nombreBytes, datos)

    const central = Buffer.alloc(LARGO_CENTRAL)
    central.writeUInt32LE(FIRMA_CENTRAL, 0)
    central.writeUInt16LE(VERSION, 4) // versión que lo creó
    central.writeUInt16LE(VERSION, 6) // versión necesaria para leerlo
    central.writeUInt16LE(BANDERA_UTF8, 8)
    central.writeUInt16LE(SIN_COMPRIMIR, 10)
    central.writeUInt16LE(hora, 12)
    central.writeUInt16LE(dia, 14)
    central.writeUInt32LE(suma, 16)
    central.writeUInt32LE(datos.length, 20)
    central.writeUInt32LE(datos.length, 24)
    central.writeUInt16LE(nombreBytes.length, 28)
    central.writeUInt16LE(0, 30) // sin campo extra
    central.writeUInt16LE(0, 32) // sin comentario
    central.writeUInt16LE(0, 34) // un solo disco: el 0
    central.writeUInt16LE(0, 36) // atributos internos
    central.writeUInt32LE(0, 38) // atributos externos
    central.writeUInt32LE(offset, 42)

    centrales.push(central, nombreBytes)

    offset += local.length + nombreBytes.length + datos.length
  }

  const directorio = Buffer.concat(centrales)

  const fin = Buffer.alloc(LARGO_FIN)
  fin.writeUInt32LE(FIRMA_FIN, 0)
  fin.writeUInt16LE(0, 4) // número de disco
  fin.writeUInt16LE(0, 6) // disco donde arranca el directorio
  fin.writeUInt16LE(archivos.length, 8)
  fin.writeUInt16LE(archivos.length, 10)
  fin.writeUInt32LE(directorio.length, 12)
  fin.writeUInt32LE(offset, 16) // donde arranca el directorio central
  fin.writeUInt16LE(0, 20) // sin comentario

  return Buffer.concat([...locales, directorio, fin])
}
