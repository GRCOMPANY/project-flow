import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AdminRoute } from "@/components/AdminRoute";
import { SuperAdminRoute } from "@/components/SuperAdminRoute";
import { ModuloGate } from "@/components/ModuloGate";
import CommandCenter from "./pages/CommandCenter";
import Auth from "./pages/Auth";
import LandingPage from "./pages/LandingPage";
import Products from "./pages/Products";
import ProductDetail from "./pages/ProductDetail";
import Creatives from "./pages/Creatives";
import Suppliers from "./pages/Suppliers";
import Sellers from "./pages/Sellers";
import Clientes from "./pages/Clientes";
import Sales from "./pages/Sales";
import AI from "./pages/AI";
import Tasks from "./pages/Tasks";
import NotFound from "./pages/NotFound";
import CatalogoPublico from "./pages/CatalogoPublico";
import TiendaPublica from "./pages/TiendaPublica";
import ProductoDetalle from "./pages/ProductoDetalle";
import TiendaConfig from "./pages/TiendaConfig";
import Registro from "./pages/Registro";
import SuperAdmin from "./pages/SuperAdmin";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/landing" element={<LandingPage />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/registro" element={<Registro />} />
            <Route path="/catalogo" element={<CatalogoPublico />} />
            <Route path="/tienda" element={<TiendaPublica />} />
            <Route path="/tienda/:slug" element={<TiendaPublica />} />
            <Route path="/producto/:id" element={<ProductoDetalle />} />
            <Route path="/" element={<ProtectedRoute><CommandCenter /></ProtectedRoute>} />
            <Route path="/products" element={<ProtectedRoute><ModuloGate modulo="productos"><Products /></ModuloGate></ProtectedRoute>} />
            <Route path="/products/:id" element={<ProtectedRoute><ModuloGate modulo="productos"><ProductDetail /></ModuloGate></ProtectedRoute>} />
            <Route path="/creatives" element={<ProtectedRoute><ModuloGate modulo="creativos"><Creatives /></ModuloGate></ProtectedRoute>} />
            <Route path="/sellers" element={<ProtectedRoute><ModuloGate modulo="vendedores"><Sellers /></ModuloGate></ProtectedRoute>} />
            <Route path="/clientes" element={<ProtectedRoute><ModuloGate modulo="revendedores"><Clientes /></ModuloGate></ProtectedRoute>} />
            <Route path="/sales" element={<ProtectedRoute><ModuloGate modulo="ventas"><Sales /></ModuloGate></ProtectedRoute>} />
            <Route path="/tasks" element={<ProtectedRoute><ModuloGate modulo="tareas"><Tasks /></ModuloGate></ProtectedRoute>} />
            {/* Admin-only routes */}
            <Route path="/suppliers" element={<AdminRoute><ModuloGate modulo="proveedores"><Suppliers /></ModuloGate></AdminRoute>} />
            <Route path="/ai" element={<AdminRoute><ModuloGate modulo="ia"><AI /></ModuloGate></AdminRoute>} />
            <Route path="/tienda-config" element={<AdminRoute><ModuloGate modulo="tienda"><TiendaConfig /></ModuloGate></AdminRoute>} />
            <Route path="/superadmin" element={<SuperAdminRoute><SuperAdmin /></SuperAdminRoute>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;