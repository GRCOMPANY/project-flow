import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

const db = supabase as any;

/**
 * Módulos que una empresa puede tener encendidos. Los define el equipo GRC
 * (columna companies.modulos); cada empresa ve en el menú y en las pantallas
 * solo lo que tiene activo. Nada de la app debe suponer que la empresa es GRC.
 */
export type Modulo =
  | 'productos'
  | 'inventario'
  | 'ventas'
  | 'vendedores'
  | 'tienda'
  | 'tareas'
  | 'creativos'
  | 'proveedores'
  | 'ia'
  | 'revendedores'
  | 'catalogo_mayorista';

// Si la columna aún no existe (migración sin aplicar) no se apaga nada:
// la app se comporta como antes en lugar de quedar vacía.
const MODULOS_SIN_CONFIG: Record<Modulo, boolean> = {
  productos: true, inventario: true, ventas: true, vendedores: true, tienda: true,
  tareas: true, creativos: true, proveedores: true, ia: true, revendedores: true,
  catalogo_mayorista: true,
};

interface CompanyInfo {
  companyId: string | null;
  name: string | null;
  logoUrl: string | null;
  slug: string | null;
  isGRC: boolean;
  tiendaPublica: boolean;
  modulos: Record<Modulo, boolean>;
}

const EMPTY: CompanyInfo = {
  companyId: null, name: null, logoUrl: null, slug: null,
  isGRC: false, tiendaPublica: false, modulos: MODULOS_SIN_CONFIG,
};

// Una sola petición: la membresía trae la empresa adentro (antes eran dos, una detrás de otra).
export async function fetchCompany(userId: string): Promise<CompanyInfo> {
  const { data: cu } = await db
    .from('company_users')
    .select('company_id, company:companies(*)')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();

  if (!cu?.company_id) return EMPTY;
  const co = cu.company ?? null;

  const raw = (co?.modulos ?? null) as Partial<Record<Modulo, boolean>> | null;
  const modulos = raw
    ? (Object.keys(MODULOS_SIN_CONFIG) as Modulo[]).reduce(
        (acc, k) => ({ ...acc, [k]: raw[k] === true }),
        {} as Record<Modulo, boolean>,
      )
    : MODULOS_SIN_CONFIG;

  return {
    companyId: cu.company_id,
    name: co?.name ?? null,
    logoUrl: co?.logo_url ?? null,
    slug: co?.slug ?? null,
    isGRC: co?.is_grc === true,
    tiendaPublica: co?.tienda_publica === true,
    modulos,
  };
}

export const consultaEmpresa = (userId: string) => ({
  queryKey: ['company-of-user', userId],
  queryFn: () => fetchCompany(userId),
  staleTime: 5 * 60 * 1000,
});

export function useCompany() {
  const { user } = useAuth();

  const { data, isLoading } = useQuery({
    ...consultaEmpresa(user?.id ?? ''),
    enabled: !!user,
  });

  const info = data ?? EMPTY;

  return {
    ...info,
    tieneModulo: (m: Modulo) => info.modulos[m] === true,
    loading: !!user && isLoading,
  };
}
