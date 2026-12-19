import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useCompany } from '@/hooks/useCompany';
import { leerPosConfig, type PagoFactura, type PosConfig, type DatosTiquete } from '@/lib/pos';

// Las tablas del punto de venta (variantes, facturas) aún no están en los tipos generados.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface Variante {
  id: string;
  codigo: string;
  nombre: string;
  referencia: string | null;
  talla: string | null;
  color: string | null;
  precio: number;
  stock: number;
  activo: boolean;
  productId: string;
}

export interface Asesor { id: string; nombre: string }

export interface ClienteFactura {
  nombre: string;
  identificacion: string;
  telefono: string;
  correo: string;
  direccion: string;
  barrio: string;
}

export const CLIENTE_VACIO: ClienteFactura = {
  nombre: '', identificacion: '', telefono: '', correo: '', direccion: '', barrio: '',
};

export function descripcionVariante(v: Pick<Variante, 'nombre' | 'talla' | 'color'>) {
  return [v.nombre, v.talla && `T. ${v.talla}`, v.color].filter(Boolean).join(' · ');
}

/** Configuración del punto de venta de la empresa (store_config → pos_config). */
export function usePosConfig() {
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['pos-config', companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<PosConfig> => {
      const { data } = await db.from('store_config').select('valor')
        .eq('company_id', companyId).eq('clave', 'pos_config').maybeSingle();
      return leerPosConfig(data?.valor);
    },
  });

  const guardar = async (cfg: PosConfig) => {
    const { error } = await db.from('store_config').upsert(
      { company_id: companyId, clave: 'pos_config', valor: JSON.stringify(cfg) },
      { onConflict: 'company_id,clave' },
    );
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ['pos-config', companyId] });
  };

  return { config: query.data, loading: query.isLoading, guardar };
}

/** Todas las prendas (talla/color) activas de la empresa, para buscar al instante. */
export function useVariantes() {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['variantes', companyId],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<Variante[]> => {
      const filas: Variante[] = [];
      const PAG = 1000;
      for (let desde = 0; desde < 50_000; desde += PAG) {
        const { data, error } = await db.from('product_variants')
          .select('id, codigo_barras, talla, color, precio, stock, activo, product_id, product:products(name, sku)')
          .eq('company_id', companyId)
          .order('codigo_barras')
          .range(desde, desde + PAG - 1);
        if (error) throw error;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const v of (data ?? []) as any[]) {
          filas.push({
            id: v.id,
            codigo: v.codigo_barras,
            nombre: v.product?.name ?? '',
            referencia: v.product?.sku ?? null,
            talla: v.talla,
            color: v.color,
            precio: Number(v.precio) || 0,
            stock: Number(v.stock) || 0,
            activo: !!v.activo,
            productId: v.product_id,
          });
        }
        if (!data || data.length < PAG) break;
      }
      return filas;
    },
  });
}

export function buscarVariantes(variantes: Variante[], texto: string, limite = 30): Variante[] {
  const q = texto.trim().toLowerCase();
  if (!q) return [];
  const exacta = variantes.filter((v) => v.codigo.toLowerCase() === q);
  if (exacta.length) return exacta;
  const palabras = q.split(/\s+/);
  return variantes
    .filter((v) => {
      const hay = `${v.codigo} ${v.referencia ?? ''} ${v.nombre} ${v.talla ?? ''} ${v.color ?? ''}`.toLowerCase();
      return palabras.every((p) => hay.includes(p));
    })
    .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0))
    .slice(0, limite);
}

/** Asesores activos del equipo (quién vendió). */
export function useAsesores() {
  const { companyId } = useCompany();
  return useQuery({
    queryKey: ['asesores', companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Asesor[]> => {
      const { data, error } = await db.from('sellers').select('id, name')
        .eq('company_id', companyId).eq('status', 'activo').in('type', ['asesor', 'interno'])
        .order('name');
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((s: any) => ({ id: s.id, nombre: s.name }));
    },
  });
}

/** Último registro del cliente por cédula o celular, para no volver a digitar sus datos. */
export async function buscarCliente(companyId: string, texto: string): Promise<ClienteFactura | null> {
  const t = texto.trim();
  if (t.length < 5) return null;
  // Una cédula colombiana también puede tener 10 dígitos: se busca en los dos campos.
  const limpio = t.replace(/[^\dA-Za-z]/g, '');
  const { data } = await db.from('invoices')
    .select('cliente_nombre, cliente_identificacion, cliente_telefono, cliente_correo, cliente_direccion, cliente_barrio')
    .eq('company_id', companyId)
    .or(`cliente_identificacion.eq.${limpio},cliente_telefono.eq.${limpio}`)
    .order('fecha', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  // Cédula genérica (222222222222, consumidor final): la usan muchas personas distintas,
  // así que solo se trae el nombre, nunca el celular ni el correo de la última.
  if (/^(\d)\1+$/.test(limpio)) {
    return { ...CLIENTE_VACIO, nombre: data.cliente_nombre ?? '', identificacion: limpio };
  }
  return {
    nombre: data.cliente_nombre ?? '',
    identificacion: data.cliente_identificacion ?? '',
    telefono: data.cliente_telefono ?? '',
    correo: data.cliente_correo ?? '',
    direccion: data.cliente_direccion ?? '',
    barrio: data.cliente_barrio ?? '',
  };
}

export interface NuevaFactura {
  lineas: { variantId: string; cantidad: number; descuento: number }[];
  pagos: PagoFactura[];
  asesorId: string | null;
  canal: string | null;
  cliente: ClienteFactura;
  otrosCobros: number;
  otrosCobrosConcepto: string;
  facturaElectronica: boolean;
  nota: string;
}

export async function registrarFactura(companyId: string, f: NuevaFactura) {
  const { data, error } = await db.rpc('registrar_venta_v2', {
    p_company_id: companyId,
    p_lineas: f.lineas.map((l) => ({ variant_id: l.variantId, cantidad: l.cantidad, descuento: l.descuento })),
    p_pagos: f.pagos.map((p) => ({ forma: p.forma, cuenta: p.cuenta || null, valor: p.valor })),
    p_seller_id: f.asesorId,
    p_canal: f.canal,
    p_cliente: f.cliente,
    p_otros_cobros: f.otrosCobros,
    p_otros_cobros_concepto: f.otrosCobrosConcepto || null,
    p_factura_electronica: f.facturaElectronica,
    p_nota: f.nota || null,
  });
  if (error) throw new Error(error.message);
  return data as { invoice_id: string; numero: number; total: number; cambio: number };
}

/** Una factura con sus líneas, lista para reimprimir el tiquete. */
export async function cargarTiquete(invoiceId: string): Promise<DatosTiquete | null> {
  const { data: f } = await db.from('invoices')
    .select('*, seller:sellers(name)')
    .eq('id', invoiceId).maybeSingle();
  if (!f) return null;
  const { data: lineas } = await db.from('sales')
    .select('quantity, unit_price, discount_amount, variant:product_variants(codigo_barras, talla, color), product:products(name)')
    .eq('invoice_id', invoiceId).order('created_at');
  const pagos: PagoFactura[] = Array.isArray(f.pagos) && f.pagos.length
    ? f.pagos.map((p: PagoFactura) => ({ forma: p.forma, cuenta: p.cuenta ?? null, valor: Number(p.valor) || 0 }))
    : f.forma_pago ? [{ forma: f.forma_pago, valor: Number(f.total) || 0 }] : [];
  return {
    numero: Number(f.numero),
    fecha: f.fecha,
    cliente: {
      nombre: f.cliente_nombre, identificacion: f.cliente_identificacion, telefono: f.cliente_telefono,
      correo: f.cliente_correo, direccion: f.cliente_direccion, barrio: f.cliente_barrio,
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lineas: (lineas ?? []).map((l: any) => ({
      descripcion: descripcionVariante({ nombre: l.product?.name ?? '', talla: l.variant?.talla, color: l.variant?.color }),
      codigo: l.variant?.codigo_barras ?? '',
      cantidad: Number(l.quantity) || 0,
      precio: Number(l.unit_price) || 0,
      descuento: Number(l.discount_amount) || 0,
    })),
    subtotal: Number(f.subtotal) || 0,
    descuento: Number(f.descuento) || 0,
    otrosCobros: Number(f.otros_cobros) || 0,
    otrosCobrosConcepto: f.otros_cobros_concepto,
    total: Number(f.total) || 0,
    pagos,
    cambio: Number(f.cambio) || 0,
    asesor: f.seller?.name ?? null,
    canal: f.canal,
    anulada: f.estado === 'anulada',
  };
}
