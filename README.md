# api

Backend del [proyecto personal](../documentacion/alcance-proyecto-personal.md). Node 24 + Express 5 + SQLite.

Este README es **el contrato con [`web/`](../web/README.md)** (alcance §3): toda ruta nueva se documenta acá.

> La imagen Docker se llama `personal-api`, no `api`: la carpeta está dentro de
> `personal/`, la imagen no.

## Requisitos

- Node 24 LTS (`.nvmrc`)
- pnpm 11

## Desarrollo

```bash
pnpm install
cp .env.example .env

pnpm hash-password >> .env      # pide la contraseña e imprime la línea PASSWORD_HASH
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .env

pnpm dev          # node --watch, sin paso de build
```

Sin `PASSWORD_HASH` ni `SESSION_SECRET` el proceso **no arranca**: no existe un modo
sin autenticación al que se pueda caer por accidente.

| Script | Qué hace |
|---|---|
| `pnpm dev` | Levanta el server con recarga |
| `pnpm start` | Lo mismo sin watch (lo que corre el contenedor) |
| `pnpm hash-password` | Hashea una contraseña e imprime la línea para el `.env` |
| `pnpm db:generate` | Genera la migración SQL a partir del schema de `src/db/schema.ts` |
| `pnpm db:studio` | Explorador web de la base |
| `pnpm typecheck` | `tsc --noEmit`. No emite: Node ejecuta los `.ts` directamente |
| `pnpm lint` / `pnpm format` | Biome |
| `pnpm test` | Vitest |

> El backend no tiene build. Node 24 borra los tipos en runtime, por eso los imports
> relativos llevan la extensión `.ts` explícita y `erasableSyntaxOnly` está activo:
> nada de enums, namespaces ni decoradores.

## Base de datos

SQLite en un único archivo, cuya ruta sale de `DATABASE_PATH` (por defecto
`./data/personal.sqlite`, gitignoreado). El schema completo del modelo vive en
`src/db/schema.ts` y las migraciones generadas, en `drizzle/` — **se commitean**.

Las migraciones pendientes se aplican solas al arrancar el proceso: un deploy no
tiene paso de migración aparte.

```bash
# tras cambiar src/db/schema.ts
pnpm db:generate      # revisar el .sql generado antes de commitearlo
pnpm dev              # lo aplica al arrancar
```

## Autenticación

Dos capas: la tailnet y, arriba, **una contraseña única** (RNF-S2). No hay usuarios,
ni registro, ni recuperación — hay una sola persona.

- La contraseña vive hasheada con `scrypt` en `PASSWORD_HASH`, en el `.env` y no en
  la base: el archivo SQLite se copia en cada backup.
- La sesión es una **cookie firmada sin estado**: su valor es el vencimiento más un
  HMAC-SHA256 con `SESSION_SECRET`. No hay tabla de sesiones. Dura **30 días** y no
  se renueva sola.
- **Cambiar `SESSION_SECRET` y reiniciar cierra la sesión en todos los dispositivos.**
  Es el único mecanismo de revocación, y es el que hay que usar si se pierde un celular.
- `COOKIE_SECURE` va en `false` porque la tailnet se sirve por HTTP plano; sobre HTTPS
  se pone en `true`.
- Tras 5 contraseñas incorrectas seguidas el login se bloquea 30 s, duplicando hasta
  5 min. El contador es global y en memoria: se reinicia con el proceso.

Todo lo que cuelga de `/api` requiere la cookie, **salvo `/api/health` y `/api/auth/*`**.
Una ruta protegida sin cookie válida responde `401 { error: 'No autorizado' }`, y una
ruta inexistente sin sesión también (a propósito: no deja enumerar rutas).

## Endpoints

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| `GET` | `/api/health` | pública | Estado del proceso y de la base |
| `POST` | `/api/auth/login` | pública | Inicia sesión y setea la cookie |
| `POST` | `/api/auth/logout` | pública | Borra la cookie |
| `GET` | `/api/auth/sesion` | pública | Si la cookie actual sigue valiendo |
| `GET` | `/api/notas` | cookie | Listado, con filtro por tag y búsqueda full-text |
| `POST` | `/api/notas` | cookie | Crea una nota |
| `GET` | `/api/notas/:id` | cookie | Una nota con su contenido y sus tags |
| `PATCH` | `/api/notas/:id` | cookie | Edita **parcialmente**: lo que no viene, no se toca |
| `DELETE` | `/api/notas/:id` | cookie | Borra una nota |
| `GET` | `/api/tags` | cookie | Los tags en uso, para el filtro |
| `GET` | `/api/finanzas/rapido` | cookie | Todo lo que necesita la carga rápida, en una petición |
| `POST` | `/api/finanzas/semilla` | cookie | Crea el set inicial de cuentas y categorías |
| `GET` | `/api/finanzas/cuentas` | cookie | Las cuentas, con cuántos movimientos tiene cada una |
| `POST` | `/api/finanzas/cuentas` | cookie | Crea una cuenta |
| `PATCH` | `/api/finanzas/cuentas/:id` | cookie | Edita **parcialmente** (incluye activar y desactivar) |
| `DELETE` | `/api/finanzas/cuentas/:id` | cookie | Borra una cuenta sin movimientos |
| `GET` | `/api/finanzas/categorias` | cookie | Las categorías, filtrables por tipo |
| `POST` | `/api/finanzas/categorias` | cookie | Crea una categoría |
| `PATCH` | `/api/finanzas/categorias/:id` | cookie | Edita nombre y color. **El tipo no se toca** |
| `DELETE` | `/api/finanzas/categorias/:id` | cookie | Borra una categoría, reasignando sus movimientos si hace falta |
| `GET` | `/api/finanzas/movimientos` | cookie | El mes, filtrable por cuenta y categoría |
| `POST` | `/api/finanzas/movimientos` | cookie | Registra un movimiento |
| `GET` | `/api/finanzas/movimientos/:id` | cookie | Un movimiento |
| `PATCH` | `/api/finanzas/movimientos/:id` | cookie | Edita **parcialmente** |
| `DELETE` | `/api/finanzas/movimientos/:id` | cookie | Borra un movimiento |
| `GET` | `/api/finanzas/resumen` | cookie | Totales del mes y desglose por categoría |
| `GET` | `/api/finanzas/comparativa` | cookie | El mes contra el anterior, por categoría |
| `GET` | `/api/tareas/agenda` | cookie | Los pendientes agrupados: vencidas, hoy, próximas y sin fecha |
| `GET` | `/api/tareas` | cookie | Las tareas de un mes, para el calendario |
| `POST` | `/api/tareas` | cookie | Crea una tarea |
| `GET` | `/api/tareas/:id` | cookie | Una tarea |
| `PATCH` | `/api/tareas/:id` | cookie | Edita **parcialmente** (incluye completar y revertir) |
| `DELETE` | `/api/tareas/:id` | cookie | Borra una tarea |
| `GET` | `/api/vinculos` | cookie | Los vínculos de una entidad, vistos desde ella |
| `GET` | `/api/vinculos/candidatos` | cookie | Lo que se puede elegir para vincular |
| `POST` | `/api/vinculos` | cookie | Vincula dos entidades |
| `DELETE` | `/api/vinculos/:id` | cookie | Borra un vínculo |
| `GET` | `/api/busqueda` | cookie | Búsqueda global sobre notas y tareas |
| `GET` | `/api/export/json` | cookie | La base entera, como descarga |
| `GET` | `/api/export/notas.zip` | cookie | Las notas como archivos `.md`, en un ZIP |

`GET /api/health` responde `200` con `{ status: 'ok', uptime, db: 'ok' }`. Si el
proceso vive pero la base no responde, devuelve **`503`** con
`{ status: 'degradado', uptime, db: 'error' }`.

`POST /api/auth/login` — cuerpo (copiar a mano en `web/`):

```ts
const loginSchema = z.object({
  password: z.string().min(1),
})
```

| Código | Cuerpo |
|---|---|
| `200` | `{ ok: true }` + `Set-Cookie: sesion=…; HttpOnly; SameSite=Lax; Max-Age=2592000` |
| `400` | `{ error: 'Falta la contraseña' }` |
| `401` | `{ error: 'Contraseña incorrecta' }` |
| `429` | `{ error: 'Demasiados intentos', reintentarEn }` — `reintentarEn` en segundos |

`POST /api/auth/logout` → `200 { ok: true }`, siempre.

`GET /api/auth/sesion` → `200 { autenticado: boolean }`. Es pública a propósito: el
front la llama al arrancar para decidir si muestra el login, y "todavía no me logueé"
no es un error.

### Notas (RF-N1 a N6)

Los payloads van **en español**, como el resto de la API (`autenticado`, `reintentarEn`):
los nombres en inglés son de las columnas de SQLite y no salen de `src/db/`.

Una nota completa, que es lo que devuelven `POST`, `GET /:id` y `PATCH` — copiar a
mano en `web/`:

```ts
const tagSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  color: colorSchema, // los 8 slugs de src/dominio/colores.ts
})

const notaSchema = z.object({
  id: z.number(),
  titulo: z.string(),
  contenido: z.string(),
  creadaEn: z.iso.datetime(),
  modificadaEn: z.iso.datetime(),
  archivada: z.boolean(),
  tags: z.array(tagSchema),
})
```

En el listado la nota viene sin `contenido` ni `creadaEn`, y con un `extracto` en su
lugar:

```ts
const notaEnListaSchema = z.object({
  id: z.number(),
  titulo: z.string(),
  extracto: z.string(),
  modificadaEn: z.iso.datetime(),
  archivada: z.boolean(),
  tags: z.array(tagSchema),
})
```

`GET /api/notas` → `200` con un array de `notaEnLista`. Tres parámetros, todos
opcionales:

| Param | Qué hace |
|---|---|
| `q` | Búsqueda full-text sobre título y contenido (FTS5). Ordena por relevancia y el `extracto` pasa a ser el fragmento donde apareció el término |
| `tag` | Deja solo las notas que tengan ese tag, por nombre exacto |
| `archivadas` | `true` para ver **solo** las archivadas. Por defecto, solo las no archivadas |

- **Sin `q` el orden es por fecha de modificación descendente** (RF-N4); con `q`, por
  relevancia.
- **`q` busca también en las archivadas** e ignora el parámetro `archivadas`: archivar
  saca del listado, no del alcance de la búsqueda (RF-N6). Cada resultado dice si lo
  está en `archivada`.
- Una `q` de la que no queda ningún término buscable (vacía, o solo símbolos) se trata
  como si no hubiera búsqueda.

`POST /api/notas` — todos los campos tienen default, así que `{}` crea una nota vacía:

```ts
const notaNuevaSchema = z.object({
  titulo: z.string().trim().max(200).default(''),
  contenido: z.string().max(100_000).default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
})
```

`PATCH /api/notas/:id` — **los cuatro son opcionales y lo que no viene no se toca**. Es
lo que deja que el autoguardado mande solo `contenido` sin pisar los tags:

```ts
const cambiosSchema = z.object({
  titulo: z.string().trim().max(200).optional(),
  contenido: z.string().max(100_000).optional(),
  archivada: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
})
```

| Código | Cuerpo |
|---|---|
| `200` | La nota completa (`GET /:id`, `PATCH`) o el array del listado |
| `201` | La nota completa recién creada (`POST`) |
| `204` | Sin cuerpo (`DELETE`) |
| `400` | `{ error: 'Filtros inválidos' \| 'Nota inválida' \| 'Cambios inválidos' \| 'Id inválido' }` |
| `404` | `{ error: 'No encontrada' }` |

**El título puede quedar vacío a propósito.** Con autoguardado, una nota recién
empezada todavía no tiene uno, y rechazarla haría perder lo que se está escribiendo:
el "Sin título" es cosa del front.

**Los tags se mandan como nombres, no como ids** (RF-N3): se crean al vuelo los que no
existan. El backend los normaliza a minúscula y sin espacios en los extremos, para que
"Trabajo" y "trabajo" no terminen siendo dos tags con dos colores, y **el color no se
elige** — se deriva del nombre con un hash estable (`src/dominio/colores.ts`), así el
mismo tag cae siempre en el mismo color. Mandar `tags` **reemplaza** la lista entera.

Un tag que se queda sin ninguna nota se borra solo: no hay ABM de tags porque no hay
nada que administrar.

`GET /api/tags` → `200` con los tags **en uso**, ordenados por nombre:

```ts
const tagEnUsoSchema = tagSchema.extend({ notas: z.number() })
```

> **La búsqueda es FTS5**, con `remove_diacritics 2`: buscar `cafe` encuentra `café`.
> El último término se busca por prefijo, así aparecen resultados mientras se escribe.
> Lo que el usuario escribe **nunca llega crudo al `MATCH`** — `src/notas/consultas-fts.ts`
> lo parte por todo lo que no sea letra o número, porque un `:` o unas comillas sueltas
> hacen que SQLite falle en vez de no encontrar nada.

### Finanzas (RF-F1 a F7)

Dos convenciones mandan sobre todo lo demás en este módulo:

- **Los montos son enteros en centavos y siempre positivos** (RNF-D1). El signo no está
  en el número: lo da `categoria.tipo`, y **lo dibuja el front**. Un monto con signo
  duplicaría el tipo y dejaría existir un egreso positivo que ninguna validación barata
  detecta.
- **Un reintegro es un movimiento con `reintegro: true` en la categoría de egreso que
  devuelve.** Suma en vez de restar, resta del total de esa categoría y **no cuenta como
  ingreso**: el karting que pagué entero y me devolvieron en parte cuesta lo que puse.
  Solo vale con categorías de egreso; con una de ingreso, `400`. El front dibuja el signo
  con los dos datos: egreso sin reintegro, `-`; todo lo demás, `+`.
- **Las fechas son fechas civiles `YYYY-MM-DD`**, no instantes, y los valores por defecto
  (`fecha` de un movimiento, `mes` de un listado) se calculan en
  `America/Argentina/Cordoba` (RNF-D2). A las 22:30 del 31 de agosto acá, en UTC ya es
  septiembre: tomar la fecha en UTC mandaría el gasto al mes que no es.

Las tres entidades — copiar a mano en `web/`:

```ts
const tipoCuentaSchema = z.enum(['efectivo', 'debito', 'credito'])
const tipoCategoriaSchema = z.enum(['ingreso', 'egreso'])

const cuentaSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  tipo: tipoCuentaSchema,
  activa: z.boolean(),
  movimientos: z.number(), // cuántos la usan; es lo que decide si se puede borrar
})

const categoriaSchema = z.object({
  id: z.number(),
  nombre: z.string(),
  tipo: tipoCategoriaSchema,
  color: colorSchema, // los 8 slugs de src/dominio/colores.ts
  movimientos: z.number(),
})

const movimientoSchema = z.object({
  id: z.number(),
  monto: z.number(), // centavos, positivo
  fecha: z.iso.date(), // 'YYYY-MM-DD'
  descripcion: z.string().nullable(),
  reintegro: z.boolean(), // solo puede ser true en una categoría de egreso
  cuenta: z.object({ id: z.number(), nombre: z.string() }),
  categoria: z.object({
    id: z.number(),
    nombre: z.string(),
    tipo: tipoCategoriaSchema,
    color: colorSchema,
  }),
})
```

#### Carga rápida y semilla

`GET /api/finanzas/rapido` → `200`. Es todo lo que necesita la pantalla de RF-F2, en una
sola petición:

```ts
const rapidoSchema = z.object({
  cuentaPorDefecto: z.number().nullable(),
  cuentas: z.array(cuentaSchema), // solo las activas
  categorias: z.array(categoriaSchema), // egresos, por uso reciente, tope 8
})
```

**La cuenta por defecto y las categorías recientes se derivan de los movimientos, no se
guardan.** Una columna `esPorDefecto` habría que acordarse de cambiarla y terminaría no
coincidiendo con la cuenta que se usa de verdad.

- `cuentaPorDefecto` es la cuenta del **último movimiento cargado** entre las activas.
  "Último" es el `id` más alto, no la fecha más nueva: `transaction` no tiene
  `created_at`, y cargar un gasto con fecha del mes pasado no debería cambiar la cuenta
  que se ofrece. Sin movimientos, la primera cuenta activa por nombre; **sin cuentas,
  `null`**, que es la señal de base vacía.
- `categorias` son las de egreso ordenadas por cuántos movimientos tuvieron en los
  últimos **90 días**, y a igualdad, por nombre. El campo `movimientos` que viaja es el
  total histórico, no el de la ventana: la ventana ordena, no se muestra.

`POST /api/finanzas/semilla` → `201 { cuentas: 3, categorias: 10 }`. Crea el set inicial
(Efectivo, Débito, Tarjeta; ocho categorías de egreso y dos de ingreso, colores derivados
del nombre). Es **idempotente**: si ya hay una cuenta o una categoría responde
`409 { error: 'Ya hay cuentas o categorías' }` y no toca nada. Está pensado para el
estado vacío de la pantalla, no para el arranque del proceso — recrear solo lo que se
borró a propósito sería peor que no tener semilla.

#### Cuentas y categorías (RF-F3)

`GET /api/finanzas/cuentas` → `200`, ordenadas por nombre. Con `?incluirInactivas=true`
vienen también las desactivadas; por defecto, no.

`GET /api/finanzas/categorias` → `200`, ordenadas por tipo y nombre. Con
`?tipo=ingreso|egreso` se filtra.

```ts
const cuentaNuevaSchema = z.object({ nombre: z.string().trim().min(1).max(40), tipo: tipoCuentaSchema })

const cambiosCuentaSchema = z.object({
  nombre: z.string().trim().min(1).max(40).optional(),
  tipo: tipoCuentaSchema.optional(),
  activa: z.boolean().optional(),
})

const categoriaNuevaSchema = z.object({
  nombre: z.string().trim().min(1).max(40),
  tipo: tipoCategoriaSchema,
  color: colorSchema.optional(), // sin él, se deriva del nombre
})

// `tipo` no está y no es un olvido: ver abajo.
const cambiosCategoriaSchema = z.object({
  nombre: z.string().trim().min(1).max(40).optional(),
  color: colorSchema.optional(),
})
```

**El tipo de una categoría es inmutable.** Darlo vuelta con movimientos cargados daría
vuelta el signo de meses ya cerrados y el balance de marzo cambiaría solo. Si el tipo
está mal y todavía no tiene movimientos, la categoría se borra y se crea de nuevo.

**El color de una categoría sí se elige**, a diferencia del de un tag: hay ABM. Si no se
manda, se deriva del nombre con el mismo hash estable de `src/dominio/colores.ts`, así el
camino común no tiene ninguna decisión que tomar.

Los borrados son físicos (RNF-D3), pero los movimientos apuntan a cuenta y categoría con
una FK `not null`, así que **con historia no se puede borrar y sin ella sí**:

| Caso | Respuesta | La salida |
|---|---|---|
| Sin movimientos | `204` | — |
| Cuenta con movimientos | `409 { error: 'La cuenta tiene movimientos', movimientos: n }` | **Desactivarla**: `PATCH { activa: false }`. Conserva la historia y sale de los selectores |
| Categoría con movimientos | `409 { error: 'La categoría tiene movimientos', movimientos: n }` | **Reasignar**: `DELETE /categorias/:id?reasignarA=<id>` mueve los movimientos y borra, en una transacción |

`reasignarA` tiene que ser otra categoría **del mismo tipo**; si no, `400 { error: 'La
categoría destino no sirve' }`. Mandar egresos a una categoría de ingreso daría vuelta el
signo de todos, que es el mismo motivo por el que el tipo es inmutable.

> No existe `categoria.activa`, y es a propósito: una categoría desactivada seguiría
> apareciendo en el resumen de todos los meses en que se usó, así que no resolvería nada
> y sumaría un segundo verbo para el mismo gesto. La reasignación sí deja la base como si
> la categoría nunca hubiera existido, que es lo que uno quiere al fusionar dos
> duplicadas.

#### Movimientos (RF-F1, RF-F4, RF-F6)

`GET /api/finanzas/movimientos` → `200`. Tres parámetros, todos opcionales:

| Param | Qué hace |
|---|---|
| `mes` | `YYYY-MM`. Por defecto, el mes en curso en Córdoba |
| `cuenta` | Id de cuenta |
| `categoria` | Id de categoría |

Ordenados por fecha descendente y, dentro del mismo día, por id descendente: lo último
cargado arriba, que es donde se lo busca.

```ts
const movimientoNuevoSchema = z.object({
  monto: z.int().positive().max(999_999_999_99), // centavos
  fecha: z.iso.date().optional(), // por defecto, hoy en Córdoba
  descripcion: z.string().trim().max(200).optional(),
  cuentaId: z.int().positive(),
  categoriaId: z.int().positive(),
  reintegro: z.boolean().optional(), // por defecto, false
})

// Todos opcionales: el PATCH es parcial y lo que no viene no se toca.
// `descripcion` acepta null porque vaciarla es una edición válida.
const cambiosMovimientoSchema = z.object({
  monto: z.int().positive().max(999_999_999_99).optional(),
  fecha: z.iso.date().optional(),
  descripcion: z.string().trim().max(200).nullable().optional(),
  cuentaId: z.int().positive().optional(),
  categoriaId: z.int().positive().optional(),
  reintegro: z.boolean().optional(),
})
```

El `PATCH` valida el estado **resultante**: mover un reintegro a una categoría de ingreso
sin mandar `reintegro: false` también es `400`.

**Un `POST` acepta una cuenta inactiva** a propósito: sirve para cargar un gasto viejo de
una tarjeta ya dada de baja. Lo que no la ofrece son los selectores.

#### Resumen y comparativa (RF-F5, RF-F7)

Los dos toman `?mes=YYYY-MM`, con el mes en curso por defecto.

```ts
const resumenSchema = z.object({
  mes: z.string(),
  ingresos: z.number(),
  egresos: z.number(),
  balance: z.number(), // ingresos - egresos; puede ser negativo
  categorias: z.array(
    z.object({
      id: z.number(),
      nombre: z.string(),
      tipo: tipoCategoriaSchema,
      color: colorSchema,
      total: z.number(), // neto de reintegros: puede ser negativo
      porcentaje: z.number(), // entero, contra las positivas de su PROPIO tipo
    }),
  ),
})

const comparativaSchema = z.object({
  mes: z.string(),
  mesAnterior: z.string(),
  categorias: z.array(
    z.object({
      id: z.number(),
      nombre: z.string(),
      tipo: tipoCategoriaSchema,
      color: colorSchema,
      actual: z.number(),
      anterior: z.number(),
      diferencia: z.number(), // actual - anterior
      variacion: z.number().nullable(), // % entero; null si el anterior fue 0 o menos
    }),
  ),
})
```

- **El porcentaje es contra el total del propio tipo**, no contra la suma de todo: una
  categoría de ingreso medida contra los egresos no significa nada, y las dos barras
  llegan a 100 cada una por separado.
- **Los totales son netos de reintegros.** Si lo devuelto en el mes supera lo gastado, la
  categoría queda **negativa**: `egresos` la descuenta, pero su porcentaje es 0 y el de
  las demás se mide contra la suma de las positivas, para que sigan llegando a 100.
- La comparativa es la **unión** de los dos meses, no la intersección: lo que aparece de
  un solo lado va en 0 del otro. Ordena por diferencia **absoluta** — lo que más se movió
  primero, para arriba o para abajo.
- `variacion` es **`null`** cuando el mes anterior fue 0, no `100` ni infinito: no existe
  el porcentaje de aumento sobre nada. También cuando quedó negativo por un reintegro.
- Un mes sin movimientos devuelve todo en 0 y la lista vacía. Nunca `NaN`.

#### Códigos

| Código | Cuerpo |
|---|---|
| `200` | La entidad (`GET /:id`, `PATCH`), el array del listado, o el resumen |
| `201` | La entidad recién creada (`POST`); `{ cuentas, categorias }` en la semilla |
| `204` | Sin cuerpo (`DELETE`) |
| `400` | `{ error: 'Id inválido' \| 'Filtros inválidos' \| 'Cambios inválidos' \| 'Cuenta inválida' \| 'Categoría inválida' \| 'Movimiento inválido' \| 'La cuenta o la categoría no existe' \| 'La categoría destino no sirve' \| 'Un reintegro va en una categoría de egreso' }` |
| `404` | `{ error: 'No encontrada' }` (cuenta, categoría) / `{ error: 'No encontrado' }` (movimiento) |
| `409` | `{ error, movimientos }` en los borrados con historia; `{ error: 'Ya hay cuentas o categorías' }` en la semilla |

### Tareas (RF-T1 a T5)

**Una sola entidad para tareas y eventos** (alcance §4): con `fecha` la tarea aparece en
el calendario, sin ella, en la lista de pendientes. No hay tabla de eventos ni un campo
que los distinga, y **no hay recurrencia, subtareas, prioridades ni hora** (alcance §5.3).

Una tarea completa, que es lo que devuelven todas las rutas — copiar a mano en `web/`:

```ts
const tareaSchema = z.object({
  id: z.number(),
  titulo: z.string(),
  descripcion: z.string().nullable(),
  fecha: z.iso.date().nullable(), // civil YYYY-MM-DD, no un instante
  completadaEn: z.iso.datetime().nullable(),
  creadaEn: z.iso.datetime(),
})
```

**El título es lo único obligatorio.** RF-T1 pide poder anotar un pendiente sin definir
nada más: la descripción y la fecha llegan después, o nunca.

#### Agenda (RF-T3)

`GET /api/tareas/agenda` → `200`. Sin parámetros: el día lo pone el servidor, en
Córdoba.

```ts
const agendaSchema = z.object({
  hoy: z.iso.date(),
  vencidas: z.array(tareaSchema), // fecha < hoy, de la más vieja a la más nueva
  deHoy: z.array(tareaSchema), // fecha = hoy
  proximas: z.array(tareaSchema), // fecha > hoy, por fecha
  sinFecha: z.array(tareaSchema), // lo último anotado arriba
  completadas: z.array(tareaSchema), // las completadas hoy, la última arriba
})
```

Los cinco montones son **excluyentes** y una tarea completada sale de los otros cuatro,
aunque siga vencida.

> **`completadas` son las de hoy, no las de siempre.** Está para que revertir (RF-T2) sea
> alcanzable después de un toque equivocado; el historial completo se ve en el
> calendario, que es donde cada tarea está en su día. El corte es por **día civil de
> Córdoba**: completar algo a las 22:30 del 31 de agosto deja un `completadaEn` que en
> UTC ya dice 1 de septiembre, y cortando por el texto la tarea desaparecería en el acto.

#### Calendario (RF-T4)

`GET /api/tareas` → `200` con un array de `tarea`, ordenado por fecha y después por id.

| Parámetro | Qué hace |
|---|---|
| `mes` | `YYYY-MM`. Por defecto, el mes en curso en Córdoba |

Van las completadas también —el calendario es la única vista donde queda la historia— y
el front las distingue por `completadaEn`. **Las que no tienen fecha no aparecen**: no
están en ningún día, y se ven en la agenda.

#### Alta, edición y borrado (RF-T1, RF-T2, RF-T5)

```ts
// POST /api/tareas
const tareaNuevaSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descripcion: z.string().trim().max(2_000).nullish(),
  fecha: z.iso.date().nullish(),
})

// PATCH /api/tareas/:id — parcial: lo que no viene, no se toca
const cambiosSchema = z.object({
  titulo: z.string().trim().min(1).max(200).optional(),
  descripcion: z.string().trim().max(2_000).nullable().optional(),
  fecha: z.iso.date().nullable().optional(),
  completada: z.boolean().optional(),
})
```

**`descripcion` y `fecha` aceptan `null` porque vaciarlas es una edición válida**: mandar
`fecha: null` devuelve la tarea a los pendientes sin fecha, y mandar una fecha nueva es
todo lo que hace falta para reprogramarla (RF-T5). Por eso se distingue `undefined` —no
vino— de `null` —vino vacío—.

**Completar es `completada: true`, un booleano, y no un instante.** El `completadaEn` lo
pone el servidor: si lo mandara el cliente, el reloj del celular decidiría en qué día
cae la tarea completada y con eso se rompe el corte de la agenda. Revertir (RF-T2) es
`completada: false`.

**El borrado es físico**, a diferencia del de una nota. RNF-D3 nombra a las tareas junto
a las notas, pero el modelo de §4 no le dio a `task` ninguna columna donde archivar: lo
que una tarea tiene es `completadaEn`, que es el estado que se revierte. Una tarea
borrada es una que no había que hacer.

#### Códigos

| Código | Cuerpo |
|---|---|
| `200` | La tarea (`GET /:id`, `PATCH`), el array del mes o la agenda |
| `201` | La tarea recién creada (`POST`) |
| `204` | Sin cuerpo (`DELETE`) |
| `400` | `{ error: 'Filtros inválidos' \| 'Tarea inválida' \| 'Cambios inválidos' \| 'Id inválido' }` |
| `404` | `{ error: 'No encontrada' }` |

> La cookie es `HttpOnly` y `SameSite=Lax`: el front no la lee ni la manda a mano, la
> adjunta el navegador. En producción nginx sirve el SPA y proxea `/api` a este
> proceso, así que es same-origin y funciona sin CORS. **En desarrollo el front tiene
> que proxyear `/api` desde el dev server de Vite** para seguir siendo same-origin; si
> en cambio pega directo a `localhost:3000`, es cross-origin y la cookie no viaja.

### Vínculos (RF-N7, RF-T6, RF-X2)

`link` es la tabla que hace que los cuatro módulos sean una aplicación y no cuatro:
relaciona **cualquier entidad con cualquier otra** sin tocar el esquema. Se estrena
en la etapa 5.

Tres cosas mandan sobre todo lo demás en este módulo:

- **Un vínculo no tiene dirección.** La tabla guarda un origen y un destino porque
  necesita dos columnas, pero la relación es una sola y se ve desde los dos lados. El
  par se guarda **ordenado** (por tipo y después por id), así vincular desde un lado y
  después desde el otro no deja dos filas: el índice único `link_par_idx` lo frena.
- **`link` no tiene foreign keys** y no puede tenerlas: apunta a tres tablas. Que el
  otro extremo exista lo verifica el backend al crear el vínculo, y al borrar una nota,
  una tarea o un movimiento **sus vínculos se borran en la misma transacción**. Sin eso
  quedarían apuntando a un id que SQLite va a reusar.
- **Lo que viaja del otro lado no es la entidad completa**, sino lo justo para dibujar
  una fila y llegar a su pantalla. Un vínculo se lee de reojo; traer el contenido de la
  nota o los joins del movimiento sería pagar tres detalles enteros por cada fila.

```ts
const tipoEntidadSchema = z.enum(['nota', 'tarea', 'movimiento'])

const referenciaSchema = z.object({ tipo: tipoEntidadSchema, id: z.int().positive() })

// La entidad del otro lado, según qué es. El front la distingue por `tipo`.
const vinculadoSchema = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('nota'),
    id: z.number(),
    titulo: z.string(),
    archivada: z.boolean(),
  }),
  z.object({
    tipo: z.literal('tarea'),
    id: z.number(),
    titulo: z.string(),
    fecha: z.iso.date().nullable(),
    completadaEn: z.iso.datetime().nullable(),
  }),
  z.object({
    tipo: z.literal('movimiento'),
    id: z.number(),
    monto: z.number(), // centavos, positivo
    fecha: z.iso.date(),
    descripcion: z.string().nullable(),
    reintegro: z.boolean(),
    categoria: z.object({
      nombre: z.string(),
      tipo: tipoCategoriaSchema,
      color: colorSchema,
    }),
  }),
])

// `id` es el del vínculo, que es lo que hace falta para borrarlo.
const vinculoSchema = z.object({ id: z.number(), entidad: vinculadoSchema })
```

`GET /api/vinculos?tipo=&id=` → `200` con un array de `vinculo`, **el último vinculado
arriba**. Los dos parámetros son obligatorios. Los tres tipos vienen mezclados y no
agrupados: lo que distingue a cada fila es su ícono (`sistema-de-diseno.md` §4).

Un vínculo cuya otra punta ya no existe no aparece. No debería llegar a existir —los
tres módulos limpian al borrar—, pero sin FK que lo garantice, leer es donde se nota.

`GET /api/vinculos/candidatos?q=` → `200` con un array de `vinculado` (sin el `id` del
vínculo: todavía no hay vínculo). Es el buscador del selector, y **no es el de RF-X1**:
acá sí entran los movimientos, porque RF-N7 nombra a la transacción como uno de los tres
destinos posibles.

- **Sin `q` devuelve lo último de cada tipo** —hasta 5 y 5 y 5—, no una lista vacía: el
  caso común es vincular la nota que estoy escribiendo con la tarea que acabo de anotar
  o el gasto que acabo de cargar.
- Las notas las busca FTS5; las tareas y los movimientos, un filtro en JS que ignora
  acentos (`src/busqueda/coincidencias.ts`). En SQL no se puede: `like` no ignora
  acentos y el `lower()` de SQLite solo entiende ASCII.
- Excluir la entidad desde la que se está vinculando y las ya vinculadas es cosa del
  front, que ya tiene las dos listas.

`POST /api/vinculos` — los dos extremos, en el orden en que los ve la pantalla que lo
pide:

```ts
const vinculoNuevoSchema = z.object({
  origen: referenciaSchema,
  destino: referenciaSchema,
})
```

Devuelve el vínculo **visto desde `origen`**, es decir con `destino` del otro lado, que
es lo que la pantalla tiene que agregar a su lista.

| Código | Cuándo |
|---|---|
| `201` | El vínculo se creó |
| `200` | Ya existía, y devuelve ese. **Vincular dos veces lo mismo no es un error**: para el usuario tocar dos veces el mismo resultado no es una falla que haya que contarle |
| `400` | `{ error: 'Vínculo inválido' \| 'No se puede vincular algo consigo mismo' \| 'La entidad no existe' \| 'Filtros inválidos' \| 'Id inválido' }` |
| `204` | Sin cuerpo (`DELETE`) |
| `404` | `{ error: 'No encontrado' }` (`DELETE` de un vínculo que ya no está) |

### Búsqueda global (RF-X1)

`GET /api/busqueda?q=` → `200`. **Notas y tareas, no movimientos** (alcance §5.6): un
gasto no se busca por texto sino por mes, cuenta y categoría, que es lo que hace el
listado de finanzas.

```ts
const resultadosSchema = z.object({
  q: z.string(),
  notas: z.array(notaEnListaSchema), // con el extracto de FTS5
  tareas: z.array(tareaSchema),
})
```

- Las notas salen del mismo índice FTS5 de RF-N5, con el mismo extracto resaltado, y
  **alcanzan a las archivadas** (RF-N6). Las tareas se filtran en JS ignorando acentos.
- Las tareas vienen con **lo pendiente antes que lo hecho** y, dentro de cada montón, lo
  que vence primero. Las notas, por relevancia.
- Tope de 20 por tipo.
- **Una `q` vacía devuelve las dos listas vacías**, no todo: es lo contrario del listado
  de notas, donde "sin filtro" significa "todo". Acá no hay nada que mostrar de entrada.

### Export (RF-X3)

Las dos rutas son `GET` y **se piden con un link, no con `fetch`**: la cookie la adjunta
el navegador y la descarga la maneja él. Un `fetch` obligaría a armar un Blob y un
`<a download>` sintético para terminar en el mismo lugar.

`GET /api/export/json` → `200`, `application/json`, con
`Content-Disposition: attachment; filename="personal-YYYY-MM-DD.json"` (la fecha, en
Córdoba). Es la base entera: las ocho tablas con los nombres de la API —no los de las
columnas— y las relaciones por id. Sale indentado a propósito: existe para poder leerlo
y versionarlo en otro lado.

```ts
{
  version: 1,
  generadoEn: '2026-08-31T18:00:00.000Z',
  notas: [{ id, titulo, contenido, creadaEn, modificadaEn, archivada, tags: ['casa'] }],
  tags: [{ id, nombre, color }],
  tareas: [{ id, titulo, descripcion, fecha, completadaEn, creadaEn }],
  cuentas: [{ id, nombre, tipo, activa }],
  categorias: [{ id, nombre, tipo, color }],
  movimientos: [{ id, monto, fecha, descripcion, reintegro, cuentaId, categoriaId }],
  vinculos: [{ id, origen: { tipo, id }, destino: { tipo, id }, creadoEn }],
}
```

Los montos van en **centavos**, como en la base: convertirlos a pesos metería un float
en el único archivo que existe para no perder nada (RNF-D1).

`GET /api/export/notas.zip` → `200`, `application/zip`, con
`filename="notas-YYYY-MM-DD.zip"`. Un `.md` por nota, con frontmatter YAML y el Markdown
tal como está guardado. **Van también las archivadas**: un export parcial no sirve de
backup, que es para lo que uno lo baja.

El nombre de archivo lleva el id adelante (`0007-mudanza.md`) y no es decorativo: dos
notas pueden llamarse igual —o no tener título, que con autoguardado es el estado normal
de una nota recién empezada— y dos archivos con el mismo nombre en un ZIP es un archivo
pisado.

> **El ZIP se arma a mano** (`src/export/zip.ts`), sin dependencia y sin comprimir: son
> tres estructuras de campos fijos, entran en cien líneas y el formato no va a cambiar
> (stack.md §7, pregunta 3).

## Docker

El repo trae su [`Dockerfile`](Dockerfile). Se construye fuera de la Pi; ahí solo se
levanta. **No hay paso de build**: Node ejecuta los `.ts` directamente.

```bash
docker build -t personal-api .
```

Tres cosas que hay que respetar al correrlo:

| Qué | Por qué |
|---|---|
| `HOST=0.0.0.0` | Con el default `127.0.0.1` el proceso solo se escucha a sí mismo y nginx no lo alcanza. Ahí dentro `0.0.0.0` no expone nada: es el namespace del contenedor |
| El volumen de datos, del uid **1000** | El contenedor corre como el usuario `node`. Sin eso no puede escribir el WAL |
| `PASSWORD_HASH` y `SESSION_SECRET` por variable de entorno | No están en la imagen y sin ellos el proceso no arranca (RNF-S2) |

La imagen del front (`personal-web`) es un nginx que sirve el bundle y proxea `/api`
hasta acá; su `nginx.conf` busca el host `api`, que tiene que resolver al arrancar.

## Red

Se entra por IP: la de la LAN estando en casa, la de la tailnet estando afuera. **Sin
dominio y sin HTTPS** (RNF-S4), y por eso `COOKIE_SECURE` va en `false`.

El router no hace port forwarding, así que nada de esto se expone a internet (RNF-S1).
Pero dentro de casa **cualquier dispositivo del wifi llega al puerto**: la contraseña
única no es una segunda capa sobre la tailnet, es la barrera.
