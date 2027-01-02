# MentaCanela · panel del local (propuesta de ImpactWere)

Pantalla para la barra (tablet, ordenador o el propio TPV) y para el móvil del encargado:

- **Se abre en las comandas**, sin pantalla de entrada en la demostración. En horizontal, el menú va a un lado y las comandas ocupan
  todo el alto; de pie, el menú va abajo. No hay cabecera: lo que falla (sin conexión, impresora) sale arriba solo cuando pasa.
- **Comandas** en vivo por mesa, colgadas por orden de llegada, con los minutos que llevan (amarillo desde 5, rojo desde 10). Dos botones:
  **Ticket** y **Listo**. «Listo» la pasa a la lista de Listos y se puede deshacer. Tocando el tique (o «⋯») se ve entero y se cobra antes o se anula.
  Revisa cada pedido con la carta vigente cuando se hizo y avisa si el total no cuadra (y cuánto hay que cobrar).
- **Listos**: lo que falta por cobrar y lo cobrado, con sus sumas. El número amarillo del menú son las mesas servidas que faltan por cobrar. «Preparando» ya no existe como paso; si la base trae alguno, sale en Comandas.
- **Sonido**: apagado de salida. Se enciende en Ajustes → Esta pantalla, y se recuerda en ese aparato.
- **Carta**: arriba, un botón por apartado y el buscador, siempre a mano. Agotado, quitar/poner, añadir y borrar productos, al momento; los precios y
  nombres que se cambian en la lista, con «Guardar cambios». Llega en vivo a la web.
  «Editar» en cada producto abre su ficha (foto, nombre, precio, descripción, los 14 alérgenos con iconos, agotado y visible) y
  la publica al guardar. Los iconos y las fotos (`img/iconos`, `img/fotos`) los copia `construir.py --panel` desde la web.
- **Tomar nota**: el camarero apunta el pedido de quien no usa el móvil (toda la carta, buscador y «Lo de siempre») y llega a Comandas.
- **Tickets**: solos con cada pedido o con el botón «Ticket», por cable de red o USB (con la app de Android), Bluetooth, RawBT, impresora emparejada o la ventana de imprimir (`ticket.js`). No son facturas.
- **Sin navegador**: la app de Android (`APP_mentacanela-app`) abre este mismo panel en el terminal de la barra y le da la impresora (`app.js`).
- **Pago con el móvil** en la versión real: Redsys (`supabase/functions/pago/`). El pedido llega a la barra cuando el banco confirma. Ver `PANEL.md`.
- **Esta pantalla e Impresora** (en Ajustes): sonido, tamaño de la letra, posición de la pantalla (en la app), impresora y datos del aparato. Se puede instalar como aplicación (`manifest.webmanifest`).
- **Mesas y QR** y **Probar con el móvil**: se abren desde Ajustes, solo en un ordenador (en la app no salen). Un QR por mesa y uno de barra, en A4.
- **Ajustes**: horario (dos tramos por día), número de mesas, hora de los desayunos y formas de pago.
- Mantiene la pantalla encendida (si el navegador lo permite).

Web pública: https://impactwere.com/mentacanela/ · Panel: https://impactwere.com/mentacanela-panel/

## Archivos

- `index.html`, `panel.css`, `panel.js`: el panel. `conexion.js`: modo y canal (los mismos que la web) y dirección de la web.
- `nucleo.js`, `enlace.js`, `plantillas.js`, `ficha.js`, `img/`: **se copian desde la web** con `python construir.py --panel`
  (en `WEB_mentacanela`). No se editan aquí.
- `vendor/qrcode.js` (qrcode-generator 2.0.4, MIT) y `vendor/supabase.js` (supabase-js 2.120.1, MIT). `node pruebas/al-dia.mjs` dice si hay versión nueva o fallos conocidos. Ver `vendor/LICENCIAS.txt`.
- `supabase/instalar.sql` y `supabase/carta-inicial.sql`: la base de datos de producción. Ver `PANEL.md`.

## Pruebas

```
python pruebas/servidor.py .. 8796        # sirve la carpeta con los dos repositorios, como GitHub Pages
CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe" node pruebas/panel.mjs http://127.0.0.1:8796   # panel + carta (31)
CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe" node pruebas/acceso.mjs                         # contraseña + código, intentos, contraseña propia, robots, caducidad y marcos (31)
CHROME=<chrome.exe> node pruebas/tablet.mjs                                                             # tamaños de tablet y terminal, tomar nota y tickets (SOLO=<parte>)
CHROME=<chrome.exe> node pruebas/raros.mjs                                                              # recargar al enviar, dos pestañas, móvil sin almacenamiento, carro roto
CHROME=<chrome.exe> node pruebas/caidas.mjs                                                             # servidor caído o que contesta mal, salir sin red, nada guardado en el aparato, dos personas cambiando la carta
CHROME=<chrome.exe> node pruebas/aguante.mjs                                                            # red que falla la mitad de las veces, 1.000 pedidos, turno entero
CHROME=<chrome.exe> node pruebas/hacker.mjs                                                             # carta y pedidos envenenados o destrozados, direcciones trucadas
CHROME=<chrome.exe> node pruebas/camareros.mjs                                                          # camareros simulados con IA (Nemotron): 20 encargos y si los consiguen
CHROME=<chrome.exe> node pruebas/mono.mjs                                                               # golpes al azar y exageraciones en la carta y el panel
CHROME=<chrome.exe> node pruebas/nube-falsa.mjs                                                         # la demo pública con su nube fallando (interceptada: no toca la publicada)
PGLITE=<carpeta> node pruebas/demo-sql.mjs                                                             # ataques al registro de la demo, en local
CHROME=<chrome.exe> node pruebas/inyeccion.mjs                                                          # carta y pedidos envenenados: nada se ejecuta ni tumba las páginas
CHROME=<chrome.exe> node pruebas/personal.mjs --semilla 1                                               # despistes del personal: precios, horarios, nombres…
CHROME=<chrome.exe> node pruebas/cruces.mjs                                                              # cliente, barra y banco a la vez: respuestas perdidas, anulados, cobros cruzados
PGLITE=<carpeta> node pruebas/ataques.mjs 1 3000                                                       # permisos exactos, suplantaciones y pedidos deformes
PGLITE=<la misma> CHROME=<chrome.exe> node pruebas/simula.mjs --semilla 1 --clientes 6                         # jornada simulada: clientes torpes y dos personas en el panel
PGLITE=<carpeta con @electric-sql/pglite@0.3> node pruebas/supabase.mjs                                         # SQL en PostgreSQL (96)
PGLITE=<la misma> node pruebas/copia.mjs                                                                   # copia cifrada, restauración y permisos (29)
PGLITE=<la misma> node pruebas/pago.mjs                                                                    # el pago entero con un banco de mentira: firmas falsas, dobles, importes, devoluciones, permisos (54)
PGLITE=<la misma> CHROME=<chrome.exe> node pruebas/pago-web.mjs                                            # un cliente paga en la carta: aceptado, denegado, tarde, atrás, a efectivo, sin red, respuesta perdida
node pruebas/al-dia.mjs                                                                                     # librerías originales, sin fallos conocidos y si hay versión nueva
node pruebas/antes-de-abrir.mjs                                                                             # ¿se puede abrir la versión real? En la demo dice que no
```
`panel.mjs` usa el modo `local`; `supabase.mjs` ejecuta `instalar.sql` en PostgreSQL (PGlite) imitando los roles de Supabase.
