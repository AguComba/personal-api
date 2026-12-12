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
`./data/personal.sqlite`, gitignoreado). El schema del modelo vive en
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
- `COOKIE_SECURE` va en `false` porque la app se sigue sirviendo también por HTTP
  plano (por IP, y la CLI), y ahí una cookie `Secure` se descarta. El HTTPS de la
  etapa 8 convive con eso; pasa a `true` solo si algún día se deja de entrar por IP.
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
| `GET` | `/api/finanzas/movimientos` | cookie | El mes, filtrable por cuenta, categoría y texto |
| `POST` | `/api/finanzas/movimientos` | cookie | Registra un movimiento |
| `GET` | `/api/finanzas/movimientos/:id` | cookie | Un movimiento |
| `PATCH` | `/api/finanzas/movimientos/:id` | cookie | Edita **parcialmente** |
| `DELETE` | `/api/finanzas/movimientos/:id` | cookie | Borra un movimiento |
| `GET` | `/api/finanzas/resumen` | cookie | Totales del mes y desglose por categoría |
| `GET` | `/api/finanzas/comparativa` | cookie | El mes contra el anterior, por categoría |
| `GET` | `/api/finanzas/tendencia` | cookie | Ingresos, egresos y balance de los últimos meses |
| `GET` | `/api/finanzas/ritmo` | cookie | El egreso acumulado día a día, contra el mes anterior |
| `GET` | `/api/export/json` | cookie | Las finanzas enteras, como descarga |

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

### Finanzas (RF-F1 a F11)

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
- **Un movimiento de ahorro va en una categoría de tipo `ahorro` (un fondo) y lleva
  `dolares`**, en centavos de dólar, además de `monto`, que son los pesos que dejaron de
  estar disponibles al comprarlos. Con `reintegro: true` es un **retiro**: los dólares
  salen del fondo y los pesos vuelven. El ahorro **no es un egreso**: no entra en
  `egresos`, en el ritmo ni en el balance; lo descuenta `disponible`. `dolares` es
  obligatorio en ahorro y prohibido en el resto, y `monto` puede ser 0 solo en ahorro (el
  saldo inicial: dólares que ya estaban). No se guarda ninguna cotización.
- **Las fechas son fechas civiles `YYYY-MM-DD`**, no instantes, y los valores por defecto
  (`fecha` de un movimiento, `mes` de un listado) se calculan en
  `America/Argentina/Cordoba` (RNF-D2). A las 22:30 del 31 de agosto acá, en UTC ya es
  septiembre: tomar la fecha en UTC mandaría el gasto al mes que no es.

Las tres entidades — copiar a mano en `web/`:

```ts
const tipoCuentaSchema = z.enum(['efectivo', 'debito', 'credito'])
const tipoCategoriaSchema = z.enum(['ingreso', 'egreso', 'ahorro'])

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
  reintegro: z.boolean(), // true solo en egreso (reintegro) o ahorro (retiro)
  dolares: z.number().nullable(), // centavos de dólar; solo en ahorro, null en el resto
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

**El color de una categoría se elige** en el ABM. Si no se manda, se deriva del nombre con el mismo hash estable de `src/dominio/colores.ts`, así el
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

`GET /api/finanzas/movimientos` → `200`. Cuatro parámetros, todos opcionales:

| Param | Qué hace |
|---|---|
| `mes` | `YYYY-MM`. Por defecto, el mes en curso en Córdoba. **Con `q` y sin `mes`, todo el historial** |
| `cuenta` | Id de cuenta |
| `categoria` | Id de categoría |
| `q` | Texto, hasta 100 caracteres. Busca en la descripción, la categoría y la cuenta, sin distinguir mayúsculas ni acentos, y exige **todas** las palabras |

Una búsqueda sin `mes` devuelve como mucho **200** movimientos. Sin `q`, el comportamiento
es el de siempre: el mes en curso por defecto (la CLI cuenta con eso).

Ordenados por fecha descendente y, dentro del mismo día, por id descendente: lo último
cargado arriba, que es donde se lo busca.

```ts
const movimientoNuevoSchema = z.object({
  monto: z.int().nonnegative().max(999_999_999_99), // centavos; 0 solo en ahorro
  fecha: z.iso.date().optional(), // por defecto, hoy en Córdoba
  descripcion: z.string().trim().max(200).optional(),
  cuentaId: z.int().positive(),
  categoriaId: z.int().positive(),
  reintegro: z.boolean().optional(), // por defecto, false
  dolares: z.int().positive().max(999_999_999_99).nullable().optional(), // solo en ahorro
})

// Todos opcionales: el PATCH es parcial y lo que no viene no se toca.
// `descripcion` acepta null porque vaciarla es una edición válida.
const cambiosMovimientoSchema = z.object({
  monto: z.int().nonnegative().max(999_999_999_99).optional(),
  fecha: z.iso.date().optional(),
  descripcion: z.string().trim().max(200).nullable().optional(),
  cuentaId: z.int().positive().optional(),
  categoriaId: z.int().positive().optional(),
  reintegro: z.boolean().optional(),
  dolares: z.int().positive().max(999_999_999_99).nullable().optional(),
})
```

El `PATCH` valida el estado **resultante**: mover un reintegro a una categoría de ingreso
sin mandar `reintegro: false` también es `400`, y lo mismo mover un aporte a una
categoría que no es de ahorro sin mandar `dolares: null`.

**Un `POST` acepta una cuenta inactiva** a propósito: sirve para cargar un gasto viejo de
una tarjeta ya dada de baja. Lo que no la ofrece son los selectores.

#### Resumen y comparativa (RF-F5, RF-F7)

Los dos toman `?mes=YYYY-MM`, con el mes en curso por defecto.

```ts
const resumenSchema = z.object({
  mes: z.string(),
  ingresos: z.number(),
  egresos: z.number(),
  balance: z.number(), // ingresos - egresos; puede ser negativo. No descuenta el ahorro
  ahorro: z.number(), // pesos que fueron a ahorro, netos de retiros
  disponible: z.number(), // balance - ahorro: lo que sobró y quedó a mano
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
- Las categorías de ahorro aparecen en `categorias` con `tipo: 'ahorro'`, y su porcentaje
  es contra el ahorro del mes, como cualquier otro tipo.
- Un mes sin movimientos devuelve todo en 0 y la lista vacía. Nunca `NaN`.

#### Tendencia y ritmo

`GET /api/finanzas/tendencia?hasta=YYYY-MM&meses=6` → `200`. `hasta` es el mes en curso
por defecto y `meses` va de 2 a 12 (6 por defecto). Un renglón por mes, del más viejo al
más nuevo, **también los meses sin movimientos**, en 0:

```ts
const tendenciaSchema = z.array(
  z.object({
    mes: z.string(), // YYYY-MM
    ingresos: z.number(),
    egresos: z.number(), // neto de reintegros
    balance: z.number(), // ingresos - egresos
    ahorro: z.number(), // neto de retiros, en pesos
    disponible: z.number(), // balance - ahorro
  }),
)
```

`GET /api/finanzas/ritmo?mes=YYYY-MM` → `200`. El egreso neto **acumulado** día a día
del mes y del anterior, para comparar "a la misma altura":

```ts
const ritmoSchema = z.object({
  mes: z.string(),
  mesAnterior: z.string(),
  corte: z.number(), // último día que ya pasó: hoy en el mes en curso, el último en uno cerrado, 0 en uno futuro
  dias: z.array(
    z.object({
      dia: z.number(), // 1 a 31: el largo del más largo de los dos meses
      actual: z.number().nullable(), // null después del corte o si el mes no tiene ese día
      anterior: z.number().nullable(), // null si el mes anterior no tiene ese día
    }),
  ),
  actual: z.number(), // acumulado al corte
  anteriorAlMismoDia: z.number(), // el anterior al mismo día (o a su último, si es más corto)
  anteriorTotal: z.number(), // el mes anterior completo
})
```

#### Ahorros (RF-F11)

`GET /api/finanzas/ahorros?hasta=YYYY-MM&meses=12` → `200`. `hasta` es el mes en curso por
defecto y `meses` va de 2 a 24 (12 por defecto). Todo en **centavos de dólar**, sin
cotización:

```ts
const ahorrosSchema = z.object({
  dolares: z.number(), // el total de todos los fondos, neto de retiros
  fondos: z.array(
    z.object({
      id: z.number(),
      nombre: z.string(),
      color: colorSchema,
      dolares: z.number(),
      dolarPromedio: z.number().nullable(), // centavos de peso por dólar; null sin aportes con pesos o sin saldo
    }),
  ),
  meses: z.array(
    z.object({
      mes: z.string(), // YYYY-MM, del más viejo al más nuevo, también los vacíos
      aportado: z.number(), // neto del mes; negativo si se retiró más de lo que entró
      acumulado: z.number(), // al cierre del mes, contando lo anterior a la ventana
    }),
  ),
})
```

- Los fondos son **todas** las categorías de ahorro, también las que no tienen
  movimientos (en 0), ordenadas por dólares.
- `dolarPromedio` sale solo de los aportes con pesos: el saldo inicial (monto 0) y los
  retiros no cuentan, porque no dicen a cuánto se compró. Con el fondo en 0 es `null`:
  no quedan dólares de los que decir a cuánto se compraron.

#### Códigos

| Código | Cuerpo |
|---|---|
| `200` | La entidad (`GET /:id`, `PATCH`), el array del listado, el resumen, la tendencia, el ritmo o los ahorros |
| `201` | La entidad recién creada (`POST`); `{ cuentas, categorias }` en la semilla |
| `204` | Sin cuerpo (`DELETE`) |
| `400` | `{ error: 'Id inválido' \| 'Filtros inválidos' \| 'Cambios inválidos' \| 'Cuenta inválida' \| 'Categoría inválida' \| 'Movimiento inválido' \| 'La cuenta o la categoría no existe' \| 'La categoría destino no sirve' \| 'Un reintegro va en una categoría de egreso o de ahorro' \| 'Los dólares van en las categorías de ahorro, y solo ahí' \| 'El monto 0 solo vale en un movimiento de ahorro' }` |
| `404` | `{ error: 'No encontrada' }` (cuenta, categoría) / `{ error: 'No encontrado' }` (movimiento) |
| `409` | `{ error, movimientos }` en los borrados con historia; `{ error: 'Ya hay cuentas o categorías' }` en la semilla |

### Export (RF-X3)

La ruta es `GET` y **se pide con un link, no con `fetch`**: la cookie la adjunta el
navegador y la descarga la maneja él. Un `fetch` obligaría a armar un Blob y un
`<a download>` sintético para terminar en el mismo lugar.

`GET /api/export/json` → `200`, `application/json`, con
`Content-Disposition: attachment; filename="finanzas-YYYY-MM-DD.json"` (la fecha, en
Córdoba). Son las tres tablas con los nombres de la API —no los de las columnas— y las
relaciones por id. Sale indentado a propósito: existe para poder leerlo y versionarlo en
otro lado.

```ts
{
  version: 3, // la 2 no tenía ahorros; la 1 traía también notas, tags, tareas y vínculos
  generadoEn: '2026-12-11T18:00:00.000Z',
  cuentas: [{ id, nombre, tipo, activa }],
  categorias: [{ id, nombre, tipo, color }],
  movimientos: [{ id, monto, fecha, descripcion, reintegro, dolares, cuentaId, categoriaId }],
}
```

Los montos van en **centavos**, como en la base: convertirlos a pesos metería un float
en el único archivo que existe para no perder nada (RNF-D1).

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

Se entra por IP sobre HTTP (8080): la de la LAN estando en casa, la de la tailnet
estando afuera. Y desde la etapa 8, también por HTTPS (8443) en
`ia-local.<tailnet>.ts.net`, que es lo que deja instalar la PWA en Android (RNF-S4).
El TLS lo termina el nginx de `personal-web`: a esta API le llega HTTP igual. Como el
acceso por IP sigue, `COOKIE_SECURE` va en `false`.

El router no hace port forwarding, así que nada de esto se expone a internet (RNF-S1).
Pero dentro de casa **cualquier dispositivo del wifi llega al puerto**: la contraseña
única no es una segunda capa sobre la tailnet, es la barrera.
