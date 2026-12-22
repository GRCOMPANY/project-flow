import { Calendar } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/**
 * Periodo de fechas en hora de Colombia. `desde` y `hasta` son días (yyyy-MM-dd), ambos incluidos.
 * Lo usan Ventas y Facturas para ver un día, una semana, un mes o cualquier rango.
 */
export interface Periodo { desde: string; hasta: string }

export type AtajoPeriodo = 'hoy' | 'ayer' | 'semana' | 'ultimos7' | 'mes' | 'ultimos30' | 'mes_pasado' | 'anio' | 'personalizado';

const ATAJOS: { value: AtajoPeriodo; label: string }[] = [
  { value: 'hoy', label: 'Hoy' },
  { value: 'ayer', label: 'Ayer' },
  { value: 'semana', label: 'Esta semana' },
  { value: 'ultimos7', label: 'Últimos 7 días' },
  { value: 'mes', label: 'Este mes' },
  { value: 'ultimos30', label: 'Últimos 30 días' },
  { value: 'mes_pasado', label: 'Mes pasado' },
  { value: 'anio', label: 'Este año' },
  { value: 'personalizado', label: 'Personalizado' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Hoy en Bogotá como yyyy-MM-dd, sin importar la zona horaria del equipo. */
export const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

/** Convierte un día yyyy-MM-dd en una fecha UTC a medianoche (solo para sumar días sin líos de zona). */
const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);

export function periodoDeAtajo(atajo: AtajoPeriodo, hoy = hoyBogota()): Periodo {
  const h = aFecha(hoy);
  const y = h.getUTCFullYear();
  const m = h.getUTCMonth();
  switch (atajo) {
    case 'hoy': return { desde: hoy, hasta: hoy };
    case 'ayer': { const a = iso(new Date(h.getTime() - 86_400_000)); return { desde: a, hasta: a }; }
    case 'semana': {
      // La semana arranca el lunes.
      const dow = (h.getUTCDay() + 6) % 7;
      return { desde: iso(new Date(h.getTime() - dow * 86_400_000)), hasta: hoy };
    }
    case 'ultimos7': return { desde: iso(new Date(h.getTime() - 6 * 86_400_000)), hasta: hoy };
    case 'ultimos30': return { desde: iso(new Date(h.getTime() - 29 * 86_400_000)), hasta: hoy };
    case 'mes': return { desde: `${y}-${pad(m + 1)}-01`, hasta: hoy };
    case 'mes_pasado': {
      const ini = new Date(Date.UTC(y, m - 1, 1));
      const fin = new Date(Date.UTC(y, m, 0));
      return { desde: iso(ini), hasta: iso(fin) };
    }
    case 'anio': return { desde: `${y}-01-01`, hasta: hoy };
    default: return { desde: hoy, hasta: hoy };
  }
}

/** Límites para consultar el servidor: [desde 00:00, día siguiente a hasta 00:00) en hora de Colombia. */
export function limitesServidor(p: Periodo): { desde: string; hasta: string } {
  const siguiente = iso(new Date(aFecha(p.hasta).getTime() + 86_400_000));
  return { desde: `${p.desde}T00:00:00-05:00`, hasta: `${siguiente}T00:00:00-05:00` };
}

/** Lista de días del periodo (yyyy-MM-dd), para gráficos. */
export function diasDelPeriodo(p: Periodo): string[] {
  const out: string[] = [];
  const fin = aFecha(p.hasta).getTime();
  for (let t = aFecha(p.desde).getTime(); t <= fin && out.length < 400; t += 86_400_000) out.push(iso(new Date(t)));
  return out;
}

/** Día yyyy-MM-dd en hora de Colombia de una fecha ISO guardada en la base. */
export const diaBogota = (fechaIso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(fechaIso));

/** Texto corto del periodo: "21 dic 2026" o "1 dic – 21 dic 2026". */
export function etiquetaPeriodo(p: Periodo): string {
  const f = (d: string, conAnio: boolean) =>
    aFecha(d).toLocaleDateString('es-CO', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(conAnio ? { year: 'numeric' } : {}) });
  if (p.desde === p.hasta) return f(p.desde, true);
  const mismoAnio = p.desde.slice(0, 4) === p.hasta.slice(0, 4);
  return `${f(p.desde, !mismoAnio)} – ${f(p.hasta, true)}`;
}

interface Props {
  atajo: AtajoPeriodo;
  periodo: Periodo;
  onChange: (atajo: AtajoPeriodo, periodo: Periodo) => void;
  /** Texto extra a la derecha, p. ej. "42 ventas". */
  resumen?: string;
}

export function FiltroPeriodo({ atajo, periodo, onChange, resumen }: Props) {
  const cambiarFecha = (campo: 'desde' | 'hasta', valor: string) => {
    if (!valor) return;
    let p = { ...periodo, [campo]: valor };
    // Si quedan al revés, se corrige solo para no mostrar un periodo vacío.
    if (p.desde > p.hasta) p = { desde: valor, hasta: valor };
    onChange('personalizado', p);
  };

  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
      <Select value={atajo} onValueChange={(v) => {
        const a = v as AtajoPeriodo;
        onChange(a, a === 'personalizado' ? periodo : periodoDeAtajo(a));
      }}>
        <SelectTrigger className="col-span-2 sm:w-[150px] bg-card"><SelectValue /></SelectTrigger>
        <SelectContent>
          {ATAJOS.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Input type="date" aria-label="Desde" value={periodo.desde} max={hoyBogota()}
        onChange={(e) => cambiarFecha('desde', e.target.value)} className="min-w-0 sm:w-[150px] bg-card" />
      <Input type="date" aria-label="Hasta" value={periodo.hasta}
        onChange={(e) => cambiarFecha('hasta', e.target.value)} className="min-w-0 sm:w-[150px] bg-card" />
      {resumen && (
        <span className="col-span-2 sm:ml-auto inline-flex items-center gap-1 justify-self-start rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
          <Calendar className="w-3 h-3" />{etiquetaPeriodo(periodo)} · {resumen}
        </span>
      )}
    </div>
  );
}

const ATAJOS_VALIDOS = new Set(ATAJOS.map((a) => a.value));
/** Lee ?periodo= de la URL (lo usan los enlaces del Inicio). */
export function atajoDeUrl(valor: string | null, porDefecto: AtajoPeriodo): AtajoPeriodo {
  return valor && ATAJOS_VALIDOS.has(valor as AtajoPeriodo) ? (valor as AtajoPeriodo) : porDefecto;
}
