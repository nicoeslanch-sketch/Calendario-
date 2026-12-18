const params = new URLSearchParams(location.search);
if (params.has('administracion') || params.has('productividad')) {
  import('./commercial/productivity.js');
} else if (params.has('gerencia')) {
  import('./commercial/management.js');
} else if (params.has('ayuda')) {
  import('./commercial/help.js');
} else if (
  params.has('unidad') ||
  params.has('formulario') ||
  (sessionStorage.getItem('pdr-selected-unit') && /(?:^#|&)access_token=/.test(location.hash))
) {
  import('./commercial/app.js');
} else {
  import('./workspace.js');
}
