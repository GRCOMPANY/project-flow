import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Seller, SellerRole } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { useCompany } from '@/hooks/useCompany';

/** Roles del EQUIPO. Revendedores y mayoristas son clientes (ver useClientes). */
export const SELLER_ROLE_LABELS: Record<SellerRole, string> = {
  asesor: 'Asesor',
  interno: 'Interno',
};

const ROLES_EQUIPO: SellerRole[] = ['asesor', 'interno'];

type SellerInput = Pick<Seller, 'name' | 'contact' | 'type' | 'status' | 'notes' | 'commission'>;

function inicioMesBogota(): { desde: string; hasta: string } {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
  return { desde: `${hoy.slice(0, 8)}01`, hasta: hoy };
}

export function useSellers() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  const { companyId, loading: companyLoading } = useCompany();

  const fetchSellers = useCallback(async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);

    const { desde, hasta } = inicioMesBogota();
    const [{ data, error }, resumen] = await Promise.all([
      supabase
        .from('sellers')
        .select('*')
        .eq('company_id', companyId)
        .in('type', ROLES_EQUIPO)
        .order('name', { ascending: true }),
      (supabase.rpc as any)('resumen_equipo', { p_company_id: companyId, p_desde: desde, p_hasta: hasta }),
    ]);

    if (error) {
      toast({ title: 'Error', description: 'No se pudo cargar el equipo', variant: 'destructive' });
      setLoading(false);
      return;
    }

    const stats = new Map<string, any>(((resumen?.data as any[]) ?? []).map((r) => [r.seller_id, r]));
    setSellers((data || []).map((s) => {
      const r = stats.get(s.id);
      return {
        id: s.id,
        name: s.name,
        contact: s.contact || undefined,
        type: (s.type as SellerRole) || 'asesor',
        status: s.status as Seller['status'],
        notes: s.notes || undefined,
        commission: Number(s.commission) || 0,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
        ventasMes: Number(r?.ventas) || 0,
        unidadesMes: Number(r?.unidades) || 0,
        facturasMes: Number(r?.facturas) || 0,
        gananciaMes: Number(r?.ganancia) || 0,
        ultimaVenta: r?.ultima_venta || undefined,
      };
    }));
    setLoading(false);
  }, [companyId, toast]);

  useEffect(() => {
    if (!companyLoading) fetchSellers();
  }, [companyLoading, fetchSellers]);

  const addSeller = async (seller: SellerInput) => {
    const { error } = await supabase.from('sellers').insert({
      name: seller.name,
      contact: seller.contact || null,
      type: seller.type || 'asesor',
      status: seller.status || 'activo',
      notes: seller.notes || null,
      commission: seller.commission ?? 0,
      company_id: companyId,
    });
    if (error) {
      toast({ title: 'Error', description: 'No se pudo crear el vendedor', variant: 'destructive' });
      return false;
    }
    toast({ title: 'Vendedor creado', description: seller.name });
    await fetchSellers();
    return true;
  };

  const updateSeller = async (id: string, updates: Partial<SellerInput>) => {
    const { error } = await supabase.from('sellers').update({
      name: updates.name,
      contact: updates.contact ?? null,
      type: updates.type,
      status: updates.status,
      notes: updates.notes ?? null,
      commission: updates.commission,
    }).eq('id', id);
    if (error) {
      toast({ title: 'Error', description: 'No se pudo actualizar el vendedor', variant: 'destructive' });
      return false;
    }
    toast({ title: 'Vendedor actualizado' });
    await fetchSellers();
    return true;
  };

  return { sellers, loading, addSeller, updateSeller, refetch: fetchSellers };
}
