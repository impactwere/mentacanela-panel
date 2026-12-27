# Pasar el panel de MentaCanela a producción (Supabase)

> La demo publicada usa otro modo, `nube` (`supabase/demo-nube.sql`): un registro de eventos sin datos personales y sin contraseña, solo para enseñar. Lo de abajo es la versión real para el local.

La demo está pensada para dos pestañas del mismo origen, navegador y perfil. Los eventos se comparten localmente y se filtran por antigüedad al recuperar el historial. No introducir datos reales. Probar en una sesión separada y borrar el almacenamiento de prueba al terminar. No habilitar pedidos reales hasta validar titular, contratos, roles y restauración de copias.

**Hecho el 23/12/2026** en el proyecto real, que está vacío: paso 1 (menos Turnstile y la doble verificación de la cuenta), paso 2, conexión
cifrada del paso 9 y copia diaria, con una restauración ensayada. Se probó de punta a punta con cuentas inventadas, ya borradas. Quedan los
pasos 0, 3 a 8 y 10. Los ajustes se pueden repetir con la herramienta de Supabase: `supabase config push` y `supabase ssl-enforcement update`.

Para el local de verdad:

0. **Dirección propia para el panel y la carta reales** (el dominio del local o un subdominio solo para él), no una carpeta de
   `impactwere.com`: todo lo que cuelga de un mismo dominio comparte permisos en el navegador, y un fallo en cualquier otra demo
   podría alcanzar el panel. Con dominio propio se puede además exigir HTTPS y mandar cabeceras de seguridad.
1. **Proyecto de Supabase** (región UE) en la cuenta de ImpactWere (ver guía de cuentas del equipo). Authentication → activar
   MFA TOTP; desactivar el alta libre de usuarios («Allow new users to sign up» apagado); contraseña mínima de 12 caracteres y
   «Require current password when changing password» encendido (sin él, quien coja la tablet abierta podría cambiar la contraseña).
   En plan de pago, también «Prevent use of leaked passwords». En Authentication → Rate Limits, comprobar que los intentos de entrada
   están en 30 cada 5 minutos por dirección IP: de sobra para el personal.
   La cuenta de Supabase, también con doble verificación. En Database → Settings, activar «Enforce SSL on incoming connections».
   **Contra robots:** en la cuenta de Cloudflare de ImpactWere, crear un widget de Turnstile (gratis) para el dominio del panel. Su clave
   *secreta* va en Supabase → Authentication → Attack Protection; la *de sitio* (pública), en el paso 4. Así nadie puede probar
   contraseñas con un programa: el servidor no mira ni la contraseña si no llega la prueba.
2. SQL Editor: pegar y ejecutar `supabase/instalar.sql`, luego `supabase/carta-inicial.sql`.
3. **Una cuenta por persona** (nunca compartida). Crearla en Authentication → Users → Add user con una contraseña provisional al azar
   (no por invitación: el panel no abre sesiones desde enlaces) y darle permiso: `insert into public.admins (email) values ('correo@del-local.es');`
   En su primera entrada el panel le obliga a poner la suya, de 12 caracteres o más y que no sea fácil de adivinar.
   A los camareros, con el permiso justo (ven los pedidos y toman nota; no cambian la carta, los precios ni los ajustes):
   `insert into public.admins (email, rol) values ('camarera@del-local.es', 'camarero');`
4. En **los dos** `conexion.js` (web y panel): `modo: 'supabase'` y `supabase: { url: 'https://<proyecto>.supabase.co', clave: '<anon>' }`.
   En el del panel, además, `captcha: '<clave de sitio de Turnstile>'` dentro de `supabase`, y en la CSP de su `index.html`:
   `script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com`.
   Cambiar también la dirección en el `connect-src` de la CSP del `index.html` de los dos (`https://` y, en el panel, `wss://`):
   si no coincide, el navegador bloquea la conexión y `pruebas/acceso.mjs` falla.
   Solo la clave **anon** (es pública y la protege RLS). La `service_role` **nunca** va a un repositorio.
5. `python construir.py --panel` en la web, pruebas, commit y push de los dos repositorios.
6. La primera vez que el encargado entre, el panel le enseña un QR para Google/Microsoft Authenticator. Después, cada entrada
   pide contraseña + código de 6 cifras. Sin el código (aal2), la base de datos no le deja ver ni tocar nada.
   Hacer ese primer alta **en persona**, nada más crear la cuenta: hasta entonces solo la protege la contraseña.
7. **Imprimir los QR desde el panel** (en un ordenador: Ajustes → «Mesas y QR»; en la app no sale) después de instalar: cada uno lleva la clave de su mesa y sin ella no se puede
   pedir. Los QR de la demo no valen para la versión real.
8. Cambiar `privacidad.html` de los dos por la del local: están escritas en `Proyectos/MentaCanela/Contrato_y_documentación/`
   («privacidad de la CARTA» y «del PANEL», versión real). Hay que rellenar lo que va entre [corchetes].
9. Database → Settings: exigir SSL en las conexiones (apagado de fábrica). Encender la copia diaria (apartado siguiente).
10. `node pruebas/antes-de-abrir.mjs`: repasa todo lo anterior desde fuera. Con un solo ✗ no se abre.

## Copia de seguridad

Cada día, `.github/workflows/copia-mentacanela.yml` del repositorio privado `impactwere/impactwere` saca los datos con un usuario
que solo puede hacer eso, los cifra, **los restaura en una base de prueba para comprobar que valen** y guarda el archivo 30 días.
Las notas de los clientes no entran. Está apagada hasta que se haga esto una vez:

1. En el SQL Editor: `alter role copias with login password '<larga y al azar>';`
2. En `impactwere/impactwere` → Settings → Secrets and variables → Actions, tres secretos:
   `MENTACANELA_COPIA_BD` (`postgres://copias.<ref>:<contraseña>@<pooler, modo sesión>:5432/postgres`), `MENTACANELA_COPIA_CLAVE`
   (20 letras o más) y `MENTACANELA_COPIA_CA` (el certificado que se descarga en Database → Settings → SSL).
   **Guardar la clave también en el gestor de contraseñas:** sin ella ninguna copia se abre.
3. Variable `COPIA_MENTACANELA` = `si`. Lanzarla a mano una vez (Actions → «Copia diaria de MentaCanela» → Run workflow) y ver que acaba en verde.

**Restaurar:** descargar el archivo de la última copia (Actions → la ejecución → Artifacts) y, en un proyecto nuevo con `instalar.sql` y
`carta-inicial.sql` ya ejecutados: `COPIA_CLAVE=… node supabase/copia.mjs restaura <archivo> > vuelta.sql`, y ejecutar `vuelta.sql`
en su SQL Editor. Si esa base ya tiene pedidos, se niega. Después, crear otra vez las cuentas del personal en Authentication (las
contraseñas no están en la copia; los permisos y las claves de los QR, sí) y borrar `vuelta.sql`, que va sin cifrar.

**Dejar de trabajar allí:** quitar el acceso es inmediato con `delete from public.admins where email = '…';`. Después, borrar su cuenta.
**Perder el móvil u olvidar la contraseña:** comprobar por teléfono que es esa persona, borrar su cuenta en Authentication → Users y crearla
otra vez con una provisional. El permiso va por correo, así que no hay que tocar nada más: al entrar pondrá su contraseña y su código nuevos.

## Pago con el móvil (Redsys)

El cliente pulsa «Pedir y pagar», paga en la página del banco (tarjeta, Bizum, Google Pay y Apple Pay, según lo que tenga contratado el
local) y vuelve a la carta. **El pedido no llega a la barra hasta que el banco confirma el cobro con su firma.** La tarjeta no pasa por
nosotros. Piezas: `pasarela` y `pagos` en `instalar.sql`, la función `supabase/functions/pago/` y la carta (`web.js`).

| Qué pasa | Qué ve el cliente | Qué ve la barra |
|---|---|---|
| Paga | «Pedido enviado», ya pagado | La comanda, con «Bizum · pagado» o «Tarjeta · pagado», y el ticket con la autorización |
| El banco dice que no | Por qué, y dos botones: probar otra vez o pagar en efectivo | Nada, hasta que pague o lo pase a efectivo |
| Se va sin pagar | A los pocos segundos, «Tu pedido está sin pagar» y los mismos dos botones | Nada. Se borra solo al día siguiente |
| El banco tarda en confirmar | «Comprobando tu pago», sin botones para no pagar dos veces. A los 45 segundos puede cerrar y ver la carta; se sigue comprobando | El pedido, en cuanto se confirma |
| Se cobra algo que no se va a servir (anulado, pagado dos veces, otro importe) | — | Aviso fijo arriba: cuánto hay que devolver y el número de operación. La devolución se hace en la web del banco; el botón solo quita el aviso, y solo un encargado |

**Encenderlo:**

1. El dueño pide a su banco un **TPV virtual (Redsys)** con conexión por **redirección**, firma **HMAC_SHA512_V2** y notificación en línea.
   Que pregunte por Bizum y por Google Pay y Apple Pay. El banco da: número de comercio (FUC), terminal y clave.
2. Con la herramienta de Supabase, desde esta carpeta: `supabase functions deploy pago --project-ref <ref>` y
   `supabase secrets set WEB_URL=https://<carta>/ REDSYS_CLAVE=<clave del banco> --project-ref <ref>`. La clave solo vive ahí.
3. **Primero en pruebas** (no cobra): en el SQL Editor, `update public.pasarela set activa = true, prueba = true;`, marcar «Con el móvil» en
   Ajustes y pagar un pedido con una tarjeta de pruebas de Redsys. En la comanda sale «PRUEBA · no cobrado».
4. **De verdad:** `update public.pasarela set prueba = false, comercio = '<FUC>', terminal = '<terminal>';` y pagar un café con una tarjeta
   propia. Comprobar la comanda, el ticket y el cobro en la web del banco, y devolverlo desde allí.
5. Rellenar el apartado del pago en la privacidad de la carta y volver a pasar `pruebas/antes-de-abrir.mjs`.

**Apagarlo al momento** si algo va mal: `update public.pasarela set activa = false;`, o desmarcar «Con el móvil» en Ajustes. Lo ya cobrado se sigue confirmando.

## La pantalla de la barra y la impresora

**Lo que tiene el local:** un terminal **Sunmi T3** (SUNMI OS 4, que es Android 13, 15,6", sin navegador ni impresora dentro) que usa con Epos Now, y una
impresora **Epos Now POS80GXa**: 80 mm, ESC/POS, con **USB, serie y cable de red. No tiene Bluetooth.**

**Cómo se usa: con la app de Android** (`APP_mentacanela-app`, su `LEEME.md` tiene la instalación paso a paso). Es este mismo panel, sin navegador, y además:

- Habla con la impresora por el cable de red (puerto 9100, el mismo que usa Epos Now) o por USB.
- Sigue recibiendo e imprimiendo pedidos con Epos Now delante, y avisa por encima.
- Si la impresora está apagada, sin papel o abierta, lo dice, guarda los tickets y los imprime cuando vuelve. Si se corta a mitad, no lo repite sola: pide que alguien lo mire. Si se va la luz, al volver salen los que faltaban y ninguno dos veces: la app los apunta en disco.
- Si la impresora la está usando otro programa (la caja), dice que está ocupada, espera y los imprime cuando la suelta: no los manda a ciegas.
- Si no la encuentra, dice en qué red ha buscado y cómo sacar la hoja con su dirección.
- El panel se actualiza solo, como la web. La app solo hay que cambiarla si cambia la propia app.

En **Ajustes → Impresora de tickets**: «Buscar impresora» (mira a la vez en la red y por USB; si hay varias, se elige), «Imprimir una prueba» y marcar
«Imprimir automáticamente cada pedido nuevo». Si la de siempre deja de contestar y hay otra, no se cambia sola: pregunta.

**Por comprobar allí**, porque no se ha podido probar en su aparato ni con su impresora: que Epos Now no tenga bloqueada la instalación de
aplicaciones (si lo está no se intenta saltar: se les pide que lo permitan, o se pone la app en una tablet Android aparte) y que la impresora
atienda a los dos programas por red. La app está probada en un Android 13 sin navegador, con el motor de páginas de fábrica, y con una impresora
de mentira que contesta igual.

**Mientras sea la demostración, sin «Imprimir automáticamente» puesto** fuera de las pruebas: ahí entran los pedidos que haga cualquiera desde la
carta pública, y cada uno saldría en papel. Cuando se abra la versión real en su dirección propia, la app necesita una versión nueva con esa
dirección (`res/values/textos.xml`), que se instala encima.

**En otros aparatos** (una tablet o un ordenador con navegador) el panel se abre en su dirección, como siempre:

1. En **Ajustes → Este aparato → Datos de este aparato** sale la pantalla, la versión del navegador y por dónde puede imprimir.
   Con una foto de eso sabemos lo que falta por saber.
2. Menú de Chrome → «Añadir a pantalla de inicio»: se abre como una aplicación, sin la barra del navegador. También hay «Pantalla completa».
3. El tamaño de la letra se elige en Ajustes. En automático, a 1920 puntos sale un 25 % más grande.

**Tomar nota:** para quien no pide con su móvil. Sirve en la barra y en el móvil de cada camarero, que entra al panel con **su propia
cuenta de camarero** (paso 3). El pedido pasa por la misma comprobación que los de los clientes (precios, agotados, horario y frenos) y lleva la
clave de su mesa. Lo que más se apunta en ese aparato sale primero.

**Tickets:** botón «Ticket» en cada comanda. Es un resumen del pedido, **no una factura**: la factura la hace su caja.
Se elige cómo imprime en Ajustes, y cada aparato puede ir distinto:

| Cómo imprime | Dónde | Imprime sola cada pedido | Notas |
|---|---|---|---|
| **Cable de red** | La app de Android | Sí, y se reconecta sola | La de este local. No estorba a la caja: las dos usan la misma impresora |
| **USB** | La app de Android | Sí | Si la caja también la usa por USB, se la quitan una a otra |
| App **RawBT** | Android (el terminal, tablets, móviles) | No: hay que tocar «Ticket» | Se instala de Google Play y se empareja la impresora en ella (Bluetooth, wifi o USB). La más compatible |
| **Bluetooth directo** | Chrome en Android, Windows o Mac | Sí | Solo impresoras **BLE**. Tras recargar el panel hay que volver a conectarla |
| **Emparejada con el ordenador** | Chrome o Edge en ordenador | Sí, y se reconecta sola | Bluetooth normal o USB que se instale como puerto COM |
| **Ventana de imprimir** | Todos | No | La de salida. Cualquier impresora instalada; pide confirmar cada ticket |

**Ninguna vía está probada con una impresora real**: `pruebas/tablet.mjs` y las pruebas de la app comprueban lo que sale con una de mentira.

## Qué protege la base de datos (probado en `pruebas/supabase.mjs`)

- La web (clave anon) solo puede leer la carta y llamar a `crear_pedido`, `pasarela_estado` y, con el token de su pedido, `ver_pedido` y `pago_a_efectivo`. Los avisos de mesa ya no existen en la base de datos.
- `crear_pedido` recalcula cada precio con la carta guardada: opciones obligatorias, máximos, suplementos, agotados, ocultos,
  desayunos hasta su hora, mesas que existen. El total que mande el móvil no se usa.
- Cerrado según el horario del panel: no entra ningún pedido (por eso el horario tiene que estar confirmado antes de abrir).
- Clave por mesa (`mesas_claves`): el QR es `?mesa=4#k=…` y sin la clave de esa mesa no entra el pedido, así que no se puede pedir
  desde casa cambiando el número. Solo la lee el panel. Si alguien fotografía un QR y abusa, se cambia la clave en Supabase y se
  imprime otra vez el de esa mesa: `update public.mesas_claves set clave = default where mesa = '4';`
- Un reintento del mismo pedido no lo duplica (`p_id`), y si el precio ha cambiado mientras elegía se le avisa (`p_total`).
- Frenos: 15 pedidos por mesa cada 10 minutos (60 en la barra, que la comparten todos), 60 por minuto en total.
- El panel solo puede cambiar `estado` y `pagado` de un pedido (no precios ni líneas).
- El código de 6 cifras vale 16 horas aunque la sesión siga abierta; después hay que escribirlo otra vez. Además, el panel se
  cierra a los 30 minutos sin tocarlo, salvo que al entrar se marque «Es la pantalla fija de la barra».
- Intentos de entrada: el panel hace esperar 1 minuto al quinto fallo seguido y 5 minutos desde el sexto, aunque se recargue; con
  cinco códigos malos cierra la sesión. Eso frena a quien está delante. Al que ataca sin pasar por el panel lo paran Turnstile, el límite
  de Supabase por dirección IP (también 15 códigos por minuto) y el código de 6 cifras.
- Si alguien pone bien la contraseña de una persona desde otro sitio y no llega a poner el código, el panel se lo dice la próxima vez que
  entra, con un botón para cambiarla. Al cambiarla se cierran las demás sesiones.
- `registro`: quién entra, quién cambia un pedido (de qué a qué), la carta o los permisos, y cuándo. Desde el panel no se puede
  leer, escribir ni borrar. Se consulta en Supabase: `select * from public.registro order by n desc limit 100;`
- Una carta estropeada (sin productos, precio imposible, horario roto) no se puede guardar, y las notas llegan sin caracteres tramposos.
- Caídas (`pruebas/caidas.mjs`): si el servidor falla o contesta cualquier cosa, la carta no da el pedido por enviado; el panel avisa,
  conserva lo que hay en pantalla y se recupera solo. «Cerrar sesión» (en Ajustes) y el cierre por inactividad borran la sesión del aparato aunque no haya red.
- Limpieza cada hora (`limpieza()`, pg_cron): notas de los clientes a las 24 horas, pedidos a los 90 días y registro a los 180.
- Cada cambio de carta guarda la versión anterior (últimas 60) en `carta_historial` (se mira en el SQL Editor).
- GraphQL, que Supabase puede traer encendido, se quita al instalar: no se usa y enseña cómo está hecha la base de datos.
- **Al día:** `node pruebas/al-dia.mjs` una vez al mes: librerías originales, sin fallos conocidos y si hay versión nueva.
- Pago con el móvil: **rechazado** mientras `pasarela` esté apagada. Encendida, solo la función «pago» puede dar un cobro por bueno, y solo con la
  firma del banco, el importe, el comercio y el terminal correctos. La clave de pruebas de Redsys, que es pública, no vale para pagos de verdad.

## Si algo se cae en pleno servicio

| Qué pasa | Qué se ve | Qué hacer |
|---|---|---|
| Se va la wifi del local | El panel pone «Sin conexión» y conserva las comandas; al cliente le dice que no se ha enviado | Tomar nota a mano. Al volver, el panel se pone al día solo: no hace falta recargar |
| Supabase no responde | Lo mismo | Lo mismo; mirar https://status.supabase.com y avisar a ImpactWere |
| El panel pide entrar otra vez | Un mensaje dice por qué (inactividad, 16 horas, sesión anulada) | Entrar con contraseña y código; los pedidos de las últimas 12 horas siguen ahí |
| No sale un ticket | Arriba dice cuántos faltan y por qué | Arreglar lo que diga (papel, tapa, cable): salen solos. Si dice que uno salió a medias, tocar «Ticket» en esa comanda |
| El banco falla o está caído | Al cliente le ofrece pagar en efectivo | Cobrar en la barra. Si dura, desmarcar «Con el móvil» en Ajustes |
| Se rompe la tablet | — | Entrar desde cualquier otro ordenador o tablet con la misma cuenta |
| Se pierde o la roban | — | Quitar el permiso (`delete from public.admins …`) y cambiar la contraseña |
| Alguien abusa con la foto de un QR | Pedidos falsos de una mesa | Anularlos, cambiar la clave de esa mesa y reimprimir su QR |
| La carta queda mal por un cambio | Precios o productos equivocados | La versión anterior está en `carta_historial` (últimas 60) |

## Pendiente para la versión real

- El TPV virtual de Redsys a nombre del local (lo pide el dueño a su banco) y encender el pago con el móvil (arriba).
- Envío de cada pedido a su TPV **Epos Now** por su API (necesita su «API Device» de Back Office → Web Integrations).
- **Copia de seguridad:** encenderla (arriba) y ensayar una restauración en un proyecto de Supabase. Probada en local de punta a punta, no allí.
- Comprobar tras instalar que la limpieza está programada: `select jobname, schedule from cron.job;`
