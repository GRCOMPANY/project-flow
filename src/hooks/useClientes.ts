import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Cliente, ClienteTipo } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { useCompany } from '@/hooks/useCompany';

export const CLIENTE_TIPO_LABELS: Record<ClienteTipo, string> = {
  mayorista: 'Mayorista',
  revendedor: 'Revendedor',
  detal: 'Detal',
};

export type ClienteInput = Pick<Cliente, 'nombre' | 'tipo' | 'contacto' | 'documento' | 'ciudad' | 'notas' | 'activo'>;

/** Quien le compra a la empresa: mayoristas, revendedores y clientes al detal. */
export function useClientes() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  const { companyId, loading: companyLoading } = useCompany();

  const fetchClientes = useCallback(async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);
    const [{ data, error }, resumen] = await Promise.all([
      supabase.from('clientes').select('*').eq('company_id', companyId).order('nombre'),
      (supabase.rpc as any)('resumen_clientes', { p_company_id: companyId }),
    ]);
    if (error) {
      toast({ title: 'Error', description: 'No se pudieron cargar los clientes', variant: 'destructive' });
      setLoading(false);
      return;
    }
    const stats = new Map<string, any>(((resumen?.data as any[]) ?? []).map((r) => [r.cliente_id, r]));
    setClientes((data || []).map((c) => {
      const r = stats.get(c.id);
      return {
        id: c.id,
        nombre: c.nombre,
        tipo: c.tipo as ClienteTipo,
        contacto: c.contacto || undefined,
        documento: c.documento || undefined,
        ciudad: c.ciudad || undefined,
        notas: c.notas || undefined,
        activo: c.activo,
        createdAt: c.created_at,
        comprado: Number(r?.comprado) || 0,
        pagado: Number(r?.pagado) || 0,
        porCobrar: Number(r?.por_cobrar) || 0,
        compras: Number(r?.compras) || 0,
        ultimaCompra: r?.ultima_compra || undefined,
      };
    }));
    setLoading(false);
  }, [companyId, toast]);

  useEffect(() => {
    if (!companyLoading) fetchClientes();
  }, [companyLoading, fetchClientes]);

  const addCliente = async (c: ClienteInput) => {
    if (!companyId) return false;
    const { error } = await supabase.from('clientes').insert({
      company_id: companyId,
      nombre: c.nombre,
      tipo: c.tipo,
      contacto: c.contacto || null,
      documento: c.documento || null,
      ciudad: c.ciudad || null,
      notas: c.notas || null,
      activo: c.activo,
    });
    if (error) {
      toast({ title: 'Error', description: 'No se pudo crear el cliente', variant: 'destructive' });
      return false;
    }
    toast({ title: 'Cliente creado', description: c.nombre });
    await fetchClientes();
    return true;
  };

  const updateCliente = async (id: string, c: Partial<ClienteInput>) => {
    const { error } = await supabase.from('clientes').update({
      nombre: c.nombre,
      tipo: c.tipo,
      contacto: c.contacto ?? null,
      documento: c.documento ?? null,
      ciudad: c.ciudad ?? null,
      notas: c.notas ?? null,
      activo: c.activo,
    }).eq('id', id);
    if (error) {
      toast({ title: 'Error', description: 'No se pudo actualizar el cliente', variant: 'destructive' });
      return false;
    }
    toast({ title: 'Cliente actualizado' });
    await fetchClientes();
    return true;
  };

  return { clientes, loading, addCliente, updateCliente, refetch: fetchClientes };
}
