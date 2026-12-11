# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Backend del proyecto personal: una app self-hosted en una Raspberry Pi de la red de casa, **un solo usuario**, accesible por IP en la LAN y por Tailscale cuando se está afuera. Reemplaza notas, finanzas, calendario/tareas y pomodoro con un modelo de datos común.

El proyecto se escribe en español: código, comentarios, commits y documentación.

## Documentación

Vive en `../documentacion/` (fuera de este repo). **`stack.md` es la fuente de verdad del stack**: si el alcance o el plan de implementación dicen otra cosa, manda stack.md.

| Archivo | Cuándo leerlo |
|---|---|
| `stack.md` | Antes de tocar cualquier decisión de tecnología, versión o dependencia |
| `sistema-de-diseno.md` | Solo por §3.3: `tag.color` y `category.color` guardan uno de 8 slugs, no un hex |
| `alcance-proyecto-personal.md` | Modelo de datos (§4), requerimientos RF/RNF (§5, §7) y qué está fuera de alcance (§6) |
| `plan-de-implementacion.md` | En qué etapa estamos y qué bloquea qué |
| `historias-de-usuario.md` | Las 28 HU, una por requerimiento funcional |

Estado actual: **etapa 5** (cruces). A `GET /api/health`, las tres de `/api/auth`, las cinco de `/api/notas`, `GET /api/tags`, las diecisiete de `/api/finanzas` y las seis de `/api/tareas` se sumaron las cuatro de `/api/vinculos`, `GET /api/busqueda` y las dos de `/api/export`. La tabla `link` dejó de estar sin usar.

La home ("Hoy", HU-H1 a H5) **no tiene endpoint propio**: se arma en el front con la agenda, el resumen del mes y el listado de notas, que ya existían. Un `/api/home` sería una cuarta consulta que devuelve lo mismo que las tres, y habría que acordarse de invalidarla cuando cambia cualquiera de ellas.

## Comandos

```bash
pnpm dev                                   # node --watch, sin build
pnpm start                                 # lo mismo sin watch (lo que corre el contenedor)
pnpm db:generate                           # migración a partir de src/db/schema.ts
pnpm typecheck                             # tsc --noEmit
pnpm lint                                  # biome check .
pnpm format                                # biome check --write .
pnpm test                                  # vitest run --passWithNoTests
pnpm vitest run tests/auth/sesion.test.ts -t "nombre"   # un solo test
```

Node 24 y pnpm 11, fijados en `mise.toml` y `.nvmrc`.

Los tests viven en **`tests/`, espejando la estructura de `src/`** (`src/auth/sesion.ts` → `tests/auth/sesion.test.ts`), no al lado del fuente: `src/` se lee como el mapa de lo que la app hace, y los tests intercalados lo tapan. `tests/` está en el `include` del `tsconfig.json`, así que el typecheck también los cubre.

Se testea solo la lógica de finanzas y fechas (alcance §6) más `src/auth/`; no hay E2E. "Fechas" incluye a `src/tareas/agenda.ts`, que es donde cae el corte del día de RF-T3. El `--passWithNoTests` quedó de cuando no había ninguno.

La excepción que ya había abierto `consultas-fts.ts` —**lógica pura donde un caso borde no da un resultado distinto sino uno roto o invisible**— es la que cubre lo que sumó la etapa 5: `vinculos/vinculos.ts` (un par mal ordenado duplica el vínculo), `busqueda/coincidencias.ts` (un acento hace que algo no aparezca) y `export/` (un offset mal deja un ZIP que se descarga bien y no abre). Fuera de eso, nada que toque la base se testea.

## El backend no tiene paso de build

Node 24 ejecuta los `.ts` directamente por type stripping nativo. Es la restricción que más condiciona cómo se escribe el código acá:

- Los imports relativos llevan **extensión `.ts` explícita** (`import { createApp } from './app.ts'`).
- `erasableSyntaxOnly` está activo: **nada de enums, namespaces ni decoradores**. Es sintaxis que el runtime no puede borrar y rompería en producción.
- `verbatimModuleSyntax` está activo: los imports de tipos van con `import type`.
- `tsc` es únicamente el typecheck (`noEmit`). La imagen no compila nada: copia `src/` y arranca con `node src/index.ts`.

Si algún día el type stripping falla en la Pi, el fallback es agregar `tsc` al `Dockerfile` — y por eso ninguna decisión del stack depende de tener un build.

## Estructura del servidor

- `createApp()` vive en `src/app.ts`, separado del `listen()` de `src/index.ts`. La app se puede montar en un test sin abrir un puerto.
- **Express 5 propaga solo los errores de handlers `async`**: no hace falta envolverlos en try/catch ni en un wrapper.
- **Este proceso no sirve el frontend.** De eso se encarga el nginx de la imagen `personal-web`, que además le proxea `/api` acá. El 404 final en JSON es correcto: no hay que agregarle ningún catch-all de SPA.
- La imagen se llama `personal-api`, no `api`: la carpeta está dentro de `personal/`, la imagen publicada no.

## Docker

El repo trae su `Dockerfile`. Dos etapas sobre la misma base (`node:24-slim`): `deps` instala las dependencias de producción —incluye `python3`, `make` y `g++` por si `better-sqlite3` no encuentra prebuild arm64 y tiene que compilar—, y `runtime` copia ese `node_modules` más `src/` y `drizzle/`. Cambiar de base entre etapas rompería la compatibilidad de glibc.

- **No hay paso de build**: el `CMD` es `node src/index.ts`, directo, sin pnpm de por medio para que el `SIGTERM` llegue al proceso y alcance a checkpointear el WAL.
- Corre como usuario `node` (uid 1000). **El directorio de datos que se monte desde el host tiene que ser de ese uid** o no se puede escribir el WAL.
- `HOST` tiene que ser `0.0.0.0` en el contenedor: con el default `127.0.0.1` el proceso solo se escucha a sí mismo y nginx no lo alcanza.
- `.dockerignore` deja afuera `.env`, `data/` y los `.sqlite`: son estado y secretos, no pueden terminar horneados en una imagen.

## Configuración

`src/env.ts` valida `process.env` con Zod y hace `process.exit(1)` si falta o sobra algo. Toda variable nueva se agrega ahí **y** a `.env.example`.

`HOST` es `127.0.0.1` por defecto, que es lo correcto corriendo el backend a mano. En el contenedor va en `0.0.0.0`, que ahí no expone nada: es dentro del namespace de red del contenedor, sin ninguna interfaz del host. Quién puede llegar lo decide en qué interfaz se publica el puerto de nginx, y hacia internet no se expone nada porque el router no hace port forwarding (RNF-S1).

`PASSWORD_HASH` y `SESSION_SECRET` **no tienen default a propósito**: sin ellos el proceso muere al arrancar. Un default silencioso dejaría el backend abierto, que es exactamente lo que la autenticación viene a cerrar.

## Autenticación

**RNF-S2 cambió, y después cambió el contexto.** La contraseña única dejó de ser la segunda capa sobre la tailnet: en casa no hay tailnet, así que **es la única barrera**. Cualquier dispositivo del wifi llega al puerto. Sigue sin haber usuarios, roles, registro ni recuperación, pero el freno de fuerza bruta de `rutas.ts` no es un extra.

Todo vive en `src/auth/` y **no usa ninguna dependencia**: `node:crypto` alcanza (stack.md §7, pregunta 3). No entran `express-session`, `cookie-parser`, `passport`, `jose`, `bcrypt` ni `argon2`.

- `password.ts` — `scrypt` con los parámetros embebidos en el hash (`scrypt$N$r$p$salt$hash`), así subirlos mañana no invalida el hash de hoy. Comparación con `timingSafeEqual`.
- `sesion.ts` — la sesión **no tiene estado**: la cookie es su propio vencimiento firmado con HMAC-SHA256. No hay tabla de sesiones y no hace falta ninguna. Revocar todo = rotar `SESSION_SECRET` y reiniciar.
- `requerir-sesion.ts` — va montado en `src/app.ts` como `app.use('/api', requerirSesion)` **después** de las rutas públicas. Es lo que hace que **toda ruta nueva de `/api` nazca protegida sin acordarse de nada**. Lo público (health, `/api/auth/*`) se registra arriba de esa línea; lo demás, abajo.
- El guard se monta en `/api` porque es el prefijo que nginx proxea hasta acá.
- `rutas.ts` — el freno a la fuerza bruta es un contador global en memoria. Global porque hay un solo usuario; en memoria porque perderlo en un reinicio no vale una tabla.

`password.ts` y `sesion.ts` son la excepción a "se testea solo finanzas y fechas": son lógica pura y el único punto donde un bug silencioso deja el backend abierto sin que se note probando a mano.

## Notas (`src/notas/`)

`rutas.ts` valida y traduce a HTTP; `datos.ts` es todo lo que toca la base y no ve un `req` ni un `res`. El driver es síncrono, así que las consultas se cierran con `.all()` / `.get()` / `.run()` y las transacciones son transacciones de verdad, sin await de por medio.

Tres cosas que no son obvias:

- **`consultas-fts.ts` es la única pieza del módulo que se testea.** Lo que se escribe en el buscador no puede llegar crudo al `MATCH`: `AND`, `NEAR`, `columna:` y las comillas son sintaxis de FTS5, y un carácter suelto hace que SQLite **falle**, no que no encuentre nada. La defensa es partir por todo lo que no sea letra o número, así ningún carácter con significado sobrevive y cada token se puede encomillar sin escapar. Es lógica pura donde un caso borde rompe la pantalla entera.
- **El `PATCH` es parcial de verdad**: lo que no viene en el cuerpo no se toca. Es lo que permite que el autoguardado del front mande solo `contenido` cada vez que se deja de escribir, sin pisar los tags ni el archivado. Un `PUT` que reemplace la nota entera los borraría.
- **Buscar ignora el archivado.** RF-N6 dice que archivar saca del listado pero que la nota sigue siendo buscable: con `q` se busca en todas y cada resultado dice si está archivada.

Los tags no tienen ABM: se crean al vuelo con la nota, se normalizan a minúscula y **el que se queda sin ninguna nota se borra solo**. El color nunca lo elige nadie — sale de `colorPorNombre()`, que es estable, así que el mismo nombre cae siempre en el mismo color sin consultar los que ya existen.

## Finanzas (`src/finanzas/`)

El mismo reparto que notas —`rutas.ts` valida y traduce a HTTP, `datos.ts` es todo lo que toca la base—, pero acá hay una capa más: **`dinero.ts`, `fechas.ts` y `resumen.ts` son puros y son los que se testean**. No es una preferencia de estilo: la regla del proyecto dice que se testea la lógica de finanzas y fechas, así que todo lo que tiene un caso borde silencioso se escribe donde se pueda probar sin abrir la base.

Seis cosas que no son obvias y que se rompen si se tocan de memoria:

- **`transaction.amount` es siempre positivo y el signo lo da `category.kind`.** Un monto con signo duplicaría el tipo y dejaría existir un egreso positivo, un estado contradictorio que ninguna validación barata detecta. El `-` lo dibuja el front. La única vuelta es `transaction.refund`: un reintegro va en la categoría de egreso que devuelve y **resta de ella** en vez de contar como ingreso. Solo se acepta en categorías de egreso, y `totalesPorCategoria` suma neto, así que una categoría puede cerrar un mes en negativo.
- **`aCentavos` es aritmética entera, nunca `parseFloat(x) * 100`** — que para `'19.99'` da 1998.9999999999998. Y con más de dos decimales devuelve `null` en vez de redondear: decidir por el usuario cuánto gastó es peor que rechazarle el número. `formatearMonto` vive ahí aunque ninguna ruta lo use: es la definición de la unidad y el front lo copia.
- **El instante entra como parámetro en `fechas.ts`, nunca `new Date()` adentro.** Es lo único que hace probable el caso que importa: a las 22:30 del 31 de agosto en Córdoba, UTC ya está en septiembre, y tomar la fecha en UTC manda el gasto al mes que no es. Las rutas son las que llaman a `fechaCivil(new Date())`.
- **La cuenta por defecto y las categorías recientes de RF-F2 se derivan, no se guardan.** No hay columna `esPorDefecto`: una columna hay que acordarse de cambiarla y termina no coincidiendo con la cuenta que se usa. "La última usada" es `max(id)` y **no `max(date)`** — `transaction` no tiene `created_at`, y cargar un gasto con fecha vieja no debería cambiar lo que se ofrece.
- **Con `foreign_keys = ON` no se deja fallar a la FK: se cuenta antes, dentro de la misma transacción.** Una FK que revienta sale como 500 genérico; lo que hay que devolver es el 409 con cuántos movimientos hay. Una cuenta con historia se desactiva (`active` existe justo para eso) y una categoría con historia se borra reasignando sus movimientos a otra **del mismo tipo**, que es lo que hace falta para fusionar dos duplicadas.
- **`category.kind` es inmutable en el `PATCH`.** Darlo vuelta con movimientos cargados daría vuelta el signo de meses ya cerrados y el balance del mes pasado cambiaría solo.

`totalesPorCategoria` es lo único que hace SQL del resumen: agrupa y suma. Los porcentajes, el balance y la unión de las categorías de dos meses los arma `resumen.ts`, porque ahí están los casos que fallan callados —dividir por cero cuando el mes anterior no tuvo esa categoría, un mes vacío devolviendo `NaN`—. Replicar el `GROUP BY` en JS, en cambio, obligaría a traer todas las filas del mes.

Las agregaciones van con el **query builder** y no con el template `sql` crudo: `transaction` es palabra reservada de SQL y el builder la cita solo.

`POST /api/finanzas/semilla` crea el set inicial y es idempotente. No va como `INSERT` en una migración —una migración es esquema, no se puede repetir ni deshacer— ni al arrancar el proceso, que recrearía lo que se borró a propósito.

## Tareas (`src/tareas/`)

El mismo reparto que notas y finanzas —`rutas.ts` valida y traduce a HTTP, `datos.ts` es todo lo que toca la base—, con una tercera pieza pura: **`agenda.ts` es la que se testea**.

**Una sola entidad para tareas y eventos** (alcance §4): con `fecha` la tarea cae en el calendario, sin ella, en los pendientes. No hay tabla de eventos, ni recurrencia, ni subtareas, ni prioridades, ni hora (§5.3).

Cuatro cosas que no son obvias y que se rompen si se tocan de memoria:

- **La consulta de la agenda trae de más y el corte fino lo hace `armarAgenda`.** SQL pide las pendientes y todo lo completado desde ayer; recién en JS se decide qué es "completada hoy". No se puede cortar en SQL: `completed_at` es un instante en UTC y el día civil de Córdoba empieza tres horas más tarde, así que lo completado después de las 21 quedaría afuera y desaparecería de la pantalla en el acto — justo cuando hace falta poder revertirlo (RF-T2).
- **"Vencida" es `fecha < hoy`, nunca `<=`.** Una tarea vence al terminar el día, no al empezar: la de hoy va en su propio montón.
- **`completada` llega como booleano y el `completed_at` lo pone el servidor.** Si el instante lo mandara el cliente, el reloj del celular decidiría en qué día cae la tarea completada.
- **El borrado es físico.** RNF-D3 nombra a las tareas junto a las notas, pero el modelo de §4 no le dio a `task` ninguna columna donde archivar: lo que una tarea tiene es `completed_at`, que es el estado que se revierte. Si alguna vez hace falta archivar, es una columna y una migración.

`descripcion` y `fecha` aceptan `null` en el `PATCH` porque vaciarlas es una edición válida: `fecha: null` devuelve la tarea a los pendientes sin fecha, y mandar una fecha nueva es todo lo que hace falta para reprogramarla (RF-T5). Por eso se distingue `undefined` de `null`.

## Vínculos (`src/vinculos/`)

Es lo que la etapa 5 vino a construir: la tabla `link` deja de estar sin usar y los cuatro módulos pasan a ser una aplicación (alcance §1). El reparto es el de siempre —`rutas.ts` valida y traduce a HTTP, `datos.ts` toca la base— con una tercera pieza pura, `vinculos.ts`, que es la que se testea.

**Un vínculo no tiene dirección.** `link` guarda un origen y un destino porque una tabla necesita dos columnas; para la UI la relación es una sola y se ve desde los dos lados (RF-X2). Todo el módulo existe para que eso sea cierto en la base y no una convención que se cumpla a veces.

Cuatro cosas que no son obvias y que se rompen si se tocan de memoria:

- **El par se guarda ordenado** (`ordenarPar`: por tipo y después por id) y de ahí sale el índice único `link_par_idx` que trajo la migración `0004`. Sin ese orden, vincular la nota 3 con la tarea 7 y después al revés serían dos filas distintas para SQLite y el índice no podría verlo, aunque en pantalla sea un solo vínculo.
- **`link` no tiene foreign keys y no puede tenerlas**: apunta a tres tablas. Las consecuencias son dos y las dos están escritas en el código: que el otro extremo exista se verifica al crear, dentro de la transacción, y **los tres módulos llaman a `borrarVinculosDe` desde su propio borrado**. Sin eso quedan vínculos apuntando a un id que SQLite va a reusar, y el vínculo reaparece en otra entidad.
- **Vincular lo ya vinculado devuelve `200` con el que existía, no un `409`.** Tocar dos veces el mismo resultado no es una falla que haya que contarle a nadie; el `onConflictDoNothing` contra el índice único es lo que evita la segunda fila.
- **Lo que viaja del otro lado no es la entidad completa** sino `Vinculado`: lo justo para dibujar una fila y llegar a su pantalla. Un vínculo se lee de reojo, y traer el contenido de la nota o los joins del movimiento sería pagar tres detalles enteros por cada fila de una lista.

`buscarCandidatos` es el buscador del selector y **no es el de RF-X1**: acá sí entran los movimientos, porque RF-N7 nombra a la transacción. Sin texto devuelve lo último de cada tipo, que es el caso común —vincular con lo que acabo de anotar—, y no una lista vacía.

## Búsqueda global (`src/busqueda/`)

RF-X1, sobre notas y tareas. Los movimientos no entran (alcance §5.6): un gasto no se busca por texto sino por mes, cuenta y categoría.

**Las notas las busca FTS5 y las tareas, un filtro en JS.** No es inconsistencia: un segundo índice FTS5 con sus tres triggers es mucho esquema para unos títulos cortos de un solo usuario. Lo que sí hace falta es que las dos búsquedas se comporten igual, y en SQL eso no se puede — `like` no ignora acentos y el `lower()` de SQLite solo entiende ASCII, así que `LIKE '%cafe%'` no encuentra "Café". De ahí `coincidencias.ts`, que es puro y se testea.

**Una `q` vacía devuelve las dos listas vacías**, no todo. Es lo contrario del listado de notas, donde "sin filtro" significa "todo": en un buscador global no hay una lista de entrada que mostrar.

## Export (`src/export/`)

RF-X3 y el principio P5: los datos son míos y portables. Dos rutas `GET`, pensadas para pedirse **con un link y no con `fetch`** — la cookie la adjunta el navegador y la descarga la maneja él.

- `datos.ts` vuelca la base con los **nombres de la API**, no los de las columnas: que adentro se llame `due_date` es detalle de SQLite. Los montos siguen en centavos (RNF-D1): pasarlos a pesos metería un float en el único archivo que existe para no perder nada.
- `markdown.ts` es puro. **El nombre de archivo lleva el id adelante** (`0007-mudanza.md`) porque dos notas pueden llamarse igual —o no tener título, que con autoguardado es el estado normal de una recién empezada— y dos nombres iguales en un ZIP son un archivo pisado.
- `zip.ts` **arma el ZIP a mano, sin dependencia y sin comprimir**. Son tres estructuras de campos fijos —encabezado local, directorio central, fin del directorio— en cien líneas, y el formato no va a cambiar: es la pregunta 3 de stack.md §7 contestada. Sin comprimir no hace falta `deflate` ni zip64.
- Las dos rutas exportan **también lo archivado**: un export parcial no sirve de backup, que es para lo que uno lo baja.

## Fechas civiles (`src/dominio/fechas.ts`)

`transaction.date` y `task.due_date` guardan el mismo formato —`YYYY-MM-DD`, una fecha civil y no un instante—, así que las funciones que las cortan por mes son una sola pieza y viven en `dominio/`, al lado de `colores.ts`. Entró con finanzas en la etapa 3 y subió acá al llegar tareas, que si no tendría que importar del módulo de al lado.

**El instante entra como parámetro, nunca `new Date()` adentro.** Las rutas son las que llaman a `fechaCivil(new Date())`. Es lo único que hace probable el caso que importa: a las 22:30 del 31 de agosto en Córdoba, UTC ya está en septiembre.

No hay `date-fns` en el backend (en el front sí) y no hace falta: `Intl` ya trae la base de zonas horarias y esto son cinco funciones (stack.md §7, pregunta 3).

## SQLite, Drizzle y datos

- `src/db/index.ts` abre la conexión y exporta el singleton `db` (Drizzle) y el `sqlite` crudo. **Los cuatro pragmas se aplican ahí, antes de cualquier query** — `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL`. Sin `foreign_keys = ON` las FK del schema son decorativas y SQLite no avisa.
- `src/db/schema.ts` tiene el modelo completo del alcance §4: las 8 tablas, `link` incluida — que se estrenó en la etapa 5.
- `src/db/migrar.ts` expone `migrarDb()`, que `src/index.ts` llama **antes del `listen()`**. No hay paso de migración en el deploy.
- `drizzle/` son las migraciones generadas y **se commitean**. Biome las ignora a propósito: las escribe drizzle-kit y reformatearlas rompe el lint en cada `db:generate`.

El schema se cambia siempre en el `.ts` y después `pnpm db:generate`; nunca al revés ni editando una migración ya aplicada.

**Enums**: `account.type` y `category.kind` van como `text({ enum: [...] })`. Un `enum` de TS no compila acá (`erasableSyntaxOnly`) y además Drizzle no emite `CHECK`: la restricción es de tipos, no de la base.

**FTS5** — `note_fts` vive en `drizzle/0002_notas_fts.sql`, escrita a mano con `drizzle-kit generate --custom`. La tabla virtual y sus triggers **no se declaran en el schema TS**: como el diff se hace contra ese schema, ninguna migración futura intenta corregirlos. Se consulta con el template `sql` de Drizzle.

- Es una tabla de **contenido externo** (`content='note'`): guarda el índice invertido y va a buscar el texto a `note` en vez de duplicarlo. El precio es que la sincronización corre por cuenta nuestra, y de ahí los tres triggers. **El de borrado inserta una fila `'delete'` con los valores viejos**, que es la única forma de sacar algo del índice cuando la fila original ya no está.
- El tokenizador lleva `remove_diacritics 2`: sin eso, buscar "cafe" no encuentra "café" y la búsqueda en español falla la mitad de las veces.
- Si alguna vez el índice queda desfasado, `INSERT INTO note_fts(note_fts) VALUES('rebuild')` lo reconstruye desde `note`.

**`link`** — la tabla de relación genérica (`source_type`, `source_id`, `target_type`, `target_id`) es polimórfica y sin foreign keys, con un índice por cada extremo porque los vínculos se leen en los dos sentidos, y desde la etapa 5 un **índice único sobre los cuatro campos**. Ese índice solo sirve porque el par se guarda ordenado: ver `src/vinculos/`.

**Convenciones de datos** (alcance §4):

- Los montos son **enteros en centavos**. Nunca `float`.
- Las fechas son texto ISO 8601, timezone fija `America/Argentina/Cordoba`.
- Los borrados son físicos, salvo notas y tareas, que usan `archived` / soft delete.

## El README es el contrato con `web/`

Los tipos no se comparten por código: el front **copia a mano** los esquemas Zod. Por eso toda ruta nueva se documenta en `README.md` en el mismo cambio que la agrega.

## Dependencias

Antes de instalar cualquier cosa que no esté en `stack.md`, las cuatro preguntas de su §7: ¿resuelve un RF/RNF o es comodidad?, ¿cuánto suma a la RAM (RNF-2: < 200 MB)?, ¿se escribe en menos de 100 líneas propias?, ¿sobrevive a que su autor la abandone?

`stack.md` §6 lista lo ya descartado con su motivo — TypeORM, Prisma, Kysely, Fastify, Hono, NestJS, Postgres, Meilisearch. No se reabre ninguna sin un motivo nuevo.

`pnpm-workspace.yaml` **no es un monorepo**: existe solo porque desde pnpm 11 es el lugar de `allowBuilds`, que habilita los scripts de instalación de `better-sqlite3` (binding nativo) y `esbuild`. Sin eso, `better-sqlite3` queda inservible.

Lint y formato son **Biome**, no ESLint ni Prettier: comillas simples, sin punto y coma, ancho 100.
