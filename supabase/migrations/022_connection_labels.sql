-- Deriva — texto sobre las conexiones (etiquetas de arista)
-- Apply via: Supabase SQL editor

-- ═══ connections.label ═════════════════════════════════════════════════════════
-- Texto que viaja sobre la línea: el "sí"/"no" de una salida de decisión, el
-- nombre de la señal que se emite, la cardinalidad de una relación. Sin esto,
-- las dos flechas que salen de un rombo son indistinguibles — que era la mayor
-- pérdida de información de un diagrama de Deriva frente al mismo diagrama en
-- Miro o en Mermaid.
--
-- Forma: { content, fontFamily, fontSize, color, bgFill, position }, donde
-- `position` es el punto sobre la curva (0 = origen, 1 = destino, 0.5 = medio).
-- Ver ConnectionLabel en src/types/index.ts.
--
-- NULL en toda conexión sin texto; un `content` vacío se trata igual que NULL
-- (no se dibuja nada) y el editor borra el campo entero al vaciarlo.
ALTER TABLE connections ADD COLUMN label jsonb;
