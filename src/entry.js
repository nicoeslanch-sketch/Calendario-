const params = new URLSearchParams(location.search);
if (params.has('ayuda')) {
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
