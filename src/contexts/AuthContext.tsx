import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { consultaEmpresa } from '@/hooks/useCompany';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Profile, Role } from '@/types';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: Role | null;
  isAdmin: boolean;
  loading: boolean;
  signUp: (email: string, password: string, fullName: string, role: Role, companyName?: string, waNumber?: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);

  const queryClient = useQueryClient();
  // Supabase avisa la sesión varias veces al abrir (getSession + eventos): antes cada aviso
  // repetía perfil y rol (se veían 3 peticiones iguales). Ahora una sola carga por usuario.
  const cargaEnCurso = useRef<{ userId: string; promesa: Promise<void> } | null>(null);

  const fetchUserData = (userId: string): Promise<void> => {
    if (cargaEnCurso.current?.userId === userId) return cargaEnCurso.current.promesa;
    const promesa = cargarUsuario(userId);
    cargaEnCurso.current = { userId, promesa };
    return promesa;
  };

  const cargarUsuario = async (userId: string) => {
    // La empresa se empieza a pedir YA, en paralelo con perfil y rol (antes esperaba a que cargara la pantalla).
    queryClient.prefetchQuery(consultaEmpresa(userId));

    // Rol dentro de SU empresa (company_users): dueño o admin de la empresa = admin en la app.
    // Es el mismo criterio que usa la base de datos (is_company_admin) para permitir escrituras.
    const [{ data: profileData }, { data: membership }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).single(),
      supabase
        .from('company_users')
        .select('role')
        .eq('user_id', userId)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle(),
    ]);

    if (profileData) {
      setProfile({
        id: profileData.id,
        fullName: profileData.full_name,
        email: profileData.email,
        avatarUrl: profileData.avatar_url || undefined,
        createdAt: profileData.created_at,
      });
    }

    if (membership?.role) {
      setRole(['owner', 'admin'].includes(membership.role as string) ? 'admin' : 'colaborador');
      return;
    }

    // user_roles es global y quedó del modelo de una sola empresa: solo se usa si el
    // usuario aún no pertenece a ninguna empresa.
    const { data: roleData } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();

    if (roleData) {
      setRole(roleData.role as Role);
    }
  };

  useEffect(() => {
    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        
        if (session?.user) {
          // Defer Supabase calls with setTimeout to prevent deadlock
          setTimeout(() => {
            fetchUserData(session.user.id);
          }, 0);
        } else {
          cargaEnCurso.current = null;
          setProfile(null);
          setRole(null);
        }
      }
    );

    // THEN check for existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      
      if (session?.user) {
        fetchUserData(session.user.id).finally(() => setLoading(false));
      } else {
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, fullName: string, selectedRole: Role, companyName?: string, waNumber?: string) => {
    const redirectUrl = `${window.location.origin}/`;

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
          role:      selectedRole,
          ...(companyName ? { company_name: companyName } : {}),
          ...(waNumber    ? { wa_number:    waNumber    } : {}),
        },
      },
    });

    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    cargaEnCurso.current = null;
    queryClient.clear();
    setProfile(null);
    setRole(null);
  };

  const value = {
    user,
    session,
    profile,
    role,
    isAdmin: role === 'admin',
    loading,
    signUp,
    signIn,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
