import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Ban, CheckCircle2, ChevronRight, Clock, FileText, PackageX, Receipt, TrendingDown, TrendingUp,
} from 'lucide-react';
import { CommandCenterNav } from '@/components/command-center/CommandCenterNav';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useCompany } from '@/hooks/useCompany';
import { usePosConfig } from '@/hooks/usePos';
import { supabase } from '@/integrations/supabase/client';
import { fetchAll } from '@/lib/fetchAll';
import { numeroFactura, pesos, type PagoFactura } from '@/lib/pos';
import { diaBogota, hoyBogota } from '@/components/FiltroPeriodo';
import { cn } from '@/lib/utils';

/**
 * Inicio de tienda (empresas con inventario). Ideas tomadas de:
 * - Saleor Pulse: pocas señales útiles y alertas cuando algo se sale de lo normal.
 * - Oracle "Things to Finish" + infolets / Zoho: cada número y pendiente se toca y abre el detalle filtrado.
 * - Tremor: tarjetas con mini tendencia y rankings en barras.
 * Todo sale de facturas, ventas y variantes de la empresa; nada se escribe.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const DIA = 86_400_000;
const DIAS_QUIETA = 90;

type Rango = 'hoy' | '7d' | '30d';
const RANGOS: { value: Rango; label: string; dias: number; url: string; previo: string; sub: string }[] = [
  { value: 'hoy', label: 'Hoy', dias: 1, url: 'hoy', previo: 'vs ayer', sub: 'Hoy' },
  { value: '7d', label: '7 días', dias: 7, url: 'ultimos7', previo: 'vs 7 días antes', sub: 'Últimos 7 días' },
  { value: '30d', label: '30 días', dias: 30, url: 'ultimos30', previo: 'vs 30 días antes', sub: 'Últimos 30 días' },
];

interface Factura {
  id: string; numero: number; fecha: string; dia: string; minuto: number; total: number; anulada: boolean;
  cliente: string | null; asesor: string | null; pagos: PagoFactura[]; cambio: number;
}
interface Linea { dia: string; cantidad: number; total: number; productoId: string | null; varianteId: string | null; nombre: string }
interface Variante { id: string; productoId: string; nombre: string; talla: string | null; color: string | null; stock: number; costo: number; precio: number; creada: string }

const sumarDias = (dia: string, n: number) =>
  new Date(new Date(`${dia}T00:00:00Z`).getTime() + n * DIA).toISOString().slice(0, 10);
const inicioDia = (dia: string) => `${dia}T00:00:00-05:00`;
const minutoDelDia = (iso: string) => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(iso)).split(':').map(Number);
  return (h % 24) * 60 + m;
};
const descVariante = (v: Pick<Variante, 'nombre' | 'talla' | 'color'>) => [v.nombre, v.talla && `T. ${v.talla}`, v.color].filter(Boolean).join(' · ');
const pesosCortos = (n: number) =>
  Math.abs(n) >= 1e6 ? `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : pesos(n);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapVariante = (v: any): Variante => ({
  id: v.id, productoId: v.product_id, nombre: v.product?.name ?? '', talla: v.talla, color: v.color,
  stock: Number(v.stock) || 0, costo: Number(v.costo) || 0, precio: Number(v.precio) || 0, creada: v.created_at,
});
const SELECT_VARIANTE = 'id, product_id, talla, color, stock, costo, precio, created_at, product:products(name)';

function useDatosInicio() {
  const { companyId } = useCompany();
  const hoy = hoyBogota();
  return useQuery({
    queryKey: ['inicio-tienda-v2', companyId, hoy],
    enabled: !!companyId,
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async () => {
      const [fac, ven, pend, inv] = await Promise.all([
        // 60 días de facturas: alcanza para comparar 30 contra 30.
        fetchAll(() => db.from('invoices')
          .select('id, numero, fecha, total, estado, cliente_nombre, pagos, forma_pago, cambio, seller:sellers(name)')
          .eq('company_id', companyId).gte('fecha', inicioDia(sumarDias(hoy, -59)))
          .order('fecha', { ascending: false }).order('id', { ascending: true })),
        // 90 días de líneas de venta: más vendido, reposición y plata quieta.
        fetchAll(() => db.from('sales')
          .select('sale_date, quantity, total_amount, product_id, variant_id, product:products(name)')
          .eq('company_id', companyId).gte('sale_date', inicioDia(sumarDias(hoy, -(DIAS_QUIETA - 1))))
          .order('sale_date', { ascending: false }).order('id', { ascending: true })),
        // Por cobrar, de cualquier fecha.
        fetchAll(() => db.from('sales')
          .select('sale_date, total_amount')
          .eq('company_id', companyId).eq('payment_status', 'pendiente').gt('total_amount', 0)
          .order('sale_date', { ascending: true }).order('id', { ascending: true })),
        fetchAll(() => db.from('product_variants')
          .select(SELECT_VARIANTE)
          .eq('company_id', companyId).eq('activo', true).gt('stock', 0)
          .order('id', { ascending: true })),
      ]);
      for (const r of [fac, ven, pend, inv]) if (r.error) throw r.error;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const facturas: Factura[] = (fac.data as any[]).map((f) => ({
        id: f.id, numero: Number(f.numero), fecha: f.fecha, dia: diaBogota(f.fecha), minuto: minutoDelDia(f.fecha),
        total: Number(f.total) || 0, anulada: f.estado === 'anulada', cliente: f.cliente_nombre, asesor: f.seller?.name ?? null,
        cambio: Number(f.cambio) || 0,
        pagos: Array.isArray(f.pagos) && f.pagos.length
          ? f.pagos.map((p: PagoFactura) => ({ ...p, valor: Number(p.valor) || 0 }))
          : f.forma_pago ? [{ forma: f.forma_pago, valor: Number(f.total) || 0 }] : [],
      }));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lineas: Linea[] = (ven.data as any[]).map((s) => ({
        dia: diaBogota(s.sale_date), cantidad: Number(s.quantity) || 0, total: Number(s.total_amount) || 0,
        productoId: s.product_id, varianteId: s.variant_id, nombre: s.product?.name ?? 'Sin nombre',
      }));
      const conStock: Variante[] = (inv.data as unknown[]).map(mapVariante);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pendientes = (pend.data as any[]).map((s) => ({ dia: diaBogota(s.sale_date), total: Number(s.total_amount) || 0 }));

      // Para reponer: tallas/colores vendidos este mes que quedan con 0 o 1.
      const hace30 = sumarDias(hoy, -29);
      const vendidas30 = new Map<string, number>();
      for (const l of lineas) if (l.varianteId && l.dia >= hace30) vendidas30.set(l.varianteId, (vendidas30.get(l.varianteId) ?? 0) + l.cantidad);
      const ids = [...vendidas30.keys()];
      const porReponer: (Variante & { vendidas: number })[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const { data, error } = await db.from('product_variants').select(SELECT_VARIANTE)
          .eq('company_id', companyId).eq('activo', true).lte('stock', 1).in('id', ids.slice(i, i + 150));
        if (error) throw error;
        for (const x of (data ?? []) as unknown[]) { const m = mapVariante(x); porReponer.push({ ...m, vendidas: vendidas30.get(m.id) ?? 0 }); }
      }
      porReponer.sort((a, b) => b.vendidas - a.vendidas || a.stock - b.stock);
      return { facturas, lineas, conStock, pendientes, porReponer };
    },
  });
}

/* ───────────── piezas visuales ───────────── */

function Variacion({ actual, antes, texto }: { actual: number; antes: number; texto: string }) {
  if (antes <= 0) return <p className="text-xs text-muted-foreground truncate">{actual > 0 ? 'Sin datos para comparar' : '—'}</p>;
  const pct = Math.round(((actual - antes) / antes) * 100);
  const sube = pct >= 0;
  return (
    <p className={cn('text-xs flex items-center gap-0.5 truncate', sube ? 'text-emerald-700' : 'text-red-700')}>
      {sube ? <ArrowUpRight className="h-3.5 w-3.5 shrink-0" /> : <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />}
      {sube ? '+' : ''}{pct}%<span className="text-muted-foreground ml-1 truncate">{texto}</span>
    </p>
  );
}

function MiniTendencia({ serie, id }: { serie: number[]; id: string }) {
  if (serie.every((x) => x === 0)) return <div className="h-8" />;
  const datos = serie.map((x, i) => ({ i, x }));
  return (
    <div className="h-8 -mx-1">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={datos} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="hsl(var(--foreground))" stopOpacity={0.18} />
              <stop offset="100%" stopColor="hsl(var(--foreground))" stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="x" stroke="hsl(var(--foreground))" strokeWidth={1.5} fill={`url(#g-${id})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Tarjeta({ to, titulo, valor, children, serie, id }: { to: string; titulo: string; valor: string; children?: React.ReactNode; serie?: number[]; id: string }) {
  return (
    <Link to={to} className="group rounded-xl border border-border bg-card p-3.5 md:p-4 min-w-0 hover:border-foreground/25 transition-colors">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground truncate">{titulo}</p>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:text-foreground shrink-0" />
      </div>
      <p className="text-xl md:text-2xl font-semibold tabular-nums tracking-tight mt-1 truncate">{valor}</p>
      {children}
      {serie && <div className="mt-2"><MiniTendencia serie={serie} id={id} /></div>}
    </Link>
  );
}

function Seccion({ titulo, sub, accion, children, className }: { titulo: string; sub?: string; accion?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card', className)}>
      <div className="flex items-start justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0">
          <h2 className="font-sans text-sm font-semibold tracking-normal">{titulo}</h2>
          {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
        </div>
        {accion}
      </div>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

const VerTodo = ({ to, children = 'Ver todo' }: { to: string; children?: React.ReactNode }) => (
  <Link to={to} className="text-xs text-muted-foreground hover:text-foreground flex items-center shrink-0">{children}<ChevronRight className="h-3.5 w-3.5" /></Link>
);

/** Ranking en barras horizontales (estilo BarList de Tremor). */
function Ranking({ filas, valor }: { filas: { nombre: string; valor: number; extra?: string }[]; valor: (n: number) => string }) {
  const max = Math.max(...filas.map((f) => f.valor), 1);
  return (
    <ul className="space-y-1.5">
      {filas.map((f, i) => (
        <li key={f.nombre + i} className="relative flex items-center justify-between gap-3 h-8 text-sm">
          <div className="absolute inset-y-0 left-0 rounded-md bg-secondary" style={{ width: `${Math.max((f.valor / max) * 100, 4)}%` }} />
          <span className="relative pl-2.5 truncate">{f.nombre}</span>
          <span className="relative pr-1 tabular-nums font-medium shrink-0">{valor(f.valor)}{f.extra && <span className="text-muted-foreground font-normal"> · {f.extra}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── pantalla ───────────── */

type Tono = 'rojo' | 'ambar' | 'verde' | 'gris';
interface ItemHoy { icono: typeof Clock; tono: Tono; texto: string; detalle?: string; to: string }
const TONOS: Record<Tono, string> = {
  rojo: 'bg-red-50 text-red-700', ambar: 'bg-amber-50 text-amber-700', verde: 'bg-emerald-50 text-emerald-700', gris: 'bg-secondary text-muted-foreground',
};
const plural = (n: number, s: string, p = `${s}s`) => (n === 1 ? s : p);

export function InicioTienda() {
  const { profile } = useAuth();
  const { config } = usePosConfig();
  const { data, isLoading } = useDatosInicio();
  const [rango, setRango] = useState<Rango>('hoy');
  const hoy = hoyBogota();
  const R = RANGOS.find((r) => r.value === rango)!;

  const v = useMemo(() => {
    const todas = data?.facturas ?? [];
    const facturas = todas.filter((f) => !f.anulada);
    const ahora = minutoDelDia(new Date().toISOString());
    const ayer = sumarDias(hoy, -1);
    const desde = sumarDias(hoy, -(R.dias - 1));
    const desdePrev = sumarDias(desde, -R.dias);
    const hastaPrev = sumarDias(desde, -1);
    const enRango = (f: { dia: string }) => f.dia >= desde && f.dia <= hoy;
    // Hoy se compara con ayer hasta la misma hora; 7 y 30 días, con el mismo número de días anteriores.
    const enPrevio = (f: { dia: string; minuto?: number }) =>
      rango === 'hoy' ? f.dia === ayer && (f.minuto ?? 0) <= ahora : f.dia >= desdePrev && f.dia <= hastaPrev;
    const suma = (fs: { total: number }[]) => fs.reduce((s, f) => s + f.total, 0);

    const act = facturas.filter(enRango);
    const prev = facturas.filter(enPrevio);
    const lineas = data?.lineas ?? [];
    const lAct = lineas.filter(enRango);
    const lPrev = rango === 'hoy' ? [] : lineas.filter(enPrevio);
    const unidades = lAct.reduce((s, l) => s + l.cantidad, 0);
    const unidadesPrev = lPrev.reduce((s, l) => s + l.cantidad, 0);

    // Tendencia de cada tarjeta: 14 días para "Hoy"; si no, los días del rango.
    const nSerie = rango === 'hoy' ? 14 : R.dias;
    const diasSerie = Array.from({ length: nSerie }, (_, i) => sumarDias(hoy, i - nSerie + 1));
    const porDia = (fn: (fs: Factura[]) => number) => diasSerie.map((d) => fn(facturas.filter((f) => f.dia === d)));
    const serieTotal = porDia(suma);
    const dias7 = Array.from({ length: 7 }, (_, i) => sumarDias(hoy, i - 6));

    // Cómo entró la plata (el cambio sale del efectivo).
    const pagos = new Map<string, number>();
    for (const f of act) {
      for (const p of f.pagos) { const k = p.cuenta ? `${p.forma} · ${p.cuenta}` : p.forma; pagos.set(k, (pagos.get(k) ?? 0) + p.valor); }
      if (f.cambio > 0) pagos.set('Efectivo', (pagos.get('Efectivo') ?? 0) - f.cambio);
    }
    const asesores = new Map<string, { valor: number; n: number }>();
    for (const f of act) { const k = f.asesor ?? 'Sin asesor'; const a = asesores.get(k) ?? { valor: 0, n: 0 }; a.valor += f.total; a.n++; asesores.set(k, a); }
    const prendas = new Map<string, { nombre: string; valor: number }>();
    for (const l of lAct) { const k = l.productoId ?? l.nombre; const p = prendas.get(k) ?? { nombre: l.nombre, valor: 0 }; p.valor += l.cantidad; prendas.set(k, p); }

    // Plata quieta: con stock, creada hace más de 90 días y sin ninguna venta en 90 días.
    const conStock = data?.conStock ?? [];
    const vendidosRecientes = new Set(lineas.map((l) => l.productoId).filter(Boolean));
    const limiteCreacion = new Date(Date.now() - DIAS_QUIETA * DIA).toISOString();
    const quietas = conStock.filter((x) => !vendidosRecientes.has(x.productoId) && x.creada < limiteCreacion);
    const valorCosto = (xs: Variante[]) => xs.reduce((s, x) => s + x.stock * (x.costo || 0), 0);
    const valorPrecio = (xs: Variante[]) => xs.reduce((s, x) => s + x.stock * x.precio, 0);
    const quietasPorPrenda = new Map<string, { nombre: string; valor: number; unidades: number }>();
    for (const x of quietas) {
      const q = quietasPorPrenda.get(x.productoId) ?? { nombre: x.nombre, valor: 0, unidades: 0 };
      q.valor += x.stock * (x.costo || x.precio); q.unidades += x.stock; quietasPorPrenda.set(x.productoId, q);
    }
    const quietoCosto = valorCosto(quietas) || valorPrecio(quietas);

    // Para hoy: lo que pide atención; cada línea abre el detalle filtrado.
    const pend = data?.pendientes ?? [];
    const agotadas = (data?.porReponer ?? []).filter((x) => x.stock <= 0);
    const anuladasHoy = todas.filter((f) => f.anulada && f.dia === hoy);
    const deHoy = facturas.filter((f) => f.dia === hoy);
    const ayerHora = facturas.filter((f) => f.dia === ayer && f.minuto <= ahora);
    const items: ItemHoy[] = [];
    if (pend.length) {
      const dias = Math.round((new Date(`${hoy}T00:00:00Z`).getTime() - new Date(`${pend[0].dia}T00:00:00Z`).getTime()) / DIA);
      items.push({ icono: Clock, tono: dias > 15 ? 'rojo' : 'ambar', texto: `${pesos(suma(pend))} por cobrar`,
        detalle: `${pend.length} ${plural(pend.length, 'venta')}${dias > 0 ? ` · la más antigua de hace ${dias} días` : ''}`,
        to: `/sales?pago=pendiente&desde=${pend[0].dia}` });
    }
    if (agotadas.length) {
      const t = agotadas[0];
      items.push({ icono: PackageX, tono: 'rojo',
        texto: `${agotadas.length} ${plural(agotadas.length, 'prenda agotada', 'prendas agotadas')} que se ${plural(agotadas.length, 'sigue', 'siguen')} vendiendo`,
        detalle: `${descVariante(t)}: ${t.vendidas} ${plural(t.vendidas, 'vendida')} este mes`, to: '/inventario?filtro=agotados' });
    }
    if (anuladasHoy.length) {
      items.push({ icono: Ban, tono: 'ambar', texto: `${anuladasHoy.length} ${plural(anuladasHoy.length, 'factura anulada', 'facturas anuladas')} hoy`,
        detalle: `Por ${pesos(suma(anuladasHoy))}. Revisa que cuadre con la caja.`, to: '/facturas?periodo=hoy' });
    }
    if (ayerHora.length >= 3) {
      const pct = Math.round(((suma(deHoy) - suma(ayerHora)) / suma(ayerHora)) * 100);
      if (Math.abs(pct) >= 30) {
        items.push({ icono: pct < 0 ? TrendingDown : TrendingUp, tono: pct < 0 ? 'ambar' : 'verde',
          texto: `Hoy vas ${pct > 0 ? '+' : ''}${pct}% frente a ayer a esta hora`,
          detalle: `${pesos(suma(deHoy))} hoy · ${pesos(suma(ayerHora))} ayer a esta hora`, to: '/facturas?periodo=hoy' });
      }
    }
    if (quietoCosto > 0) {
      items.push({ icono: AlertTriangle, tono: 'gris', texto: `${pesosCortos(quietoCosto)} en prendas sin venderse hace ${DIAS_QUIETA} días`,
        detalle: `${quietasPorPrenda.size} ${plural(quietasPorPrenda.size, 'referencia')}. Buen momento para una promoción.`, to: '/inventario?filtro=todos' });
    }

    return {
      total: suma(act), totalPrev: suma(prev), n: act.length, nPrev: prev.length,
      ticket: act.length ? suma(act) / act.length : 0, ticketPrev: prev.length ? suma(prev) / prev.length : 0,
      unidades, unidadesPrev,
      serieTotal,
      serieN: porDia((fs) => fs.length),
      serieTicket: porDia((fs) => (fs.length ? suma(fs) / fs.length : 0)),
      serieUnidades: diasSerie.map((d) => lineas.filter((l) => l.dia === d).reduce((s, l) => s + l.cantidad, 0)),
      grafico: dias7.map((d) => {
        const fecha = new Date(`${d}T12:00:00Z`);
        return {
          dia: d === hoy ? 'Hoy' : fecha.toLocaleDateString('es-CO', { weekday: 'short', timeZone: 'UTC' }).replace('.', ''),
          etiqueta: fecha.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }),
          total: suma(facturas.filter((f) => f.dia === d)),
        };
      }),
      pagos: [...pagos.entries()].sort((a, b) => b[1] - a[1]),
      asesores: [...asesores.entries()].map(([nombre, a]) => ({ nombre, valor: a.valor, extra: `${a.n} fact.` })).sort((a, b) => b.valor - a.valor).slice(0, 6),
      prendas: [...prendas.values()].sort((a, b) => b.valor - a.valor).slice(0, 6),
      items,
      inventario: { unidades: conStock.reduce((s, x) => s + x.stock, 0), costo: valorCosto(conStock), precio: valorPrecio(conStock) },
      quietas: [...quietasPorPrenda.values()].sort((a, b) => b.valor - a.valor).slice(0, 5),
      quietoCosto,
      ultimas: todas.slice(0, 5),
    };
  }, [data, hoy, rango, R.dias]);

  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 18 ? 'Buenas tardes' : 'Buenas noches';
  const fechaLarga = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
  const nombre = profile?.fullName?.split(' ')[0];
  const fmtHora = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
  const toFacturas = `/facturas?periodo=${R.url}`;

  return (
    <div className="min-h-screen bg-background">
      <CommandCenterNav />
      <main className="max-w-6xl mx-auto px-4 py-5 md:px-8 md:py-8 space-y-4 md:space-y-5">
        <header className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground first-letter:uppercase">{fechaLarga}</p>
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight truncate">{saludo}{nombre ? `, ${nombre}` : ''}</h1>
          </div>
          <Button asChild className="hidden md:inline-flex"><Link to="/facturar"><Receipt className="h-4 w-4 mr-1.5" />Facturar</Link></Button>
        </header>

        <Button asChild size="lg" className="md:hidden w-full h-12 text-base"><Link to="/facturar"><Receipt className="h-5 w-5 mr-2" />Nueva factura</Link></Button>

        <Seccion titulo="Para hoy" sub={!isLoading && v.items.length ? 'Toca cada punto para ver el detalle.' : undefined}>
          {isLoading ? <div className="space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : v.items.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" />Todo al día. No hay nada pendiente.</p>
          ) : (
            <ul className="-mx-2">
              {v.items.map((it) => (
                <li key={it.texto}>
                  <Link to={it.to} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-secondary/60">
                    <span className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', TONOS[it.tono])}><it.icono className="h-4 w-4" /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium leading-snug">{it.texto}</span>
                      {it.detalle && <span className="block text-xs text-muted-foreground line-clamp-2">{it.detalle}</span>}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Seccion>

        <div className="flex items-center justify-between gap-3 pt-1">
          <h2 className="font-sans text-sm font-semibold tracking-normal">Cómo va la tienda</h2>
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
            {RANGOS.map((r) => (
              <button key={r.value} onClick={() => setRango(r.value)}
                className={cn('px-3 h-7 rounded-md text-xs font-medium transition-colors', rango === r.value ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px] rounded-xl" />)}</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Tarjeta id="t" to={toFacturas} titulo="Vendido" valor={pesos(v.total)} serie={v.serieTotal}><Variacion actual={v.total} antes={v.totalPrev} texto={R.previo} /></Tarjeta>
            <Tarjeta id="n" to={toFacturas} titulo="Facturas" valor={String(v.n)} serie={v.serieN}><Variacion actual={v.n} antes={v.nPrev} texto={R.previo} /></Tarjeta>
            <Tarjeta id="k" to={toFacturas} titulo="Ticket promedio" valor={pesos(v.ticket)} serie={v.serieTicket}><Variacion actual={v.ticket} antes={v.ticketPrev} texto={R.previo} /></Tarjeta>
            <Tarjeta id="u" to={`/sales?periodo=${R.url}`} titulo="Prendas vendidas" valor={String(v.unidades)} serie={v.serieUnidades}>
              {rango === 'hoy' ? <p className="text-xs text-muted-foreground truncate">unidades hoy</p> : <Variacion actual={v.unidades} antes={v.unidadesPrev} texto={R.previo} />}
            </Tarjeta>
          </div>
        )}

        <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
          <Seccion titulo="Últimos 7 días" className="lg:col-span-2" accion={<VerTodo to="/facturas?periodo=ultimos7">Facturas</VerTodo>}>
            {isLoading ? <Skeleton className="h-44 w-full" /> : v.grafico.every((g) => g.total === 0) ? (
              <div className="h-44 rounded-lg border border-dashed border-border flex items-center justify-center text-sm text-muted-foreground">Todavía no hay facturas en estos días.</div>
            ) : (
              <div className="h-44 -mx-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={v.grafico} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <XAxis dataKey="dia" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip cursor={{ fill: 'hsl(var(--secondary))' }} content={({ active, payload }) => active && payload?.length ? (
                      <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-md">
                        <p className="font-medium first-letter:uppercase">{payload[0].payload.etiqueta}</p>
                        <p className="tabular-nums">{pesos(payload[0].payload.total)}</p>
                      </div>
                    ) : null} />
                    <Bar dataKey="total" isAnimationActive={false} radius={[6, 6, 0, 0]} fill="hsl(var(--foreground))" maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Seccion>

          <Seccion titulo="Cómo entró la plata" sub={R.sub}>
            {v.pagos.length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay pagos en este periodo.</p> : (
              <ul className="space-y-2">
                {v.pagos.map(([k, val]) => (
                  <li key={k} className="flex justify-between gap-3 text-sm"><span className="truncate">{k}</span><span className="tabular-nums font-medium">{pesos(val)}</span></li>
                ))}
                <li className="flex justify-between gap-3 text-sm border-t border-border pt-2 font-semibold"><span>Total</span><span className="tabular-nums">{pesos(v.total)}</span></li>
              </ul>
            )}
          </Seccion>
        </div>

        <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
          <Seccion titulo="Ventas por asesor" sub={R.sub} accion={<VerTodo to="/sellers">Equipo</VerTodo>}>
            {v.asesores.length === 0 ? <p className="text-sm text-muted-foreground">Sin facturas en este periodo.</p> : <Ranking filas={v.asesores} valor={pesosCortos} />}
          </Seccion>
          <Seccion titulo="Lo más vendido" sub={`${R.sub}, en unidades`} accion={<VerTodo to={`/sales?periodo=${R.url}`}>Ventas</VerTodo>}>
            {v.prendas.length === 0 ? <p className="text-sm text-muted-foreground">Sin ventas en este periodo.</p> : <Ranking filas={v.prendas} valor={(n) => `${n} und`} />}
          </Seccion>
        </div>

        <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
          <Seccion titulo="Inventario" accion={<VerTodo to="/inventario">Ver</VerTodo>}>
            {isLoading ? <Skeleton className="h-24" /> : (
              <dl className="grid grid-cols-2 gap-3">
                <div><dt className="text-xs text-muted-foreground">A costo</dt><dd className="text-lg font-semibold tabular-nums">{pesosCortos(v.inventario.costo)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">A precio de venta</dt><dd className="text-lg font-semibold tabular-nums">{pesosCortos(v.inventario.precio)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Unidades</dt><dd className="text-lg font-semibold tabular-nums">{v.inventario.unidades.toLocaleString('es-CO')}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Plata quieta</dt><dd className="text-lg font-semibold tabular-nums text-amber-700">{pesosCortos(v.quietoCosto)}</dd></div>
              </dl>
            )}
          </Seccion>

          <Seccion titulo="Para reponer" sub="Se vendieron este mes y quedan 0 o 1." accion={<VerTodo to="/inventario?filtro=agotados">Agotados</VerTodo>}>
            {(data?.porReponer.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">Nada urgente por reponer.</p> : (
              <ul className="space-y-2">
                {data!.porReponer.slice(0, 5).map((x) => (
                  <li key={x.id} className="flex items-center gap-3 text-sm">
                    <span className="flex-1 min-w-0 truncate">{descVariante(x)}</span>
                    <span className={cn('text-xs font-medium rounded-md px-1.5 py-0.5 shrink-0', x.stock <= 0 ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800')}>
                      {x.stock <= 0 ? 'Agotado' : 'Queda 1'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <Seccion titulo="Plata quieta" sub={`Con stock y sin ventas hace ${DIAS_QUIETA} días, a costo.`}>
            {v.quietas.length === 0 ? <p className="text-sm text-muted-foreground">Todo se está moviendo.</p> : (
              <ul className="space-y-2">
                {v.quietas.map((q) => (
                  <li key={q.nombre} className="flex items-center gap-3 text-sm">
                    <Link to={`/inventario?filtro=todos&buscar=${encodeURIComponent(q.nombre)}`} className="flex-1 min-w-0 truncate hover:underline">{q.nombre}</Link>
                    <span className="text-xs text-muted-foreground shrink-0">{q.unidades} und</span>
                    <span className="tabular-nums font-medium shrink-0">{pesosCortos(q.valor)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Seccion>
        </div>

        <Seccion titulo="Últimas facturas" accion={<VerTodo to="/facturas" />}>
          {v.ultimas.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no hay facturas.</p> : (
            <ul className="divide-y divide-border -my-1">
              {v.ultimas.map((f) => (
                <li key={f.id} className={cn('flex items-center gap-3 py-2 text-sm', f.anulada && 'opacity-50 line-through')}>
                  <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium tabular-nums leading-tight">{config ? numeroFactura(config, f.numero) : f.numero}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[f.cliente || 'Sin cliente', f.asesor, f.dia === hoy ? fmtHora(f.fecha) : new Date(f.fecha).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className="tabular-nums font-medium shrink-0">{pesos(f.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Seccion>
      </main>
    </div>
  );
}
