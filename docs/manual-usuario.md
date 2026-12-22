# Manual de usuario — Deriva

Deriva es un lienzo infinito para dibujar diagramas: figuras, texto y conexiones entre ellas, con guardado automático y colaboración por invitación.

## 1. Entrar

![Pantalla de inicio](capturas/inicio.png)

- **Con cuenta de Google**: botón "Continuar con Google" en la pantalla inicial. La primera vez que entrás, tu cuenta queda pendiente de aprobación manual — vas a ver una pantalla de "esperando aprobación" hasta que el administrador te habilite.
- **Sin registrarte**: botón "Probar sin registrarte" en esa misma pantalla. Te crea un lienzo propio, temporal y solo tuyo (no lo comparte con nadie más). **Puede eliminarse después de 24 horas** — si querés conservar lo que hiciste, exportalo antes (`.json`, imagen o PDF, ver sección 5) desde el menú del lienzo. Volver a entrar sin registrarte en el mismo navegador te devuelve al mismo lienzo mientras exista.

## 2. Lista de lienzos

![Lista de lienzos propios y compartidos](capturas/lista.png)

Al entrar con cuenta ves "Mis lienzos": las tarjetas de todo lo que creaste o te compartieron.

- **Nuevo lienzo**: crea uno vacío y te lleva directo a él.
- **Importar**: crea un lienzo nuevo a partir de un archivo `.json` exportado antes (nunca sobrescribe uno existente).
- Por tarjeta: **Abrir**, **Renombrar** (si sos dueño o editor), **Exportar** (`.json`, sin necesidad de abrir el lienzo), y si sos dueño: **Compartir** y **Eliminar**.
- **Borrar varios de una vez**: las tarjetas de las que sos dueño tienen una casilla arriba a la derecha. Al marcar la primera aparece una barra con *Seleccionar todos*, *Cancelar* y *Eliminar N*. La confirmación lista por nombre todos los lienzos que se van a borrar — conviene leerla, porque es irreversible y una casilla es fácil de tildar sin querer. Si alguno falla, los demás igual se borran y te avisa cuáles quedaron.
- Si alguien te compartió un lienzo, la tarjeta muestra una etiqueta "Compartido · Editor" o "Compartido · Solo lectura" según el rol que te dieron.

## 3. El lienzo

### Moverte

- **Pan**: mantené `Espacio` y arrastrá, o clic derecho y arrastrá sobre el fondo vacío.
- **Zoom**: rueda del mouse.
- **Ajustar a pantalla**: `Ctrl+F`, o el botón correspondiente en la barra lateral — encuadra todo el contenido.

### Agregar figuras

![Menú de figuras abierto sobre un diagrama de flujo](capturas/formas.png)

El primer botón de la barra lateral izquierda abre un menú con cuatro categorías desplegables:

- **Básicas**: rectángulo, proceso (rectángulo redondeado), elipse, triángulo, hexágono, decisión (rombo), datos (paralelogramo), nota adhesiva, texto.
- **UML**: clase e interfaz (tablas con título y filas, ver "Tablas" más abajo), actor (muñeco de casos de uso), nota UML (con la esquina doblada).
- **Modelo relacional**: tabla MR — nombre de tabla, columnas con su tipo de dato y marca de clave primaria/foránea. Ver "Tablas".
- **Contenedores**: un marco vacío para agrupar otras figuras — ver "Contenedores y agrupar" más abajo.

Arrastrá cualquiera desde el menú hasta el lienzo para crearla. También podés insertar una **imagen** con el botón de imagen de la barra lateral (sube el archivo a la cuenta del lienzo).

### Seleccionar, mover, transformar

- Clic sobre una figura para seleccionarla; `Ctrl/Cmd + clic` para sumar o quitar de la selección.
- Arrastre en lasso sobre el fondo vacío para seleccionar varias a la vez.
- Arrastrá una figura seleccionada para moverla; si tiene conexiones con flecha hacia otras figuras (relación padre→hijo), esas figuras hijas se mueven con ella. Si es un contenedor, sus miembros también se mueven con él (ver "Contenedores y agrupar" más abajo).
- Los tiradores del recuadro de selección permiten redimensionar y rotar.
- `Ctrl+A` selecciona todo. `Escape` deselecciona y cierra paneles.
- `Supr`/`Backspace` borra la selección (figuras o una conexión seleccionada).

### Tablas: clase UML, interfaz y tabla de modelo relacional

![Modelo relacional](capturas/relacional.png)

Las tres son la misma figura con distinta configuración, y son **un solo objeto**: se arrastran, redimensionan, rotan y borran como una unidad, sin partes que se queden atrás.

- **Editar una celda**: doble clic sobre ella. `Enter` guarda y salta a la celda siguiente, `Tab` también (`Shift+Tab` va para atrás), `Escape` cierra. El título se edita igual, con doble clic sobre la banda de arriba.
- **Filas**: con la tabla seleccionada, el primer botón del panel de propiedades abre el editor de filas. Desde ahí las agregás, borrás, reordenás con las flechas, y en una tabla MR marcás cada columna como PK, FK o ambas (clic sobre la marca para ciclar). Las claves primarias además se muestran subrayadas.
- **Columnas**: en el mismo panel podés mostrar u ocultar la columna de tipo de dato y la de PK/FK. Una clase UML las lleva ocultas (el tipo se escribe dentro del nombre, tipo `- email: string`); una tabla MR, visibles.
- **Cambiar de tipo**: los tres botones de arriba del panel (Clase UML / Interfaz UML / Tabla MR) convierten la tabla conservando las filas que ya escribiste.
- **El alto se ajusta solo** al contenido: agregar o borrar filas, o cambiar el tamaño de letra, redimensiona la tabla. El ancho sí lo controlás vos con los tiradores.
- Colores, borde, tipografía y tamaño de letra se cambian desde el panel como en cualquier otra figura; el color y la fuente del título valen también para todas las filas.

### Contenedores y agrupar

Un **contenedor** es un marco rectangular con una franja de título arriba, pensado para agrupar un conjunto de figuras distintas que quieras mover como una unidad (por ejemplo, todo un subsistema dentro de un diagrama).

Para una clase UML o una tabla usá **Tablas** (arriba), no un contenedor: una tabla ya es un objeto único. Los lienzos viejos que armaron clases con un contenedor y figuras de texto siguen funcionando igual, pero no es la forma de hacerlas hoy.

- **Crear**: arrastrá "Contenedor" (categoría Contenedores) hasta el lienzo.
- **Agregar miembros**: arrastrá cualquier figura (existente o nueva, desde la barra lateral) de forma que quede geométricamente adentro del cuerpo del contenedor y soltala ahí — queda asociada automáticamente. Sacarla de nuevo (arrastrarla fuera del contenedor y soltar) la desasocia.
- **Mover**: arrastrar el contenedor mueve todos sus miembros con él (y los miembros de sus contenedores anidados, si los hay) — pero solo cuando arrastrás el contenedor **solo**; si lo movés como parte de una selección múltiple junto con otras figuras, sus miembros no seleccionados se quedan atrás y recién se reacomodan al soltar.
- **Título**: doble clic sobre la franja superior del contenedor para editar su título. Doble clic en el cuerpo no hace nada (esa zona es para alojar miembros, no texto propio) — para editar el texto de un miembro, doble clic directo sobre esa figura.
- **Anidar**: un contenedor puede a su vez ser miembro de otro contenedor (arrastralo adentro de otro), formando grupos dentro de grupos.
- **Seleccionar**: el primer clic sobre cualquier figura de un grupo selecciona el contenedor más externo, no la figura puntual. Si volvés a hacer clic con ese contenedor ya seleccionado, la selección "baja" un nivel hacia lo que clickeaste, y así sucesivamente hasta llegar a la figura específica.
- **Eliminar**: borrar un contenedor (`Supr`) libera a sus miembros (dejan de estar agrupados) en vez de borrarlos también — quedan donde estaban, sueltos.
- Redimensionar un contenedor (tiradores del recuadro de selección) cambia solo su propio marco; no reposiciona ni escala sus miembros.

### Texto

Doble clic sobre una figura para editar su texto.

- Todas las figuras (salvo el tipo **Texto**) usan un cuadro simple: alineación horizontal/vertical, negrita e itálica uniformes desde el panel de propiedades.
- El tipo **Texto** abre un editor enriquecido: podés aplicar **negrita** (`Ctrl+B`) e **itálica** (`Ctrl+I`) a una selección parcial dentro del mismo cuadro.
- **Tipografías**: el menú "Texto" del panel tiene 20 fuentes, agrupadas por estilo y con cada opción escrita en su propia letra para que veas cómo queda antes de elegirla:
  - *Sans serif*: Inter, Lato, Open Sans, Roboto, Oswald
  - *Formales*: Playfair Display, Merriweather, Libre Baskerville, Lora, Cormorant Garamond
  - *Cursivas*: Great Vibes, Pacifico, Dancing Script
  - *Manuscritas*: Caveat, Indie Flower, Architects Daughter, Patrick Hand, Comic Neue
  - *Monoespaciadas*: Space Mono, Roboto Mono

  Son todas de uso libre. Comic Neue es la alternativa libre a Comic Sans (que es de Microsoft y no se puede incluir). La lista se abre entera, sin barras de desplazamiento: si no entra a lo alto se reparte en más columnas sola.
- `Ctrl/Cmd + clic` sobre un texto que sea una URL válida (todo el contenido de la figura, no una URL mezclada con otro texto) lo abre en una pestaña nueva. Si estás viendo el lienzo en modo solo lectura, alcanza con un clic simple.

### Conexiones

![Conexiones con etiquetas sí y no](capturas/flujo.png)

- Al seleccionar una figura aparecen 4 puntos de conexión (arriba, abajo, izquierda, derecha). Hacé clic en uno y soltá sobre otra figura para crear la línea.
- Toda conexión queda anclada a uno de los 9 puntos fijos de la figura (esquinas, medios de borde, centro) — sobre el contorno real, no un rectángulo imaginario alrededor. Podés arrastrar cualquiera de los dos extremos para reanclarla a otro punto.
- **Terminación de la línea**: desde el panel de propiedades elegís entre tres opciones — *sin terminación*, *flecha* o *patitas* (pata de gallo). Las patitas marcan el lado "muchos" de una cardinalidad, para relaciones entre tablas de modelo relacional.
- Con flecha: establece jerarquía padre→hijo (mover el padre mueve al hijo). Sin flecha (o con patitas): simétrica, sin jerarquía.
- Estilo (color, grosor, sólida/punteada/discontinua) editable desde el panel de propiedades al seleccionar la línea.
- **Etiquetas**: doble clic sobre una línea le agrega texto encima — el *sí*/*no* de las dos salidas de un rombo de decisión, el nombre de la señal que se emite, la cardinalidad de una relación. `Enter` confirma, `Shift+Enter` corta renglón, borrar todo el texto quita la etiqueta. El texto va sobre un fondo opaco para que se lea aunque la línea pase por encima de otra figura, y **se puede arrastrar a lo largo de la línea** para correrlo cuando dos etiquetas quedan encimadas. Color, fondo y tamaño se editan desde el desplegable *Etiqueta* del panel de propiedades.

### Panel de propiedades

![Panel de propiedades de una tabla seleccionada](capturas/relacional-panel.png)

Aparece junto a la figura o conexión seleccionada, con menús desplegables por categoría: **Borde**, **Texto**, **Orden** (traer al frente/atrás, subir/bajar un nivel), y **Línea** y **Etiqueta** para conexiones. Para figuras básicas y UML (salvo imagen, contenedor y tabla) también podés cambiarles el tipo desde ahí — por ejemplo, convertir un rectángulo ya dibujado en una nota UML sin perder su posición ni contenido.

### Copiar, pegar, duplicar, deshacer

- `Ctrl+C` / `Ctrl+V`: copia la selección (figuras + las conexiones entre ellas) y la pega con un desplazamiento creciente en cada pegado consecutivo.
- `Ctrl+D`: duplica la selección directo, con el mismo desplazamiento.
- `Ctrl+Z` / `Ctrl+Y` (o `Ctrl+Shift+Z`): deshacer / rehacer. Los arrastres y ajustes rápidos se agrupan en un solo paso.

### Guardado

Todo se guarda solo, 2 segundos después de tu última edición — no hay botón de guardar. Mientras haya cambios sin confirmar en el servidor, el título del lienzo (arriba, centrado) muestra un borde rojo; vuelve a la normalidad apenas se guarda.

## 4. Compartir

Si sos dueño de un lienzo, el ícono junto al título (o el botón de compartir en la tarjeta desde la lista) abre el modal para invitar a otra persona **ya registrada en Deriva**, por el email con el que inició sesión con Google. Elegís su rol:

- **Editor**: puede dibujar, editar y renombrar el lienzo.
- **Viewer**: solo puede ver, ningún control de edición queda disponible.

Solo el dueño puede compartir, cambiar roles, quitar colaboradores o eliminar el lienzo.

> Nota: los cambios de los demás aparecen en tu lienzo apenas se guardan (unos 2 segundos después de cada edición). No hay cursores ni bloqueo por figura: si dos personas editan a la vez, gana el último guardado.

## 5. Exportar e importar

Desde el menú de documento en la barra lateral del lienzo:

- **Importar (.json)**: agrega contenido a partir de un archivo exportado antes.
- **Exportar (.json)**: descarga el lienzo completo, reimportable en Deriva o en cualquier herramienta que entienda su formato (ver el manual técnico para IAs).
- **Exportar como imagen**: PNG de todo el contenido del lienzo, no solo lo visible en pantalla.
- **Exportar como PDF**.

## 6. Atajos de teclado

| Atajo | Acción |
|---|---|
| `Espacio` + arrastre / clic derecho + arrastre | Pan |
| Rueda del mouse | Zoom |
| `Ctrl+F` | Ajustar todo a pantalla |
| `Ctrl+A` | Seleccionar todo |
| `Ctrl+Z` / `Ctrl+Y` (o `Ctrl+Shift+Z`) | Deshacer / rehacer |
| `Ctrl+C` / `Ctrl+V` | Copiar / pegar |
| `Ctrl+D` | Duplicar |
| `Ctrl+B` / `Ctrl+I` | Negrita / itálica (editando texto enriquecido) |
| `Supr` / `Backspace` | Eliminar selección |
| `Escape` | Deseleccionar / cerrar paneles |
| `Ctrl/Cmd + clic` sobre texto-URL (clic simple en modo solo lectura) | Abrir enlace |

## 7. Tema claro/oscuro

![Diagrama de clases en tema claro](capturas/clases-claro.png)

Botón de sol/luna en la lista de lienzos o en la barra lateral del canvas. La preferencia se guarda en tu navegador.
