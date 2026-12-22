import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Llega aquí desde el enlace del correo "Recupera tu contraseña". Supabase lee el enlace,
 * abre una sesión temporal de recuperación y aquí la persona pone su contraseña nueva.
 */
type Estado = 'verificando' | 'listo' | 'vencido' | 'hecho';

export default function Restablecer() {
  const navigate = useNavigate();
  const [estado, setEstado] = useState<Estado>('verificando');
  const [clave, setClave] = useState('');
  const [clave2, setClave2] = useState('');
  const [ver, setVer] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // El enlace trae el error en la URL si venció o ya se usó.
    if (/error=|error_code=/.test(window.location.hash + window.location.search)) { setEstado('vencido'); return; }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (evento === 'PASSWORD_RECOVERY' || (sesion && evento === 'SIGNED_IN')) setEstado('listo');
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setEstado('listo'); });
    const t = setTimeout(() => setEstado((e) => (e === 'verificando' ? 'vencido' : e)), 6000);
    return () => { subscription.unsubscribe(); clearTimeout(t); };
  }, []);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (clave.length < 8) { setError('Usa al menos 8 caracteres.'); return; }
    if (clave !== clave2) { setError('Las dos contraseñas no coinciden.'); return; }
    setGuardando(true);
    const { error: err } = await supabase.auth.updateUser({ password: clave });
    setGuardando(false);
    if (err) {
      setError(/same/i.test(err.message) ? 'La contraseña nueva debe ser distinta a la anterior.' : err.message);
      return;
    }
    setEstado('hecho');
    setTimeout(() => navigate('/', { replace: true }), 1500);
  };

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col px-6 py-8 sm:px-10">
      <Link to="/auth" className="inline-flex items-center gap-2.5 self-start">
        <img src="/grc-logo.png" alt="" className="h-8 w-8 rounded-lg object-cover" />
        <span className="text-[15px] font-semibold tracking-tight">GRC AI OS</span>
      </Link>
      <div className="flex-1 flex items-center justify-center py-10">
        <div className="w-full max-w-sm">
          {estado === 'verificando' && (
            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Verificando el enlace…</p>
          )}

          {estado === 'vencido' && (
            <div className="space-y-4 text-center">
              <h1 className="font-sans text-2xl font-semibold tracking-tight">El enlace ya no sirve</h1>
              <p className="text-sm text-muted-foreground">Venció o ya se usó. Pide uno nuevo desde "¿La olvidaste?".</p>
              <Button asChild className="w-full h-11"><Link to="/auth">Volver a iniciar sesión</Link></Button>
            </div>
          )}

          {estado === 'listo' && (
            <form onSubmit={guardar} noValidate className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="font-sans text-2xl font-semibold tracking-tight">Crea tu contraseña nueva</h1>
                <p className="text-sm text-muted-foreground">Mínimo 8 caracteres.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="clave">Contraseña nueva</Label>
                <div className="relative">
                  <Input id="clave" type={ver ? 'text' : 'password'} autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} className="h-11 bg-card pr-11 text-base" autoFocus />
                  <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar' : 'Mostrar'} className="absolute inset-y-0 right-0 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground">
                    {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="clave2">Repítela</Label>
                <Input id="clave2" type={ver ? 'text' : 'password'} autoComplete="new-password" value={clave2} onChange={(e) => setClave2(e.target.value)} className="h-11 bg-card text-base" />
              </div>
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" className="w-full h-11 text-base" disabled={guardando}>
                {guardando ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Guardando…</> : 'Guardar y entrar'}
              </Button>
            </form>
          )}

          {estado === 'hecho' && (
            <p className="flex items-center justify-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" />Contraseña guardada. Entrando…</p>
          )}
        </div>
      </div>
    </div>
  );
}
