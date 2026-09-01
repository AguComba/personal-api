import { Router } from 'express'
import { fechaCivil } from '../dominio/fechas.ts'
import { notasParaExportar, volcarBase } from './datos.ts'
import { nombreDeArchivo, notaComoMarkdown } from './markdown.ts'
import { armarZip } from './zip.ts'

// RF-X3: la base entera en JSON y las notas como archivos `.md`.
//
// Las dos son `GET` y **se piden con un link, no con `fetch`**: la cookie de
// sesión la adjunta el navegador y la descarga la maneja él, con su barra de
// progreso y su carpeta de descargas. Un `fetch` obligaría a armar un Blob y un
// `<a download>` sintético para terminar en el mismo lugar.

/** El día en Córdoba, para el nombre del archivo (RNF-D2). */
const hoy = () => fechaCivil(new Date())

const adjuntar = (nombre: string) => `attachment; filename="${nombre}"`

export const rutasExport = Router()

rutasExport.get('/json', (_req, res) => {
  const datos = volcarBase(new Date().toISOString())

  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('content-disposition', adjuntar(`personal-${hoy()}.json`))
  // Indentado a propósito: un archivo que existe para poder leerlo y versionarlo
  // en otro lado no gana nada minificado.
  res.send(JSON.stringify(datos, null, 2))
})

rutasExport.get('/notas.zip', (_req, res) => {
  const zip = armarZip(
    notasParaExportar().map((nota) => ({
      nombre: nombreDeArchivo(nota.id, nota.titulo),
      contenido: notaComoMarkdown(nota),
      // La fecha del archivo es la de la nota: al descomprimir, ordenar por
      // fecha de modificación devuelve el orden del listado.
      fecha: new Date(nota.modificadaEn),
    })),
  )

  res.setHeader('content-type', 'application/zip')
  res.setHeader('content-disposition', adjuntar(`notas-${hoy()}.zip`))
  res.send(zip)
})
