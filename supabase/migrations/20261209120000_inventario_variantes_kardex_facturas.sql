-- ════════════════════════════════════════════════════════════════════════════
-- Inventario por variantes + kardex + facturas con consecutivo — 2026-12-09
-- ════════════════════════════════════════════════════════════════════════════
-- Para que GRC AI OS maneje empresas con bodega (primer cliente: Ebano).
-- No cambia nada de lo que GRC usa hoy: solo agrega tablas y 3 columnas
-- opcionales a sales.
--
--   product_variants    talla/color de cada referencia (products), con codigo
--                       de barras unico por empresa, stock, costo y precio.
--   inventory_movements KARDEX: cada cambio de stock con tipo, cantidad, quien,
--                       cuando y por que. Solo se escribe desde las funciones.
--   invoices            factura (cabecera): numero consecutivo por empresa,
--                       cliente, asesor, canal, forma de pago, totales.
--   sales               + invoice_id, variant_id, discount_amount (las lineas).
--   invoice_counters    ultimo numero de factura por empresa (interno).
--
-- Funciones (unica via para mover stock desde la app):
--   registrar_venta()   venta atomica: bloquea las variantes, valida stock,
--                       asigna consecutivo, crea factura y lineas, descuenta
--                       stock y escribe el kardex. Todo o nada.
--   ajustar_inventario() ajuste/ingreso/conteo, solo admins, con kardex.
--   fijar_consecutivo() solo admins: fija el ultimo numero usado.
--
-- Seguridad (reglas de CLAUDE.md): RLS en toda tabla nueva, politicas por
-- empresa, nada para anon, funciones solo para authenticated.
-- Reversion y verificacion: al final del archivo.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. Variantes ──────────────────────────────────────────────────────────────
CREATE TABLE public.product_variants (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id     uuid NOT NULL REFERENCES public.products(id)  ON DELETE CASCADE,
  codigo_barras  text NOT NULL,
  color          text,
  talla          text,
  origen         text,                     -- codigo de origen/lote (ej. 240801E)
  costo          numeric NOT NULL DEFAULT 0,
  precio         numeric NOT NULL DEFAULT 0,
  stock          integer NOT NULL DEFAULT 0,
  activo         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variants_codigo_unico UNIQUE (company_id, codigo_barras)
);
CREATE INDEX product_variants_product_idx ON public.product_variants (product_id);
CREATE INDEX product_variants_company_idx ON public.product_variants (company_id);

CREATE TRIGGER update_product_variants_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- El stock solo cambia por las funciones (que dejan kardex). Desde la app,
-- un UPDATE directo de stock se rechaza. Sin usuario (SQL Editor / cargas
-- revisadas) se permite.
CREATE OR REPLACE FUNCTION public.guard_variant_stock()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR current_setting('app.kardex', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.stock <> 0)
  OR (TG_OP = 'UPDATE' AND NEW.stock IS DISTINCT FROM OLD.stock) THEN
    RAISE EXCEPTION 'El stock solo se cambia con una venta o un ajuste de inventario'
      USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'No se puede mover una variante a otra empresa' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_variant_stock() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_variant_stock
  BEFORE INSERT OR UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.guard_variant_stock();

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_variants FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.product_variants FROM authenticated;

CREATE POLICY "Members read their company variants"
  ON public.product_variants FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));
CREATE POLICY "Admins insert variants"
  ON public.product_variants FOR INSERT TO authenticated
  WITH CHECK (public.is_company_admin(company_id)
              AND EXISTS (SELECT 1 FROM public.products p
                          WHERE p.id = product_id AND p.company_id = product_variants.company_id));
CREATE POLICY "Admins update variants"
  ON public.product_variants FOR UPDATE TO authenticated
  USING (public.is_company_admin(company_id))
  WITH CHECK (public.is_company_admin(company_id));
CREATE POLICY "Admins delete variants"
  ON public.product_variants FOR DELETE TO authenticated
  USING (public.is_company_admin(company_id));

-- ── 2. Facturas (cabecera) ────────────────────────────────────────────────────
CREATE TABLE public.invoices (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id             uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  numero                 bigint NOT NULL,
  fecha                  timestamptz NOT NULL DEFAULT now(),
  seller_id              uuid REFERENCES public.sellers(id) ON DELETE SET NULL,
  canal                  text,
  forma_pago             text,
  cliente_nombre         text,
  cliente_telefono       text,
  cliente_identificacion text,
  subtotal               numeric NOT NULL DEFAULT 0,
  descuento              numeric NOT NULL DEFAULT 0,
  total                  numeric NOT NULL DEFAULT 0,
  factura_electronica    boolean NOT NULL DEFAULT false,
  estado                 text NOT NULL DEFAULT 'emitida' CHECK (estado IN ('emitida','anulada')),
  origen                 text NOT NULL DEFAULT 'app' CHECK (origen IN ('app','historico_excel')),
  nota                   text,
  created_by             uuid DEFAULT auth.uid(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoices_numero_unico UNIQUE (company_id, numero)
);
CREATE INDEX invoices_company_fecha_idx ON public.invoices (company_id, fecha DESC);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoices FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.invoices FROM authenticated;

CREATE POLICY "Members read their company invoices"
  ON public.invoices FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));
-- Escritura: solo por registrar_venta(). Sin politicas de escritura a proposito.

-- ── 3. Lineas: columnas nuevas en sales ───────────────────────────────────────
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS invoice_id      uuid REFERENCES public.invoices(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS variant_id      uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount_amount numeric NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS sales_invoice_idx ON public.sales (invoice_id);
CREATE INDEX IF NOT EXISTS sales_variant_idx ON public.sales (variant_id);

-- ── 4. Kardex ─────────────────────────────────────────────────────────────────
CREATE TABLE public.inventory_movements (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  variant_id       uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  tipo             text NOT NULL CHECK (tipo IN ('carga_inicial','venta','devolucion','ingreso','ajuste','conteo')),
  cantidad         integer NOT NULL,           -- con signo: venta = negativa
  stock_resultante integer NOT NULL,
  invoice_id       uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  nota             text,
  user_id          uuid DEFAULT auth.uid(),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_variant_idx ON public.inventory_movements (variant_id, created_at DESC);
CREATE INDEX inventory_movements_company_idx ON public.inventory_movements (company_id, created_at DESC);

ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_movements FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.inventory_movements FROM authenticated;

CREATE POLICY "Members read their company movements"
  ON public.inventory_movements FOR SELECT TO authenticated
  USING (public.user_belongs_to_company(company_id));
-- El kardex no se edita ni se borra: solo lo escriben las funciones.

-- ── 5. Consecutivo por empresa (interno) ──────────────────────────────────────
CREATE TABLE public.invoice_counters (
  company_id     uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  ultimo_numero  bigint NOT NULL DEFAULT 0
);
ALTER TABLE public.invoice_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invoice_counters FROM anon, authenticated;

-- ── 6. Funciones ──────────────────────────────────────────────────────────────

-- 6.1 Venta atomica
-- p_lineas: [{"variant_id": "...", "cantidad": 1, "descuento": 0}, ...]
-- El precio sale de la variante (el vendedor no lo puede cambiar); el descuento
-- es por linea en pesos.
CREATE OR REPLACE FUNCTION public.registrar_venta(
  p_company_id          uuid,
  p_lineas              jsonb,
  p_seller_id           uuid    DEFAULT NULL,
  p_canal               text    DEFAULT NULL,
  p_forma_pago          text    DEFAULT NULL,
  p_cliente_nombre      text    DEFAULT NULL,
  p_cliente_telefono    text    DEFAULT NULL,
  p_cliente_identificacion text DEFAULT NULL,
  p_factura_electronica boolean DEFAULT false,
  p_nota                text    DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_linea      jsonb;
  v_var        public.product_variants%ROWTYPE;
  v_cant       integer;
  v_desc       numeric;
  v_numero     bigint;
  v_invoice_id uuid;
  v_subtotal   numeric := 0;
  v_descuento  numeric := 0;
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'No perteneces a esta empresa' USING ERRCODE = '42501';
  END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
    RAISE EXCEPTION 'La venta no tiene prendas';
  END IF;
  IF p_seller_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.sellers WHERE id = p_seller_id AND company_id = p_company_id) THEN
    RAISE EXCEPTION 'El asesor no es de esta empresa';
  END IF;

  -- Bloquea todas las variantes de la venta, en orden fijo (evita bloqueos cruzados).
  PERFORM 1 FROM public.product_variants
   WHERE id IN (SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(p_lineas) e)
   ORDER BY id FOR UPDATE;

  -- Valida todo antes de escribir nada.
  FOR v_linea IN SELECT * FROM jsonb_array_elements(p_lineas) LOOP
    v_cant := COALESCE((v_linea->>'cantidad')::integer, 0);
    v_desc := COALESCE((v_linea->>'descuento')::numeric, 0);
    SELECT * INTO v_var FROM public.product_variants WHERE id = (v_linea->>'variant_id')::uuid;
    IF NOT FOUND OR v_var.company_id <> p_company_id THEN
      RAISE EXCEPTION 'Prenda no encontrada en esta empresa';
    END IF;
    IF v_cant <= 0 THEN RAISE EXCEPTION 'Cantidad invalida para %', v_var.codigo_barras; END IF;
    IF NOT v_var.activo THEN RAISE EXCEPTION 'La prenda % esta inactiva', v_var.codigo_barras; END IF;
    IF v_var.stock < v_cant THEN
      RAISE EXCEPTION 'Agotado: % (talla %, %) — quedan %', v_var.codigo_barras, v_var.talla, v_var.color, v_var.stock
        USING ERRCODE = 'P0001';
    END IF;
    IF v_desc < 0 OR v_desc > v_var.precio * v_cant THEN
      RAISE EXCEPTION 'Descuento invalido para %', v_var.codigo_barras;
    END IF;
    v_subtotal  := v_subtotal + v_var.precio * v_cant;
    v_descuento := v_descuento + v_desc;
  END LOOP;

  -- Consecutivo (la fila del contador queda bloqueada hasta terminar).
  INSERT INTO public.invoice_counters (company_id, ultimo_numero) VALUES (p_company_id, 0)
    ON CONFLICT (company_id) DO NOTHING;
  UPDATE public.invoice_counters SET ultimo_numero = ultimo_numero + 1
   WHERE company_id = p_company_id RETURNING ultimo_numero INTO v_numero;

  INSERT INTO public.invoices (company_id, numero, seller_id, canal, forma_pago,
    cliente_nombre, cliente_telefono, cliente_identificacion,
    subtotal, descuento, total, factura_electronica, nota, created_by)
  VALUES (p_company_id, v_numero, p_seller_id, p_canal, p_forma_pago,
    p_cliente_nombre, p_cliente_telefono, p_cliente_identificacion,
    v_subtotal, v_descuento, v_subtotal - v_descuento, COALESCE(p_factura_electronica,false), p_nota, auth.uid())
  RETURNING id INTO v_invoice_id;

  PERFORM set_config('app.kardex', 'on', true);

  FOR v_linea IN SELECT * FROM jsonb_array_elements(p_lineas) LOOP
    v_cant := (v_linea->>'cantidad')::integer;
    v_desc := COALESCE((v_linea->>'descuento')::numeric, 0);
    UPDATE public.product_variants SET stock = stock - v_cant
     WHERE id = (v_linea->>'variant_id')::uuid
     RETURNING * INTO v_var;

    INSERT INTO public.sales (company_id, invoice_id, product_id, variant_id, seller_id,
      quantity, unit_price, discount_amount, total_amount, final_price,
      cost_at_sale, margin_at_sale, margin_percent_at_sale,
      client_name, client_phone, sales_channel, payment_method,
      payment_status, sale_type, sale_source, sale_date)
    VALUES (p_company_id, v_invoice_id, v_var.product_id, v_var.id, p_seller_id,
      v_cant, v_var.precio, v_desc, v_var.precio * v_cant - v_desc, v_var.precio * v_cant - v_desc,
      v_var.costo * v_cant, (v_var.precio * v_cant - v_desc) - v_var.costo * v_cant,
      CASE WHEN v_var.precio * v_cant - v_desc > 0
           THEN round(((v_var.precio * v_cant - v_desc) - v_var.costo * v_cant) / (v_var.precio * v_cant - v_desc) * 100, 2) END,
      p_cliente_nombre, p_cliente_telefono, p_canal, p_forma_pago,
      'pagado', 'directa',
      CASE WHEN p_canal ILIKE 'punto%venta' OR p_canal ILIKE 'tienda' THEN 'presencial'::sale_source ELSE 'digital'::sale_source END,
      now());

    INSERT INTO public.inventory_movements (company_id, variant_id, tipo, cantidad, stock_resultante, invoice_id, user_id)
    VALUES (p_company_id, v_var.id, 'venta', -v_cant, v_var.stock, v_invoice_id, auth.uid());
  END LOOP;

  PERFORM set_config('app.kardex', 'off', true);

  RETURN jsonb_build_object('invoice_id', v_invoice_id, 'numero', v_numero,
                            'total', v_subtotal - v_descuento);
END $$;

-- 6.2 Ajuste de inventario (solo admins)
-- p_tipo: 'ingreso' (suma p_cantidad), 'ajuste' (suma/resta p_cantidad con signo),
--         'conteo' (p_cantidad = lo contado; deja el stock en ese numero),
--         'devolucion' (suma p_cantidad).
CREATE OR REPLACE FUNCTION public.ajustar_inventario(
  p_variant_id uuid,
  p_tipo       text,
  p_cantidad   integer,
  p_nota       text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_var   public.product_variants%ROWTYPE;
  v_delta integer;
BEGIN
  SELECT * INTO v_var FROM public.product_variants WHERE id = p_variant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prenda no encontrada'; END IF;
  IF NOT public.is_company_admin(v_var.company_id) THEN
    RAISE EXCEPTION 'Solo un administrador puede ajustar el inventario' USING ERRCODE = '42501';
  END IF;
  IF p_tipo NOT IN ('ingreso','ajuste','conteo','devolucion') THEN
    RAISE EXCEPTION 'Tipo de movimiento invalido: %', p_tipo;
  END IF;
  IF p_cantidad IS NULL THEN RAISE EXCEPTION 'Falta la cantidad'; END IF;
  IF p_tipo IN ('ingreso','devolucion') AND p_cantidad <= 0 THEN
    RAISE EXCEPTION 'La cantidad debe ser mayor que cero';
  END IF;
  IF p_tipo = 'conteo' AND p_cantidad < 0 THEN
    RAISE EXCEPTION 'El conteo no puede ser negativo';
  END IF;

  v_delta := CASE WHEN p_tipo = 'conteo' THEN p_cantidad - v_var.stock ELSE p_cantidad END;
  IF v_var.stock + v_delta < 0 THEN
    RAISE EXCEPTION 'El ajuste dejaria el stock en negativo (%)', v_var.stock + v_delta;
  END IF;

  PERFORM set_config('app.kardex', 'on', true);
  UPDATE public.product_variants SET stock = stock + v_delta WHERE id = p_variant_id RETURNING * INTO v_var;
  PERFORM set_config('app.kardex', 'off', true);

  INSERT INTO public.inventory_movements (company_id, variant_id, tipo, cantidad, stock_resultante, nota, user_id)
  VALUES (v_var.company_id, v_var.id, p_tipo, v_delta, v_var.stock, p_nota, auth.uid());

  RETURN jsonb_build_object('variant_id', v_var.id, 'stock', v_var.stock, 'movimiento', v_delta);
END $$;

-- 6.3 Fijar el ultimo numero de factura usado (solo admins)
CREATE OR REPLACE FUNCTION public.fijar_consecutivo(p_company_id uuid, p_ultimo_numero bigint)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_company_admin(p_company_id) THEN
    RAISE EXCEPTION 'Solo un administrador puede cambiar el consecutivo' USING ERRCODE = '42501';
  END IF;
  IF p_ultimo_numero < 0 THEN RAISE EXCEPTION 'Numero invalido'; END IF;
  IF EXISTS (SELECT 1 FROM public.invoices WHERE company_id = p_company_id AND numero > p_ultimo_numero) THEN
    RAISE EXCEPTION 'Ya existen facturas con numero mayor a %', p_ultimo_numero;
  END IF;
  INSERT INTO public.invoice_counters (company_id, ultimo_numero) VALUES (p_company_id, p_ultimo_numero)
    ON CONFLICT (company_id) DO UPDATE SET ultimo_numero = EXCLUDED.ultimo_numero;
  RETURN p_ultimo_numero;
END $$;

REVOKE ALL ON FUNCTION public.registrar_venta(uuid, jsonb, uuid, text, text, text, text, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ajustar_inventario(uuid, text, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fijar_consecutivo(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_venta(uuid, jsonb, uuid, text, text, text, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ajustar_inventario(uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fijar_consecutivo(uuid, bigint) TO authenticated;

COMMIT;

-- ════════════════════════════════════════════════════════════════════════════
-- VERIFICACION
-- ════════════════════════════════════════════════════════════════════════════
--   select relname, relrowsecurity from pg_class
--    where relname in ('product_variants','invoices','inventory_movements','invoice_counters');  -- todas true
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_name in ('product_variants','invoices','inventory_movements','invoice_counters')
--      and grantee = 'anon';                                                                       -- 0 filas
--   Prueba funcional (empresa Demo): crear producto + variante, ajustar_inventario(conteo 2),
--   registrar_venta de 2 -> ok; otra venta de 1 -> 'Agotado'; kardex con 2 movimientos.
--
-- ════════════════════════════════════════════════════════════════════════════
-- REVERSION (borra las tablas nuevas y lo que tengan; solo si no hay datos reales)
-- ════════════════════════════════════════════════════════════════════════════
--   BEGIN;
--   DROP FUNCTION IF EXISTS public.registrar_venta(uuid, jsonb, uuid, text, text, text, text, text, boolean, text);
--   DROP FUNCTION IF EXISTS public.ajustar_inventario(uuid, text, integer, text);
--   DROP FUNCTION IF EXISTS public.fijar_consecutivo(uuid, bigint);
--   ALTER TABLE public.sales DROP COLUMN IF EXISTS invoice_id, DROP COLUMN IF EXISTS variant_id,
--                            DROP COLUMN IF EXISTS discount_amount;
--   DROP TABLE IF EXISTS public.inventory_movements, public.invoice_counters,
--                        public.invoices, public.product_variants;
--   DROP FUNCTION IF EXISTS public.guard_variant_stock();
--   COMMIT;
