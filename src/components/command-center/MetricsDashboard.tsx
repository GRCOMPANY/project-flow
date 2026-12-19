import { useState, useMemo } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { TrendingUp, TrendingDown, Minus, DollarSign, BarChart3, Percent, ChevronLeft, ShoppingCart } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useCompany } from '@/hooks/useCompany';
import { useAniosVentas } from '@/hooks/useSales';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

interface SaleRecord {
  saleDate: string;
  totalAmount: number;
  marginAtSale?: number | null;
  marginPercentAtSale?: number | null;
  quantity: number;
  paymentStatus: string;
}

interface SparklineData {
  label: string;
  values: number[];
  trend: 'up' | 'down' | 'stable';
  trendText: string;
  currentValue: string;
  subValue?: string;
  icon: React.ReactNode;
}

interface MetricsDashboardProps {
  sales: SaleRecord[];
  className?: string;
}

/** Resumen de un periodo. Misma forma que devuelve la función metricas_ventas. */
interface Resumen {
  ventas: number;
  unidades: number;
  ganancia: number;
  margen_pct: number;
  por_dia: { dia: string; ventas: number; ganancia: number; unidades: number }[];
}

function AreaSparkline({ values, trend }: { values: number[]; trend: 'up' | 'down' | 'stable' }) {
  const width = 160;
  const height = 64;
  const padding = 6;
  
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  
  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1 || 1)) * (width - padding * 2);
    const y = height - padding - ((value - min) / range) * (height - padding * 2);
    return { x, y };
  });
  
  const linePath = points.reduce((acc, point, i) => {
    if (i === 0) return `M ${point.x} ${point.y}`;
    const prev = points[i - 1];
    const cpx1 = prev.x + (point.x - prev.x) / 3;
    const cpx2 = prev.x + 2 * (point.x - prev.x) / 3;
    return `${acc} C ${cpx1} ${prev.y}, ${cpx2} ${point.y}, ${point.x} ${point.y}`;
  }, '');
  
  const areaPath = `${linePath} L ${points[points.length - 1]?.x || width} ${height} L ${points[0]?.x || 0} ${height} Z`;

  const strokeColor = trend === 'up' 
    ? 'hsl(var(--success))' 
    : trend === 'down' 
      ? 'hsl(var(--destructive))' 
      : 'hsl(var(--muted-foreground))';

  const gradientId = `gradient-${Math.random().toString(36).substr(2, 9)}`;

  return (
    <svg width={width} height={height} className="overflow-visible">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.35" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={points[points.length - 1]?.x || 0} cy={points[points.length - 1]?.y || 0} r={10} fill={strokeColor} opacity={0.15} />
      <circle cx={points[points.length - 1]?.x || 0} cy={points[points.length - 1]?.y || 0} r={5} fill={strokeColor} className="drop-shadow-sm" />
    </svg>
  );
}

function MetricCard({ data, comparacion }: { data: SparklineData; comparacion: string }) {
  const TrendIcon = data.trend === 'up' ? TrendingUp : data.trend === 'down' ? TrendingDown : Minus;

  const trendBadgeClass = data.trend === 'up'
    ? 'comparison-badge-up'
    : data.trend === 'down'
      ? 'comparison-badge-down'
      : 'comparison-badge-stable';

  return (
    <div className="metric-card-premium p-4 md:p-6 rounded-2xl">
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center text-muted-foreground">
            {data.icon}
          </div>
          <span className="text-xs font-bold text-muted-foreground uppercase tracking-[0.12em]">
            {data.label}
          </span>
        </div>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2.5 min-w-0">
          <p className="text-2xl md:text-3xl font-bold text-primary tracking-tight truncate" style={{ fontFeatureSettings: "'tnum'" }}>
            {data.currentValue}
          </p>
          {data.subValue && (
            <p className="text-xs text-muted-foreground -mt-1">{data.subValue}</p>
          )}
          <div className="flex flex-col gap-1">
            <div className={cn("comparison-badge", trendBadgeClass)}>
              <TrendIcon className="w-3 h-3" />
              <span>{data.trendText}</span>
            </div>
            <span className="text-[10px] text-muted-foreground pl-0.5">
              {comparacion}
            </span>
          </div>
        </div>

        <div className="hidden sm:block shrink-0">
          <AreaSparkline values={data.values} trend={data.trend} />
        </div>
      </div>
    </div>
  );
}

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

/** Fecha YYYY-MM-DD en hora de Bogotá. */
function diaBogota(d: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(d));
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Cambio porcentual con un decimal. Sin base anterior no hay % que mostrar. */
function variacion(actual: number, anterior: number): { trend: 'up' | 'down' | 'stable'; text: string } {
  if (anterior === 0) {
    return actual === 0 ? { trend: 'stable', text: 'Sin cambio' } : { trend: 'up', text: 'Nuevo' };
  }
  const pct = Math.round(((actual - anterior) / Math.abs(anterior)) * 1000) / 10;
  if (pct === 0) return { trend: 'stable', text: '0%' };
  return { trend: pct > 0 ? 'up' : 'down', text: `${pct > 0 ? '+' : ''}${pct.toLocaleString('es-CO')}%` };
}

/** Para el margen la comparación correcta es en puntos porcentuales, no en %. */
function variacionPuntos(actual: number, anterior: number): { trend: 'up' | 'down' | 'stable'; text: string } {
  const pp = Math.round((actual - anterior) * 10) / 10;
  if (pp === 0) return { trend: 'stable', text: '0 pts' };
  return { trend: pp > 0 ? 'up' : 'down', text: `${pp > 0 ? '+' : ''}${pp.toLocaleString('es-CO')} pts` };
}

/** Respaldo: mismo cálculo que metricas_ventas, hecho en el navegador, por si la función aún no existe. */
function resumenLocal(sales: SaleRecord[], desde: string, hasta: string): Resumen {
  const porDia = new Map<string, { ventas: number; ganancia: number; unidades: number }>();
  let ventas = 0, unidades = 0, ganancia = 0;
  for (const s of sales) {
    const dia = diaBogota(s.saleDate);
    if (dia < desde || dia > hasta) continue;
    const g = (s.marginAtSale || 0) * s.quantity;
    ventas += Number(s.totalAmount) || 0;
    unidades += s.quantity;
    ganancia += g;
    const acc = porDia.get(dia) ?? { ventas: 0, ganancia: 0, unidades: 0 };
    acc.ventas += Number(s.totalAmount) || 0; acc.ganancia += g; acc.unidades += s.quantity;
    porDia.set(dia, acc);
  }
  return {
    ventas, unidades, ganancia,
    margen_pct: ventas === 0 ? 0 : Math.round((1000 * ganancia) / ventas) / 10,
    por_dia: [...porDia.entries()].map(([dia, v]) => ({ dia, ...v })),
  };
}

async function obtenerResumen(companyId: string, desde: string, hasta: string): Promise<Resumen | null> {
  const { data, error } = await (supabase.rpc as any)('metricas_ventas', {
    p_company_id: companyId, p_desde: desde, p_hasta: hasta,
  });
  if (error || !data) return null; // la función aún no está aplicada → respaldo local
  const r = data as any;
  return {
    ventas: Number(r.ventas) || 0,
    unidades: Number(r.unidades) || 0,
    ganancia: Number(r.ganancia) || 0,
    margen_pct: Number(r.margen_pct) || 0,
    por_dia: (r.por_dia ?? []).map((d: any) => ({
      dia: d.dia, ventas: Number(d.ventas) || 0, ganancia: Number(d.ganancia) || 0, unidades: Number(d.unidades) || 0,
    })),
  };
}

// Periodo actual: del 1 al día de hoy (mes en curso) o el mes completo (meses pasados).
// Periodo anterior: los MISMOS días del mes anterior, para comparar peras con peras.
function calcularPeriodos(selectedYear: number, selectedMonth: number, isCurrentMonth: boolean, hoyD: number) {
  const diasMes = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  const ultimoDia = isCurrentMonth ? hoyD : diasMes;
  const pm = selectedMonth === 0 ? 11 : selectedMonth - 1;
  const py = selectedMonth === 0 ? selectedYear - 1 : selectedYear;
  const diasMesPrev = new Date(py, pm + 1, 0).getDate();
  const ultimoPrev = Math.min(ultimoDia, diasMesPrev);
  return {
    desde: iso(selectedYear, selectedMonth, 1),
    hasta: iso(selectedYear, selectedMonth, ultimoDia),
    prevDesde: iso(py, pm, 1),
    prevHasta: iso(py, pm, ultimoPrev),
    ultimoDia,
    etiqueta: `vs 1–${ultimoPrev} ${MONTH_SHORT[pm]}`,
  };
}

function consultaMetricas(companyId: string | null, periodos: ReturnType<typeof calcularPeriodos>) {
  return {
    queryKey: ['metricas-ventas', companyId, periodos.desde, periodos.hasta],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const [actual, anterior] = await Promise.all([
        obtenerResumen(companyId!, periodos.desde, periodos.hasta),
        obtenerResumen(companyId!, periodos.prevDesde, periodos.prevHasta),
      ]);
      return actual && anterior ? { actual, anterior } : null;
    },
  };
}

/** Pide las métricas del mes en curso apenas se conoce la empresa, sin esperar al resto del Inicio. */
export function precargarMetricasMes(queryClient: QueryClient, companyId: string) {
  const [y, m, d] = diaBogota(new Date()).split('-').map(Number);
  return queryClient.prefetchQuery(consultaMetricas(companyId, calcularPeriodos(y, m - 1, true, d)));
}

export function MetricsDashboard({ sales, className }: MetricsDashboardProps) {
  const { companyId } = useCompany();
  const hoy = diaBogota(new Date());
  const [hoyY, hoyM, hoyD] = hoy.split('-').map(Number);
  const [selectedMonth, setSelectedMonth] = useState(hoyM - 1);
  const [selectedYear, setSelectedYear] = useState(hoyY);

  const availableYears = useAniosVentas();

  const isCurrentMonth = selectedMonth === hoyM - 1 && selectedYear === hoyY;

  const goToPreviousMonth = () => {
    if (selectedMonth === 0) { setSelectedMonth(11); setSelectedYear(y => y - 1); }
    else setSelectedMonth(m => m - 1);
  };
  const goToCurrentMonth = () => { setSelectedMonth(hoyM - 1); setSelectedYear(hoyY); };

  const periodos = useMemo(
    () => calcularPeriodos(selectedYear, selectedMonth, isCurrentMonth, hoyD),
    [selectedMonth, selectedYear, isCurrentMonth, hoyD],
  );

  const { data: remoto } = useQuery(consultaMetricas(companyId, periodos));

  const metricsData = useMemo(() => {
    const actual = remoto?.actual ?? resumenLocal(sales, periodos.desde, periodos.hasta);
    const anterior = remoto?.anterior ?? resumenLocal(sales, periodos.prevDesde, periodos.prevHasta);

    const serie = (campo: 'ventas' | 'ganancia') => {
      const m = new Map(actual.por_dia.map(d => [d.dia, d[campo]]));
      return Array.from({ length: periodos.ultimoDia }, (_, i) =>
        m.get(iso(selectedYear, selectedMonth, i + 1)) ?? 0);
    };
    const serieMargen = () => {
      const m = new Map(actual.por_dia.map(d => [d.dia, d.ventas ? (100 * d.ganancia) / d.ventas : 0]));
      return Array.from({ length: periodos.ultimoDia }, (_, i) =>
        m.get(iso(selectedYear, selectedMonth, i + 1)) ?? 0);
    };

    const vVentas = variacion(actual.ventas, anterior.ventas);
    const vGanancia = variacion(actual.ganancia, anterior.ganancia);
    const vMargen = actual.ventas === 0 && anterior.ventas === 0
      ? { trend: 'stable' as const, text: 'Sin cambio' }
      : variacionPuntos(actual.margen_pct, anterior.margen_pct);

    return {
      salesData: {
        label: 'Ventas',
        values: serie('ventas'),
        trend: vVentas.trend,
        trendText: vVentas.text,
        currentValue: pesos(actual.ventas),
        subValue: `${actual.unidades.toLocaleString('es-CO')} unidades`,
        icon: <ShoppingCart className="w-5 h-5" />,
      } as SparklineData,
      profitData: {
        label: 'Ganancia',
        values: serie('ganancia'),
        trend: vGanancia.trend,
        trendText: vGanancia.text,
        currentValue: pesos(actual.ganancia),
        subValue: 'Precio de venta − costo',
        icon: <DollarSign className="w-5 h-5" />,
      } as SparklineData,
      marginData: {
        label: 'Margen real',
        values: serieMargen(),
        trend: vMargen.trend,
        trendText: vMargen.text,
        currentValue: `${actual.margen_pct.toLocaleString('es-CO')}%`,
        subValue: 'De cada $100 vendidos',
        icon: <Percent className="w-5 h-5" />,
      } as SparklineData,
    };
  }, [remoto, sales, periodos, selectedMonth, selectedYear]);

  return (
    <div className={cn("space-y-5", className)}>
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl bg-muted/60 flex items-center justify-center">
          <BarChart3 className="w-4.5 h-4.5 text-muted-foreground" />
        </div>
        <div>
          <span className="text-sm font-bold text-foreground uppercase tracking-wide">
            Métricas del Mes
          </span>
          <p className="text-xs text-muted-foreground">
            {MONTH_NAMES[selectedMonth]} 1–{periodos.ultimoDia} comparado con los mismos días del mes anterior
          </p>
        </div>
        <div className="h-px flex-1 bg-border/50" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="icon" onClick={goToPreviousMonth} title="Mes anterior">
          <ChevronLeft className="w-4 h-4" />
        </Button>

        <Select value={String(selectedMonth)} onValueChange={(v) => setSelectedMonth(Number(v))}>
          <SelectTrigger className="w-[140px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MONTH_NAMES.map((name, i) => (
              <SelectItem key={i} value={String(i)}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={String(selectedYear)} onValueChange={(v) => setSelectedYear(Number(v))}>
          <SelectTrigger className="w-[100px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {availableYears.map(y => (
              <SelectItem key={y} value={String(y)}>{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {!isCurrentMonth && (
          <Button variant="ghost" size="sm" onClick={goToCurrentMonth}>
            Mes actual
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:gap-6 grid-cols-1 md:grid-cols-3">
        <MetricCard data={metricsData.salesData} comparacion={periodos.etiqueta} />
        <MetricCard data={metricsData.profitData} comparacion={periodos.etiqueta} />
        <MetricCard data={metricsData.marginData} comparacion={periodos.etiqueta} />
      </div>
    </div>
  );
}
