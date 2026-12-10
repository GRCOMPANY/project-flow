-- ════════════════════════════════════════════════════════════════════
-- Separar EQUIPO (quién vende) de CLIENTES (quién compra)
--   Antes: sales.seller_id servía para dos cosas distintas — en GRC era el
--   revendedor que compraba; en Ebano, el asesor que atendía.
--   Ahora:
--     sellers            = equipo de la empresa (asesor / interno)
--     clientes (nueva)   = quien compra: mayorista, revendedor o detal
--     sales.seller_id    = quién vendió      sales.cliente_id = quién compró
--   No se borra ningún dato. Las filas de sellers tipo revendedor/mayorista
--   se quedan donde están (la app ya no las muestra como equipo).
-- Reversión y verificación al final del archivo.
-- ════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. Tabla clientes ───────────────────────────────────────────────
CREATE TABLE public.clientes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  nombre           text NOT NULL,
  tipo             text NOT NULL DEFAULT 'mayorista'
                   CHECK (tipo IN ('mayorista', 'revendedor', 'detal')),
  contacto         text,
  documento        text,
  ciudad           text,
  notas            text,
  activo           boolean NOT NULL DEFAULT true,
  origen_seller_id uuid,  -- de qué fila de sellers vino (trazabilidad / reversión)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clientes_company_nombre_idx ON public.clientes (company_id, nombre);

CREATE TRIGGER update_clientes_updated_at BEFORE UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clientes FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.clientes FROM authenticated;

-- Mismas reglas que sellers y sales: todos los de la empresa ven, solo admins escriben.
CREATE POLICY "Users see own company clientes" ON public.clientes
  FOR SELECT TO authenticated USING (public.user_belongs_to_company(company_id));
CREATE POLICY "Company admins can insert clientes" ON public.clientes
  FOR INSERT TO authenticated WITH CHECK (public.is_company_admin(company_id));
CREATE POLICY "Company admins can update clientes" ON public.clientes
  FOR UPDATE TO authenticated USING (public.is_company_admin(company_id))
  WITH CHECK (public.is_company_admin(company_id));
CREATE POLICY "Company admins can delete clientes" ON public.clientes
  FOR DELETE TO authenticated USING (public.is_company_admin(company_id));

-- ── 2. La venta guarda quién compró ─────────────────────────────────
ALTER TABLE public.sales
  ADD COLUMN cliente_id uuid REFERENCES public.clientes(id) ON DELETE SET NULL;
CREATE INDEX sales_cliente_idx ON public.sales (cliente_id) WHERE cliente_id IS NOT NULL;

-- Un vendedor nuevo es del equipo por defecto (antes: 'revendedor').
ALTER TABLE public.sellers ALTER COLUMN type SET DEFAULT 'asesor';

-- ── 3. Mover revendedores/mayoristas de sellers a clientes ──────────
INSERT INTO public.clientes (company_id, nombre, tipo, contacto, notas, activo, origen_seller_id, created_at)
SELECT company_id, name, type, contact, notes, status = 'activo', id, created_at
FROM public.sellers
WHERE type IN ('revendedor', 'mayorista') AND company_id IS NOT NULL;

-- Sus ventas pasan a cliente_id; seller_id queda libre para "quién vendió".
UPDATE public.sales s
SET cliente_id = c.id, seller_id = NULL
FROM public.clientes c
WHERE c.origen_seller_id IS NOT NULL AND s.seller_id = c.origen_seller_id;

-- ── 4. Resúmenes en el servidor (sin tope de 1.000 filas) ───────────
CREATE OR REPLACE FUNCTION public.resumen_equipo(p_company_id uuid, p_desde date, p_hasta date)
RETURNS TABLE (seller_id uuid, ventas numeric, unidades bigint, facturas bigint, ganancia numeric, ultima_venta timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'Sin acceso a esta empresa' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT sl.id,
         coalesce(sum(s.total_amount), 0)::numeric,
         coalesce(sum(s.quantity), 0)::bigint,
         count(DISTINCT coalesce(s.invoice_id::text, s.id::text)) FILTER (WHERE s.id IS NOT NULL),
         coalesce(sum(coalesce(s.margin_at_sale, 0) * s.quantity), 0)::numeric,
         (SELECT max(x.sale_date) FROM public.sales x WHERE x.seller_id = sl.id)
  FROM public.sellers sl
  LEFT JOIN public.sales s
    ON s.seller_id = sl.id
   AND (s.sale_date AT TIME ZONE 'America/Bogota')::date BETWEEN p_desde AND p_hasta
  WHERE sl.company_id = p_company_id
  GROUP BY sl.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resumen_clientes(p_company_id uuid)
RETURNS TABLE (cliente_id uuid, comprado numeric, pagado numeric, por_cobrar numeric, compras bigint, ultima_compra timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'Sin acceso a esta empresa' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id,
         coalesce(sum(s.total_amount), 0)::numeric,
         coalesce(sum(s.total_amount) FILTER (WHERE s.payment_status = 'pagado'), 0)::numeric,
         coalesce(sum(s.total_amount) FILTER (WHERE s.payment_status = 'pendiente'), 0)::numeric,
         count(DISTINCT coalesce(s.invoice_id::text, s.id::text)) FILTER (WHERE s.id IS NOT NULL),
         max(s.sale_date)
  FROM public.clientes c
  LEFT JOIN public.sales s ON s.cliente_id = c.id
  WHERE c.company_id = p_company_id
  GROUP BY c.id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.resumen_equipo(uuid, date, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.resumen_clientes(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.resumen_equipo(uuid, date, date) TO authenticated;
GRANT  EXECUTE ON FUNCTION public.resumen_clientes(uuid) TO authenticated;

COMMIT;

-- ════════════════════════════════════════════════════════════════════
-- VERIFICACIÓN
-- ════════════════════════════════════════════════════════════════════
-- select c.name, s.type, count(*) from sellers s join companies c on c.id = s.company_id group by 1,2;
-- select c.name, cl.tipo, count(*) from clientes cl join companies c on c.id = cl.company_id group by 1,2;
--   → GRC: 1 cliente revendedor. Ebano: 0 clientes, 10 asesores intactos.
-- select count(*) from sales where cliente_id is not null;           → 1 (la venta del revendedor de GRC)
-- select count(*) from sales where seller_id is not null and company_id = <ebano>;  → 6169 (sin cambios)
-- select relrowsecurity from pg_class where relname = 'clientes';     → true
-- Como usuario de Ebano: select * from clientes;  → solo filas de Ebano (hoy 0)

-- ════════════════════════════════════════════════════════════════════
-- REVERSIÓN
-- ════════════════════════════════════════════════════════════════════
-- BEGIN;
-- UPDATE public.sales s SET seller_id = c.origen_seller_id
--   FROM public.clientes c WHERE s.cliente_id = c.id AND c.origen_seller_id IS NOT NULL;
-- DROP FUNCTION IF EXISTS public.resumen_equipo(uuid, date, date);
-- DROP FUNCTION IF EXISTS public.resumen_clientes(uuid);
-- ALTER TABLE public.sales DROP COLUMN IF EXISTS cliente_id;
-- ALTER TABLE public.sellers ALTER COLUMN type SET DEFAULT 'revendedor';
-- DROP TABLE IF EXISTS public.clientes;   -- ojo: borra clientes creados después de aplicar
-- COMMIT;
