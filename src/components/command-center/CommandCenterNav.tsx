import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { useOnboarding } from '@/hooks/useOnboarding';
import { useCompany, type Modulo } from '@/hooks/useCompany';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { OnboardingProgressBar } from '@/components/onboarding/OnboardingProgressBar';
import { cn } from '@/lib/utils';
import {
  LogOut, Package, Users, ShoppingCart, LayoutDashboard, Image, ListTodo, Store,
  Handshake, Receipt, FileText, Boxes, MoreHorizontal, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';

/**
 * Menú de la app, inspirado en shadcn-admin:
 * - Computador: barra lateral fija, que se puede recoger a solo íconos.
 * - Celular: barra superior delgada + barra de pestañas fija abajo (como una app),
 *   con las 4 pantallas más usadas y "Más" para el resto.
 * Cada empresa ve solo los módulos que tiene encendidos.
 *
 * Las páginas siguen poniendo <CommandCenterNav /> arriba de su contenido; el espacio
 * para el menú lo reserva index.css con la clase `con-menu` en <html>.
 */

interface NavItem {
  path: string;
  label: string;
  corto?: string; // nombre para la barra de abajo del celular
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  modulo?: Modulo;
  grupo: 'operacion' | 'gestion';
}

const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Inicio', icon: LayoutDashboard, grupo: 'operacion' },
  { path: '/facturar', label: 'Facturar', icon: Receipt, modulo: 'inventario', grupo: 'operacion' },
  { path: '/facturas', label: 'Facturas', icon: FileText, modulo: 'inventario', grupo: 'operacion' },
  { path: '/inventario', label: 'Inventario', icon: Boxes, modulo: 'inventario', grupo: 'operacion' },
  { path: '/sales', label: 'Ventas', icon: ShoppingCart, modulo: 'ventas', grupo: 'gestion' },
  { path: '/products', label: 'Productos', icon: Package, modulo: 'productos', grupo: 'gestion' },
  { path: '/sellers', label: 'Vendedores', icon: Users, modulo: 'vendedores', grupo: 'gestion' },
  { path: '/clientes', label: 'Mayoristas', icon: Handshake, modulo: 'revendedores', grupo: 'gestion' },
  { path: '/tasks', label: 'Tareas', icon: ListTodo, modulo: 'tareas', grupo: 'gestion' },
  { path: '/creatives', label: 'Creativos', icon: Image, modulo: 'creativos', grupo: 'gestion' },
  { path: '/tienda-config', label: 'Tienda online', corto: 'Tienda', icon: Store, adminOnly: true, modulo: 'tienda', grupo: 'gestion' },
];

const GRUPOS: { key: NavItem['grupo']; label: string }[] = [
  { key: 'operacion', label: 'Día a día' },
  { key: 'gestion', label: 'Gestión' },
];

// Puntos rojos del onboarding (empresas nuevas).
const ONBOARDING_DOT_ROUTES: Record<string, 'tienda' | 'producto' | 'tarea' | 'link'> = {
  '/tienda-config': 'tienda',
  '/products': 'producto',
  '/tasks': 'tarea',
  '/sales': 'link',
};

const LS_RECOGIDO = 'menu-recogido';

const iniciales = (name?: string | null) =>
  (name ?? '?').split(' ').filter(Boolean).map((n) => n[0]).join('').toUpperCase().slice(0, 2) || '?';

const esActiva = (actual: string, path: string) =>
  path === '/' ? actual === '/' : actual === path || actual.startsWith(`${path}/`);

export function CommandCenterNav() {
  const { profile, role, isAdmin, signOut } = useAuth();
  const location = useLocation();
  const { newOrderCount, markAsSeen } = useRealtimeOrders();
  const { steps, setupOn } = useOnboarding();
  const { name: companyName, logoUrl: companyLogo, tieneModulo } = useCompany();
  const [masAbierto, setMasAbierto] = useState(false);
  const [recogido, setRecogido] = useState(() => {
    try { return localStorage.getItem(LS_RECOGIDO) === '1'; } catch { return false; }
  });

  useEffect(() => {
    if (location.pathname === '/sales') markAsSeen();
    setMasAbierto(false);
  }, [location.pathname, markAsSeen]);

  // Reserva el espacio del menú (izquierda en computador, abajo en celular).
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add('con-menu');
    return () => html.classList.remove('con-menu');
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('menu-recogido', recogido);
    try { localStorage.setItem(LS_RECOGIDO, recogido ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }, [recogido]);

  const visibles = NAV_ITEMS.filter(
    (i) => (!i.adminOnly || isAdmin) && (!i.modulo || tieneModulo(i.modulo)),
  );
  // Celular: las 4 primeras visibles van abajo; el resto en "Más".
  const enBarra = visibles.slice(0, 4);
  const enMas = visibles.slice(4);
  const masActivo = enMas.some((i) => esActiva(location.pathname, i.path));

  const marcaDe = (path: string) => {
    const badge = path === '/sales' && newOrderCount > 0 ? (newOrderCount > 9 ? '9+' : String(newOrderCount)) : null;
    const step = ONBOARDING_DOT_ROUTES[path];
    const punto = !badge && setupOn && step && !steps[step];
    return { badge, punto };
  };

  const Marca = ({ compacta = false }: { compacta?: boolean }) => (
    <Link to="/" className="flex items-center gap-2.5 min-w-0">
      {companyLogo ? (
        <img src={companyLogo} alt="" className="h-8 w-8 rounded-lg object-cover shrink-0" />
      ) : (
        <div className="h-8 w-8 rounded-lg bg-foreground text-background flex items-center justify-center text-sm font-bold shrink-0">
          {(companyName ?? 'E').charAt(0).toUpperCase()}
        </div>
      )}
      {!compacta && <span className="truncate text-[15px] font-semibold tracking-tight">{companyName ?? ''}</span>}
    </Link>
  );

  const Indicador = ({ path }: { path: string }) => {
    const { badge, punto } = marcaDe(path);
    if (badge) return <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-1 rounded-full bg-foreground text-background text-[9px] font-bold flex items-center justify-center ring-2 ring-background">{badge}</span>;
    if (punto) return <span className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-red-600" />;
    return null;
  };

  const Usuario = ({ compacto = false }: { compacto?: boolean }) => (
    <div className={cn('flex items-center gap-2.5', compacto && 'justify-center')}>
      <Avatar className="h-8 w-8 shrink-0">
        <AvatarImage src={profile?.avatarUrl} />
        <AvatarFallback className="bg-foreground text-background text-xs font-bold">{iniciales(profile?.fullName)}</AvatarFallback>
      </Avatar>
      {!compacto && (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-tight">{profile?.fullName || 'Usuario'}</p>
          <p className="text-xs text-muted-foreground leading-tight">{role === 'admin' || isAdmin ? 'Administrador' : 'Colaborador'}</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* ── Computador: barra lateral ── */}
      <aside
        className={cn(
          'hidden md:flex fixed inset-y-0 left-0 z-40 flex-col border-r border-border bg-card transition-[width] duration-200',
          recogido ? 'w-16' : 'w-60',
        )}
      >
        <div className={cn('h-14 flex items-center border-b border-border', recogido ? 'justify-center px-2' : 'px-4')}>
          <Marca compacta={recogido} />
        </div>
        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
          {GRUPOS.map(({ key, label }) => {
            const items = visibles.filter((i) => i.grupo === key);
            if (!items.length) return null;
            return (
              <div key={key}>
                {!recogido && <p className="px-3 pb-1.5 text-[11px] font-medium text-muted-foreground">{label}</p>}
                <ul className="space-y-0.5">
                  {items.map(({ path, label: l, icon: Icon }) => {
                    const activa = esActiva(location.pathname, path);
                    return (
                      <li key={path}>
                        <Link
                          to={path}
                          title={recogido ? l : undefined}
                          className={cn(
                            'flex items-center gap-3 rounded-lg text-sm transition-colors h-9',
                            recogido ? 'justify-center' : 'px-3',
                            activa ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                          )}
                        >
                          <span className="relative flex"><Icon className="h-4 w-4" /><Indicador path={path} /></span>
                          {!recogido && <span className="truncate">{l}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-border p-2 space-y-1">
          <div className={cn('py-1.5', recogido ? 'px-0' : 'px-2')}><Usuario compacto={recogido} /></div>
          <div className={cn('flex gap-1', recogido ? 'flex-col items-center' : 'items-center')}>
            <button
              onClick={signOut}
              title="Cerrar sesión"
              className={cn('flex items-center gap-2 rounded-lg h-8 text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground', recogido ? 'w-9 justify-center' : 'flex-1 px-2')}
            >
              <LogOut className="h-4 w-4" />{!recogido && 'Cerrar sesión'}
            </button>
            <button
              onClick={() => setRecogido((r) => !r)}
              title={recogido ? 'Expandir menú' : 'Recoger menú'}
              className="flex items-center justify-center rounded-lg h-8 w-9 text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
            >
              {recogido ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* ── Celular: barra superior delgada ── */}
      <header className="md:hidden sticky top-0 z-40 h-14 flex items-center justify-between gap-3 px-4 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <Marca />
        <button onClick={() => setMasAbierto(true)} aria-label="Mi cuenta" className="shrink-0">
          <Avatar className="h-8 w-8">
            <AvatarImage src={profile?.avatarUrl} />
            <AvatarFallback className="bg-foreground text-background text-xs font-bold">{iniciales(profile?.fullName)}</AvatarFallback>
          </Avatar>
        </button>
      </header>

      <OnboardingProgressBar />

      {/* ── Celular: pestañas fijas abajo ── */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <ul className="grid h-16" style={{ gridTemplateColumns: `repeat(${enBarra.length + (enMas.length ? 1 : 0)}, minmax(0, 1fr))` }}>
          {enBarra.map(({ path, label, corto, icon: Icon }) => {
            const activa = esActiva(location.pathname, path);
            return (
              <li key={path}>
                <Link to={path} className={cn('h-full flex flex-col items-center justify-center gap-1 text-[11px]', activa ? 'text-foreground font-semibold' : 'text-muted-foreground')}>
                  <span className={cn('relative flex items-center justify-center h-7 w-12 rounded-full transition-colors', activa && 'bg-secondary')}>
                    <Icon className="h-5 w-5" /><Indicador path={path} />
                  </span>
                  {corto ?? label}
                </Link>
              </li>
            );
          })}
          {enMas.length > 0 && (
            <li>
              <button onClick={() => setMasAbierto(true)} className={cn('w-full h-full flex flex-col items-center justify-center gap-1 text-[11px]', masActivo ? 'text-foreground font-semibold' : 'text-muted-foreground')}>
                <span className={cn('flex items-center justify-center h-7 w-12 rounded-full', masActivo && 'bg-secondary')}><MoreHorizontal className="h-5 w-5" /></span>
                Más
              </button>
            </li>
          )}
        </ul>
      </nav>

      {/* ── Celular: "Más" y cuenta ── */}
      <Sheet open={masAbierto} onOpenChange={setMasAbierto}>
        <SheetContent side="bottom" onOpenAutoFocus={(e) => e.preventDefault()} className="md:hidden rounded-t-2xl px-4 pt-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetHeader className="text-left mb-3"><SheetTitle className="sr-only">Menú</SheetTitle><Usuario /></SheetHeader>
          {enMas.length > 0 && (
            <div className="grid grid-cols-3 gap-2 mb-3">
              {enMas.map(({ path, label, corto, icon: Icon }) => {
                const activa = esActiva(location.pathname, path);
                return (
                  <Link key={path} to={path} className={cn('flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border py-3 text-xs', activa ? 'bg-secondary font-semibold' : 'bg-card')}>
                    <span className="relative flex"><Icon className="h-5 w-5" /><Indicador path={path} /></span>
                    {corto ?? label}
                  </Link>
                );
              })}
            </div>
          )}
          <button onClick={signOut} className="w-full flex items-center justify-center gap-2 h-11 rounded-xl border border-border text-sm text-muted-foreground">
            <LogOut className="h-4 w-4" />Cerrar sesión
          </button>
        </SheetContent>
      </Sheet>
    </>
  );
}
