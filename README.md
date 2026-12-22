# Deriva

Lienzo infinito y colaborativo para dibujar diagramas en el navegador: flujos, clases UML y modelos relacionales, con guardado automático, generación por IA e intercambio con Miro.

*Infinite, collaborative diagramming canvas built with React, Konva and Supabase: flowcharts, UML classes and relational models, with autosave, real-time sync, AI generation and Miro import/export. UI and docs are in Spanish.*

**[Probar la app](https://derivaapp.vercel.app)**: con "Probar sin registrarte" se abre un lienzo temporal, sin crear cuenta.

![Diagrama de flujo con contenedor, decisión y etiquetas](docs/capturas/flujo.png)

## Qué hace

- **Diagramas**: figuras básicas, UML, contenedores anidables y conexiones con flecha o pata de gallo, ancladas al contorno real de cada figura y con etiquetas.
- **Tablas como un solo objeto**: clases UML, interfaces y tablas relacionales con columnas tipadas y marcas PK/FK, editables celda por celda.
- **Colaboración**: lienzos compartidos con rol de editor o de solo lectura, sincronizados en tiempo real.
- **Generación con IA**: describís el diagrama y se dibuja, con Anthropic, Gemini o cualquier servidor compatible con la API de OpenAI.
- **Miro**: importación y exportación de tableros mediante OAuth.
- **Exportación**: JSON reimportable, PNG y PDF.
- **Modo invitado**: un lienzo temporal sin crear cuenta.

| Modelo relacional | Clases UML, tema claro |
|---|---|
| ![Tablas relacionales con panel de propiedades](docs/capturas/relacional-panel.png) | ![Diagrama de clases](docs/capturas/clases-claro.png) |
| **Lista de lienzos** | **Menú de figuras** |
| ![Lista de lienzos](docs/capturas/lista.png) | ![Menú de figuras](docs/capturas/formas.png) |

Las capturas usan datos de ejemplo. Los diagramas están en [`docs/ejemplos`](docs/ejemplos) y se pueden importar en la app.

## Arquitectura

```mermaid
flowchart LR
  B["Navegador<br/>React + Konva + Zustand"] -->|"datos, con RLS"| S["Supabase<br/>Postgres, Auth, Realtime, Storage"]
  B -->|"sesión"| F["Funciones en Vercel<br/>/api"]
  F -->|"service role"| S
  F -->|"OAuth"| M["Miro"]
  A["Agentes externos"] -->|"token personal"| F
  B -->|"clave del usuario"| I["Proveedor de IA"]
```

| Capa | Tecnología |
|---|---|
| Interfaz | React 19, TypeScript, Vite |
| Lienzo | Konva / react-konva |
| Estado | Zustand, con zundo para deshacer y rehacer |
| Datos | Supabase: Postgres con RLS, Auth con Google, Realtime y Storage |
| Servidor | Funciones serverless de Vercel |

### Decisiones que vale la pena mirar

- **Los permisos viven en la base.** El navegador habla directo con Supabase y las políticas RLS deciden qué puede ver o editar cada quien ([`supabase/migrations`](supabase/migrations)).
- **Los secretos no llegan al navegador.** El intercambio OAuth con Miro ocurre en el servidor y los tokens están en tablas sin acceso para el cliente ([`api/_lib/miroAuth.ts`](api/_lib/miroAuth.ts)).
- **Los invitados quedan aislados sin tener identidad.** Cada pedido presenta el id de su lienzo en un header que RLS comprueba ([migración 023](supabase/migrations/023_guest_isolation_and_owner_lock.sql)).
- **La geometría tiene una única fuente.** Dibujo, anclas y exportación comparten la misma definición de cada figura ([`src/shapes/schema.ts`](src/shapes/schema.ts)).

## Documentación

- [Manual de usuario](docs/manual-usuario.md)
- [Formato de lienzo para IAs](docs/manual-ia.md)
- [Configurar la integración con Miro](docs/miro-integracion.md)

## Ejecutarlo

Requiere Node 20.19 o superior y un proyecto propio de Supabase.

1. Instalar las dependencias y crear la configuración local:

   ```bash
   npm install
   cp .env.example .env.local
   ```

2. En Supabase, habilitar el acceso con Google y crear un bucket **público** llamado `board-images`. Las imágenes se sirven por URL pública: quien tenga el enlace puede verlas.
3. Reemplazar `admin@example.com` por el email del administrador en `supabase/migrations` y en `VITE_ADMIN_EMAIL`. Después, aplicar las migraciones en orden numérico.
4. Completar `.env.local` e iniciar:

   ```bash
   npm run dev
   ```

`npm run dev` no ejecuta las funciones de `/api`. Para probar Miro o el acceso de agentes, usar `npx vercel dev`.

## Autor

Juan Manuel Goya, [@jmgoya](https://github.com/jmgoya)

Este repositorio es una versión de muestra para portfolio. No incluye una licencia de reutilización.
