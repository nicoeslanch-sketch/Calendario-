import { UNITS, esc } from './model.js';
import { sectionKeys } from './sections.js';
import { chapters } from './help-content.js';
import './help.css';

const params = new URLSearchParams(location.search);
const requestedUnit = params.get('unidad');
const unit = Object.hasOwn(UNITS, requestedUnit) ? requestedUnit : null;
const from = params.get('seccion');
const isPublic = params.get('publico') === '1';
const sizes = {
  inicio: [776,146], calendario: [780,374], dotacion: [1132,889],
  proyeccion: [1132,1142], formularios: [780,810], entrevistas: [1132,811],
  minutas: [1132,811], cierre: [780,742], historial: [1132,627],
};

function unitUrl(team, section, publicEntry = true) {
  const query = new URLSearchParams({ unidad: team });
  if (publicEntry) query.set('publico', '1');
  if (sectionKeys.includes(section)) query.set('seccion', section);
  return '/?' + query.toString();
}

function chapterView(chapter) {
  const [image, description] = chapter.image;
  const [width, height] = sizes[image];
  const source = '/ayuda-comercial/' + image + '.webp';
  return `<article class="guide-chapter" id="${chapter.id}" aria-labelledby="${chapter.id}-title">
    <h2 id="${chapter.id}-title">${esc(chapter.title)}</h2>
    <p class="guide-intro">${esc(chapter.intro)}</p>
    <ol>${chapter.steps.map(step => `<li>${step}</li>`).join('')}</ol>
    <figure>
      <a href="${source}" class="guide-preview" data-image aria-label="Ampliar captura de ${esc(chapter.title)}">
        <img src="${source}" alt="${esc(description)}" width="${width}" height="${height}" loading="lazy" decoding="async">
        <span aria-hidden="true">Ampliar captura</span>
      </a>
      <figcaption>${esc(description)}</figcaption>
    </figure>
    <p class="guide-example"><strong>Ejemplo</strong> ${esc(chapter.example)}</p>
  </article>`;
}

document.title = 'Ayuda para jefes de venta · Parque del Recuerdo';
document.body.classList.add('guide-page');
const root = document.querySelector('#app');
root.innerHTML = `<header class="guide-header">
  <div class="guide-wrap">
    <a class="guide-brand" href="/?inicio"><img src="/icons/parque-del-recuerdo.png" alt=""><span>Workspace Comercial PDR</span></a>
    <div class="guide-header-nav">
      <a class="guide-index-shortcut" href="#indice-ayuda">Índice</a>
      <a class="guide-back" href="${unit ? unitUrl(unit, from, isPublic) : '/?inicio'}">${unit ? 'Volver a ' + unit : 'Volver a la portada'}</a>
    </div>
  </div>
</header>
<main id="guide-main" class="guide-wrap">
  <section class="guide-hero" aria-labelledby="guide-title">
    <h1 id="guide-title">Ayuda para jefes de venta</h1>
    <p>Elige una sección para seguir sus pasos y ver capturas con datos de ejemplo.</p>
    <nav aria-label="Acceso a unidades" class="guide-units">${Object.entries(UNITS).map(([team, name]) =>
      `<a href="${unitUrl(team)}"><strong>${esc(name)}</strong> <span>${team}</span></a>`).join('')}</nav>
  </section>
  <div class="guide-layout">
    <nav class="guide-index" id="indice-ayuda" aria-label="Secciones de ayuda">
      <h2>En esta guía</h2>
      <ul>${chapters.map(chapter => `<li><a href="#${chapter.id}">${esc(chapter.title)}</a></li>`).join('')}</ul>
    </nav>
    <div class="guide-content">
      ${chapters.map(chapterView).join('')}
      <section class="guide-chapter" aria-labelledby="common-questions">
        <h2 id="common-questions">Preguntas frecuentes</h2>
        <details><summary>¿Por qué no veo Formularios o UF por día?</summary><p>Selecciona o crea una semana desde <strong>Proyección semanal</strong>. Al abrirla aparecen esas dos vistas.</p></details>
        <details><summary>¿Por qué no veo lo que empecé en el otro dispositivo?</summary><p>Abre el mismo <strong>Enlace de trabajo</strong> que usaste en el primer dispositivo. Si todavía aparece <strong>pendiente de sincronizar</strong>, espera a que se recupere la conexión.</p></details>
        <details><summary>¿Dónde encuentro los Excel?</summary><p>Para el listado de personas, ve a <strong>Mi dotación → Descargar dotación</strong>. Para las cifras por semana, ve a <strong>Historial y reportes → Descargar → Descargar Excel</strong>.</p></details>
      </section>
      <a class="guide-top" href="#guide-title">Volver arriba ↑</a>
    </div>
  </div>
</main>
<dialog class="guide-zoom" aria-labelledby="guide-image-title">
  <div><h2 id="guide-image-title">Captura ampliada</h2><button type="button">Cerrar <span aria-hidden="true">×</span></button></div>
  <img alt="">
</dialog>`;

const zoom = root.querySelector('dialog');
let trigger;
root.addEventListener('click', event => {
  const link = event.target.closest('[data-image]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  trigger = link;
  const img = zoom.querySelector('img');
  img.src = link.href;
  img.alt = link.querySelector('img').alt;
  zoom.querySelector('h2').textContent = link.closest('article').querySelector('h2').textContent;
  zoom.showModal();
});
zoom.querySelector('button').addEventListener('click', () => zoom.close());
zoom.addEventListener('close', () => trigger?.focus());

function markChapter() {
  for (const link of root.querySelectorAll('.guide-index a')) {
    if (link.hash === location.hash) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', markChapter);
markChapter();
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
