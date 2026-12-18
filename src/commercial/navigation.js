import { UNITS, options, esc } from './model.js';
export const tabs = [
  'Calendario',
  'Mi dotación',
  'Proyección semanal',
  'Entrevistas',
  'Minutas y compromisos',
  'Historial y reportes',
  'Productividad y 0 ventas',
];
const navIcons = ['calendar', 'people', 'chart', 'clock', 'clipboard', 'file', 'chart'];

export function sidebar(s){
  return `<aside><a href="/?inicio" class="brand"><img src="/icons/parque-del-recuerdo.png" alt=""><strong>Parque del Recuerdo</strong></a><div class="sideTitle">Workspace Comercial</div>
    <nav aria-label="Secciones comerciales">${tabs.map((t, i) => `<button data-tab="${i}" aria-current="${s.tab === i ? 'page' : 'false'}"><span class="nav-icon nav-${navIcons[i]}" aria-hidden="true"></span>${t}</button>`).join('')}</nav>
    <label class="mobile-sections">Sección comercial<select id="commercial-section">${options(tabs.map((t,i) => [String(i),t]),String(s.tab))}</select></label>
    <div class="identity"><strong>${s.data.admin ? 'Administrador comercial' : esc(UNITS[s.unit])}</strong><small>${esc(s.unit)}</small>${s.publicAccess ? '<a href="/?inicio">Volver a los perfiles</a>' : '<button data-action="logout">Cerrar sesión</button>'}</div></aside>`;
}
