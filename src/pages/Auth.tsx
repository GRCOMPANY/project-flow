import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Loader2, Mail, MessageCircle } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Entrada a la app. Tomado de:
 * - shadcn/ui blocks (login en dos columnas) y shadcn-admin (entrada + "olvidé mi contraseña").
 * - Supabase Auth UI / Better Auth UI: recuperar contraseña por correo, mostrar/ocultar clave,
 *   errores en el mismo formulario (no solo en un aviso que desaparece).
 * Sin registro abierto: las empresas las crea GRC; quien quiera la app escribe por WhatsApp.
 * Sin testimonios ni cifras: solo lo que la app hace de verdad.
 */

const CONTACTO_WHATSAPP = (import.meta.env.VITE_CONTACTO_WHATSAPP as string | undefined)?.replace(/\D/g, '') || '';
const LS_CORREO = 'ultimo-correo';

type Modo = 'entrar' | 'recuperar' | 'enviado';

const traducirError = (msg: string) => {
  if (/invalid login credentials/i.test(msg)) return 'El correo o la contraseña no coinciden.';
  if (/email not confirmed/i.test(msg)) return 'Falta confirmar el correo. Revisa tu bandeja de entrada.';
  if (/rate limit|too many/i.test(msg)) return 'Demasiados intentos. Espera unos minutos y vuelve a intentar.';
  if (/network|fetch/i.test(msg)) return 'Sin conexión. Revisa el internet e intenta de nuevo.';
  return msg;
};

export default function Auth() {
  const navigate = useNavigate();
  const { user, loading, signIn } = useAuth();
  const [modo, setModo] = useState<Modo>('entrar');
  const [email, setEmail] = useState(() => { try { return localStorage.getItem(LS_CORREO) ?? ''; } catch { return ''; } });
  const [password, setPassword] = useState('');
  const [verClave, setVerClave] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (!loading && user) navigate('/', { replace: true }); }, [user, loading, navigate]);
  useEffect(() => { setError(''); }, [modo]);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const correo = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(correo)) { setError('Escribe un correo válido.'); return; }
    if (!password) { setError('Escribe tu contraseña.'); return; }
    setEnviando(true);
    const { error: err } = await signIn(correo, password);
    setEnviando(false);
    if (err) { setError(traducirError(err.message)); return; }
    try { localStorage.setItem(LS_CORREO, correo); } catch { /* sin almacenamiento */ }
    navigate('/', { replace: true });
  };

  const recuperar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const correo = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(correo)) { setError('Escribe el correo con el que entras.'); return; }
    setEnviando(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(correo, { redirectTo: `${window.location.origin}/restablecer` });
    setEnviando(false);
    // Por seguridad no se dice si el correo existe o no: siempre el mismo mensaje.
    if (err && /rate limit|too many/i.test(err.message)) { setError(traducirError(err.message)); return; }
    setModo('enviado');
  };

  if (loading) {
    return <div className="min-h-screen bg-background flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="min-h-[100dvh] bg-background grid lg:grid-cols-2">
      {/* ── Formulario ── */}
      <div className="flex flex-col px-6 py-8 sm:px-10">
        <Marca />
        <div className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-sm">
            {modo === 'entrar' && (
              <form onSubmit={entrar} noValidate className="space-y-5">
                <div className="space-y-1.5">
                  <h1 className="font-sans text-2xl font-semibold tracking-tight">Inicia sesión</h1>
                  <p className="text-sm text-muted-foreground">Entra con el correo que te dio tu administrador.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Correo</Label>
                  <Input id="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 bg-card text-base" autoFocus={!email} />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Contraseña</Label>
                    <button type="button" onClick={() => setModo('recuperar')} className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline">
                      ¿La olvidaste?
                    </button>
                  </div>
                  <div className="relative">
                    <Input id="password" type={verClave ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••"
                      value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 bg-card pr-11 text-base" autoFocus={!!email} />
                    <button type="button" onClick={() => setVerClave((v) => !v)} aria-label={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground">
                      {verClave ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <Button type="submit" className="w-full h-11 text-base" disabled={enviando}>
                  {enviando ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Entrando…</> : 'Entrar'}
                </Button>
              </form>
            )}

            {modo === 'recuperar' && (
              <form onSubmit={recuperar} noValidate className="space-y-5">
                <button type="button" onClick={() => setModo('entrar')} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                  <ArrowLeft className="h-4 w-4" />Volver
                </button>
                <div className="space-y-1.5">
                  <h1 className="font-sans text-2xl font-semibold tracking-tight">Recupera tu contraseña</h1>
                  <p className="text-sm text-muted-foreground">Te enviamos un enlace al correo para crear una nueva.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email-rec">Correo</Label>
                  <Input id="email-rec" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
                    placeholder="tu@correo.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 bg-card text-base" autoFocus />
                </div>
                {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <Button type="submit" className="w-full h-11 text-base" disabled={enviando}>
                  {enviando ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Enviando…</> : 'Enviar enlace'}
                </Button>
              </form>
            )}

            {modo === 'enviado' && (
              <div className="space-y-5 text-center">
                <div className="mx-auto h-12 w-12 rounded-full bg-secondary flex items-center justify-center"><Mail className="h-5 w-5" /></div>
                <div className="space-y-1.5">
                  <h1 className="font-sans text-2xl font-semibold tracking-tight">Revisa tu correo</h1>
                  <p className="text-sm text-muted-foreground">
                    Si <span className="font-medium text-foreground">{email.trim().toLowerCase()}</span> tiene cuenta, te llegará un enlace para crear una contraseña nueva. Mira también en spam.
                  </p>
                </div>
                <Button variant="outline" className="w-full h-11" onClick={() => setModo('entrar')}>Volver a iniciar sesión</Button>
              </div>
            )}
          </div>
        </div>

        <footer className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
          {CONTACTO_WHATSAPP ? (
            <a href={`https://wa.me/${CONTACTO_WHATSAPP}?text=${encodeURIComponent('Hola, quiero usar GRC AI OS en mi negocio')}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-foreground">
              <MessageCircle className="h-3.5 w-3.5" />¿Quieres usarlo en tu negocio? Escríbenos
            </a>
          ) : <span />}
          <span>© {new Date().getFullYear()} GRC AI OS</span>
        </footer>
      </div>

      {/* ── Panel del producto (solo computador) ── */}
      <aside className="hidden lg:flex relative overflow-hidden border-l border-border bg-secondary/60 flex-col justify-center px-12 xl:px-16">
        <div className="max-w-lg">
          <p className="text-xs font-medium text-muted-foreground">Para tiendas y negocios que venden producto</p>
          <h2 className="font-sans mt-2 text-3xl xl:text-4xl font-semibold tracking-tight leading-tight">
            Ventas, facturas e inventario de tu negocio en un solo lugar.
          </h2>
          <ul className="mt-6 space-y-2.5 text-sm text-muted-foreground">
            <li>· Factura e imprime el tiquete desde el computador de la tienda.</li>
            <li>· Inventario por talla y color, igual para todos los que venden.</li>
            <li>· Desde el celular: cuánto vendiste hoy y qué hay que reponer.</li>
          </ul>
        </div>
        <VistaPrevia />
      </aside>
    </div>
  );
}

function Marca() {
  return (
    <div className="inline-flex items-center gap-2.5 self-start">
      <img src="/grc-logo.png" alt="" className="h-8 w-8 rounded-lg object-cover" />
      <span className="text-[15px] font-semibold tracking-tight">GRC AI OS</span>
    </div>
  );
}

/** Dibujo de la app (ilustrativo, sin datos de nadie): muestra cómo se ve el Inicio. */
function VistaPrevia() {
  const barras = [62, 70, 38, 46, 58, 74, 44];
  return (
    <div aria-hidden className="mt-10 w-full max-w-lg rounded-2xl border border-border bg-card shadow-xl shadow-black/5 p-5 pointer-events-none select-none">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5"><div className="h-2 w-20 rounded bg-muted" /><div className="h-3 w-36 rounded bg-foreground/80" /></div>
        <div className="h-8 w-24 rounded-lg bg-foreground" />
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3">
        {['Vendido hoy', 'Facturas', 'Ticket promedio'].map((t, i) => (
          <div key={t} className="rounded-xl border border-border p-3">
            <p className="text-[10px] text-muted-foreground">{t}</p>
            <div className="mt-2 h-3 rounded bg-foreground/80" style={{ width: `${70 - i * 15}%` }} />
            <div className="mt-2 h-1.5 w-10 rounded bg-emerald-600/50" />
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl border border-border p-3">
        <div className="flex items-end gap-2 h-24">
          {barras.map((h, i) => <div key={i} className="flex-1 rounded-t-md bg-foreground/85" style={{ height: `${h}%` }} />)}
        </div>
      </div>
    </div>
  );
}
