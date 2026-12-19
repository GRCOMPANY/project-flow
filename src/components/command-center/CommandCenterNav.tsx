import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtimeOrders } from '@/hooks/useRealtimeOrders';
import { useOnboarding } from '@/hooks/useOnboarding';
import { useCompany, type Modulo } from '@/hooks/useCompany';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { OnboardingProgressBar } from '@/components/onboarding/OnboardingProgressBar';
import {
  LogOut,
  Package,
  Users,
  ShoppingCart,
  LayoutDashboard,
  Image,
  Zap,
  ListTodo,
  Store,
  Menu,
  X, Handshake, Receipt, FileText, Boxes } from 'lucide-react';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  modulo?: Modulo;
}

const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Centro', icon: LayoutDashboard },
  { path: '/facturar', label: 'Facturar', icon: Receipt, modulo: 'inventario' },
  { path: '/facturas', label: 'Facturas', icon: FileText, modulo: 'inventario' },
  { path: '/inventario', label: 'Inventario', icon: Boxes, modulo: 'inventario' },
  { path: '/products', label: 'Productos', icon: Package, modulo: 'productos' },
  { path: '/creatives', label: 'Creativos', icon: Image, modulo: 'creativos' },
  { path: '/sales', label: 'Ventas', icon: ShoppingCart, modulo: 'ventas' },
  { path: '/tasks', label: 'Tareas', icon: ListTodo, modulo: 'tareas' },
  { path: '/sellers', label: 'Vendedores', icon: Users, modulo: 'vendedores' },
  { path: '/clientes', label: 'Mayoristas', icon: Handshake, modulo: 'revendedores' },
  { path: '/tienda-config', label: 'Tienda', icon: Store, adminOnly: true, modulo: 'tienda' },
];

// Nav items whose step should show a dot during onboarding
const ONBOARDING_DOT_ROUTES: Record<string, 'tienda' | 'producto' | 'tarea' | 'link'> = {
  '/tienda-config': 'tienda',
  '/products':      'producto',
  '/tasks':         'tarea',
  '/sales':         'link',
};

export function CommandCenterNav() {
  const { profile, role, isAdmin, signOut } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { newOrderCount, markAsSeen } = useRealtimeOrders();
  const { steps, setupOn } = useOnboarding();

  useEffect(() => {
    if (location.pathname === '/sales') markAsSeen();
  }, [location.pathname, markAsSeen]);

  const getInitials = (name: string) =>
    name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  const { name: companyName, logoUrl: companyLogo, tieneModulo } = useCompany();
  const visibleItems = NAV_ITEMS.filter(
    item => (!item.adminOnly || isAdmin) && (!item.modulo || tieneModulo(item.modulo)),
  );

  // Marca de la empresa del usuario, no de GRC. La plataforma (GRC AI OS) solo
  // aparece en el login.
  const BrandMark = () => (
    <>
      {companyLogo ? (
        <img src={companyLogo} alt={companyName ?? ''} style={{ width: '34px', height: '34px', borderRadius: '9px', objectFit: 'cover', flexShrink: 0 }} />
      ) : (
        <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#1C1917', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'white', fontWeight: 800, fontSize: '15px' }}>
          {companyName ? companyName.charAt(0).toUpperCase() : <Zap style={{ width: '16px', height: '16px', color: 'white' }} />}
        </div>
      )}
      <span style={{ fontSize: '16px', fontWeight: 700, color: '#1C1917', letterSpacing: '-0.3px', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {companyName ?? ''}
      </span>
    </>
  );

  return (
    <>
      <nav style={{ background: '#FFFFFF', borderBottom: '1px solid #ECE7DF', position: 'sticky', top: 0, zIndex: 50 }}>
        <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '0 16px' }}>
          <div style={{ height: '64px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>

            {/* Logo */}
            <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none', flexShrink: 0 }}>
              <BrandMark />
            </Link>

            {/* Desktop nav links */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '2px', overflow: 'hidden' }} className="hidden md:flex">
              {visibleItems.map(({ path, label, icon: Icon }) => {
                const isActive = location.pathname === path;
                const showBadge = path === '/sales' && newOrderCount > 0;
                const stepKey = ONBOARDING_DOT_ROUTES[path];
                const showOnboardingDot = setupOn && stepKey && !steps[stepKey];
                return (
                  <Link
                    key={path}
                    to={path}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: isActive ? 600 : 500,
                      color: isActive ? '#1C1917' : '#6B6459',
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                      transition: 'color 0.15s, background 0.15s',
                      background: isActive ? '#F3EFE7' : 'transparent',
                      position: 'relative',
                    }}
                    onMouseEnter={e => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.color = '#1C1917';
                        (e.currentTarget as HTMLElement).style.background = '#F3EFE7';
                      }
                    }}
                    onMouseLeave={e => {
                      if (!isActive) {
                        (e.currentTarget as HTMLElement).style.color = '#6B6459';
                        (e.currentTarget as HTMLElement).style.background = 'transparent';
                      }
                    }}
                  >
                    <span style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <Icon className="w-4 h-4" />
                      {showBadge && (
                        <span style={{ position: 'absolute', top: '-6px', right: '-6px', background: '#1C1917', color: 'white', borderRadius: '999px', fontSize: '9px', fontWeight: 700, minWidth: '14px', height: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px', border: '1.5px solid #fff' }}>
                          {newOrderCount > 9 ? '9+' : newOrderCount}
                        </span>
                      )}
                      {showOnboardingDot && !showBadge && (
                        <span style={{ position: 'absolute', top: '3px', right: '-7px', width: '7px', height: '7px', borderRadius: '9999px', background: '#DC2626' }} />
                      )}
                    </span>
                    <span>{label}</span>
                    {isActive && (
                      <span style={{ position: 'absolute', bottom: 0, left: '14px', right: '14px', height: '2px', background: '#1C1917', borderRadius: '2px' }} />
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Right side */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>

              {/* User info + logout — desktop only */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }} className="hidden md:flex">
                <Avatar style={{ height: '34px', width: '34px' }}>
                  <AvatarImage src={profile?.avatarUrl} />
                  <AvatarFallback style={{ background: '#1C1917', color: 'white', fontSize: '12px', fontWeight: 700 }}>
                    {profile ? getInitials(profile.fullName) : '?'}
                  </AvatarFallback>
                </Avatar>
                <div className="hidden xl:block">
                  <p style={{ fontSize: '13px', fontWeight: 600, color: '#1C1917', lineHeight: 1, marginBottom: '4px' }}>
                    {profile?.fullName?.split(' ')[0]}
                  </p>
                  <span style={{ fontSize: '10px', fontWeight: 600, color: role === 'admin' ? '#1C1917' : '#888', background: role === 'admin' ? '#F3EFE7' : '#F3EFE7', padding: '2px 6px', borderRadius: '4px' }}>
                    {role === 'admin' ? '👑 Admin' : '👤 Colaborador'}
                  </span>
                </div>
                <button
                  onClick={signOut}
                  title="Cerrar sesión"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#666', padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color 0.15s' }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#1C1917')}
                  onMouseLeave={e => (e.currentTarget.style.color = '#666')}
                >
                  <LogOut style={{ width: '17px', height: '17px' }} />
                </button>
              </div>

              {/* Hamburger — mobile only */}
              <button
                onClick={() => setMobileOpen(o => !o)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B6459', padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                className="md:hidden"
              >
                <Menu style={{ width: '24px', height: '24px' }} />
              </button>
            </div>
          </div>
        </div>
      </nav>

      <OnboardingProgressBar />

      {/* Mobile fullscreen overlay */}
      {mobileOpen && (
        <div
          className="md:hidden"
          style={{
            position: 'fixed',
            inset: 0,
            background: '#FFFFFF',
            zIndex: 100,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Top bar: logo + close */}
          <div style={{ height: '64px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', borderBottom: '1px solid #ECE7DF', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <BrandMark />
            </div>
            <button
              onClick={() => setMobileOpen(false)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B6459', padding: '8px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <X style={{ width: '24px', height: '24px' }} />
            </button>
          </div>

          {/* Nav links */}
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {visibleItems.map(({ path, label, icon: Icon }, idx) => {
              const isActive = location.pathname === path;
              const showBadge = path === '/sales' && newOrderCount > 0;
              return (
                <Link
                  key={path}
                  to={path}
                  onClick={() => setMobileOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '16px',
                    height: '48px',
                    padding: '0 20px',
                    textDecoration: 'none',
                    color: isActive ? '#1C1917' : '#3F3A33',
                    fontWeight: isActive ? 600 : 400,
                    fontSize: '16px',
                    borderLeft: isActive ? '3px solid #1C1917' : '3px solid transparent',
                    background: isActive ? '#F3EFE7' : 'transparent',
                    borderBottom: idx < visibleItems.length - 1 ? '1px solid #ECE7DF' : 'none',
                  }}
                >
                  <span style={{ position: 'relative', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    <Icon className="w-5 h-5" />
                    {showBadge && (
                      <span style={{ position: 'absolute', top: '-5px', right: '-7px', background: '#1C1917', color: 'white', borderRadius: '999px', fontSize: '9px', fontWeight: 700, minWidth: '15px', height: '15px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px', border: '1.5px solid #fff' }}>
                        {newOrderCount > 9 ? '9+' : newOrderCount}
                      </span>
                    )}
                  </span>
                  {label}
                </Link>
              );
            })}
          </div>

          {/* User + logout at bottom */}
          <div style={{ borderTop: '1px solid #ECE7DF', padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Avatar style={{ height: '38px', width: '38px' }}>
                <AvatarImage src={profile?.avatarUrl} />
                <AvatarFallback style={{ background: '#1C1917', color: 'white', fontSize: '13px', fontWeight: 700 }}>
                  {profile ? getInitials(profile.fullName) : '?'}
                </AvatarFallback>
              </Avatar>
              <div>
                <p style={{ fontSize: '14px', fontWeight: 600, color: 'white', margin: 0, lineHeight: 1.2 }}>{profile?.fullName}</p>
                <span style={{ fontSize: '11px', color: role === 'admin' ? '#1C1917' : '#888' }}>
                  {role === 'admin' ? '👑 Admin' : '👤 Colaborador'}
                </span>
              </div>
            </div>
            <button
              onClick={signOut}
              style={{ background: 'none', border: '1px solid #2a2a2a', cursor: 'pointer', color: '#888', padding: '8px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
            >
              <LogOut style={{ width: '14px', height: '14px' }} />
              Salir
            </button>
          </div>
        </div>
      )}
    </>
  );
}
