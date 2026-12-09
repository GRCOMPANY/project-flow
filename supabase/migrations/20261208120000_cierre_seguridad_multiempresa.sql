-- ════════════════════════════════════════════════════════════════════════════
-- Cierre de seguridad multiempresa — 2026-12-08
-- ════════════════════════════════════════════════════════════════════════════
-- Prerrequisito para cargar cualquier cliente externo (primer caso: Ebano).
-- Basado en la auditoria de la base REAL (pg_policies, grants, Security Advisor),
-- no solo en las migraciones del repo, que no reflejan todo lo que hay en prod.
--
-- Cierra:
--   1. CRITICO  companies: un admin de cualquier empresa podia cambiarse is_grc,
--               plan, linked_to_grc, owner_user_id o activo, y volverse "GRC"
--               (ver y editar TODAS las empresas). Registro abierto = cualquiera.
--   2. ALTO     products_seller_view: exponia sin login los productos activos de
--               TODAS las empresas activas. Ahora solo de empresas con
--               tienda_publica = true (opt-in, por defecto false).
--   3. ALTO     products_seller_view: anon/authenticated tenian INSERT, UPDATE,
--               DELETE, TRUNCATE sobre la vista. Queda solo SELECT.
--   4. ALTO     Storage (products, creatives): cualquier usuario con sesion podia
--               reemplazar o borrar archivos de cualquier empresa, y cualquiera
--               podia listar todos los archivos. Ahora cada quien solo modifica lo
--               que subio; las fotos siguen visibles por su URL publica.
--   5. MEDIO    Funciones SECURITY DEFINER ejecutables por anon: se quita EXECUTE
--               a anon (menos create_public_order, que es el pedido de la tienda).
--   6. MEDIO    anon tenia SELECT en 11 tablas internas. Se revoca.
--   7. MEDIO    Politicas con rol "public" (incluye visitantes) pasan a
--               "authenticated". store_config: solo admins escriben.
--
-- Como aplicarla: SQL Editor de Supabase -> pegar TODO el archivo -> Run.
-- Va en una transaccion: si algo falla, no queda nada a medias.
-- Pruebas: ver PRUEBAS al final del archivo. Deshacer: ver ROLLBACK al final.
-- ════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1. companies: columnas que solo GRC puede cambiar ─────────────────────────
CREATE OR REPLACE FUNCTION public.protect_company_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Sin usuario de la app (SQL Editor, service_role, procesos internos): permitido.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  -- El equipo GRC (SuperAdmin) si puede activar, cambiar plan, etc.
  IF public.is_grc_member() THEN
    RETURN NEW;
  END IF;
  IF NEW.id            IS DISTINCT FROM OLD.id
  OR NEW.is_grc        IS DISTINCT FROM OLD.is_grc
  OR NEW.linked_to_grc IS DISTINCT FROM OLD.linked_to_grc
  OR NEW.plan          IS DISTINCT FROM OLD.plan
  OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
  OR NEW.activo        IS DISTINCT FROM OLD.activo
  OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'No tienes permiso para cambiar estos datos de la empresa'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_company_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS protect_company_columns ON public.companies;
CREATE TRIGGER protect_company_columns
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_columns();

-- ── 2. Tienda publica por opt-in ──────────────────────────────────────────────
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS tienda_publica boolean NOT NULL DEFAULT false;

-- Hoy solo la tienda de GRC esta publicada. Si otra empresa ya tiene su tienda
-- /tienda/<slug> en uso, activarla a mano despues:  UPDATE companies SET tienda_publica = true WHERE slug = '...';
UPDATE public.companies SET tienda_publica = true WHERE is_grc = true;

GRANT SELECT (tienda_publica) ON public.companies TO anon;

CREATE OR REPLACE VIEW public.products_seller_view
WITH (security_invoker = false) AS
SELECT
  p.id,
  p.company_id,
  p.name,
  p.sku,
  p.category,
  p.status,
  p.wholesale_price,
  p.suggested_price AS retail_price,
  p.image_url,
  p.images,
  p.description,
  p.is_featured,
  p.main_channel,
  p.delivery_type,
  p.created_at,
  p.updated_at
FROM public.products p
JOIN public.companies c ON c.id = p.company_id
WHERE p.status = 'activo'
  AND c.activo = true
  AND c.tienda_publica = true;

COMMENT ON VIEW public.products_seller_view IS
  'Proyeccion publica de products: solo productos activos de empresas activas con '
  'tienda_publica = true. security_invoker = false a proposito (unica via de anon '
  'a productos). El aviso "Security Definer View" del Advisor es esperado.';

-- 3. La vista solo se lee.
REVOKE ALL    ON public.products_seller_view FROM anon, authenticated;
GRANT  SELECT ON public.products_seller_view TO   anon, authenticated;

-- Contenido de tienda visible sin login: solo de empresas con tienda publicada.
DROP POLICY IF EXISTS "Anon reads active companies" ON public.companies;
CREATE POLICY "Anon reads active companies"
  ON public.companies FOR SELECT TO anon
  USING (activo = true AND tienda_publica = true);

DROP POLICY IF EXISTS "Anon reads active banners of active companies" ON public.banners;
CREATE POLICY "Anon reads active banners of active companies"
  ON public.banners FOR SELECT TO anon
  USING (activo = true AND EXISTS (
    SELECT 1 FROM public.companies c
    WHERE c.id = banners.company_id AND c.activo = true AND c.tienda_publica = true));

DROP POLICY IF EXISTS "Anon reads store config of active companies" ON public.store_config;
CREATE POLICY "Anon reads store config of active companies"
  ON public.store_config FOR SELECT TO anon
  USING (EXISTS (
    SELECT 1 FROM public.companies c
    WHERE c.id = store_config.company_id AND c.activo = true AND c.tienda_publica = true));

DROP POLICY IF EXISTS "Anon reads active videos of active products" ON public.product_videos;
CREATE POLICY "Anon reads active videos of active products"
  ON public.product_videos FOR SELECT TO anon
  USING (activo = true AND EXISTS (
    SELECT 1 FROM public.products p JOIN public.companies c ON c.id = p.company_id
    WHERE p.id = product_videos.product_id AND p.status = 'activo'::product_status
      AND c.activo = true AND c.tienda_publica = true));

DROP POLICY IF EXISTS "Anon reads active testimonials of active products" ON public.testimonios;
CREATE POLICY "Anon reads active testimonials of active products"
  ON public.testimonios FOR SELECT TO anon
  USING (activo = true AND EXISTS (
    SELECT 1 FROM public.products p JOIN public.companies c ON c.id = p.company_id
    WHERE p.id = testimonios.product_id AND p.status = 'activo'::product_status
      AND c.activo = true AND c.tienda_publica = true));

DROP POLICY IF EXISTS "Anon reads published creative videos" ON public.creatives;
CREATE POLICY "Anon reads published creative videos"
  ON public.creatives FOR SELECT TO anon
  USING (status = 'publicado'::creative_status AND video_url IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.products p JOIN public.companies c ON c.id = p.company_id
    WHERE p.id = creatives.product_id AND p.status = 'activo'::product_status
      AND c.activo = true AND c.tienda_publica = true));

-- ── 4. Storage: cada quien modifica solo lo que subio; sin listado publico ─────
-- Los buckets siguen siendo publicos: las fotos se ven por su URL como hoy.
DROP POLICY IF EXISTS "Anyone can view product images"                 ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload product images"  ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update product images"  ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete product images"  ON storage.objects;
DROP POLICY IF EXISTS "Allow public read access to creatives"          ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated uploads to creatives"       ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated updates to creatives"       ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated deletes from creatives"     ON storage.objects;

CREATE POLICY "Members upload to products and creatives"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('products', 'creatives'));

CREATE POLICY "Uploaders read own files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id IN ('products', 'creatives') AND owner_id = auth.uid()::text);

CREATE POLICY "Uploaders update own files"
  ON storage.objects FOR UPDATE TO authenticated
  USING      (bucket_id IN ('products', 'creatives') AND owner_id = auth.uid()::text)
  WITH CHECK (bucket_id IN ('products', 'creatives') AND owner_id = auth.uid()::text);

CREATE POLICY "Uploaders delete own files"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('products', 'creatives') AND owner_id = auth.uid()::text);

-- ── 5. Funciones de permisos: fuera de anon (menos el pedido publico) ─────────
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.has_role(uuid, public.app_role)',
    'public.get_user_company_id()',
    'public.user_belongs_to_company(uuid)',
    'public.has_company_role(uuid, public.company_role)',
    'public.is_company_admin(uuid)',
    'public.is_grc_user()',
    'public.current_user_company_ids()',
    'public.is_grc_member()',
    'public.company_is_grc(uuid)',
    'public.user_is_linked_to_grc()',
    'public.company_is_active(uuid)',
    'public.product_is_public(uuid)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT  EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

-- ── 6. anon fuera de las tablas internas ──────────────────────────────────────
REVOKE ALL ON public.company_products, public.company_users,
              public.creative_automation_intents, public.creative_files,
              public.profiles, public.projects, public.sellers, public.suppliers,
              public.task_outcomes, public.tasks, public.user_roles
  FROM anon;

-- ── 7. Politicas de rol "public" -> "authenticated" ───────────────────────────
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND roles = '{public}'
  LOOP
    EXECUTE format('ALTER POLICY %I ON %I.%I TO authenticated',
                   r.policyname, r.schemaname, r.tablename);
  END LOOP;
END $$;

-- store_config: leer cualquier miembro; escribir solo admins.
DROP POLICY IF EXISTS "members_write_own_config" ON public.store_config;
CREATE POLICY "Admins write own config"
  ON public.store_config FOR ALL TO authenticated
  USING (public.is_company_admin(company_id))
  WITH CHECK (public.is_company_admin(company_id));

COMMIT;

-- ════════════════════════════════════════════════════════════════════════════
-- PRUEBAS (despues de aplicar)
-- ════════════════════════════════════════════════════════════════════════════
-- A. Con tu usuario GRC, en la app: productos, ventas, tareas, creativos y
--    SuperAdmin cargan igual que antes. Subir y borrar una foto de producto.
-- B. /tienda, /catalogo y /producto/<id> sin iniciar sesion (ventana incognito):
--    muestran los productos de GRC como antes.
-- C. Con un usuario de prueba de OTRA empresa (ej. prueba4octubre), en la
--    consola del navegador de la app:
--      await supabase.from('companies').update({ is_grc: true }).eq('id', '<id de su empresa>')
--    Debe responder: "No tienes permiso para cambiar estos datos de la empresa".
-- D. SQL Editor, verificacion:
--      select name, is_grc, tienda_publica from companies;          -- solo GRC con true
--      select count(*) from products_seller_view
--        where company_id not in (select id from companies where is_grc);  -- 0
--
-- ════════════════════════════════════════════════════════════════════════════
-- ROLLBACK (solo si algo se rompe; pegar en el SQL Editor)
-- ════════════════════════════════════════════════════════════════════════════
-- 1: DROP TRIGGER protect_company_columns ON public.companies;
-- 2: quitar "AND c.tienda_publica = true" de la vista y de las politicas anon
--    (o: UPDATE companies SET tienda_publica = true WHERE activo;)
-- 4: si falla subir/borrar fotos, recrear temporalmente:
--    CREATE POLICY tmp_rw ON storage.objects FOR ALL TO authenticated
--      USING (bucket_id IN ('products','creatives')) WITH CHECK (bucket_id IN ('products','creatives'));
-- 5: GRANT EXECUTE ON FUNCTION <funcion> TO anon;   (la que falle)
-- 6: GRANT SELECT ON public.<tabla> TO anon;         (la que falle)
-- 7: ALTER POLICY "<nombre>" ON public.<tabla> TO public;
