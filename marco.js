/* Que nadie meta la web dentro de otra página para engañar al visitante (GitHub Pages no deja poner X-Frame-Options). */
(function () { if (window.top === window.self) return; var m = false; try { m = window.top.location.origin === location.origin; } catch (e) {} if (!m) { document.documentElement.style.display = 'none'; try { window.top.location = location.href; } catch (e) {} } })();
/* GitHub Pages solo pasa a https la raíz de impactwere.com, no las carpetas de los proyectos: lo hace la página. */
if (location.protocol === 'http:' && /(^|\.)impactwere\.(com|github\.io)$/.test(location.hostname)) location.replace('https://' + location.host + location.pathname + location.search + location.hash);
