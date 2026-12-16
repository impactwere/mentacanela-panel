-- MentaCanela · instalación en Supabase (SQL Editor → pegar → Run). Se puede ejecutar más de una vez.
-- Después: carta-inicial.sql (la genera `python construir.py --panel` en la web) y dar de alta a quien gestiona:
--   insert into public.admins (email) values ('correo@del-local.es');
-- Reglas que aplica (Memoria general): el servidor recalcula precios y total (P21); el cliente nunca escribe en las tablas;
-- el panel exige contraseña + código de 6 cifras (aal2); la clave «anon» de la web solo puede crear pedidos y avisos con
-- estas funciones y leer la carta.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------ quién gestiona
create table if not exists public.admins (email text primary key check (email = lower(email)));
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.admins a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.es_admin() from public;
grant execute on function public.es_admin() to authenticated;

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
create policy carta_escribir on public.carta for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists historial_leer on public.carta_historial;
create policy historial_leer on public.carta_historial for select to authenticated using (public.es_admin());
revoke all on public.carta, public.carta_historial from anon, authenticated;
grant select on public.carta to anon, authenticated;
grant insert, update on public.carta to authenticated;
grant select on public.carta_historial to authenticated;

create or replace function public.carta_guarda_historial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.carta_historial (parche, quien) values (old.parche, auth.jwt() ->> 'email');
  delete from public.carta_historial where n not in (select n from public.carta_historial order by n desc limit 60);
  return new;
end $$;
drop trigger if exists carta_historial_t on public.carta;
create trigger carta_historial_t after update on public.carta for each row execute function public.carta_guarda_historial();

-- ------------------------------------------------------------------ pedidos y avisos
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
create table if not exists public.avisos (
  id uuid primary key default gen_random_uuid(),
  mesa text not null,
  tipo text not null check (tipo in ('camarero', 'cuenta')),
  atendido boolean not null default false,
  creado timestamptz not null default now()
);
alter table public.pedidos enable row level security;
alter table public.avisos enable row level security;
drop policy if exists pedidos_panel on public.pedidos;
create policy pedidos_panel on public.pedidos for select to authenticated using (public.es_admin());
drop policy if exists pedidos_panel_cambia on public.pedidos;
create policy pedidos_panel_cambia on public.pedidos for update to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists avisos_panel on public.avisos;
create policy avisos_panel on public.avisos for select to authenticated using (public.es_admin());
drop policy if exists avisos_panel_cambia on public.avisos;
create policy avisos_panel_cambia on public.avisos for update to authenticated using (public.es_admin()) with check (public.es_admin());
revoke all on public.pedidos, public.avisos from anon, authenticated;
grant select on public.pedidos, public.avisos to authenticated;
grant update (estado, pagado) on public.pedidos to authenticated;   -- el panel no puede tocar precios ni líneas
grant update (atendido) on public.avisos to authenticated;

-- ------------------------------------------------------------------ utilidades
create or replace function public.mesa_valida(p_mesa text, p_datos jsonb) returns boolean
language sql immutable as $$
  select p_mesa = 'barra' or (p_mesa ~ '^[0-9]{1,2}$' and p_mesa::int between 1 and coalesce((p_datos ->> 'mesas')::int, 0));
$$;

-- ------------------------------------------------------------------ crear un pedido (lo llama la web con la clave anon)
create or replace function public.crear_pedido(p_mesa text, p_pago text, p_nota text, p_lineas jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d jsonb; l jsonb; sec jsonb; pl jsonb; g jsonb; gid text; it jsonb;
  ahora_min int := extract(hour from (now() at time zone 'Europe/Madrid'))::int * 60 + extract(minute from (now() at time zone 'Europe/Madrid'))::int;
  cant int; nota text; elegidos text[]; vmin int; vmax int; supl numeric; unidad numeric; importe numeric; total numeric := 0;
  lineas jsonb := '[]'::jsonb; sel jsonb; eleccion text[]; hay_alcohol boolean := false; es_alcohol boolean;
  cod text := ''; alfabeto text := 'ACDEFGHJKMNPQRTUVWXY34679'; i int; nuevo public.pedidos;
begin
  select datos into d from public.carta where id = 1;
  if d is null then raise exception 'La carta aún no está configurada'; end if;
  if not public.mesa_valida(coalesce(p_mesa, ''), d) then raise exception 'Mesa no válida'; end if;
  if p_pago not in ('efectivo', 'movil') or coalesce((d -> 'pagos' ->> p_pago)::boolean, false) is not true then raise exception 'Forma de pago no disponible'; end if;
  if p_pago = 'movil' then raise exception 'El pago con el móvil aún no está activo'; end if; -- se activa con la pasarela (Redsys)
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 40 then raise exception 'Pedido vacío o demasiado largo'; end if;
  if char_length(coalesce(p_nota, '')) > 300 then raise exception 'La nota es demasiado larga'; end if;
  -- freno a abusos: como mucho 8 pedidos por mesa cada 10 minutos y 60 en total por minuto
  if (select count(*) from public.pedidos where mesa = p_mesa and creado > now() - interval '10 minutes') >= 8
     or (select count(*) from public.pedidos where creado > now() - interval '1 minute') >= 60 then
    raise exception 'Demasiados pedidos seguidos: pídeselo al camarero';
  end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    cant := case when (l ->> 'cant') ~ '^[0-9]{1,2}$' then (l ->> 'cant')::int else 0 end;
    if cant not between 1 and 20 then raise exception 'Cantidad no válida'; end if;
    nota := coalesce(l ->> 'nota', '');
    if char_length(nota) > 140 then raise exception 'Nota demasiado larga'; end if;
    select s, p into sec, pl from jsonb_array_elements(d -> 'secciones') s, jsonb_array_elements(s -> 'platos') p where p ->> 'id' = l ->> 'id' limit 1;
    if pl is null then raise exception 'Producto que no está en la carta: %', left(coalesce(l ->> 'id', '?'), 40); end if;
    if coalesce((pl ->> 'oculto')::boolean, false) or coalesce((pl ->> 'agotado')::boolean, false) then raise exception '% no está disponible ahora', pl ->> 'nombre'; end if;
    if sec ? 'soloHasta' and ahora_min >= (split_part(sec ->> 'soloHasta', ':', 1)::int * 60 + split_part(sec ->> 'soloHasta', ':', 2)::int) then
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
      if cardinality(elegidos) < vmin or cardinality(elegidos) > vmax then raise exception '%: elige % (%)', pl ->> 'nombre', lower(g ->> 'nombre'), vmin; end if;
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

  for i in 1..5 loop cod := cod || substr(alfabeto, 1 + floor(random() * length(alfabeto))::int, 1); end loop;
  insert into public.pedidos (codigo, mesa, pago, nota, lineas, total, alcohol)
       values (cod, p_mesa, p_pago, coalesce(p_nota, ''), lineas, round(total, 2), hay_alcohol) returning * into nuevo;
  return jsonb_build_object('id', nuevo.id, 'codigo', nuevo.codigo, 'token', nuevo.token, 'total', nuevo.total);
end $$;

-- ------------------------------------------------------------------ el cliente sigue su pedido (solo con su token)
create or replace function public.ver_pedido(p_id uuid, p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('estado', estado, 'pagado', pagado) from public.pedidos where id = p_id and token = p_token;
$$;

-- ------------------------------------------------------------------ llamar al camarero / pedir la cuenta
create or replace function public.crear_aviso(p_mesa text, p_tipo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  select datos into d from public.carta where id = 1;
  if d is null or not public.mesa_valida(coalesce(p_mesa, ''), d) or p_mesa = 'barra' then raise exception 'Mesa no válida'; end if;
  if p_tipo not in ('camarero', 'cuenta') then raise exception 'Aviso no válido'; end if;
  if exists (select 1 from public.avisos where mesa = p_mesa and tipo = p_tipo and not atendido and creado > now() - interval '2 minutes') then
    return jsonb_build_object('ok', true, 'repetido', true);
  end if;
  if (select count(*) from public.avisos where creado > now() - interval '1 minute') >= 40 then raise exception 'Demasiados avisos'; end if;
  insert into public.avisos (mesa, tipo) values (p_mesa, p_tipo);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.crear_pedido(text, text, text, jsonb), public.ver_pedido(uuid, uuid), public.crear_aviso(text, text), public.mesa_valida(text, jsonb) from public;
grant execute on function public.crear_pedido(text, text, text, jsonb), public.ver_pedido(uuid, uuid), public.crear_aviso(text, text) to anon, authenticated;

-- ------------------------------------------------------------------ tiempo real para el panel (respeta RLS)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.pedidos; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.avisos; exception when duplicate_object then null; end;
  end if;
end $$;

-- ------------------------------------------------------------------ limpieza: pedidos y avisos de más de 90 días (con pg_cron, si está)
-- select cron.schedule('mentacanela-limpia', '30 4 * * *', $$delete from public.pedidos where creado < now() - interval '90 days'; delete from public.avisos where creado < now() - interval '7 days'$$);
