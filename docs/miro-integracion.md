# Integración con Miro — guía de configuración (Fase 3)

Este documento explica cómo dejar operativa la integración Deriva ↔ Miro (botones "Conectar Miro" / "Exportar a Miro" / "Importar desde Miro" en `BoardList`) y qué parte de la configuración es responsabilidad de cada usuario.

## 1. Quién hace qué

Es fácil confundir "configurar la integración" con "usarla". Son cosas distintas:

| | Quién | Cuándo | Qué toca |
|---|---|---|---|
| **Configuración** (secciones 2 a 5 de este documento) | El dueño/administrador del despliegue de Deriva (vos) | **Una sola vez**, para todo el proyecto | Developer Platform de Miro, variables de entorno de Vercel, SQL Editor de Supabase |
| **Uso** (sección 6) | Cada usuario de Deriva | Cada vez que quiera conectar su cuenta | Un botón "Conectar Miro" y la pantalla de login de Miro — nada más |

Es el mismo modelo que "Iniciar sesión con Google": alguien registra la aplicación una vez ante Google; los usuarios finales nunca ven esa parte, solo el botón de login. Acá es igual, pero con Miro.

Ningún usuario de Deriva necesita cuenta de desarrollador en Miro, acceso a Vercel, ni conocimiento de que existe una migración SQL.

## 2. Registrar la app de Deriva en Miro

1. Entrar a [developers.miro.com](https://developers.miro.com) (o desde Miro: ícono de perfil → **Configuración** → **Tus aplicaciones**) con la cuenta de Miro que va a ser la "dueña" de la app (no hace falta que sea una cuenta especial, cualquier cuenta de Miro puede registrar apps).
2. **Crear una app nueva** — nombre sugerido: `Deriva`. La descripción/ícono no afectan el funcionamiento.
3. En **Permisos (Scopes)**, activar:
   - `boards:read`
   - `boards:write`

   Estos dos alcanzan para todo lo que hace la integración (listar boards, leer su contenido, crear boards/ítems). No hace falta ningún otro scope.
4. En **Redirect URI (OAuth)**, agregar la URL de callback de producción:
   ```
   https://<tu-dominio-de-vercel>/api/miro/callback
   ```
   Reemplazar `<tu-dominio-de-vercel>` por el dominio real donde está desplegado Deriva (el mismo que usás para entrar a la app). Si vas a probar en local antes de deployar, ver la sección 5 — ahí se agrega un segundo Redirect URI para eso, en el mismo campo, sin sacar el de producción.
5. Guardar. En la pantalla de la app van a quedar visibles:
   - **Client ID**
   - **Client Secret** (a veces hay que apretar "mostrar"/"reveal")

   Estos dos valores son secretos de la aplicación completa — nunca se pegan en código, nunca se suben al repositorio, solo van como variables de entorno (sección 4).

## 3. Correr la migración en Supabase

Antes o después de la sección 2, no importa el orden, pero **antes** de que alguien intente usar el feature.

1. Abrir el **SQL Editor** del proyecto de Supabase.
2. Pegar y correr el contenido de `supabase/migrations/014_miro_integration.sql` (si todavía no corriste `011`, `012` y `013` de fases anteriores, correrlas primero, en orden numérico).

Esto crea dos tablas (`miro_connections`, `miro_oauth_states`) sin ninguna policy de RLS para el cliente — a propósito: solo el backend de Deriva (con la Service Role Key, ver sección 4) puede leerlas o escribirlas. Los tokens de Miro de cada usuario nunca son accesibles desde el navegador.

## 4. Variables de entorno en Vercel

En el dashboard de Vercel → proyecto Deriva → **Settings → Environment Variables**, agregar (para **Production** y, si vas a probar deploys de preview, también ahí):

| Variable | De dónde sale | Notas |
|---|---|---|
| `MIRO_CLIENT_ID` | Sección 2, paso 5 | — |
| `MIRO_CLIENT_SECRET` | Sección 2, paso 5 | Nunca con prefijo `VITE_` — si lo tuviera, Vite lo empaquetaría en el JS que baja al navegador |
| `MIRO_REDIRECT_URI` | La misma URL exacta que registraste en el paso 4 de la sección 2 | Tiene que coincidir carácter por carácter con lo configurado en Miro, o el intercambio de token falla |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API → **service_role** (la secreta, no la `anon`) | Le da a las funciones de `/api/miro` acceso de lectura/escritura completo a la base, sin pasar por RLS — por eso nunca va en el cliente |

`VITE_SUPABASE_URL` (que ya existe en el proyecto) se reusa tal cual del lado del servidor — no hace falta duplicarla con otro nombre; Vercel expone todas las env vars del proyecto a las funciones serverless sin importar el prefijo, el prefijo `VITE_` solo controla qué entra al bundle del navegador.

Después de cargar variables nuevas, Vercel pide un **redeploy** para que las funciones las tomen (no alcanza con guardar el valor).

## 5. Probar en local antes de deployar (opcional pero recomendado)

`npm run dev` (Vite solo) **no** ejecuta las funciones de `/api/*` — hace falta la CLI de Vercel, que simula ambas cosas juntas:

```bash
npx vercel dev
```

La primera vez pide loguearte y linkear el proyecto (`vercel link`) y te ofrece bajar las env vars ya cargadas en el dashboard (`vercel env pull`) a un `.env.local` — usalo, evita tener que tipear las 4 variables de la sección 4 a mano.

`vercel dev` por defecto corre en `http://localhost:3000`. Para que el flujo OAuth funcione ahí:

1. En Miro (sección 2, paso 4), agregar un **segundo** Redirect URI (no reemplazar el de producción):
   ```
   http://localhost:3000/api/miro/callback
   ```
2. En el `.env.local` local (o en una env var de Vercel separada para Preview, si preferís no mezclar), `MIRO_REDIRECT_URI` tiene que apuntar al que estés probando en ese momento — si tenés los dos casos, es más simple tener dos apps de Miro (una "Deriva Dev" con redirect a localhost, otra "Deriva" de producción) que estar cambiando la variable de entorno cada vez.

## 6. Lo que ve y hace cada usuario (no requiere nada de lo anterior)

1. Entra a Deriva, ve el botón **"Conectar Miro"** en el header de la lista de lienzos.
2. Al hacer clic, Deriva lo manda a la pantalla estándar de autorización de Miro (`miro.com/oauth/authorize`) — ahí inicia sesión con **su propia cuenta** de Miro (si no lo estaba ya) y aprueba los permisos (`boards:read`, `boards:write`) que la app "Deriva" está pidiendo.
3. Miro lo devuelve a Deriva; el botón ahora dice **"Miro ✓"**.
4. Desde ahí puede:
   - **Exportar a Miro** un lienzo puntual (botón por tarjeta en la lista) → se crea un board nuevo en SU cuenta de Miro.
   - **Importar desde Miro** (botón en el header) → elige uno de sus boards de Miro de una lista, y Deriva crea un lienzo nuevo con ese contenido.
5. **Desconectar Miro** en cualquier momento revoca el acceso guardado (borra los tokens del lado de Deriva; si además quiere revocar el permiso del lado de Miro, lo hace desde la configuración de apps conectadas de su propia cuenta de Miro).

## 6.1. Diagnóstico si "Conectar Miro" tira error

`GET /api/miro/debug` (requiere estar logueado en Deriva) chequea, sin exponer ningún secreto, todo lo que puede estar mal: las 4 env vars están seteadas, la migración `014` está aplicada (las tablas existen y son consultables), la sesión de Deriva se está resolviendo, y arma la URL de autorización exacta que se le manda a Miro.

Para correrlo: con la app de Deriva abierta y logueado, F12 → pestaña **Console**, pegar esto y Enter (lee la sesión directo de `localStorage`, donde Supabase la guarda por defecto — no depende de que el cliente esté expuesto en `window`):

```js
const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'))
const token = JSON.parse(localStorage.getItem(key)).access_token
fetch('/api/miro/debug', { headers: { Authorization: `Bearer ${token}` } })
  .then(r => r.json())
  .then(d => console.log(JSON.stringify(d, null, 2)))
```

Si `window.supabase` no está expuesto globalmente, alcanza con copiar el `access_token` desde `localStorage` (clave `sb-<project-ref>-auth-token`) y pasarlo a mano en el header.

Lectura del resultado:
- `env.*` en `false` → falta cargar esa variable en Vercel (sección 4) y volver a deployar.
- `database.reachable: false` o alguna tabla en `error` → revisar `SUPABASE_SERVICE_ROLE_KEY`, o que la migración `014_miro_integration.sql` esté corrida.
- `derivaSession.authenticated: false` → el token que se mandó no es válido/vigente, volver a loguearse en Deriva.
- Pegar el valor de `sampleAuthorizeUrl` directo en una pestaña nueva del navegador: si Miro devuelve una pantalla de error (en vez del consentimiento normal), el error de Miro señala exactamente qué está mal registrado en el Developer Platform (`client_id` inválido, `redirect_uri` que no coincide, etc.) — comparar contra la sección 2.

El usuario nunca ve un Client Secret, nunca corre SQL, nunca toca Vercel.

## 7. Límites conocidos de la conversión

- **Tipos de figura sin equivalente directo** (en cualquiera de las dos direcciones) caen a `rectangle` — no se intenta una aproximación "parecida". El mapeo completo está en `api/_lib/miroConvert.ts`.
- **Tablas de Deriva** (`type: "table"` — clase UML, interfaz, tabla MR) se exportan a Miro como un `rectangle` con **solo el título**: las filas, los tipos de dato y las marcas PK/FK se pierden. Miro no tiene una figura equivalente, y el exportador manda `shape.text.content`, que en una tabla es únicamente el nombre. Es la pérdida de datos más grande de la conversión: si necesitás conservar el contenido de las tablas, exportá a `.json` en vez de a Miro.
- **Terminación de conexión "patitas"** (`endMarker: "crow"`) se exporta a Miro sin ninguna terminación (`endStrokeCap: "none"`) — Miro no tiene pata de gallo. Al reimportar vuelve como conexión sin flecha, no como patitas.
- **Rótulos de texto sobre una conexión** (captions de Miro) se convierten en etiquetas de Deriva y viceversa. Miro admite varios por conector y Deriva uno solo: al importar se conserva el primero.
- **Ítems de Miro sin tipo equivalente en Deriva** (imágenes, tablas, docs incrustados) se omiten al importar; el usuario ve un aviso con la cantidad omitida, no se pierden en silencio.

## 8. Archivos relevantes (para referencia futura)

- `supabase/migrations/014_miro_integration.sql` — esquema
- `api/_lib/miroAuth.ts` — OAuth (authorize URL, intercambio de código, refresh de tokens)
- `api/_lib/miroConvert.ts` — mapeo de tipos y colores Deriva ↔ Miro
- `api/miro/*.ts` — los 7 endpoints (`authorize`, `callback`, `status`, `disconnect`, `boards`, `export`, `import`)
- `src/lib/miro.ts` — wrappers del lado del cliente
- `src/components/BoardList.tsx` — UI (botón conectar, exportar por tarjeta, modal de importar)
