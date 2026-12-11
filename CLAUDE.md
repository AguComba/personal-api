# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Backend del proyecto personal: una app de **finanzas personales** self-hosted en una Raspberry Pi de la red de casa, **un solo usuario**, accesible por IP en la LAN y por Tailscale cuando se está afuera. Nació reemplazando notas, finanzas, calendario/tareas y pomodoro; en la etapa 6 se retiró todo lo que no era finanzas, porque era lo único que se usaba.

El proyecto se escribe en español: código, comentarios, commits y documentación.

## Documentación

Vive en `../documentacion/` (fuera de este repo). **`stack.md` es la fuente de verdad del stack**: si el alcance o el plan de implementación dicen otra cosa, manda stack.md.

| Archivo | Cuándo leerlo |
|---|---|
| `stack.md` | Antes de tocar cualquier decisión de tecnología, versión o dependencia |
| `sistema-de-diseno.md` | Solo por §3.3: `category.color` guarda uno de 8 slugs, no un hex |
| `alcance-proyecto-personal.md` | Modelo de datos (§4), requerimientos RF/RNF (§5, §7) y qué está fuera de alcance (§6) |
| `plan-de-implementacion.md` | En qué etapa estamos y qué bloquea qué |
| `historias-de-usuario.md` | Las HU, una por requerimiento funcional |

Estado actual: **etapa 6** (retiro y rediseño). Quedan `GET /api/health`, las tres de `/api/auth`, las veinte de `/api/finanzas` —con `tendencia` y `ritmo`, que llegaron para el tablero, y `ahorros`, que llegó con los fondos en dólares (RF-F11)— y `GET /api/export/json`. Notas, tags, tareas, vínculos y la búsqueda global se borraron, y la migración `0006_retirar_modulos` hace el DROP de sus tablas.

La home del front (el tablero) **no tiene endpoint propio**: se arma con `rapido`, `resumen`, `ritmo` y `movimientos`, que ya existían o son reusables. Un `/api/home` devolvería lo mismo y habría que acordarse de invalidarlo.

**La CLI de `../cli/` consume `/api/finanzas` por HTTP**: `resumen`, `comparativa`, `movimientos` (sin `q`, con el mes en curso por defecto), `ahorros`, `cuentas` y `categorias`. Cambiar la forma de esas respuestas rompe la CLI y la skill `finanzas`.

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

Se testea solo la lógica de finanzas y fechas (alcance §6) más `src/auth/`; no hay E2E. Fuera de eso, nada que toque la base se testea. El `--passWithNoTests` quedó de cuando no había ninguno.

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

## Finanzas (`src/finanzas/`)

`rutas.ts` valida y traduce a HTTP; `datos.ts` es todo lo que toca la base y no ve un `req` ni un `res`. El driver es síncrono, así que las consultas se cierran con `.all()` / `.get()` / `.run()` y las transacciones son transacciones de verdad, sin await de por medio. Hay una capa más: **`dinero.ts`, `resumen.ts`, `tendencia.ts`, `ritmo.ts` y `busqueda.ts` son puros y son los que se testean** (más `../dominio/fechas.ts`). No es una preferencia de estilo: la regla del proyecto dice que se testea la lógica de finanzas y fechas, así que todo lo que tiene un caso borde silencioso se escribe donde se pueda probar sin abrir la base.

Seis cosas que no son obvias y que se rompen si se tocan de memoria:

- **`transaction.amount` es siempre positivo y el signo lo da `category.kind`.** Un monto con signo duplicaría el tipo y dejaría existir un egreso positivo, un estado contradictorio que ninguna validación barata detecta. El `-` lo dibuja el front. La única vuelta es `transaction.refund`: un reintegro va en la categoría de egreso que devuelve y **resta de ella** en vez de contar como ingreso. Solo se acepta en categorías de egreso, y `totalesPorCategoria` suma neto, así que una categoría puede cerrar un mes en negativo.
- **`aCentavos` es aritmética entera, nunca `parseFloat(x) * 100`** — que para `'19.99'` da 1998.9999999999998. Y con más de dos decimales devuelve `null` en vez de redondear: decidir por el usuario cuánto gastó es peor que rechazarle el número. `formatearMonto` vive ahí aunque ninguna ruta lo use: es la definición de la unidad y el front lo copia.
- **El instante entra como parámetro en `dominio/fechas.ts` (y en `armarRitmo`), nunca `new Date()` adentro.** Es lo único que hace probable el caso que importa: a las 22:30 del 31 de agosto en Córdoba, UTC ya está en septiembre, y tomar la fecha en UTC manda el gasto al mes que no es. Las rutas son las que llaman a `fechaCivil(new Date())`.
- **La cuenta por defecto y las categorías recientes de RF-F2 se derivan, no se guardan.** No hay columna `esPorDefecto`: una columna hay que acordarse de cambiarla y termina no coincidiendo con la cuenta que se usa. "La última usada" es `max(id)` y **no `max(date)`** — `transaction` no tiene `created_at`, y cargar un gasto con fecha vieja no debería cambiar lo que se ofrece.
- **Con `foreign_keys = ON` no se deja fallar a la FK: se cuenta antes, dentro de la misma transacción.** Una FK que revienta sale como 500 genérico; lo que hay que devolver es el 409 con cuántos movimientos hay. Una cuenta con historia se desactiva (`active` existe justo para eso) y una categoría con historia se borra reasignando sus movimientos a otra **del mismo tipo**, que es lo que hace falta para fusionar dos duplicadas.
- **`category.kind` es inmutable en el `PATCH`.** Darlo vuelta con movimientos cargados daría vuelta el signo de meses ya cerrados y el balance del mes pasado cambiaría solo.

`totalesPorCategoria` es lo único que hace SQL del resumen: agrupa y suma. Los porcentajes, el balance y la unión de las categorías de dos meses los arma `resumen.ts`, porque ahí están los casos que fallan callados —dividir por cero cuando el mes anterior no tuvo esa categoría, un mes vacío devolviendo `NaN`—. Replicar el `GROUP BY` en JS, en cambio, obligaría a traer todas las filas del mes.

**Tendencia y ritmo siguen el mismo reparto.** `totalesPorMes` agrupa por mes y tipo y `armarTendencia` completa con ceros los meses vacíos —un mes sin gastos es un dato, no un hueco que corra las barras—. `egresosPorDia` trae el neto de cada día y `armarRitmo` lo acumula y decide el corte: hoy en el mes en curso, el último día en uno cerrado. Las dos usan `montoNeto`, la misma regla de reintegros que `totalesPorCategoria`.

**La búsqueda (`?q=` en `/movimientos`) filtra en JS**, con `busqueda.ts`: el `LIKE` de SQLite solo ignora mayúsculas en ASCII y no sabe de acentos, y "cafe" tiene que encontrar "Café". Busca en descripción, categoría y cuenta, exige todas las palabras y, sin mes, corta en 200. Sin `q` el listado se comporta como siempre, que es de lo que depende la CLI.

Las agregaciones van con el **query builder** y no con el template `sql` crudo: `transaction` es palabra reservada de SQL y el builder la cita solo.

`POST /api/finanzas/semilla` crea el set inicial y es idempotente. No va como `INSERT` en una migración —una migración es esquema, no se puede repetir ni deshacer— ni al arrancar el proceso, que recrearía lo que se borró a propósito.

## Export (`src/export/`)

RF-X3 y el principio P5: los datos son míos y portables. Una ruta `GET`, pensada para pedirse **con un link y no con `fetch`** — la cookie la adjunta el navegador y la descarga la maneja él.

`datos.ts` vuelca cuentas, categorías y movimientos con los **nombres de la API**, no los de las columnas. Los montos siguen en centavos (RNF-D1): pasarlos a pesos metería un float en el único archivo que existe para no perder nada. El archivo lleva `version: 2`; la 1 traía también notas, tags, tareas y vínculos.

## Fechas civiles (`src/dominio/fechas.ts`)

`transaction.date` guarda una fecha civil —`YYYY-MM-DD`, no un instante—. Las funciones que la cortan por mes viven en `dominio/`, al lado de `colores.ts`: subieron ahí cuando tareas también las usaba, y quedaron después de su retiro.

**El instante entra como parámetro, nunca `new Date()` adentro.** Las rutas son las que llaman a `fechaCivil(new Date())`. Es lo único que hace probable el caso que importa: a las 22:30 del 31 de agosto en Córdoba, UTC ya está en septiembre.

No hay `date-fns` en el backend (en el front sí) y no hace falta: `Intl` ya trae la base de zonas horarias y esto son cinco funciones (stack.md §7, pregunta 3).

## SQLite, Drizzle y datos

- `src/db/index.ts` abre la conexión y exporta el singleton `db` (Drizzle) y el `sqlite` crudo. **Los cuatro pragmas se aplican ahí, antes de cualquier query** — `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL`. Sin `foreign_keys = ON` las FK del schema son decorativas y SQLite no avisa.
- `src/db/schema.ts` tiene el modelo de finanzas: `account`, `category` y `transaction`. Las otras cinco tablas (y `note_fts`) se borraron con la `0006`.
- `src/db/migrar.ts` expone `migrarDb()`, que `src/index.ts` llama **antes del `listen()`**. No hay paso de migración en el deploy.
- `drizzle/` son las migraciones generadas y **se commitean**. Biome las ignora a propósito: las escribe drizzle-kit y reformatearlas rompe el lint en cada `db:generate`.

El schema se cambia siempre en el `.ts` y después `pnpm db:generate`; nunca al revés ni editando una migración ya aplicada.

**Enums**: `account.type` y `category.kind` van como `text({ enum: [...] })`. Un `enum` de TS no compila acá (`erasableSyntaxOnly`) y además Drizzle no emite `CHECK`: la restricción es de tipos, no de la base.

**Migraciones editadas a mano.** La `0002` (FTS5 de notas) se escribió con `drizzle-kit generate --custom`, y la `0006` se generó y después se editó: drizzle-kit no conocía `note_fts` ni sus triggers, y además había que ordenar los DROP (triggers y FTS primero, tablas hijas antes que padres). Las dos quedan en el historial porque `__drizzle_migrations` las tiene registradas: no se borran.

**Convenciones de datos** (alcance §4):

- Los montos son **enteros en centavos**. Nunca `float`.
- Las fechas son texto ISO 8601, timezone fija `America/Argentina/Cordoba`.
- Los borrados son físicos.

## El README es el contrato con `web/`

Los tipos no se comparten por código: el front **copia a mano** los esquemas Zod. Por eso toda ruta nueva se documenta en `README.md` en el mismo cambio que la agrega.

## Dependencias

Antes de instalar cualquier cosa que no esté en `stack.md`, las cuatro preguntas de su §7: ¿resuelve un RF/RNF o es comodidad?, ¿cuánto suma a la RAM (RNF-2: < 200 MB)?, ¿se escribe en menos de 100 líneas propias?, ¿sobrevive a que su autor la abandone?

`stack.md` §6 lista lo ya descartado con su motivo — TypeORM, Prisma, Kysely, Fastify, Hono, NestJS, Postgres, Meilisearch. No se reabre ninguna sin un motivo nuevo.

`pnpm-workspace.yaml` **no es un monorepo**: existe solo porque desde pnpm 11 es el lugar de `allowBuilds`, que habilita los scripts de instalación de `better-sqlite3` (binding nativo) y `esbuild`. Sin eso, `better-sqlite3` queda inservible.

Lint y formato son **Biome**, no ESLint ni Prettier: comillas simples, sin punto y coma, ancho 100.
