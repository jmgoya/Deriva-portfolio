-- Deriva — sincronización en tiempo real de lienzos compartidos (lado servidor)
-- Apply via: Supabase SQL editor
--
-- `shapes` y `connections` ya estaban en la publicación `supabase_realtime`
-- desde 001_init.sql, así que Postgres ya emitía eventos postgres_changes
-- para esas tablas — lo que faltaba era código cliente suscribiéndose (ver
-- src/hooks/useSupabasePersistence.ts) y esto: por default Postgres usa
-- REPLICA IDENTITY DEFAULT, que en un evento DELETE solo incluye las columnas
-- de la primary key (`id`) en el registro `old` del WAL — NO `board_id`. El
-- cliente se suscribe filtrando por `board_id=eq.<boardId>`, y Realtime
-- evalúa ese filtro contra las columnas presentes en el WAL: sin
-- REPLICA IDENTITY FULL, un DELETE nunca matchea el filtro y el evento se
-- descarta en el server antes de llegar a ningún cliente.

ALTER TABLE shapes      REPLICA IDENTITY FULL;
ALTER TABLE connections REPLICA IDENTITY FULL;

-- boards queda fuera a propósito: esta iteración solo sincroniza contenido
-- del lienzo (shapes/connections), no título/config del board. El mismo
-- canal por board_id es el lugar natural para sumarlo si hace falta después.
