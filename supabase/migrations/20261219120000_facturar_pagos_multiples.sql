-- ════════════════════════════════════════════════════════════════════════════
-- Facturar como la macro: varias formas de pago, datos de cliente y envío — 2026-12-19
-- ════════════════════════════════════════════════════════════════════════════
-- La macro de Ébano permite hasta 4 formas de pago por factura (ej. efectivo +
-- Nequi), cada una con su cuenta bancaria, más "otros cobros" (envío) y los datos
-- del cliente que salen en el tiquete. invoices solo guardaba una forma de pago.
--
-- Qué hace:
--   invoices  + pagos jsonb        [{"forma":"Efectivo","cuenta":null,"valor":50000}, ...]
--             + cambio             lo que se devuelve en efectivo
--             + otros_cobros / otros_cobros_concepto   (envío, domicilio)
--             + cliente_correo / cliente_direccion / cliente_barrio
--   registrar_venta_v2()  igual que registrar_venta() (atómica, stock, consecutivo,
--             kardex) + pagos, envío y datos de cliente. Valida que lo pagado
--             cubra el total; solo el efectivo puede dar cambio.
--
-- No cambia ni borra datos. registrar_venta() sigue existiendo tal cual.
-- Seguridad (CLAUDE.md): sin tablas nuevas; la función nueva solo para authenticated.
-- Reversión y verificación al final.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS pagos                 jsonb   NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cambio                numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS otros_cobros          numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS otros_cobros_concepto text,
  ADD COLUMN IF NOT EXISTS cliente_correo        text,
  ADD COLUMN IF NOT EXISTS cliente_direccion     text,
  ADD COLUMN IF NOT EXISTS cliente_barrio        text;

-- Búsqueda de cliente recurrente por cédula o celular (autocompletar en Facturar).
CREATE INDEX IF NOT EXISTS invoices_company_ident_idx
  ON public.invoices (company_id, cliente_identificacion) WHERE cliente_identificacion IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoices_company_tel_idx
  ON public.invoices (company_id, cliente_telefono) WHERE cliente_telefono IS NOT NULL;

-- p_lineas:  [{"variant_id": "...", "cantidad": 1, "descuento": 0}, ...]
-- p_pagos:   [{"forma": "Efectivo", "cuenta": null, "valor": 50000}, ...]  (1 a 4)
-- p_cliente: {"nombre","telefono","identificacion","correo","direccion","barrio"}
CREATE OR REPLACE FUNCTION public.registrar_venta_v2(
  p_company_id           uuid,
  p_lineas               jsonb,
  p_pagos                jsonb,
  p_seller_id            uuid    DEFAULT NULL,
  p_canal                text    DEFAULT NULL,
  p_cliente              jsonb   DEFAULT '{}'::jsonb,
  p_otros_cobros         numeric DEFAULT 0,
  p_otros_cobros_concepto text   DEFAULT NULL,
  p_factura_electronica  boolean DEFAULT false,
  p_nota                 text    DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_linea      jsonb;
  v_pago       jsonb;
  v_var        public.product_variants%ROWTYPE;
  v_cant       integer;
  v_desc       numeric;
  v_numero     bigint;
  v_invoice_id uuid;
  v_subtotal   numeric := 0;
  v_descuento  numeric := 0;
  v_otros      numeric := COALESCE(p_otros_cobros, 0);
  v_total      numeric;
  v_pagado     numeric := 0;
  v_efectivo   numeric := 0;
  v_cambio     numeric := 0;
  v_principal  text;
  v_max        numeric := -1;
  v_por_cobrar boolean := false;
  v_cli        jsonb := COALESCE(p_cliente, '{}'::jsonb);
BEGIN
  IF NOT public.user_belongs_to_company(p_company_id) THEN
    RAISE EXCEPTION 'No perteneces a esta empresa' USING ERRCODE = '42501';
  END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
    RAISE EXCEPTION 'La venta no tiene prendas';
  END IF;
  IF p_pagos IS NULL OR jsonb_typeof(p_pagos) <> 'array'
     OR jsonb_array_length(p_pagos) = 0 OR jsonb_array_length(p_pagos) > 4 THEN
    RAISE EXCEPTION 'La factura necesita entre 1 y 4 formas de pago';
  END IF;
  IF v_otros < 0 THEN RAISE EXCEPTION 'Otros cobros no puede ser negativo'; END IF;
  IF p_seller_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.sellers WHERE id = p_seller_id AND company_id = p_company_id) THEN
    RAISE EXCEPTION 'El asesor no es de esta empresa';
  END IF;

  -- Bloquea las variantes en orden fijo (evita bloqueos cruzados entre vendedores).
  PERFORM 1 FROM public.product_variants
   WHERE id IN (SELECT (e->>'variant_id')::uuid FROM jsonb_array_elements(p_lineas) e)
   ORDER BY id FOR UPDATE;

  -- Valida prendas antes de escribir nada.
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
  v_total := v_subtotal - v_descuento + v_otros;

  -- Valida pagos: cubren el total; solo el efectivo puede dar cambio.
  FOR v_pago IN SELECT * FROM jsonb_array_elements(p_pagos) LOOP
    IF COALESCE(trim(v_pago->>'forma'), '') = '' THEN RAISE EXCEPTION 'Falta la forma de pago'; END IF;
    IF COALESCE((v_pago->>'valor')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'El valor de % debe ser mayor que cero', v_pago->>'forma';
    END IF;
    v_pagado := v_pagado + (v_pago->>'valor')::numeric;
    IF v_pago->>'forma' ILIKE 'efectivo' THEN v_efectivo := v_efectivo + (v_pago->>'valor')::numeric; END IF;
    IF v_pago->>'forma' ILIKE 'por cobrar' THEN v_por_cobrar := true; END IF;
    IF (v_pago->>'valor')::numeric > v_max THEN
      v_max := (v_pago->>'valor')::numeric; v_principal := v_pago->>'forma';
    END IF;
  END LOOP;
  IF v_pagado < v_total THEN
    RAISE EXCEPTION 'Faltan $% por pagar', to_char(v_total - v_pagado, 'FM999G999G999');
  END IF;
  v_cambio := v_pagado - v_total;
  IF v_cambio > v_efectivo THEN
    RAISE EXCEPTION 'Lo pagado supera el total en $% y solo el efectivo puede dar cambio',
      to_char(v_cambio, 'FM999G999G999');
  END IF;

  -- Consecutivo (la fila del contador queda bloqueada hasta terminar).
  INSERT INTO public.invoice_counters (company_id, ultimo_numero) VALUES (p_company_id, 0)
    ON CONFLICT (company_id) DO NOTHING;
  UPDATE public.invoice_counters SET ultimo_numero = ultimo_numero + 1
   WHERE company_id = p_company_id RETURNING ultimo_numero INTO v_numero;

  INSERT INTO public.invoices (company_id, numero, seller_id, canal, forma_pago, pagos, cambio,
    otros_cobros, otros_cobros_concepto,
    cliente_nombre, cliente_telefono, cliente_identificacion,
    cliente_correo, cliente_direccion, cliente_barrio,
    subtotal, descuento, total, factura_electronica, nota, created_by)
  VALUES (p_company_id, v_numero, p_seller_id, p_canal, v_principal, p_pagos, v_cambio,
    v_otros, NULLIF(trim(p_otros_cobros_concepto), ''),
    NULLIF(trim(v_cli->>'nombre'), ''), NULLIF(trim(v_cli->>'telefono'), ''), NULLIF(trim(v_cli->>'identificacion'), ''),
    NULLIF(trim(v_cli->>'correo'), ''), NULLIF(trim(v_cli->>'direccion'), ''), NULLIF(trim(v_cli->>'barrio'), ''),
    v_subtotal, v_descuento, v_total, COALESCE(p_factura_electronica, false), p_nota, auth.uid())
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
      NULLIF(trim(v_cli->>'nombre'), ''), NULLIF(trim(v_cli->>'telefono'), ''), p_canal, v_principal,
      CASE WHEN v_por_cobrar THEN 'pendiente'::payment_status ELSE 'pagado'::payment_status END,
      'directa',
      CASE WHEN p_canal ILIKE 'punto%venta' OR p_canal ILIKE 'tienda' THEN 'presencial'::sale_source ELSE 'digital'::sale_source END,
      now());

    INSERT INTO public.inventory_movements (company_id, variant_id, tipo, cantidad, stock_resultante, invoice_id, user_id)
    VALUES (p_company_id, v_var.id, 'venta', -v_cant, v_var.stock, v_invoice_id, auth.uid());
  END LOOP;

  PERFORM set_config('app.kardex', 'off', true);

  RETURN jsonb_build_object('invoice_id', v_invoice_id, 'numero', v_numero,
                            'total', v_total, 'cambio', v_cambio);
END $$;

REVOKE ALL ON FUNCTION public.registrar_venta_v2(uuid, jsonb, jsonb, uuid, text, jsonb, numeric, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_venta_v2(uuid, jsonb, jsonb, uuid, text, jsonb, numeric, text, boolean, text) TO authenticated;

COMMIT;

-- ── Verificación ──────────────────────────────────────────────────────────────
-- select column_name from information_schema.columns
--  where table_name = 'invoices' and column_name in ('pagos','cambio','otros_cobros','cliente_correo');
-- select has_function_privilege('anon', 'public.registrar_venta_v2(uuid,jsonb,jsonb,uuid,text,jsonb,numeric,text,boolean,text)', 'execute');  -- false
--
-- ── Reversión ─────────────────────────────────────────────────────────────────
-- DROP FUNCTION IF EXISTS public.registrar_venta_v2(uuid, jsonb, jsonb, uuid, text, jsonb, numeric, text, boolean, text);
-- DROP INDEX IF EXISTS public.invoices_company_ident_idx;
-- DROP INDEX IF EXISTS public.invoices_company_tel_idx;
-- ALTER TABLE public.invoices
--   DROP COLUMN IF EXISTS pagos, DROP COLUMN IF EXISTS cambio,
--   DROP COLUMN IF EXISTS otros_cobros, DROP COLUMN IF EXISTS otros_cobros_concepto,
--   DROP COLUMN IF EXISTS cliente_correo, DROP COLUMN IF EXISTS cliente_direccion, DROP COLUMN IF EXISTS cliente_barrio;
