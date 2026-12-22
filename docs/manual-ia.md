# Manual técnico para IAs — formato de lienzo Deriva

Spec del formato de intercambio de Deriva (`.json`, versión `1`). Un modelo que siga este documento puede generar un archivo importable directamente desde "Importar (.json)" en la lista de lienzos, sin necesidad de leer el código fuente.

El modelo de datos es **puramente geométrico** (vectores/paths sobre `x,y,width,height,rotation`), nunca bitmap — la única excepción es el tipo `image`, que referencia un archivo ya subido a Supabase Storage y no puede crearse desde cero solo con JSON (ver §8).

Incluye el esquema de figuras simples (§4), el de contenedores/agrupación (§5) y el de tablas (§6). Dos mecanismos distintos que conviene no confundir:

- Un **`container`** (§5) agrupa figuras que siguen siendo figuras independientes, cada una con su propio `Shape`, unidas por `containerId`. Sirve para agrupar cosas heterogéneas.
- Una **`table`** (§6) es UNA sola figura que contiene título y filas en su propio campo `table`. Es lo que hay que usar para clases UML, interfaces y tablas de modelo relacional. No se arma con un contenedor más figuras de texto: eso era el modelo viejo, y producía objetos que se movían por partes.

Este documento es la base de la que también parte cualquier futura integración con Miro u otro protocolo de control externo — el esquema no cambia entre esos casos de uso, solo el transporte.

## 1. Estructura del documento (`CanvasDoc`)

```jsonc
{
  "version": 1,
  "exportedAt": "2026-07-13T12:00:00.000Z",   // informativo, ISO 8601
  "theme": "dark",                              // "dark" | "light", informativo
  "viewport": { "x": 0, "y": 0, "scale": 1 },   // posición/zoom de cámara al exportar
  "shapeSchema": { /* ver §7 — opcional, descriptivo */ },
  "shapes": [ /* Shape[] — ver §2 */ ],
  "connections": [ /* Connection[] — ver §3 */ ]
}
```

**Campos mínimos para que el importador de Deriva acepte el archivo** (`parseImport`): `version === 1`, `shapes` y `connections` como arrays (pueden ir vacíos), y `viewport` como objeto. `theme`, `exportedAt` y `shapeSchema` son opcionales — igual se recomienda incluirlos siempre, `shapeSchema` en particular es la que le permite a un lector sin acceso al código fuente reconstruir cada figura correctamente (ver §7).

Coordenadas: el lienzo es un plano cartesiano sin límites, sin unidades fijas (equivalen a píxeles a `scale: 1`). No hay noción de "página". El orden de `shapes[]` en el array **no** determina qué contenedor pinta detrás de sus miembros — eso se resuelve automáticamente a partir de `containerId` (ver §5); no hace falta ordenar el array por anidamiento.

## 2. Objeto `Shape`

```ts
interface Shape {
  id: string            // UUID v4 — obligatorio, único en el documento
  type: ShapeType        // ver catálogo en §4 y §5
  x: number              // esquina superior-izquierda del bounding box, ANTES de rotar
  y: number
  width: number
  height: number
  rotation: number        // grados, sentido horario, pivote = centro del bounding box
  fill: string             // "rgba(r,g,b,a)" — SIEMPRE este formato, nunca #hex ni nombres CSS
  stroke: { color: string; width: number; style: "solid" | "dashed" | "dotted" }
  text: TextProps          // ver §2.1 — obligatorio incluso si content === ""; si type === "container", es el TÍTULO del encabezado, no el contenido del cuerpo
  image_path?: string      // SOLO type === "image" — ver §8
  containerId?: string     // membresía en un contenedor — ver §5. Independiente de Connection/arrowHead
  table?: TableData        // SOLO type === "table" — contenido estructurado, ver §6
}
```

- El **centro** de la figura (usado para rotación y para anclas, §3) es `(x + width/2, y + height/2)`.
- Para círculos y elipses usá `type: "circle"`, con `width` y `height` independientes. No existe `"ellipse"`.
- **`uml-class`, `uml-interface` y `mr-table` NO son valores de `ShapeType`**: son *variantes* de un único tipo, `type: "table"`, que se distinguen por `table.variant`. Ver §6. (En versiones anteriores "Clase"/"Interfaz" eran presets compuestos de `container` + figuras `text`; esos documentos siguen abriéndose tal cual, pero no es la forma de generarlos hoy.)

### 2.1 `TextProps`

```ts
interface TextProps {
  content: string
  fontFamily: string        // nombre pelado del catálogo, ej. "Inter", "Comic Neue" — ver abajo
  fontSize: number
  color: string              // "rgba(...)"
  rotation: number            // grados, independiente de la rotación de la figura
  align: "left" | "center" | "right" | "justify"
  verticalAlign: "top" | "middle" | "bottom"
  bold: boolean
  italic: boolean
  runs?: TextRun[]             // SOLO relevante si type === "text" (cuadro de texto enriquecido)
}
interface TextRun { text: string; bold?: boolean; italic?: boolean }
```

- Para cualquier `type` salvo `"text"`, `content` es el único texto usado y `bold`/`italic` aplican a todo el bloque; `runs` se ignora.
- Para `type: "text"`, si `runs` está presente reemplaza a `content` en el render (fragmentos con formato propio); una línea nueva se representa con un run cuyo `text` es exactamente `"\n"`.
- Para `type: "container"`, si `content === ""` el encabezado no muestra texto (queda solo la franja). Los presets de §6 dejan el título del contenedor vacío a propósito — el "nombre de la clase" va como primer miembro del cuerpo, no en el encabezado.
- **`fontFamily` va con el nombre pelado, sin la lista de respaldo CSS**: `"Inter"`, no `"Inter, sans-serif"`. El selector del panel busca coincidencia exacta contra su catálogo, así que un valor con la familia completa se dibuja igual pero el panel lo muestra como si fuera la primera fuente de la lista. Deriva empaqueta estas 20 (cualquier otra queda a merced de lo que tenga instalado el navegador):

  | Grupo | Valores válidos |
  |---|---|
  | Sans serif | `Inter`, `Lato`, `Open Sans`, `Roboto`, `Oswald` |
  | Formales (serif) | `Playfair Display`, `Merriweather`, `Libre Baskerville`, `Lora`, `Cormorant Garamond` |
  | Cursivas | `Great Vibes`, `Pacifico`, `Dancing Script` |
  | Manuscritas | `Caveat`, `Indie Flower`, `Architects Daughter`, `Patrick Hand`, `Comic Neue` |
  | Monoespaciadas | `Space Mono`, `Roboto Mono` |

  En la duda, `"Inter"` es el valor por defecto de todas las figuras nuevas.

## 3. Objeto `Connection`

```ts
interface Connection {
  id: string
  fromShapeId: string     // debe existir en shapes[].id
  toShapeId: string
  fromAnchor?: { px: number; py: number }   // ver anclas abajo — omitir = borde más cercano al centro del otro shape
  toAnchor?: { px: number; py: number }
  style: { color: string; width: number; style: "solid" | "dashed" | "dotted" }
  arrowHead: boolean       // true = con punta (establece jerarquía padre→hijo); false = simétrica
  endMarker?: "none" | "arrow" | "crow"  // terminación en el extremo destino; ver abajo
  curve?: { dx: number; dy: number }   // desplazamiento opcional del punto medio, para curvar la línea
  label?: {                 // texto sobre la línea; omitir si la conexión no lleva texto
    content: string
    fontFamily: string      // default "Inter"
    fontSize: number        // default 13
    color: string
    bgFill: string          // chip opaco detrás del texto, para que se lea sobre la línea
    position: number        // 0 = origen, 1 = destino, 0.5 = medio (default)
  }
}
```

**Etiquetas (`label`)** — el texto que viaja sobre la conexión: el `sí`/`no` de una salida de decisión, el nombre de la señal que se emite, la cardinalidad de una relación. Es el equivalente exacto de la sintaxis `A -->|texto| B` de Mermaid.

> **Regla obligatoria: todo rombo (`diamond`) con más de una salida debe llevar `label` en cada una de esas salidas.** Sin eso las dos flechas que salen de la decisión son indistinguibles y el diagrama queda ilegible. Es el error más frecuente al traducir un flowchart a Deriva.

Sólo hace falta `content`: los demás campos tienen default y podés omitirlos. Un `content` vacío o en blanco equivale a no mandar `label`.

```json
{ "id": "c1", "fromShapeId": "d1", "toShapeId": "n1",
  "style": { "color": "rgba(190,190,205,0.9)", "width": 1.6, "style": "solid" },
  "arrowHead": true, "endMarker": "arrow",
  "label": { "content": "sí" } }
```

Usá `position` cuando dos etiquetas quedarían encimadas cerca del mismo nodo: corré una a `0.3` y la otra a `0.7`. Mantené el texto corto (una o dos palabras); si necesitás una frase larga, va en una figura, no en la línea.

**Terminación (`endMarker`)** — qué se dibuja en el extremo `toShapeId`:

| valor | dibujo | uso |
|---|---|---|
| `"none"` | línea pelada | asociación simple |
| `"arrow"` | triángulo relleno | flecha clásica; establece jerarquía padre→hijo |
| `"crow"` | pata de gallo (3 trazos abiertos) | lado "muchos" de una cardinalidad en un modelo relacional (§6) |

`arrowHead` es el campo original de dos estados y sigue siendo **obligatorio**: si omitís `endMarker`, se usa `arrowHead` (`true` → `"arrow"`, `false` → `"none"`). Cuando mandes `endMarker`, mandá `arrowHead` coherente (`true` sólo para `"arrow"`).

**Anclas fijas**: `px` y `py` toman cada uno un valor en `{-1, 0, 1}` (9 combinaciones):

```
(-1,-1) (0,-1) (1,-1)     esquina/borde superior
(-1, 0) (0, 0) (1, 0)     borde medio / CENTRO
(-1, 1) (0, 1) (1, 1)     esquina/borde inferior
```

El punto real en el lienzo se calcula proyectando esa dirección (en el espacio local no rotado de la figura) contra su **contorno real** — no contra el rectángulo del bounding box. Para figuras rectangulares da lo mismo; para polígonos (triángulo, hexágono, etc.) el punto cae exactamente sobre el borde dibujado, nunca fuera de la figura. `(0,0)` siempre es el centro exacto, sin excepción.

Se recomienda **siempre** especificar `fromAnchor`/`toAnchor` explícitos (Deriva mismo ya no genera conexiones sin ancla fija); omitirlos es válido pero da un resultado menos predecible.

La jerarquía padre→hijo de una `Connection` con `arrowHead: true` es **independiente** de la membresía por `containerId` (§5) — una figura puede tener ambas relaciones a la vez (por ejemplo, ser miembro de un contenedor y además tener una flecha entrante desde otra figura fuera del contenedor).

## 4. Catálogo de tipos de figura simple (`ShapeType`, Fase 1)

| `type` | Categoría | Geometría |
|---|---|---|
| `rectangle` | básica | rectángulo simple |
| `rounded-rect` | básica | rectángulo con esquinas redondeadas, radio = `0.2 · min(width,height)/2` |
| `circle` | básica | elipse inscripta en el bounding box; con `width` = `height` es un círculo |
| `triangle` | básica | polígono, 3 vértices — ver fórmula abajo |
| `hexagon` | básica | polígono, 6 vértices |
| `diamond` | básica | polígono, 4 vértices (rombo) |
| `parallelogram` | básica | polígono, 4 vértices con sesgo |
| `note` | básica | rectángulo con esquina superior-derecha doblada (nota adhesiva) |
| `text` | básica | rectángulo invisible (sin `fill`/`stroke` visibles por convención), contenedor de texto enriquecido |
| `image` | básica | rectángulo que muestra una imagen — ver §8 |
| `uml-actor` | UML | figura compuesta (no un polígono simple): cabeza circular + cuerpo + brazos + piernas, proporciones fijas relativas a `width`/`height`. El punto de conexión/ancla usa el bounding box completo como aproximación |
| `uml-note` | UML | rectángulo con esquina superior-derecha cortada (pentágono) — ver fórmula abajo |
| `container` | organización | marco genérico que agrupa otras figuras — ver §5 |
| `table` | UML / modelo relacional | rectángulo con banda de título y filas; el contorno para anclas es el rectángulo completo. Requiere el campo `table` — ver §6 |

Todas las fórmulas de vértices son en **espacio local, origen = centro de la figura**, con `hw = width/2`, `hh = height/2`:

- **triangle**: `(-hw,hh) → (hw,hh) → (0,-hh)` — inferior-izq, inferior-der, ápice superior.
- **hexagon**: `(-0.5hw,-hh) → (0.5hw,-hh) → (hw,0) → (0.5hw,hh) → (-0.5hw,hh) → (-hw,0)`.
- **diamond**: `(0,-hh) → (hw,0) → (0,hh) → (-hw,0)`.
- **parallelogram**: con `sk = 0.25hw`: `(-hw+sk,-hh) → (hw,-hh) → (hw-sk,hh) → (-hw,hh)`.
- **uml-note**: con `fold = min(20, 0.18·min(w,h))`: `(-hw,-hh) → (hw-fold,-hh) → (hw,-hh+fold) → (hw,hh) → (-hw,hh)`.

Todas cierran automáticamente (el último vértice conecta con el primero).

## 5. Contenedores (`type: "container"`, Fase 1.5)

Un `container` es una figura rectangular que otras figuras pueden usar como padre visual, seteando su propio `containerId` con el `id` del contenedor. Es un mecanismo de **agrupación**, separado y ortogonal de la jerarquía por `Connection.arrowHead` (§3):

- **Geometría propia**: rectángulo con `fill`/`stroke` normales, más una franja de encabezado no interactiva de altura `headerH = min(28, height * 0.3)` en la parte superior, separada del cuerpo por una línea horizontal del color de `stroke.color` (esta línea — el único "separador" del esquema — es puramente decorativa, no es una figura ni tiene `id` propio). El título (`text.content`) se dibuja dentro de esa franja, nunca en el cuerpo — a diferencia de cualquier otro `type`, el título de un contenedor **ignora** `text.align`, `text.verticalAlign` y `text.rotation`: siempre se renderiza en una sola línea, alineado a la izquierda, centrado verticalmente, truncado con "…" si no entra (`wrap: none`, `ellipsis: true`). `text.runs` tampoco aplica (eso es exclusivo de `type: "text"`).
- **Miembros**: cualquier `Shape` (de cualquier `type`, incluido otro `container`) con `containerId === thisContainer.id` es un miembro. No hay límite de miembros ni de anidamiento.
- **Anidamiento**: un `container` puede a su vez tener su propio `containerId` apuntando a otro `container` (contenedor dentro de contenedor). No debe formarse un ciclo (un contenedor no puede ser, directa o transitivamente, contenedor de sí mismo).
- **Validez referencial**: si `containerId` está presente, debe ser el `id` de otra `Shape` del mismo documento con `type === "container"`. Un documento con un `containerId` colgante (apuntando a un id inexistente o a una figura que no es `container`) es inválido.
- **Orden de pintado**: automático — Deriva siempre dibuja cada `container` detrás de todos sus miembros (recursivamente), sin importar el orden en que aparecen en `shapes[]`.
- **Posicionamiento**: `x/y/width/height` de un miembro son **absolutos en el lienzo**, igual que cualquier otra figura — no son relativos al contenedor. Para que un miembro se vea "dentro", sus coordenadas deben caer geométricamente dentro del rectángulo del contenedor (por convención, dejando `headerH` libre arriba).
- **No hay recorte (clip) automático**: un miembro cuyas coordenadas caen fuera del rectángulo del contenedor sigue siendo válido y se sigue renderizando — la app no lo oculta ni lo fuerza a entrar. `containerId` es una relación lógica, no una restricción geométrica forzada por el esquema.

## 6. Tablas (`type: "table"`): clase UML, interfaz UML y tabla MR

Una **tabla** es una figura ÚNICA (una sola entrada en `shapes[]`) que contiene un título y filas. No es una agrupación: se mueve, se rota y se estiliza como un solo objeto, pero cada celda es editable por separado en la app. Las tres variantes comparten estructura y sólo cambian qué columnas muestran:

```ts
interface TableData {
  variant: "uml-class" | "uml-interface" | "mr-table"
  showTypes: boolean      // muestra la columna de tipo de dato (a la derecha)
  showKeys: boolean       // muestra la columna de marca PK/FK (a la izquierda)
  stereotype?: string     // línea en itálica sobre el título, p. ej. "«interface»"
  sections: {             // bandas de filas separadas por una línea horizontal
    id: string            // UUID v4
    rows: {
      id: string          // UUID v4
      name: string        // nombre de columna / atributo / método
      dataType?: string   // sólo se dibuja si showTypes
      key?: "none" | "PK" | "FK" | "PK,FK"   // sólo se dibuja si showKeys
    }[]
  }[]
}
```

- El **título** de la tabla es `shape.text.content`; `shape.text` además define la tipografía, el tamaño y el color con que se dibujan TODAS las filas.
- `shape.fill` es el fondo del cuerpo y `shape.stroke` el borde y las líneas divisorias.
- Las filas con `key` = `"PK"` o `"PK,FK"` se dibujan subrayadas, además de mostrar la marca.
- Una sección vacía igual ocupa el alto de una fila (queda como banda visible).

**`height` es derivado, no libre.** Deriva lo recalcula a partir del contenido:

```
alturaTítulo = round(fontSize * 2.1) + (stereotype ? round(fontSize * 1.35) : 0)
alturaFila   = round(fontSize * 1.75)
height       = alturaTítulo + Σ  max(1, filasDeLaSección) * alturaFila
```

Calculá `height` con esa fórmula al generar una tabla; si no coincide, la app lo corrige sola en la primera edición. `width` sí es libre (por defecto 210 para las variantes UML, 250 para `mr-table`).

**Variantes**

| `variant` | `showTypes` | `showKeys` | secciones | título de ejemplo |
|---|---|---|---|---|
| `uml-class` | `false` | `false` | 2: atributos, métodos | `"NombreClase"` |
| `uml-interface` | `false` | `false` | 1: métodos (con `stereotype: "«interface»"`) | `"NombreInterfaz"` |
| `mr-table` | `true` | `true` | 1: columnas | `"nombre_tabla"` |

En `uml-class`/`uml-interface` el nombre completo va en `name` (`"- atributo: tipo"`, `"+ método(): tipo"`), porque no hay columna de tipo aparte.

**Modelo relacional**

- **Restricciones de columna** (`NOT NULL`, `UNIQUE`, `AUTO_INCREMENT`, `DEFAULT ...`): no son un campo aparte — no existe `TableRow.nullable`/`unique`/`autoIncrement`. Se agregan como sufijo de texto en `dataType`, igual que en un DDL SQL: `"dataType": "int AUTO_INCREMENT"`, `"dataType": "varchar(80) NOT NULL UNIQUE"`. `dataType` es texto libre, así que cualquier combinación entra ahí; no la pongas en `name`.
- **Cardinalidad 1 a N**: una `Connection` entre las dos tablas con `endMarker: "crow"` apuntando (`toShapeId`) al lado "muchos" — el lado "uno" no lleva marca (línea pelada), eso ya indica "exactamente uno" por convención de pata de gallo (§3).
- **Cardinalidad N a M**: Deriva no tiene una marca de pata de gallo en los dos extremos de una sola conexión. Modelala con una **tabla intermedia** (tabla puente): una tercer tabla `mr-table` con `FK` hacia cada una de las dos tablas originales (típicamente esas dos FK forman su clave primaria compuesta, `key: "PK,FK"`), y dos conexiones 1 a N normales (una por cada tabla original hacia la tabla puente, `endMarker: "crow"` apuntando siempre a la tabla puente). No inventes un `endMarker` nuevo para esto.

**Estilo por defecto** de una tabla creada desde la barra lateral: `fill = "rgba(30,32,58,0.92)"`, `stroke = { "color": "rgba(99,102,241,1)", "width": 1.5, "style": "solid" }`, `text = { fontFamily: "Inter", fontSize: 13, color: "rgba(255,255,255,0.92)", align: "center", verticalAlign: "middle", bold: true, italic: false, rotation: 0 }`.

## 7. `shapeSchema` en el export (opcional pero recomendado)

Un archivo exportado por Deriva incluye, para cada `type` presente en `shapes`, la misma información de §4/§5 en forma de datos (no prosa), lista para leer programáticamente:

```jsonc
"shapeSchema": {
  "triangle": {
    "kind": "polygon",
    "label": "Triángulo",
    "category": "basic",
    "formula": "3 vértices: (-hw,hh) inferior-izq, (hw,hh) inferior-der, (0,-hh) ápice superior"
  },
  "container": {
    "kind": "rect", "label": "Contenedor", "category": "container"
  }
}
```

Nunca incluye entradas `"uml-class"`/`"uml-interface"`/`"mr-table"` — no son un `ShapeType` real, sino variantes de `table` (§6). Un export que las use lleva una sola entrada, `"table"`:

```jsonc
"table": { "kind": "rect", "label": "Tabla", "category": "uml" }
```

Esa entrada describe únicamente el CONTORNO (un rectángulo, que es lo que usa el cálculo de anclas). La estructura interna —bandas, columnas, alturas— no está en `shapeSchema`: vive en el campo `table` de cada figura y se rige por las fórmulas de §6.

Si estás generando un documento desde cero (no exportándolo desde la app), podés omitir este campo — no es requerido por el importador — pero si tu documento incluye tipos de figura fuera del catálogo de §4/§5 (extensión futura), usalo para describirlos.

## 8. Imágenes (`type: "image"`)

No pueden crearse puramente desde JSON: `image_path` referencia un archivo ya subido al bucket `board-images` de Supabase Storage, propiedad del lienzo destino. Un documento generado por una IA no debería incluir shapes de `type: "image"` salvo que ya conozca un `image_path` válido y existente en ese bucket.

## 9. Ejemplo mínimo válido

Dos tablas de modelo relacional unidas por una relación uno-a-muchos: la conexión sale de `clientes` y termina en `pedidos` con `endMarker: "crow"` (§3), que es como se marca el lado "muchos".

Altura de cada tabla por la fórmula de §6, con `fontSize: 13`: `alturaTítulo = round(13*2.1) = 27`, `alturaFila = round(13*1.75) = 23`. `clientes` tiene 2 filas → `27 + 2*23 = 73`. `pedidos` tiene 3 → `27 + 3*23 = 96`.

```json
{
  "version": 1,
  "exportedAt": "2026-08-17T12:00:00.000Z",
  "theme": "dark",
  "viewport": { "x": 0, "y": 0, "scale": 1 },
  "shapeSchema": {
    "table": { "kind": "rect", "label": "Tabla", "category": "uml" }
  },
  "shapes": [
    {
      "id": "5b1e3b8a-2f0a-4b8b-9b0a-000000000001",
      "type": "table",
      "x": 0, "y": 0, "width": 250, "height": 73, "rotation": 0,
      "fill": "rgba(30,32,58,0.92)",
      "stroke": { "color": "rgba(99,102,241,1)", "width": 1.5, "style": "solid" },
      "text": {
        "content": "clientes", "fontFamily": "Inter", "fontSize": 13, "color": "rgba(255,255,255,0.92)",
        "rotation": 0, "align": "center", "verticalAlign": "middle", "bold": true, "italic": false
      },
      "table": {
        "variant": "mr-table",
        "showTypes": true,
        "showKeys": true,
        "sections": [
          {
            "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000a",
            "rows": [
              { "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000b", "name": "id",     "dataType": "int",         "key": "PK" },
              { "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000c", "name": "nombre", "dataType": "varchar(80)", "key": "none" }
            ]
          }
        ]
      }
    },
    {
      "id": "5b1e3b8a-2f0a-4b8b-9b0a-000000000002",
      "type": "table",
      "x": 400, "y": 0, "width": 250, "height": 96, "rotation": 0,
      "fill": "rgba(30,32,58,0.92)",
      "stroke": { "color": "rgba(99,102,241,1)", "width": 1.5, "style": "solid" },
      "text": {
        "content": "pedidos", "fontFamily": "Inter", "fontSize": 13, "color": "rgba(255,255,255,0.92)",
        "rotation": 0, "align": "center", "verticalAlign": "middle", "bold": true, "italic": false
      },
      "table": {
        "variant": "mr-table",
        "showTypes": true,
        "showKeys": true,
        "sections": [
          {
            "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000d",
            "rows": [
              { "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000e", "name": "id",         "dataType": "int",  "key": "PK" },
              { "id": "5b1e3b8a-2f0a-4b8b-9b0a-00000000000f", "name": "cliente_id", "dataType": "int",  "key": "FK" },
              { "id": "5b1e3b8a-2f0a-4b8b-9b0a-000000000010", "name": "total",      "dataType": "numeric(10,2)", "key": "none" }
            ]
          }
        ]
      }
    }
  ],
  "connections": [
    {
      "id": "5b1e3b8a-2f0a-4b8b-9b0a-000000000003",
      "fromShapeId": "5b1e3b8a-2f0a-4b8b-9b0a-000000000001",
      "toShapeId": "5b1e3b8a-2f0a-4b8b-9b0a-000000000002",
      "fromAnchor": { "px": 1, "py": 0 },
      "toAnchor": { "px": -1, "py": 0 },
      "style": { "color": "rgba(165,180,252,1)", "width": 2, "style": "solid" },
      "arrowHead": false,
      "endMarker": "crow"
    }
  ]
}
```

Este documento se puede pegar tal cual en un archivo `.json` e importarlo desde "Importar (.json)" en la lista de lienzos.

Notas sobre el ejemplo:

- `arrowHead: false` acompaña a `endMarker: "crow"` — son coherentes entre sí (§3). Si un lector viejo ignora `endMarker`, ve una línea sin punta, que es lo más parecido a una pata de gallo.
- Los `id` de secciones y filas son UUID v4 igual que los de las figuras. Tienen que ser únicos dentro de la tabla; la app los usa para saber qué celda estás editando.
- Para una clase UML en vez de una tabla MR: `variant: "uml-class"`, `showTypes: false`, `showKeys: false`, dos secciones (atributos y métodos), y el tipo escrito dentro del propio `name` (`"- email: string"`).
