-- ════════════════════════════════════════════════════════════════════
-- Separación multiempresa — Parte 1
--   1. Módulos por empresa (cada empresa ve solo lo que usa)
--   2. SKU único por empresa (antes era único en TODA la plataforma)
--   3. Métricas calculadas en el servidor (la app solo recibía 1.000 filas)
--   4. Corrección de datos: costo/margen por unidad en la línea de Ebano con cantidad 2
-- Reversión y verificación al final del archivo.
-- ════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. Módulos ──────────────────────────────────────────────────────
-- Claves: productos, inventario, ventas, vendedores, tienda, tareas, creativos,
--         proveedores, ia, revendedores, catalogo_mayorista
-- Default = lo que hoy ve una empresa nueva, menos lo exclusivo del modelo GRC.
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS modulos jsonb NOT NULL DEFAULT
  '{"productos":true,"inventario":false,"ventas":true,"vendedores":true,"tienda":true,"tareas":true,"creativos":true,"proveedores":true,"ia":true,"revendedores":false,"catalogo_mayorista":false}'::jsonb;

UPDATE public.companies SET modulos =
  '{"productos":true,"inventario":true,"ventas":true,"vendedores":true,"tienda":true,"tareas":true,"creativos":true,"proveedores":true,"ia":true,"revendedores":true,"catalogo_mayorista":true}'::jsonb
WHERE is_grc = true;

UPDATE public.companies SET modulos =
  '{"productos":true,"inventario":true,"ventas":true,"vendedores":true,"tienda":false,"tareas":false,"creativos":false,"proveedores":false,"ia":false,"revendedores":false,"catalogo_mayorista":false}'::jsonb
WHERE name = 'Ebano by Kellyfer';

-- Solo el equipo GRC (SuperAdmin) cambia módulos: es lo que define el plan del cliente.
CREATE OR REPLACE FUNCTION public.protect_company_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.is_grc_member() THEN
    RETURN NEW;
  END IF;
  IF NEW.id            IS DISTINCT FROM OLD.id
  OR NEW.is_grc        IS DISTINCT FROM OLD.is_grc
  OR NEW.linked_to_grc IS DISTINCT FROM OLD.linked_to_grc
  OR NEW.plan          IS DISTINCT FROM OLD.plan
  OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
  OR NEW.activo        IS DISTINCT FROM OLD.activo
  OR NEW.modulos       IS DISTINCT FROM OLD.modulos
  OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'No tienes permiso para cambiar estos datos de la empresa'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

-- ── 2. SKU único por empresa ────────────────────────────────────────
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_sku_unique;
ALTER TABLE public.products ADD CONSTRAINT products_company_sku_unique UNIQUE (company_id, sku);

-- ── 3. Métricas en el servidor ──────────────────────────────────────
-- Convención (la misma que usa la app al registrar ventas):
--   total_amount = lo cobrado en la línea; cost_at_sale y margin_at_sale = POR UNIDAD.
-- Fechas en hora de Bogotá, rango inclusivo.
CREATE OR REPLACE FUNCTION public.metricas_ventas(p_company_id uuid, p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $function$
DECLARE
  r jsonb;
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'Sin acceso a esta empresa' USING ERRCODE = '42501';
  END IF;

  WITH s AS (
    SELECT s.*, (s.sale_date AT TIME ZONE 'America/Bogota')::date AS dia
    FROM public.sales s
    WHERE s.company_id = p_company_id
      AND (s.sale_date AT TIME ZONE 'America/Bogota')::date BETWEEN p_desde AND p_hasta
  )
  SELECT jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'ventas',      coalesce(sum(total_amount), 0),
    'unidades',    coalesce(sum(quantity), 0),
    'lineas',      count(*),
    'facturas',    count(DISTINCT coalesce(invoice_id::text, id::text)),
    'costo',       coalesce(sum(coalesce(cost_at_sale, 0) * quantity), 0),
    'ganancia',    coalesce(sum(coalesce(margin_at_sale, 0) * quantity), 0),
    'margen_pct',  CASE WHEN coalesce(sum(total_amount), 0) = 0 THEN 0
                        ELSE round(100 * sum(coalesce(margin_at_sale, 0) * quantity) / sum(total_amount), 1) END,
    'ticket_promedio', CASE WHEN count(DISTINCT coalesce(invoice_id::text, id::text)) = 0 THEN 0
                        ELSE round(sum(total_amount) / count(DISTINCT coalesce(invoice_id::text, id::text))) END,
    'por_cobrar',  coalesce(sum(total_amount) FILTER (WHERE payment_status = 'pendiente'), 0),
    'por_dia', (SELECT coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'ventas', d.v, 'ganancia', d.g, 'unidades', d.u) ORDER BY d.dia), '[]'::jsonb)
                FROM (SELECT dia, sum(total_amount) v, sum(coalesce(margin_at_sale,0)*quantity) g, sum(quantity) u FROM s GROUP BY dia) d),
    'por_vendedor', (SELECT coalesce(jsonb_agg(jsonb_build_object('nombre', x.nombre, 'ventas', x.v, 'unidades', x.u) ORDER BY x.v DESC), '[]'::jsonb)
                FROM (SELECT coalesce(sl.name, 'Sin asignar') nombre, sum(s.total_amount) v, sum(s.quantity) u
                      FROM s LEFT JOIN public.sellers sl ON sl.id = s.seller_id GROUP BY 1) x),
    'por_canal', (SELECT coalesce(jsonb_agg(jsonb_build_object('canal', x.canal, 'ventas', x.v, 'unidades', x.u) ORDER BY x.v DESC), '[]'::jsonb)
                FROM (SELECT coalesce(nullif(sales_channel, ''), 'Sin canal') canal, sum(total_amount) v, sum(quantity) u FROM s GROUP BY 1) x),
    'top_productos', (SELECT coalesce(jsonb_agg(jsonb_build_object('producto_id', x.pid, 'nombre', x.nombre, 'sku', x.sku, 'ventas', x.v, 'unidades', x.u) ORDER BY x.u DESC, x.v DESC), '[]'::jsonb)
                FROM (SELECT s.product_id pid, p.name nombre, p.sku, sum(s.total_amount) v, sum(s.quantity) u
                      FROM s JOIN public.products p ON p.id = s.product_id
                      GROUP BY 1, 2, 3 ORDER BY 5 DESC, 4 DESC LIMIT 10) x)
  ) INTO r
  FROM s;

  RETURN r;
END;
$function$;

CREATE OR REPLACE FUNCTION public.metricas_inventario(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $function$
DECLARE
  r jsonb;
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'Sin acceso a esta empresa' USING ERRCODE = '42501';
  END IF;

  WITH v AS (
    SELECT pv.*, p.name AS producto, p.sku,
           (SELECT max(s.sale_date) FROM public.sales s WHERE s.variant_id = pv.id) AS ultima_venta,
           (SELECT coalesce(sum(s.quantity), 0) FROM public.sales s
             WHERE s.variant_id = pv.id AND s.sale_date >= now() - interval '30 days') AS vendidas_30d
    FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
    WHERE pv.company_id = p_company_id AND pv.activo
  )
  SELECT jsonb_build_object(
    'variantes',        count(*),
    'unidades',         coalesce(sum(stock) FILTER (WHERE stock > 0), 0),
    'valor_costo',      coalesce(sum(costo * stock) FILTER (WHERE stock > 0), 0),
    'valor_venta',      coalesce(sum(precio * stock) FILTER (WHERE stock > 0), 0),
    'agotadas',         count(*) FILTER (WHERE stock <= 0),
    'stock_negativo',   count(*) FILTER (WHERE stock < 0),
    'por_agotarse', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.vendidas_30d DESC), '[]'::jsonb) FROM (
        SELECT id variant_id, producto, sku, talla, color, stock, vendidas_30d FROM v
        WHERE vendidas_30d > 0 AND stock <= vendidas_30d ORDER BY vendidas_30d DESC LIMIT 10) x),
    'quietas', (SELECT jsonb_build_object(
        'unidades', coalesce(sum(stock), 0),
        'valor_costo', coalesce(sum(costo * stock), 0))
        FROM v WHERE stock > 0 AND (ultima_venta IS NULL OR ultima_venta < now() - interval '90 days'))
  ) INTO r
  FROM v;

  RETURN r;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.metricas_ventas(uuid, date, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.metricas_inventario(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.metricas_ventas(uuid, date, date) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.metricas_inventario(uuid) TO authenticated;

-- Índices para que las métricas no recorran toda la tabla
CREATE INDEX IF NOT EXISTS sales_company_date_idx ON public.sales (company_id, sale_date);
CREATE INDEX IF NOT EXISTS sales_variant_date_idx ON public.sales (variant_id, sale_date);

-- ── 4. Corrección de datos (Ebano): costo/margen por unidad ─────────
-- La carga histórica guardó costo y margen como total de la línea. Solo afecta
-- líneas con cantidad > 1 (hoy: 1 línea). Se pasa a la convención por unidad.
UPDATE public.sales s
SET cost_at_sale   = round(cost_at_sale / quantity, 2),
    margin_at_sale = round(margin_at_sale / quantity, 2)
WHERE s.company_id = (SELECT id FROM public.companies WHERE name = 'Ebano by Kellyfer')
  AND s.quantity > 1;

COMMIT;

-- ════════════════════════════════════════════════════════════════════
-- VERIFICACIÓN (correr después de aplicar)
-- ════════════════════════════════════════════════════════════════════
-- select name, modulos from companies order by is_grc desc;
-- select conname from pg_constraint where conrelid = 'public.products'::regclass and contype = 'u';
--   → debe salir products_company_sku_unique y NO products_sku_unique
-- select proname, proacl from pg_proc where proname like 'metricas_%';
--   → anon no debe aparecer en proacl
-- Como usuario de una empresa:  select metricas_ventas('<company_id>', '2026-12-01', '2026-12-06');
-- Como usuario de OTRA empresa: debe fallar con "Sin acceso a esta empresa".

-- ════════════════════════════════════════════════════════════════════
-- REVERSIÓN (solo si hay que deshacer)
-- ════════════════════════════════════════════════════════════════════
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.metricas_ventas(uuid, date, date);
-- DROP FUNCTION IF EXISTS public.metricas_inventario(uuid);
-- DROP INDEX IF EXISTS public.sales_company_date_idx;
-- DROP INDEX IF EXISTS public.sales_variant_date_idx;
-- ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_company_sku_unique;
-- ALTER TABLE public.products ADD CONSTRAINT products_sku_unique UNIQUE (sku);  -- falla si ya hay SKUs repetidos entre empresas
-- (restaurar protect_company_columns sin la línea de modulos: ver 20261208120000)
-- ALTER TABLE public.companies DROP COLUMN IF EXISTS modulos;
-- UPDATE public.sales SET cost_at_sale = cost_at_sale * quantity, margin_at_sale = margin_at_sale * quantity
--   WHERE company_id = (SELECT id FROM companies WHERE name = 'Ebano by Kellyfer') AND quantity > 1;
-- COMMIT;
