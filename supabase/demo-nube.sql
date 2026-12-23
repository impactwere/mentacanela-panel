-- MentaCanela · DEMO EN LA NUBE (modo «nube» de enlace.js). No es la versión real: esa es instalar.sql.
-- La demo pública (impactwere.com/mentacanela + su panel sin contraseña) comparte un registro de eventos, como la demo
-- con el móvil por wifi (pruebas/demo-movil.py), pero en Supabase. Sin datos personales: mesa, productos y notas.
-- Cualquiera con la clave anon puede leer los eventos de las últimas 12 horas y añadir eventos válidos; no puede
-- borrar ni cambiar nada. Todo se borra solo a las 24 horas. El pago con el móvil es siempre simulado (P19).
-- Se puede ejecutar más de una vez.

create table if not exists public.demo_eventos (
  n bigserial primary key,
  ev jsonb not null,
  creado timestamptz not null default now()
);
create index if not exists demo_eventos_creado on public.demo_eventos (creado);
alter table public.demo_eventos enable row level security;
revoke all on public.demo_eventos from anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant select on public.demo_eventos to anon, authenticated;
drop policy if exists demo_leer on public.demo_eventos;
create policy demo_leer on public.demo_eventos for select to anon, authenticated using (creado > now() - interval '12 hours');

create or replace function public.demo_emitir(p_ev jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  t text := p_ev ->> 't';
  ahora_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  ts numeric;
  nuevo bigint;
begin
  if jsonb_typeof(p_ev) <> 'object' or t is null or t not in ('pedido', 'estado', 'carta') then
    raise exception 'Evento no válido';
  end if;
  if octet_length(p_ev::text) > (case when t = 'carta' then 100000 when t = 'pedido' then 30000 else 1000 end) then
    raise exception 'Evento demasiado grande';
  end if;
  perform pg_advisory_xact_lock(7202); -- de uno en uno: si no, muchos envíos en el mismo instante se saltan el freno
  -- freno: como mucho 120 eventos por minuto entre todos, y 10 cambios de carta (pesan más y los descarga todo el que mira)
  if (select count(*) from public.demo_eventos where creado > now() - interval '1 minute') >= 120
     or (t = 'carta' and (select count(*) from public.demo_eventos where creado > now() - interval '1 minute' and ev ->> 't' = 'carta') >= 10) then
    raise exception 'Demasiados envíos: espera un minuto';
  end if;
  -- si alguien la llena, se quita lo más viejo en vez de dejar la demo bloqueada hasta el día siguiente
  if (select count(*) from public.demo_eventos) >= 3000 then
    delete from public.demo_eventos where n <= (select n from public.demo_eventos order by n desc offset 2500 limit 1);
  end if;
  -- de la carta solo sirve la última: las de antes se borran cuando ya las ha podido leer todo el mundo
  if t = 'carta' then delete from public.demo_eventos where ev ->> 't' = 'carta' and creado < now() - interval '10 minutes'; end if;
  -- la hora la pone el servidor si la del móvil está a más de 10 minutos
  ts := case when jsonb_typeof(p_ev -> 'ts') = 'number' then (p_ev ->> 'ts')::numeric end;
  if ts is null or abs(ts - ahora_ms) > 600000 then p_ev := p_ev || jsonb_build_object('ts', ahora_ms); end if;
  -- en la demo nunca hay cobro real: un pedido «pagado» solo puede ser simulado
  if t = 'pedido' and p_ev ->> 'pago' = 'movil' then p_ev := p_ev || jsonb_build_object('pagoDemo', true); end if;
  insert into public.demo_eventos (ev) values (p_ev) returning n into nuevo;
  return nuevo;
end $$;
revoke all on function public.demo_emitir(jsonb) from public;
grant execute on function public.demo_emitir(jsonb) to anon, authenticated;

-- limpieza: cada hora, fuera lo de más de 24 horas
create extension if not exists pg_cron;
select cron.unschedule('mentacanela-demo-limpia') where exists (select 1 from cron.job where jobname = 'mentacanela-demo-limpia');
select cron.schedule('mentacanela-demo-limpia', '7 * * * *', $$delete from public.demo_eventos where creado < now() - interval '24 hours'$$);
