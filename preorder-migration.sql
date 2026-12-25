-- Apply once in Supabase SQL Editor before enabling the campaign.
-- Independent, private tables: no changes to daily menu availability or sales.
begin;
create table if not exists public.preorder_campaign (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  title_tr text not null, title_en text not null, title_ru text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  delivery_date date not null,
  minimum numeric(12,2) not null check (minimum > 0),
  second_threshold numeric(12,2) not null check (second_threshold >= minimum),
  first_discount integer not null check (first_discount between 0 and 99),
  second_discount integer not null check (second_discount between first_discount and 99),
  slots text[] not null check (cardinality(slots) between 1 and 24),
  product_ids bigint[] not null default '{}',
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and (ends_at at time zone 'Europe/Istanbul')::date <= delivery_date)
);
insert into public.preorder_campaign(id,title_tr,title_en,title_ru,starts_at,ends_at,delivery_date,minimum,second_threshold,first_discount,second_discount,slots)
values(1,'Yılbaşı ön siparişi','New Year’s Eve pre-orders','Предзаказ на Новый год',
'2026-12-25 00:00+03','2026-12-30 18:00+03','2026-12-31',1000,2000,10,15,
array['12:00–14:00','14:00–16:00','16:00–18:00','18:00–20:00'])
on conflict(id) do nothing;

create table if not exists public.preorders (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null unique,
  request_hash text not null,
  reference text not null unique,
  campaign_title text not null, delivery_date date not null, slot text not null,
  customer_name text not null, customer_phone text not null, customer_email text,
  locale text not null check(locale in ('tr','en','ru')),
  order_type text not null check(order_type in ('pickup','delivery')),
  delivery_zone_id bigint, delivery_zone_name text, address text, note text,
  items jsonb not null,
  subtotal numeric(12,2) not null check(subtotal > 0),
  discount_percent integer not null check(discount_percent between 0 and 99),
  discount_amount numeric(12,2) not null check(discount_amount >= 0),
  delivery_fee numeric(12,2) not null check(delivery_fee >= 0),
  total numeric(12,2) not null check(total = subtotal - discount_amount + delivery_fee),
  status text not null default 'pending' check(status in ('pending','confirmed','cancelled','delivered')),
  pos_order_id bigint unique references public.pos_orders(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check((status = 'delivered') = (pos_order_id is not null))
);
create index if not exists preorders_delivery_idx on public.preorders(delivery_date,status);
alter table public.preorder_campaign enable row level security;
alter table public.preorders enable row level security;
revoke all on public.preorder_campaign,public.preorders from public,anon,authenticated;
grant select,insert,update on public.preorder_campaign,public.preorders to service_role;

-- Server-only transactional price calculation. The client never supplies accepted prices.
create or replace function public.place_preorder(p_key uuid,p_hash text,p_order jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  c public.preorder_campaign%rowtype;
  previous public.preorders%rowtype;
  new_order public.preorders%rowtype;
  line jsonb; product record; zone record; ids bigint[] := '{}';
  product_id bigint; qty integer; items jsonb := '[]';
  subtotal numeric := 0; discount integer; discount_amount numeric; fee numeric := 0;
  total numeric; zone_id bigint; zone_name text; ref text;
begin
  -- Serialize with campaign edits and retries.
  select * into c from public.preorder_campaign where id=1 for update;
  select * into previous from public.preorders where request_key=p_key;
  if found then
    if previous.request_hash <> p_hash then raise exception 'REQUEST_CONFLICT'; end if;
    return jsonb_build_object('reference',previous.reference,'total',previous.total,'duplicate',true);
  end if;
  if not c.enabled or now() < c.starts_at or now() >= c.ends_at or
    (now() at time zone 'Europe/Istanbul')::date > c.delivery_date then raise exception 'CAMPAIGN_CLOSED'; end if;
  if (p_order->>'revision')::timestamptz is distinct from c.updated_at then raise exception 'MENU_CHANGED'; end if;
  if not coalesce(p_order->>'slot'=any(c.slots),false) then raise exception 'INVALID_SLOT'; end if;
  if jsonb_typeof(p_order->'items') is distinct from 'array' or jsonb_array_length(p_order->'items') not between 1 and 60 then raise exception 'INVALID_ITEMS'; end if;
  for line in select value from jsonb_array_elements(p_order->'items') loop
    product_id := (line->>'menuItemId')::bigint;
    qty := (line->>'quantity')::integer;
    if qty is null or qty not between 1 and 50 or product_id is null or product_id=any(ids) or not product_id=any(c.product_ids) then raise exception 'INVALID_ITEMS'; end if;
    ids := array_append(ids,product_id);
    select m.id,m.name,m.name_tr,m.portion,m.price into product
      from public.menu_items m left join public.categories cat on cat.id=m.category_id
      where m.id=product_id and coalesce(nullif(m.category,''),cat.slug) in ('meze','zeytinyagli') and m.price>0;
    if not found then raise exception 'MENU_CHANGED'; end if;
    if round(product.price::numeric,2) is distinct from (line->>'unitPrice')::numeric then raise exception 'MENU_CHANGED'; end if;
    subtotal := subtotal + round(product.price::numeric,2)*qty;
    items := items || jsonb_build_array(jsonb_build_object('menu_item_id',product_id,'product_name',coalesce(product.name_tr,product.name,'Ürün '||product_id),'quantity',qty,'portion_label',product.portion,'unit_price',round(product.price::numeric,2),'line_total',round(product.price::numeric,2)*qty));
  end loop;
  if subtotal < c.minimum then raise exception 'MINIMUM_ORDER'; end if;
  if p_order->>'orderType'='delivery' then
    zone_id := (p_order->>'deliveryZoneId')::bigint;
    select z.name,z.minimum_order,z.delivery_fee into zone from public.delivery_zones z where z.id=zone_id and z.active;
    if not found then raise exception 'INVALID_ZONE'; end if;
    if subtotal < coalesce(zone.minimum_order,0) then raise exception 'MINIMUM_ORDER'; end if;
    fee := coalesce(zone.delivery_fee,0); zone_name := zone.name;
    if fee < 0 then raise exception 'INVALID_ZONE'; end if;
  elsif p_order->>'orderType' is distinct from 'pickup' then raise exception 'INVALID_ORDER'; end if;
  discount := case when subtotal >= c.second_threshold then c.second_discount else c.first_discount end;
  discount_amount := round(subtotal*discount/100,2);
  total := subtotal-discount_amount+fee;
  if total is distinct from (p_order->>'expectedTotal')::numeric then raise exception 'MENU_CHANGED'; end if;
  if (select count(*) from public.preorders where customer_phone=p_order->>'phone' and created_at > now()-interval '1 hour') >= 5 then raise exception 'TOO_MANY_ORDERS'; end if;
  ref := 'ON-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.preorders(request_key,request_hash,reference,campaign_title,delivery_date,slot,customer_name,customer_phone,customer_email,locale,order_type,delivery_zone_id,delivery_zone_name,address,note,items,subtotal,discount_percent,discount_amount,delivery_fee,total)
  values(p_key,p_hash,ref,c.title_tr,c.delivery_date,p_order->>'slot',p_order->>'name',p_order->>'phone',nullif(p_order->>'email',''),p_order->>'locale',p_order->>'orderType',zone_id,zone_name,case when zone_id is not null then p_order->>'address' end,nullif(p_order->>'note',''),items,subtotal,discount,discount_amount,fee,total)
  returning * into new_order;
  return jsonb_build_object('reference',new_order.reference,'total',new_order.total,'duplicate',false);
end; $$;
revoke all on function public.place_preorder(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.place_preorder(uuid,text,jsonb) to service_role;

-- Delivery makes one closed POS sale and applies stock in the same transaction.
-- Row lock + unique POS link make repeated clicks safe.
create or replace function public.transition_preorder(p_id uuid,p_action text,p_payment text default null)
returns bigint language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  o public.preorders%rowtype; pos_id bigint; item jsonb;
begin
  select * into o from public.preorders where id=p_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if p_action='confirm' and o.status='pending' then
    update public.preorders set status='confirmed',updated_at=now() where id=p_id;
  elsif p_action='cancel' and o.status in ('pending','confirmed') then
    update public.preorders set status='cancelled',updated_at=now() where id=p_id;
  elsif p_action='deliver' and o.status='delivered' then
    return o.pos_order_id;
  elsif p_action='deliver' and o.status='confirmed' then
    if (now() at time zone 'Europe/Istanbul')::date < o.delivery_date then raise exception 'TOO_EARLY'; end if;
    if p_payment is null or p_payment not in ('cash','card','edenred','setcard','pluxee') then raise exception 'INVALID_PAYMENT'; end if;
    insert into public.pos_orders(receipt_number,order_type,table_id,customer_name,customer_phone,customer_email,delivery_address,delivery_zone_id,delivery_fee,order_note,subtotal,discount_type,discount_value,discount_amount, total,payment_method,cash_amount,card_amount,meal_card_amount,status,source,pos_stage,closed_at)
    values(o.reference,case when o.order_type='delivery' then 'Paket' else 'Gel-Al' end,null,o.customer_name,o.customer_phone,o.customer_email,o.address,o.delivery_zone_id,o.delivery_fee,concat_ws(' · ',o.campaign_title,o.delivery_date::text,o.slot,o.note),o.subtotal,'percent',o.discount_percent,o.discount_amount,o.total,p_payment,case when p_payment='cash' then o.total else 0 end,case when p_payment='card' then o.total else 0 end,case when p_payment in ('edenred','setcard','pluxee') then o.total else 0 end,'closed','pos','delivered',now())
    returning id into pos_id;
    for item in select value from jsonb_array_elements(o.items) loop
      insert into public.pos_order_items(order_id,menu_item_id,product_name,quantity,portion_type,portion_label,unit_price,line_total)
      values(pos_id,(item->>'menu_item_id')::bigint,item->>'product_name',(item->>'quantity')::integer,'unit',item->>'portion_label',(item->>'unit_price')::numeric,(item->>'line_total')::numeric);
    end loop;
    perform public.apply_stock_for_pos_order(pos_id);
    update public.preorders set status='delivered',pos_order_id=pos_id,updated_at=now() where id=p_id;
    return pos_id;
  else raise exception 'INVALID_STATUS'; end if;
  return null;
end; $$;
revoke all on function public.transition_preorder(uuid,text,text) from public,anon,authenticated;
grant execute on function public.transition_preorder(uuid,text,text) to service_role;
commit;
