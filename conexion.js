// Demo pública por internet (modo «nube»): registro de eventos en Supabase (supabase/demo-nube.sql).
// La clave es la «anon», pública por diseño: con ella solo se añaden eventos válidos y se lee lo de las últimas 12 horas.
// La real (modo «supabase», PANEL.md) pide contrato, permisos y copias. Nunca una clave de servicio en el navegador.
window.MC_CONEXION = {
  modo: 'nube',
  nube: { url: 'https://pcoylwdfytixtczsryol.supabase.co', clave: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBjb3lsd2RmeXRpeHRjenNyeW9sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4MDEzMjMsImV4cCI6MjExMzM3NzMyM30.e-77Pi4ZcvV6ak1swfBPyiuIK1N2PcV9zoEm0qF-syU' },
  canal: 'mentacanela-impactwere-demo-7q4x',
  supabase: { url: '', clave: '', captcha: '' }, // captcha: clave de sitio (pública) de Turnstile, contra robots al entrar
  web: 'https://impactwere.com/mentacanela/',
};
