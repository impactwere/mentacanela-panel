# Pasar el panel de MentaCanela a producción (Supabase)

> La demo publicada usa otro modo, `nube` (`supabase/demo-nube.sql`): un registro de eventos sin datos personales y sin contraseña, solo para enseñar. Lo de abajo es la versión real para el local.

La demo está pensada para dos pestañas del mismo origen, navegador y perfil. Los eventos se comparten localmente y se filtran por antigüedad al recuperar el historial. No introducir datos reales. Probar en una sesión separada y borrar el almacenamiento de prueba al terminar. No habilitar pedidos reales hasta validar titular, contratos, roles y restauración de copias.

Para el local de verdad:

1. **Proyecto de Supabase** (región UE) en la cuenta de ImpactWere (ver guía de cuentas del equipo). Authentication → activar
   MFA TOTP; desactivar el alta libre de usuarios («Allow new users to sign up» apagado).
2. SQL Editor: pegar y ejecutar `supabase/instalar.sql`, luego `supabase/carta-inicial.sql`.
3. Crear la cuenta del encargado en Authentication → Users (invitar por correo) y darle permiso:
   `insert into public.admins (email) values ('correo@del-local.es');`
4. En **los dos** `conexion.js` (web y panel): `modo: 'supabase'` y `supabase: { url: 'https://<proyecto>.supabase.co', clave: '<anon>' }`.
   Solo la clave **anon** (es pública y la protege RLS). La `service_role` **nunca** va a un repositorio.
5. `python construir.py --panel` en la web, pruebas, commit y push de los dos repositorios.
6. La primera vez que el encargado entre, el panel le enseña un QR para Google/Microsoft Authenticator. Después, cada entrada
   pide contraseña + código de 6 cifras. Sin el código (aal2), la base de datos no le deja ver ni tocar nada.

## Qué protege la base de datos (probado en `pruebas/supabase.mjs`)

- La web (clave anon) solo puede leer la carta y llamar a `crear_pedido` y `ver_pedido` (con el token de su pedido). `crear_aviso` y la tabla `avisos` siguen en `instalar.sql` pero ya no se usan: la web no tiene botones de camarero ni cuenta (se quitaron en 2026-12-21).
- `crear_pedido` recalcula cada precio con la carta guardada: opciones obligatorias, máximos, suplementos, agotados, ocultos,
  desayunos hasta su hora, mesas que existen. El total que mande el móvil no se usa.
- Frenos: 8 pedidos por mesa cada 10 minutos, 60 por minuto en total; avisos repetidos en 2 minutos no se duplican.
- El panel solo puede cambiar `estado` y `pagado` de un pedido (no precios ni líneas) y `atendido` de un aviso.
- Cada cambio de carta guarda la versión anterior (últimas 60) en `carta_historial`.
- Pago con el móvil: **rechazado** hasta que haya pasarela real (Redsys con su TPV virtual, como `SERVIDOR_aj7-servidor`).

## Pendiente para la versión real

- Pasarela Redsys (servidor o Edge Function que cree el pedido como «pendiente de pago» y lo marque pagado solo con la
  notificación firmada del banco).
- Envío de cada pedido a su TPV **Epos Now** por su API (necesita su «API Device» de Back Office → Web Integrations).
- Limpieza automática (pg_cron, al final de `instalar.sql`) y copia de seguridad.
- El panel no cierra la sesión por inactividad (es una pantalla de barra siempre abierta): si se usa en un móvil, salir al acabar.
