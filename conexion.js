/* Conexión del panel. Debe usar el mismo «modo» y «canal» que conexion.js de la web pública.
   - demo: canal público de ntfy.sh (solo para enseñar; los pedidos se borran solos a las 12 h).
   - local: todo en este navegador (pruebas).
   - supabase: producción. Solo la clave pública «anon» (la protege RLS). La de servicio NUNCA va aquí. Ver PANEL.md. */
window.MC_CONEXION = {
  modo: 'demo',
  canal: 'mentacanela-impactwere-demo-7q4x',
  supabase: { url: '', clave: '' },
  web: 'https://impactwere.github.io/mentacanela/',
};
