-- Banco do bot da pelada. Cole tudo no SQL Editor do Supabase e execute uma vez.
-- Pode ser executado de novo sem apagar dados.

begin;

create table if not exists public.administradores (
  id bigint generated always as identity primary key,
  nome text not null check (nome <> ''),
  -- 55 + DDD + número, só dígitos
  contato text not null unique check (contato ~ '^\d{10,15}$'),
  -- true = entra sempre na lista principal
  fixo boolean not null default false
);

-- Configurações que podem mudar com o bot no ar. Ele relê a cada minuto.
-- As linhas são criadas pelo bot na primeira execução. Não guarde senhas aqui.
create table if not exists public.parametros (
  chave text primary key,
  valor text not null,
  descricao text not null default ''
);

-- Listas da pelada atual. Só as vagas ocupadas têm linha.
create table if not exists public.vagas (
  lista text not null check (lista in ('goleiros', 'principal', 'espera')),
  posicao integer not null check (posicao > 0),
  jogador text not null check (jogador <> ''),
  primary key (lista, posicao)
);

-- Uma linha por pelada, criada no primeiro pagamento.
create table if not exists public.peladas (
  data date primary key,
  taxa_campo numeric(10, 2) not null check (taxa_campo >= 0)
);

-- Quem deve e quem pagou. Sem forma = pendente.
create table if not exists public.cobrancas (
  id bigint generated always as identity primary key,
  pelada date not null references public.peladas (data) on delete cascade,
  posicao integer not null,
  jogador text not null,
  valor numeric(10, 2) not null check (valor > 0),
  forma text check (forma in ('pix', 'dinheiro', 'cartao')),
  pago_em timestamptz,
  unique (pelada, posicao),
  check ((forma is null) = (pago_em is null))
);

-- Entradas e saídas fora das peladas: saldo inicial, compra de bola etc.
create table if not exists public.ajustes_caixa (
  id bigint generated always as identity primary key,
  data date not null default current_date,
  descricao text not null,
  valor numeric(10, 2) not null
);

-- caixa_dia = recebido - taxa do campo
-- fundo_caixa = soma dos caixas até a data + ajustes até a data
create or replace view public.resumo_caixa with (security_invoker = true) as
with totais as (
  select
    p.data,
    p.taxa_campo,
    coalesce(sum(c.valor) filter (where c.forma = 'pix'), 0) as pix,
    coalesce(sum(c.valor) filter (where c.forma = 'cartao'), 0) as cartao,
    coalesce(sum(c.valor) filter (where c.forma = 'dinheiro'), 0) as dinheiro,
    coalesce(sum(c.valor) filter (where c.forma is not null), 0) as total_recebido,
    coalesce(sum(c.valor) filter (where c.forma is null), 0) as total_pendente,
    coalesce(array_agg(c.jogador order by c.posicao) filter (where c.forma is null), '{}') as pendentes,
    coalesce(array_agg(c.jogador order by c.pago_em, c.id) filter (where c.forma is not null), '{}') as pagos
  from public.peladas p
  left join public.cobrancas c on c.pelada = p.data
  group by p.data, p.taxa_campo
)
select
  t.*,
  t.total_recebido - t.taxa_campo as caixa_dia,
  sum(t.total_recebido - t.taxa_campo) over (order by t.data)
    + coalesce((select sum(a.valor) from public.ajustes_caixa a where a.data <= t.data), 0) as fundo_caixa
from totais t;

-- Troca as três listas de uma vez: ou grava tudo, ou nada.
create or replace function public.salvar_listas(p_vagas jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  delete from public.vagas where lista in ('goleiros', 'principal', 'espera');
  insert into public.vagas (lista, posicao, jogador)
  select v.lista, v.posicao, v.jogador
  from jsonb_to_recordset(p_vagas) as v (lista text, posicao integer, jogador text);
end;
$$;

-- Marca um jogador como pago. Se a pelada ainda não tem caixa, cria com p_jogadores.
-- Retorna false se o jogador não está pendente.
create or replace function public.registrar_pagamento(
  p_data date,
  p_jogador text,
  p_forma text,
  p_jogadores text[],
  p_valor numeric,
  p_taxa_campo numeric
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if p_jogador = any (p_jogadores) then
    insert into public.peladas (data, taxa_campo) values (p_data, p_taxa_campo)
    on conflict (data) do nothing;
    if found then
      insert into public.cobrancas (pelada, posicao, jogador, valor)
      select p_data, j.posicao, j.jogador, p_valor
      from unnest(p_jogadores) with ordinality as j (jogador, posicao);
    end if;
  end if;

  update public.cobrancas
  set forma = p_forma, pago_em = clock_timestamp()
  where id = (
    select c.id from public.cobrancas c
    where c.pelada = p_data and c.jogador = p_jogador and c.forma is null
    order by c.posicao
    limit 1
    for update
  );
  return found;
end;
$$;

-- Só a chave secreta (service_role) acessa. Nada fica público.
alter table public.administradores enable row level security;
alter table public.parametros enable row level security;
alter table public.vagas enable row level security;
alter table public.peladas enable row level security;
alter table public.cobrancas enable row level security;
alter table public.ajustes_caixa enable row level security;

revoke all on public.administradores, public.parametros, public.vagas, public.peladas, public.cobrancas,
  public.ajustes_caixa, public.resumo_caixa from anon, authenticated;
grant select, insert, update, delete on public.administradores, public.parametros, public.vagas, public.peladas,
  public.cobrancas, public.ajustes_caixa to service_role;
grant select on public.resumo_caixa to service_role;

revoke all on function public.salvar_listas(jsonb) from public, anon, authenticated;
revoke all on function public.registrar_pagamento(date, text, text, text[], numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.salvar_listas(jsonb) to service_role;
grant execute on function public.registrar_pagamento(date, text, text, text[], numeric, numeric) to service_role;

commit;

-- Depois, cadastre os administradores (troque pelos dados reais):
-- insert into public.administradores (nome, contato, fixo) values ('Fulano', '5561999998888', true);
--
-- E, se quiser, o saldo que o caixa já tem, com uma data anterior à próxima pelada:
-- insert into public.ajustes_caixa (data, descricao, valor) values ('2026-12-31', 'Saldo inicial', 500);
