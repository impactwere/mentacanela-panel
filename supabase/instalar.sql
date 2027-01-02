-- MentaCanela · instalación en Supabase (SQL Editor → pegar → Run). Se puede ejecutar más de una vez.
-- Después: carta-inicial.sql (la genera `python construir.py --panel` en la web) y dar de alta a quien gestiona:
--   insert into public.admins (email) values ('correo@del-local.es');
-- Reglas que aplica (Memoria general): el servidor recalcula precios y total (P21); el cliente nunca escribe en las tablas;
-- el panel exige contraseña + código de 6 cifras (aal2); la clave «anon» de la web solo puede crear pedidos, ver el
-- suyo con su token y leer la carta.

-- ------------------------------------------------------------------ quién gestiona
create table if not exists public.admins (email text primary key check (email = lower(email)));
-- encargado: todo. camarero: ver y mover pedidos y tomar nota; ni la carta ni los ajustes.
alter table public.admins add column if not exists rol text not null default 'encargado' check (rol in ('encargado', 'camarero'));
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Tres condiciones: código de 6 cifras (aal2), escrito hace menos de 16 horas (aunque la sesión se renueve sola) y correo en la lista.
-- Quitar un correo de admins corta el acceso en el acto, aunque tenga la sesión abierta.
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) m
                  where m ->> 'method' = 'totp' and (m ->> 'timestamp')::numeric > extract(epoch from now()) - 16 * 3600)
     and exists (select 1 from public.admins a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.es_admin() from public, anon;
grant execute on function public.es_admin() to authenticated;
create or replace function public.es_encargado() returns boolean
language sql stable security definer set search_path = public as $$
  select public.es_admin() and exists (select 1 from public.admins a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')) and a.rol = 'encargado');
$$;
revoke all on function public.es_encargado() from public, anon;
grant execute on function public.es_encargado() to authenticated;

-- ------------------------------------------------------------------ registro: quién entra y qué cambia (se borra a los 180 días)
-- Nadie lo escribe, lo borra ni lo lee desde el panel: lo escriben los disparadores de abajo y registra_entrada(), y se consulta en el
-- SQL Editor. Dice a qué hora entra cada compañero, y para llevar las comandas no hace falta saberlo.
create table if not exists public.registro (
  n bigserial primary key, cuando timestamptz not null default now(), quien text not null default '', que text not null, detalle jsonb not null default '{}'::jsonb
);
alter table public.registro enable row level security;
revoke all on public.registro from anon, authenticated;
drop policy if exists registro_leer on public.registro;

-- Devuelve cuántas veces, en los últimos 7 días, alguien ha puesto bien la contraseña de esta persona desde otra dirección IP sin llegar
-- a poner el código: señal de que la contraseña se sabe. El panel lo avisa. Al cambiarla se cierran esas sesiones y la cuenta vuelve a cero.
-- Si Supabase cambiara su tabla de sesiones, devuelve 0: este aviso nunca puede impedir entrar.
drop function if exists public.registra_entrada();
create or replace function public.registra_entrada() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not public.es_admin() then raise exception 'Sin permiso'; end if;
  insert into public.registro (quien, que) values (lower(auth.jwt() ->> 'email'), 'entra');
  begin
    select count(*) into n from auth.sessions s
     where s.user_id = (auth.jwt() ->> 'sub')::uuid and s.aal::text = 'aal1' and s.created_at > now() - interval '7 days'
       and s.ip is distinct from (select x.ip from auth.sessions x where x.id = (auth.jwt() ->> 'session_id')::uuid);
  exception when others then n := 0; end;
  if n > 0 then insert into public.registro (quien, que, detalle) values (lower(auth.jwt() ->> 'email'), 'contraseña usada sin código', jsonb_build_object('veces', n)); end if;
  return n;
end $$;
revoke all on function public.registra_entrada() from public, anon;
grant execute on function public.registra_entrada() to authenticated;

create or replace function public.registra_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.registro (quien, que, detalle) values (coalesce(auth.jwt() ->> 'email', 'administración'),
    case tg_op when 'INSERT' then 'da permiso' when 'DELETE' then 'quita permiso' else 'cambia permiso' end,
    jsonb_build_object('correo', case when tg_op = 'DELETE' then old.email else new.email end, 'rol', case when tg_op = 'DELETE' then old.rol else new.rol end));
  return null;
end $$;
drop trigger if exists admins_registro_t on public.admins;
create trigger admins_registro_t after insert or update or delete on public.admins for each row execute function public.registra_admins();

-- ------------------------------------------------------------------ carta (una fila: el parche del panel y la carta completa)
create table if not exists public.carta (
  id int primary key default 1 check (id = 1),
  parche jsonb not null default '{}'::jsonb,
  datos jsonb not null,
  actualizado timestamptz not null default now()
);
create table if not exists public.carta_historial (n bigserial primary key, parche jsonb, cuando timestamptz not null default now(), quien text);
alter table public.carta enable row level security;
alter table public.carta_historial enable row level security;
drop policy if exists carta_leer on public.carta;
create policy carta_leer on public.carta for select using (true);
drop policy if exists carta_escribir on public.carta;
create policy carta_escribir on public.carta for all to authenticated using (public.es_encargado()) with check (public.es_encargado());
drop policy if exists historial_leer on public.carta_historial; -- el panel no lo usa: se recupera una carta anterior desde el SQL Editor
revoke all on public.carta, public.carta_historial from anon, authenticated;
grant select (id, datos, actualizado) on public.carta to anon; -- sin el «parche»: es cosa del panel
grant select on public.carta to authenticated;
grant update on public.carta to authenticated;   -- la fila la crea carta-inicial.sql

-- Una carta estropeada (sin productos, precio imposible, horario roto) no se guarda: dejaría a todo el local sin poder pedir.
create or replace function public.carta_correcta(d jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare p jsonb; t jsonb; g jsonb; n int := 0;
begin
  if octet_length(d::text) > 1000000 or jsonb_typeof(d -> 'secciones') is distinct from 'array' or jsonb_typeof(d -> 'horario') is distinct from 'array'
     or jsonb_array_length(d -> 'horario') <> 7 or jsonb_typeof(d -> 'pagos') is distinct from 'object' or coalesce((d ->> 'mesas')::int, 0) not between 1 and 80 then return false; end if;
  for t in select x from jsonb_array_elements(d -> 'horario') h, jsonb_array_elements(h -> 'tramos') x loop
    if jsonb_typeof(t) <> 'array' or jsonb_array_length(t) <> 2 or t ->> 0 !~ '^([01]\d|2[0-3]):[0-5]\d$' or t ->> 1 !~ '^([01]\d|2[0-3]):[0-5]\d$' then return false; end if;
  end loop;
  -- las opciones (tipo de café, pan…): sin ellas en su sitio, o con un suplemento negativo, los pedidos de ese producto fallan o salen mal de precio
  for g in select value from jsonb_each(case when d ? 'grupos' then d -> 'grupos' else '{}'::jsonb end) loop
    if jsonb_typeof(g -> 'items') is distinct from 'array' then return false; end if;
    for t in select x from jsonb_array_elements(g -> 'items') x loop
      if coalesce(t ->> 'id', '') = '' or coalesce(t ->> 'nombre', '') = '' or (t ? 'precio' and (jsonb_typeof(t -> 'precio') <> 'number' or (t ->> 'precio')::numeric not between 0 and 500)) then return false; end if;
    end loop;
  end loop;
  if exists (select 1 from jsonb_array_elements(d -> 'secciones') s where s ? 'soloHasta' and s ->> 'soloHasta' !~ '^([01]\d|2[0-3]):[0-5]\d$') then return false; end if;
  for p in select x from jsonb_array_elements(d -> 'secciones') s, jsonb_array_elements(s -> 'platos') x loop
    n := n + 1;
    if jsonb_typeof(coalesce(p -> 'grupos', '[]')) <> 'array' or jsonb_typeof(coalesce(p -> 'etiquetas', '[]')) <> 'array' then return false; end if;
    if coalesce(p ->> 'id', '') = '' or coalesce(p ->> 'nombre', '') = '' or jsonb_typeof(p -> 'precio') is distinct from 'number' or (p ->> 'precio')::numeric not between 0.01 and 500 then return false; end if;
  end loop;
  return n between 1 and 400;
exception when others then return false; -- lo que no se puede ni leer, tampoco vale
end $$;
alter table public.carta drop constraint if exists carta_correcta_c;
alter table public.carta add constraint carta_correcta_c check (public.carta_correcta(datos)) not valid;

create or replace function public.carta_guarda_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.carta_historial (parche, quien) values (old.parche, auth.jwt() ->> 'email');
  insert into public.registro (quien, que) values (coalesce(auth.jwt() ->> 'email', 'administración'), 'cambia la carta');
  delete from public.carta_historial where n not in (select n from public.carta_historial order by n desc limit 60);
  return new;
end $$;
drop trigger if exists carta_historial_t on public.carta;
create trigger carta_historial_t after update on public.carta for each row execute function public.carta_guarda_historial();

-- ------------------------------------------------------------------ pedidos
create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null,
  token uuid not null default gen_random_uuid(),
  mesa text not null,
  pago text not null check (pago in ('efectivo', 'movil')),
  nota text not null default '' check (char_length(nota) <= 300),
  lineas jsonb not null,
  total numeric(8, 2) not null check (total > 0),
  alcohol boolean not null default false,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'preparando', 'servido', 'cancelado')),
  pagado boolean not null default false,
  creado timestamptz not null default now()
);
create index if not exists pedidos_creado on public.pedidos (creado desc);
-- esperando: se va a pagar con el móvil y el banco aún no lo ha confirmado. Hasta entonces la barra no lo ve ni lo prepara.
alter table public.pedidos add column if not exists esperando boolean not null default false;
alter table public.pedidos add column if not exists pago_metodo text;
alter table public.pedidos add column if not exists pago_aut text;
alter table public.pedidos add column if not exists pago_prueba boolean not null default false;
-- los avisos de mesa se quitaron de la web: lo que no se usa no se deja abierto
drop function if exists public.crear_aviso(text, text);
drop table if exists public.avisos;
alter table public.pedidos enable row level security;
drop policy if exists pedidos_panel on public.pedidos;
create policy pedidos_panel on public.pedidos for select to authenticated using (public.es_admin() and not esperando);
drop policy if exists pedidos_panel_cambia on public.pedidos;
create policy pedidos_panel_cambia on public.pedidos for update to authenticated using (public.es_admin() and not esperando) with check (public.es_admin());
revoke all on public.pedidos from anon, authenticated;
grant select on public.pedidos to authenticated;
grant update (estado, pagado) on public.pedidos to authenticated;   -- el panel no puede tocar precios ni líneas

create or replace function public.registra_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.registro (quien, que, detalle) values (coalesce(auth.jwt() ->> 'email', 'administración'), 'cambia un pedido',
    jsonb_build_object('codigo', new.codigo, 'de', old.estado, 'a', new.estado, 'cobrado_antes', old.pagado, 'cobrado', new.pagado));
  return null;
end $$;
drop trigger if exists pedidos_registro_t on public.pedidos;
create trigger pedidos_registro_t after update on public.pedidos for each row
  when (old.estado is distinct from new.estado or old.pagado is distinct from new.pagado) execute function public.registra_pedido();

-- Lo que ya no tiene vuelta atrás, aunque dos personas toquen a la vez. Un pedido anulado no revive: si estaba pagado, ya está apuntado para
-- devolver. Y lo que ha cobrado el banco no pasa a «sin cobrar»: se cobraría dos veces.
create or replace function public.pedido_firme() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.estado = 'cancelado' and new.estado <> 'cancelado' then raise exception 'Ese pedido ya está anulado'; end if;
  if old.pagado and not new.pagado and exists (select 1 from public.pagos where pedido = old.id and estado = 'pagado') then raise exception 'Ese pedido lo ha cobrado el banco: para devolver el dinero, anúlalo'; end if;
  return new;
end $$;
drop trigger if exists pedidos_firme_t on public.pedidos;
create trigger pedidos_firme_t before update of estado, pagado on public.pedidos for each row execute function public.pedido_firme();

-- ------------------------------------------------------------------ utilidades
create or replace function public.mesa_valida(p_mesa text, p_datos jsonb) returns boolean
language sql immutable as $$
  select p_mesa = 'barra' or (p_mesa ~ '^[0-9]{1,2}$' and p_mesa::int between 1 and coalesce((p_datos ->> 'mesas')::int, 0));
$$;

-- La clave del QR de cada mesa: sin ella no entra un pedido, así que hay que estar delante del QR (nadie pide desde casa).
-- Solo la lee el panel, para imprimir los QR. Volver a ejecutar este archivo no cambia las claves (los QR impresos siguen valiendo).
-- Cambiar la de una mesa (el QR impreso deja de valer): update public.mesas_claves set clave = default where mesa = '4';
create table if not exists public.mesas_claves (
  mesa text primary key,
  clave text not null default replace(gen_random_uuid()::text, '-', '') check (char_length(clave) >= 32)
);
alter table public.mesas_claves enable row level security;
revoke all on public.mesas_claves from anon, authenticated;
grant select on public.mesas_claves to authenticated;
drop policy if exists mesas_claves_leer on public.mesas_claves;
create policy mesas_claves_leer on public.mesas_claves for select to authenticated using (public.es_admin());
insert into public.mesas_claves (mesa) select g::text from generate_series(1, 80) g union all select 'barra' on conflict (mesa) do nothing;

-- Notas sin caracteres de control ni los que dan la vuelta al texto (con ellos se puede hacer que en la comanda se lea otra cosa),
-- y sin montones de acentos apilados que se salen encima de otras comandas. Los emojis y otros alfabetos se quedan.
create or replace function public.nota_limpia(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''), '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]', ' ', 'g'),
    '([\u0300-\u036f\u0483-\u0489\u20d0-\u20ff]{2})[\u0300-\u036f\u0483-\u0489\u20d0-\u20ff]+', '\1', 'g'), '\n{3,}', E'\n\n', 'g'));
$$;

-- ¿Está abierto? Mismo cálculo que MC.estado (nucleo.js), con los tramos que cruzan la medianoche.
create or replace function public.local_abierto(d jsonb, en timestamptz default now()) returns boolean
language plpgsql stable set search_path = public as $$
declare
  t timestamp := en at time zone 'Europe/Madrid';
  dia int := extract(isodow from t)::int - 1; m int := extract(hour from t)::int * 60 + extract(minute from t)::int;
  x jsonb; a int; c int; k int;
begin
  for k in 0..1 loop -- 0: los tramos de hoy; 1: los de ayer que siguen de madrugada
    for x in select * from jsonb_array_elements(coalesce(d -> 'horario' -> ((dia + 7 - k) % 7) -> 'tramos', '[]'::jsonb)) loop
      a := split_part(x ->> 0, ':', 1)::int * 60 + split_part(x ->> 0, ':', 2)::int;
      c := split_part(x ->> 1, ':', 1)::int * 60 + split_part(x ->> 1, ':', 2)::int;
      if c <= a then c := c + 1440; end if;
      if m + k * 1440 >= a and m + k * 1440 < c then return true; end if;
    end loop;
  end loop;
  return false;
end $$;

-- Los desayunos, solo hasta su hora. Antes de las 5 sigue siendo la noche anterior (mismo cálculo que MC.fueraDeHora, nucleo.js).
create or replace function public.fuera_de_hora(hasta text, en timestamptz default now()) returns boolean language sql stable as $$
  select hasta is not null and (m >= split_part(hasta, ':', 1)::int * 60 + split_part(hasta, ':', 2)::int or m < 300)
    from (select extract(hour from en at time zone 'Europe/Madrid')::int * 60 + extract(minute from en at time zone 'Europe/Madrid')::int) x (m);
$$;

-- ------------------------------------------------------------------ crear un pedido (lo llama la web con la clave anon)
-- p_id lo inventa el móvil: si reintenta porque se perdió la respuesta, se devuelve el mismo pedido y no se duplica.
-- p_total es lo que ha visto el cliente: si los precios han cambiado mientras elegía, se le dice antes de aceptar.
-- p_clave es la del QR de la mesa. Las versiones anteriores, sin clave, se quitan: si no, se podría seguir pidiendo por ellas.
drop function if exists public.crear_pedido(text, text, text, jsonb);
drop function if exists public.crear_pedido(text, text, text, jsonb, uuid, numeric);
create or replace function public.crear_pedido(p_mesa text, p_pago text, p_nota text, p_lineas jsonb, p_id uuid default null, p_total numeric default null, p_clave text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d jsonb; l jsonb; sec jsonb; pl jsonb; g jsonb; gid text; it jsonb;
  cant int; nota text; elegidos text[]; vmin int; vmax int; supl numeric; unidad numeric; importe numeric; total numeric := 0;
  lineas jsonb := '[]'::jsonb; sel jsonb; eleccion text[]; hay_alcohol boolean := false; es_alcohol boolean;
  cod text := ''; alfabeto text := 'ACDEFGHJKMNPQRTUVWXY34679'; i int; nuevo public.pedidos;
begin
  -- primero lo que ocupa, que no cuesta nada: pasar varios MB a texto solo para medirlos tardaba más que rechazarlos
  if pg_column_size(p_lineas) > 200000 then raise exception 'Pedido vacío o demasiado largo'; end if;
  if octet_length(coalesce(p_lineas::text, '')) > 60000 then raise exception 'Pedido vacío o demasiado largo'; end if;
  if p_id is not null then
    select * into nuevo from public.pedidos where id = p_id;
    if nuevo.estado = 'cancelado' then raise exception 'La barra ha anulado tu pedido %: pregunta al camarero antes de volver a pedir', nuevo.codigo; end if; -- decirle «ya lo tienen» sería mentira
    if found then return jsonb_build_object('id', nuevo.id, 'codigo', nuevo.codigo, 'token', nuevo.token, 'total', nuevo.total, 'repetido', true, 'esperando', nuevo.esperando, 'pagado', nuevo.pagado); end if;
  end if;
  select datos into d from public.carta where id = 1;
  if d is null then raise exception 'La carta aún no está configurada'; end if;
  if not public.local_abierto(d) then raise exception 'Ahora mismo estamos cerrados'; end if;
  if not public.mesa_valida(coalesce(p_mesa, ''), d) then raise exception 'Mesa no válida'; end if;
  if p_mesa <> 'barra' then p_mesa := p_mesa::int::text; end if; -- «01» es la mesa 1 (si no, se saltaría el freno por mesa)
  if not exists (select 1 from public.mesas_claves where mesa = p_mesa and clave = p_clave) then raise exception 'Para pedir, escanea el QR de tu mesa'; end if;
  if p_pago not in ('efectivo', 'movil') or (coalesce((d -> 'pagos' ->> p_pago)::boolean, false) is not true and not (p_pago = 'efectivo' and public.es_admin())) then raise exception 'Forma de pago no disponible'; end if;
  if p_pago = 'movil' and not coalesce((select activa from public.pasarela where id = 1), false) then raise exception 'El pago con el móvil no está activo'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 40 then raise exception 'Pedido vacío o demasiado largo'; end if;
  if char_length(coalesce(p_nota, '')) > 300 then raise exception 'La nota es demasiado larga'; end if;
  -- freno a abusos: 15 pedidos por mesa cada 10 minutos (un grupo puede pedir cada uno desde su móvil), 60 en la barra, que la
  -- comparten todos (y 20 por minuto: con su QR nadie gasta el cupo de las mesas), y 60 en total por minuto
  perform pg_advisory_xact_lock(7201); -- de uno en uno: si no, 30 envíos en el mismo instante se saltan el freno
  if (select count(*) from public.pedidos where mesa = p_mesa and creado > now() - interval '10 minutes') >= (case when p_mesa = 'barra' then 60 else 15 end)
     or (p_mesa = 'barra' and (select count(*) from public.pedidos where mesa = 'barra' and creado > now() - interval '1 minute') >= 20)
     or (select count(*) from public.pedidos where creado > now() - interval '1 minute') >= 60 then
    raise exception 'Demasiados pedidos seguidos: pídeselo al camarero';
  end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    cant := case when (l ->> 'cant') ~ '^[0-9]{1,2}$' then (l ->> 'cant')::int else 0 end;
    if cant not between 1 and 20 then raise exception 'Cantidad no válida'; end if;
    nota := coalesce(l ->> 'nota', '');
    if char_length(nota) > 140 then raise exception 'Nota demasiado larga'; end if;
    nota := public.nota_limpia(nota);
    select s, p into sec, pl from jsonb_array_elements(d -> 'secciones') s, jsonb_array_elements(s -> 'platos') p where p ->> 'id' = l ->> 'id' limit 1;
    if pl is null then raise exception 'Un producto de tu pedido ya no está en la carta: quítalo y vuelve a enviarlo'; end if;
    if coalesce((pl ->> 'oculto')::boolean, false) or coalesce((pl ->> 'agotado')::boolean, false) then raise exception '% no está disponible ahora', pl ->> 'nombre'; end if;
    if public.fuera_de_hora(sec ->> 'soloHasta') then
      raise exception 'Los desayunos se sirven hasta las %', sec ->> 'soloHasta';
    end if;
    supl := 0; sel := '{}'::jsonb; eleccion := '{}';
    for gid in select jsonb_array_elements_text(coalesce(pl -> 'grupos', '[]'::jsonb)) loop
      g := d -> 'grupos' -> gid;
      if g is null then continue; end if;
      select coalesce(array_agg(distinct x), '{}') into elegidos
        from jsonb_array_elements_text(case when jsonb_typeof(l -> 'sel' -> gid) = 'array' then l -> 'sel' -> gid else '[]'::jsonb end) x
       where exists (select 1 from jsonb_array_elements(g -> 'items') y where y ->> 'id' = x);
      if g ->> 'tipo' = 'uno' then vmin := case when coalesce((g ->> 'obligatorio')::boolean, false) then 1 else 0 end; vmax := 1;
      else vmin := coalesce((g ->> 'min')::int, 0); vmax := coalesce((g ->> 'max')::int, jsonb_array_length(g -> 'items')); end if;
      if cardinality(elegidos) < vmin or cardinality(elegidos) > vmax then raise exception '%: % (%)', pl ->> 'nombre', case when g ->> 'nombre' ilike 'elige%' then lower(g ->> 'nombre') else 'elige ' || lower(g ->> 'nombre') end, vmin; end if;
      if cardinality(elegidos) > 0 then
        sel := sel || jsonb_build_object(gid, to_jsonb(elegidos));
        for it in select y from jsonb_array_elements(g -> 'items') y where y ->> 'id' = any (elegidos) loop
          supl := supl + coalesce((it ->> 'precio')::numeric, 0);
          eleccion := eleccion || (it ->> 'nombre');
        end loop;
      end if;
    end loop;
    unidad := round((pl ->> 'precio')::numeric + supl, 2);
    importe := round(unidad * cant, 2);
    total := total + importe;
    es_alcohol := coalesce(pl -> 'etiquetas', '[]'::jsonb) ? 'alcohol' or (coalesce(pl -> 'etiquetas', '[]'::jsonb) ? 'vodka' and sel -> 'vodka' ? 'con');
    hay_alcohol := hay_alcohol or es_alcohol;
    lineas := lineas || jsonb_build_object('id', pl ->> 'id', 'nombre', pl ->> 'nombre', 'cant', cant, 'sel', sel, 'eleccion', array_to_string(eleccion, ', '),
                                          'nota', nota, 'unidad', unidad, 'importe', importe, 'alcohol', es_alcohol);
  end loop;

  if p_total is not null and abs(p_total - round(total, 2)) > 0.004 then
    raise exception 'Los precios han cambiado: ahora son % €. Revisa el pedido y vuelve a enviarlo', replace(to_char(round(total, 2), 'FM99990.00'), '.', ',');
  end if;
  for i in 1..5 loop cod := cod || substr(alfabeto, 1 + floor(random() * length(alfabeto))::int, 1); end loop;
  insert into public.pedidos (id, codigo, mesa, pago, nota, lineas, total, alcohol, esperando)
       values (coalesce(p_id, gen_random_uuid()), cod, p_mesa, p_pago, public.nota_limpia(p_nota), lineas, round(total, 2), hay_alcohol, p_pago = 'movil') on conflict (id) do nothing returning * into nuevo;
  if nuevo.id is null then -- dos envíos a la vez del mismo
    select * into nuevo from public.pedidos where id = p_id;
    return jsonb_build_object('id', nuevo.id, 'codigo', nuevo.codigo, 'token', nuevo.token, 'total', nuevo.total, 'repetido', true, 'esperando', nuevo.esperando, 'pagado', nuevo.pagado);
  end if;
  return jsonb_build_object('id', nuevo.id, 'codigo', nuevo.codigo, 'token', nuevo.token, 'total', nuevo.total);
end $$;

-- ------------------------------------------------------------------ pago con el móvil (Redsys, el TPV virtual del banco)
-- La tarjeta se escribe en la página del banco: aquí no llega nunca. El pedido se guarda «esperando» y no lo ve la barra hasta que el
-- banco confirma el cobro con su firma. La firma la comprueba la función supabase/functions/pago, que es la única que puede llamar a
-- pago_abre, pago_prueba y pago_resuelve. La clave del comercio está en los secretos de esa función, no aquí.
--   Encender:  update public.pasarela set activa = true, prueba = false, comercio = '<9 cifras>', terminal = '1';
--   En pruebas (prueba = true) no se cobra nada: el panel y el ticket dicen «PRUEBA». Nunca con clientes: la clave de pruebas es pública.
create table if not exists public.pasarela (
  id int primary key default 1 check (id = 1), activa boolean not null default false, prueba boolean not null default true,
  comercio text not null default '999008881' check (comercio ~ '^[0-9]{9}$'), terminal text not null default '1' check (terminal ~ '^[0-9]{1,3}$')
);
insert into public.pasarela (id) values (1) on conflict (id) do nothing;
alter table public.pasarela enable row level security;
revoke all on public.pasarela from anon, authenticated;
create or replace function public.pasarela_estado() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('activa', activa, 'prueba', prueba) from public.pasarela where id = 1;
$$;

-- Un intento de pago por fila. Sin datos de la tarjeta ni del cliente: número de operación, importe y lo que contestó el banco.
create table if not exists public.pagos (
  numero text primary key check (numero ~ '^[0-9]{12}$'), pedido uuid references public.pedidos (id) on delete set null, codigo text not null,
  cent int not null check (cent > 0), prueba boolean not null, comercio text not null, terminal text not null,
  estado text not null default 'abierto' check (estado in ('abierto', 'denegado', 'pagado', 'devolver', 'devuelto')),
  motivo text not null default '', respuesta text, autorizacion text, metodo text, creado timestamptz not null default now(), resuelto timestamptz
);
create index if not exists pagos_pedido on public.pagos (pedido);
alter table public.pagos enable row level security;
revoke all on public.pagos from anon, authenticated;
grant select on public.pagos to authenticated;
drop policy if exists pagos_panel on public.pagos;
create policy pagos_panel on public.pagos for select to authenticated using (public.es_admin());

-- Empieza un pago: comprueba que el pedido es de quien paga (su token) y da el importe de la base de datos, no el del móvil.
create or replace function public.pago_abre(p_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.pedidos; c public.pasarela; n text;
begin
  select * into c from public.pasarela where id = 1;
  if not coalesce(c.activa, false) then raise exception 'El pago con el móvil no está activo'; end if;
  select * into p from public.pedidos where id = p_id and token = p_token for update;
  if p.id is null then raise exception 'No encontramos ese pedido'; end if;
  if p.pagado then return jsonb_build_object('pagado', true); end if;
  if not p.esperando then raise exception 'Ese pedido ya está en la barra: págalo allí'; end if;
  if p.creado < now() - interval '30 minutes' then raise exception 'Ha pasado demasiado tiempo: vuelve a hacer el pedido'; end if;
  if (select count(*) from public.pagos where pedido = p.id) >= 10 then raise exception 'Demasiados intentos: paga en efectivo o pídeselo al camarero'; end if;
  loop -- 12 cifras que no se repiten nunca en el mismo comercio: el día y un número al azar
    n := lpad(((extract(epoch from now())::bigint / 86400) % 10000)::text, 4, '0') || lpad(floor(random() * 1e8)::bigint::text, 8, '0');
    exit when not exists (select 1 from public.pagos where numero = n);
  end loop;
  insert into public.pagos (numero, pedido, codigo, cent, prueba, comercio, terminal) values (n, p.id, p.codigo, round(p.total * 100)::int, c.prueba, c.comercio, c.terminal);
  return jsonb_build_object('numero', n, 'cent', round(p.total * 100)::int, 'comercio', c.comercio, 'terminal', c.terminal, 'prueba', c.prueba, 'codigo', p.codigo, 'mesa', p.mesa);
end $$;

-- Con qué clave hay que comprobar la firma de un aviso: la de pruebas nunca vale para un pago de verdad.
create or replace function public.pago_prueba(p_numero text) returns boolean language sql stable security definer set search_path = public as $$
  select prueba from public.pagos where numero = p_numero;
$$;

-- Lo que contesta el banco, con la firma ya comprobada. Se puede repetir (el aviso llega a veces dos veces, y otra más cuando el cliente
-- vuelve a la carta): solo cuenta una. Si el cobro no se puede casar con un pedido, queda en «devolver» y el panel lo dice.
create or replace function public.pago_resuelve(p_numero text, p_cent int, p_moneda text, p_comercio text, p_terminal text, p_respuesta text, p_aut text, p_metodo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.pagos; p public.pedidos; pega text := '';
begin
  select * into g from public.pagos where numero = p_numero for update;
  if g.numero is null then return jsonb_build_object('ok', false); end if;
  if g.estado in ('pagado', 'devolver', 'devuelto') then return jsonb_build_object('ok', true, 'estado', g.estado, 'repetido', true); end if; -- un «no» que llega tarde no quita un «sí»
  if p_respuesta is null or p_respuesta !~ '^[0-9]{1,4}$' or p_respuesta::int > 99 then -- de 0000 a 0099: autorizado
    update public.pagos set estado = 'denegado', respuesta = left(p_respuesta, 8), resuelto = now() where numero = p_numero;
    return jsonb_build_object('ok', true, 'estado', 'denegado');
  end if;
  select * into p from public.pedidos where id = g.pedido for update;
  if p_cent is distinct from g.cent or p_moneda is distinct from '978' or p_comercio is distinct from g.comercio or ltrim(p_terminal, '0') is distinct from ltrim(g.terminal, '0') then pega := 'el importe no es el del pedido';
  elsif p.id is null then pega := 'el pedido ya no existe';
  elsif p.pagado then pega := 'el pedido ya estaba pagado';
  elsif p.estado = 'cancelado' then pega := 'el pedido está anulado'; end if;
  update public.pagos set estado = case when pega = '' then 'pagado' else 'devolver' end, motivo = pega, respuesta = p_respuesta, autorizacion = left(p_aut, 12), metodo = left(p_metodo, 20), resuelto = now() where numero = p_numero;
  insert into public.registro (quien, que, detalle) values ('banco', case when pega = '' then 'pago confirmado' else 'pago para devolver' end, jsonb_build_object('numero', g.numero, 'codigo', g.codigo, 'cent', p_cent, 'prueba', g.prueba, 'motivo', pega));
  if pega = '' then update public.pedidos set pagado = true, esperando = false, pago = 'movil', pago_metodo = left(p_metodo, 20), pago_aut = left(p_aut, 12), pago_prueba = g.prueba where id = p.id; end if;
  return jsonb_build_object('ok', true, 'estado', case when pega = '' then 'pagado' else 'devolver' end);
end $$;

-- El cliente cambia de idea o su tarjeta no va: el mismo pedido pasa a la barra para pagarlo en efectivo.
create or replace function public.pago_a_efectivo(p_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.pedidos;
begin
  select * into p from public.pedidos where id = p_id and token = p_token for update;
  if p.id is null then raise exception 'No encontramos ese pedido'; end if;
  if p.esperando then
    if not coalesce((select (datos -> 'pagos' ->> 'efectivo')::boolean from public.carta where id = 1), false) then raise exception 'Aquí solo se paga con el móvil: prueba con otra tarjeta o pídeselo al camarero'; end if;
    if p.creado < now() - interval '30 minutes' then raise exception 'Ha pasado demasiado tiempo: vuelve a hacer el pedido'; end if;
    update public.pedidos set pago = 'efectivo', esperando = false where id = p.id returning * into p;
  end if;
  return jsonb_build_object('estado', p.estado, 'pagado', p.pagado, 'esperando', p.esperando);
end $$;

-- Anular un pedido que ya está cobrado no devuelve el dinero: queda apuntado hasta que alguien lo devuelva en el TPV virtual del banco.
create or replace function public.pago_anulado() returns trigger language plpgsql security definer set search_path = public as $$
begin update public.pagos set estado = 'devolver', motivo = 'el pedido se ha anulado' where pedido = new.id and estado = 'pagado'; return null; end $$;
drop trigger if exists pedidos_anulado_t on public.pedidos;
create trigger pedidos_anulado_t after update on public.pedidos for each row when (new.estado = 'cancelado' and old.estado <> 'cancelado') execute function public.pago_anulado();
create or replace function public.pago_devuelto(p_numero text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_encargado() then raise exception 'Solo el encargado puede marcar una devolución'; end if;
  update public.pagos set estado = 'devuelto', resuelto = now() where numero = p_numero and estado = 'devolver'; if not found then return false; end if;
  insert into public.registro (quien, que, detalle) values (lower(auth.jwt() ->> 'email'), 'pago devuelto', jsonb_build_object('numero', p_numero)); return true;
end $$;

-- ------------------------------------------------------------------ el cliente sigue su pedido (solo con su token)
create or replace function public.ver_pedido(p_id uuid, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('estado', estado, 'pagado', pagado, 'esperando', esperando, 'prueba', pago_prueba, 'banco',
           (select jsonb_build_object('estado', g.estado, 'respuesta', g.respuesta) from public.pagos g where g.pedido = p.id order by g.creado desc, g.numero limit 1))
    from public.pedidos p where id = p_id and token = p_token;
$$;

revoke all on function public.crear_pedido(text, text, text, jsonb, uuid, numeric, text), public.ver_pedido(uuid, uuid), public.mesa_valida(text, jsonb), public.local_abierto(jsonb, timestamptz) from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated; -- los contadores solo los usan los disparadores
revoke all on function public.carta_correcta(jsonb), public.nota_limpia(text), public.fuera_de_hora(text, timestamptz), public.pedido_firme() from public, anon, authenticated;
grant execute on function public.carta_correcta(jsonb) to authenticated; -- la usa la comprobación al guardar la carta
revoke all on function public.carta_guarda_historial(), public.registra_pedido(), public.registra_admins() from public, anon, authenticated;
grant execute on function public.crear_pedido(text, text, text, jsonb, uuid, numeric, text), public.ver_pedido(uuid, uuid) to anon, authenticated;
revoke all on function public.pasarela_estado(), public.pago_abre(uuid, uuid), public.pago_prueba(text), public.pago_resuelve(text, int, text, text, text, text, text, text), public.pago_a_efectivo(uuid, uuid), public.pago_anulado(), public.pago_devuelto(text) from public, anon, authenticated;
grant execute on function public.pasarela_estado(), public.pago_a_efectivo(uuid, uuid) to anon, authenticated;
grant execute on function public.pago_devuelto(text) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then -- la función del pago, y nadie más
  grant execute on function public.pago_abre(uuid, uuid), public.pago_prueba(text), public.pago_resuelve(text, int, text, text, text, text, text, text) to service_role; end if; end $$;

-- ------------------------------------------------------------------ lo que Supabase puede traer encendido y aquí no se usa
-- GraphQL: otra puerta a la misma base de datos, que además enseña cómo está hecha.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_graphql') then drop extension pg_graphql; end if;
exception when others then raise notice 'Apaga pg_graphql a mano: Database → Extensions'; end $$;

-- ------------------------------------------------------------------ tiempo real para el panel (respeta RLS)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.pedidos; exception when duplicate_object then null; end;
  end if;
end $$;

-- ------------------------------------------------------------------ limpieza automática (cada hora)
-- Las notas del cliente se borran a las 24 horas: es texto libre y alguien puede escribir una alergia (dato de salud) o un nombre.
-- Los pedidos, a los 90 días; el registro, a los 180. Son los plazos que dice la privacidad: si cambian aquí, cambian allí.
create or replace function public.limpieza() returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.pedidos set nota = '', lineas = (select coalesce(jsonb_agg(x || '{"nota": ""}'::jsonb order by o), '[]'::jsonb) from jsonb_array_elements(lineas) with ordinality t(x, o))
   where creado < now() - interval '24 hours'
     and (nota <> '' or exists (select 1 from jsonb_array_elements(lineas) y where coalesce(y ->> 'nota', '') <> ''));
  delete from public.pedidos where creado < now() - interval '90 days' or (esperando and creado < now() - interval '24 hours'); -- lo que nunca se pagó
  delete from public.pagos where creado < now() - interval '90 days' and estado <> 'devolver';
  delete from public.registro where cuando < now() - interval '180 days';
end $$;
revoke all on function public.limpieza() from public, anon, authenticated;

-- ------------------------------------------------------------------ copia diaria (supabase/copia.mjs)
-- El usuario «copias» solo puede llamar a copia(): no lee tablas ni cambia nada. Se crea sin contraseña, así que no puede entrar
-- hasta que alguien la ponga:  alter role copias with login password '<larga y al azar>';   (y se apaga con: alter role copias nologin;)
-- Las notas de los clientes van en blanco: se borran a las 24 horas y en una copia durarían más.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'copias') then create role copias nologin connection limit 2; end if; end $$;
create or replace function public.copia() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('hecha', now(), 'tablas', jsonb_build_object(
    'admins', coalesce((select jsonb_agg(to_jsonb(a) order by a.email) from public.admins a), '[]'::jsonb),
    'mesas_claves', coalesce((select jsonb_agg(to_jsonb(m) order by m.mesa) from public.mesas_claves m), '[]'::jsonb),
    'carta', coalesce((select jsonb_agg(to_jsonb(c)) from public.carta c), '[]'::jsonb),
    'carta_historial', coalesce((select jsonb_agg(to_jsonb(h) order by h.n) from public.carta_historial h), '[]'::jsonb),
    'pedidos', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('nota', '', 'lineas',
        (select coalesce(jsonb_agg(x || '{"nota": ""}'::jsonb order by o), '[]'::jsonb) from jsonb_array_elements(p.lineas) with ordinality t(x, o))) order by p.creado) from public.pedidos p), '[]'::jsonb),
    'pagos', coalesce((select jsonb_agg(to_jsonb(g) order by g.creado) from public.pagos g), '[]'::jsonb),
    'pasarela', coalesce((select jsonb_agg(to_jsonb(s)) from public.pasarela s), '[]'::jsonb),
    'registro', coalesce((select jsonb_agg(to_jsonb(r) order by r.n) from public.registro r), '[]'::jsonb)));
$$;
revoke all on function public.copia() from public, anon, authenticated;
grant usage on schema public to copias;
grant execute on function public.copia() to copias;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('mentacanela-limpia', '30 * * * *', 'select public.limpieza()');
  else raise notice 'Sin pg_cron: programa public.limpieza() cada hora por otra vía'; end if;
end $$;
