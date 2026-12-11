import { Router } from 'express'
import { fechaCivil } from '../dominio/fechas.ts'
import { volcarBase } from './datos.ts'

// RF-X3: la base entera en JSON.
//
// Es un `GET` y **se pide con un link, no con `fetch`**: la cookie de sesión la
// adjunta el navegador y la descarga la maneja él, con su barra de progreso y su
// carpeta de descargas. Un `fetch` obligaría a armar un Blob y un
// `<a download>` sintético para terminar en el mismo lugar.

/** El día en Córdoba, para el nombre del archivo (RNF-D2). */
const hoy = () => fechaCivil(new Date())

export const rutasExport = Router()

rutasExport.get('/json', (_req, res) => {
  const datos = volcarBase(new Date().toISOString())

  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('content-disposition', `attachment; filename="finanzas-${hoy()}.json"`)
  // Indentado a propósito: un archivo que existe para poder leerlo y versionarlo
  // en otro lado no gana nada minificado.
  res.send(JSON.stringify(datos, null, 2))
})
