/**
 * Punto de venta: configuración por empresa y tiquete imprimible.
 *
 * Todo lo que sale en el tiquete (nombre, NIT, régimen, mensajes del pie),
 * las formas de pago, canales y cuentas bancarias es de CADA empresa y se edita
 * desde la app (store_config, clave "pos_config"). Nada de esto es de GRC.
 */

export interface PosConfig {
  prefijo: string;               // "EBMA" → EBMA 3905
  nombre: string;                // encabezado del tiquete
  nit: string;
  regimen: string;               // "No responsable de IVA"
  contribuyente: string;         // "No somos grandes contribuyentes"
  correo: string;
  telefono: string;
  web: string;
  tituloTiquete: string;         // "Tiquete de venta"
  pie: string;                   // mensajes del final, uno por línea
  anchoPapel: 58 | 80;           // mm del papel térmico
  formasPago: string[];
  formasConCuenta: string[];     // las que piden cuenta bancaria
  cuentas: string[];
  canales: string[];
  canalPorDefecto: string;
}

export const POS_CONFIG_VACIA: PosConfig = {
  prefijo: '',
  nombre: '',
  nit: '',
  regimen: '',
  contribuyente: '',
  correo: '',
  telefono: '',
  web: '',
  tituloTiquete: 'Tiquete de venta',
  pie: 'Gracias por tu compra',
  anchoPapel: 80,
  formasPago: ['Efectivo', 'Tarjeta Crédito/Débito', 'Transferencia', 'Por Cobrar'],
  formasConCuenta: ['Transferencia'],
  cuentas: [],
  canales: ['Punto venta'],
  canalPorDefecto: 'Punto venta',
};

export function leerPosConfig(valor: string | null | undefined): PosConfig {
  if (!valor) return POS_CONFIG_VACIA;
  try {
    const parsed = JSON.parse(valor) as Partial<PosConfig>;
    return { ...POS_CONFIG_VACIA, ...parsed };
  } catch {
    return POS_CONFIG_VACIA;
  }
}

export interface PagoFactura {
  forma: string;
  cuenta?: string | null;
  valor: number;
}

export interface LineaTiquete {
  descripcion: string;  // nombre + talla/color
  codigo: string;
  cantidad: number;
  precio: number;
  descuento: number;
}

export interface DatosTiquete {
  numero: number;
  fecha: string;          // ISO
  cliente: {
    nombre?: string | null;
    identificacion?: string | null;
    telefono?: string | null;
    correo?: string | null;
    direccion?: string | null;
    barrio?: string | null;
  };
  lineas: LineaTiquete[];
  subtotal: number;
  descuento: number;
  otrosCobros: number;
  otrosCobrosConcepto?: string | null;
  total: number;
  pagos: PagoFactura[];
  cambio: number;
  asesor?: string | null;
  canal?: string | null;
  anulada?: boolean;
}

export const pesos = (n: number) => `$${Math.round(n || 0).toLocaleString('es-CO')}`;

export function numeroFactura(cfg: PosConfig, numero: number) {
  return cfg.prefijo ? `${cfg.prefijo} ${numero}` : String(numero);
}

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** HTML del tiquete, mismo orden que el de la macro (DiseFac). */
export function htmlTiquete(cfg: PosConfig, t: DatosTiquete): string {
  const ancho = cfg.anchoPapel === 58 ? 58 : 80;
  const fecha = new Date(t.fecha).toLocaleString('es-CO', {
    timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const fila = (a: string, b: string, fuerte = false) =>
    `<tr${fuerte ? ' class="f"' : ''}><td>${a}</td><td class="r">${b}</td></tr>`;
  const cli = t.cliente;
  const datosCliente = [
    ['Cliente', cli.nombre], ['Identificación', cli.identificacion], ['Celular', cli.telefono],
    ['Correo', cli.correo], ['Dirección', cli.direccion], ['Barrio', cli.barrio],
  ].filter(([, v]) => v);
  const unidades = t.lineas.reduce((s, l) => s + l.cantidad, 0);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(numeroFactura(cfg, t.numero))}</title>
<style>
  @page { size: ${ancho}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: ${ancho}mm; margin: 0; padding: 3mm ${ancho === 58 ? 2 : 4}mm 6mm; font: ${ancho === 58 ? 10 : 11}px/1.35 'Courier New', monospace; color: #000; }
  .c { text-align: center; } .r { text-align: right; white-space: nowrap; } .f td { font-weight: 700; }
  h1 { font-size: 1.25em; margin: 0 0 2px; text-align: center; letter-spacing: .5px; }
  .sep { border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 1px 0; }
  .item { margin: 3px 0; } .item .d { font-weight: 700; } .peq { font-size: .9em; }
  .num { font-size: 1.15em; font-weight: 700; }
  .anulada { border: 2px solid #000; padding: 3px; font-weight: 700; text-align: center; margin: 4px 0; }
</style></head><body>
  <h1>${esc(cfg.nombre)}</h1>
  ${cfg.nit ? `<div class="c">NIT: ${esc(cfg.nit)}</div>` : ''}
  ${cfg.regimen ? `<div class="c">${esc(cfg.regimen)}</div>` : ''}
  ${cfg.contribuyente ? `<div class="c">${esc(cfg.contribuyente)}</div>` : ''}
  ${cfg.correo ? `<div class="c peq">${esc(cfg.correo)}</div>` : ''}
  ${cfg.telefono ? `<div class="c peq">${esc(cfg.telefono)}</div>` : ''}
  <div class="sep"></div>
  ${t.anulada ? '<div class="anulada">FACTURA ANULADA</div>' : ''}
  <table><tr><td>${esc(cfg.tituloTiquete)}</td><td class="r num">${esc(numeroFactura(cfg, t.numero))}</td></tr>
  <tr><td>Fecha</td><td class="r">${esc(fecha)}</td></tr></table>
  ${datosCliente.length ? `<div class="sep"></div><table>${datosCliente.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${esc(v)}</td></tr>`).join('')}</table>` : ''}
  <div class="sep"></div>
  ${t.lineas.map((l) => `<div class="item"><div class="d">${esc(l.descripcion)}</div>
    <div class="peq">Ref. ${esc(l.codigo)}</div>
    <table><tr><td>${l.cantidad} x ${pesos(l.precio)}</td><td class="r">${pesos(l.precio * l.cantidad - l.descuento)}</td></tr>
    ${l.descuento > 0 ? `<tr><td class="peq">Descuento</td><td class="r peq">-${pesos(l.descuento)}</td></tr>` : ''}</table></div>`).join('')}
  <div class="sep"></div>
  <table>
    ${fila('Venta bruta', pesos(t.subtotal))}
    ${t.descuento > 0 ? fila('Descuento', `-${pesos(t.descuento)}`) : ''}
    ${t.otrosCobros > 0 ? fila(`Otros cobros${t.otrosCobrosConcepto ? ' - ' + esc(t.otrosCobrosConcepto) : ''}`, pesos(t.otrosCobros)) : ''}
    ${fila('VALOR TOTAL', pesos(t.total), true)}
  </table>
  <div class="sep"></div>
  <div>Forma de pago</div>
  <table>
    ${t.pagos.map((p) => fila(`${esc(p.forma)}${p.cuenta ? ' · ' + esc(p.cuenta) : ''}`, pesos(p.valor))).join('')}
    ${t.cambio > 0 ? fila('Cambio', pesos(t.cambio), true) : ''}
  </table>
  <div class="sep"></div>
  <table>
    ${t.asesor ? `<tr><td>Atendido por</td><td class="r">${esc(t.asesor)}</td></tr>` : ''}
    ${t.canal ? `<tr><td>Canal</td><td class="r">${esc(t.canal)}</td></tr>` : ''}
    <tr><td>Artículos</td><td class="r">${unidades}</td></tr>
  </table>
  ${cfg.pie ? `<div class="sep"></div>${cfg.pie.split('\n').filter((x) => x.trim()).map((x) => `<div class="c peq" style="margin:3px 0">${esc(x)}</div>`).join('')}` : ''}
  ${cfg.web ? `<div class="c" style="margin-top:6px">${esc(cfg.web)}</div>` : ''}
</body></html>`;
}

/**
 * Imprime con el diálogo del navegador desde un iframe oculto: no abre ventanas
 * ni pestañas. Con la impresora térmica como predeterminada, es un clic.
 */
export function imprimirTiquete(html: string) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  const lanzar = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 60_000);
    }
  };
  // Espera a que el navegador termine de pintar el contenido del iframe.
  setTimeout(lanzar, 250);
}
