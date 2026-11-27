-- Order persistence and durable Mori Bites notifications.
-- Run after schema.sql in Supabase Dashboard > SQL Editor.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name varchar(120) not null,
  slug varchar(140) not null unique,
  description text,
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id),
  name varchar(180) not null,
  slug varchar(180) not null unique,
  description text,
  price numeric(12,2) not null check (price >= 0),
  image_url text,
  stock integer not null default 0 check (stock >= 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists categories_slug_unique on public.categories(slug);
create unique index if not exists products_slug_unique on public.products(slug);

insert into public.categories (name, slug, description)
values ('Makanan','makanan','Menu makanan Mori Bites'),('Minuman','minuman','Menu minuman Mori Bites')
on conflict (slug) do update set name=excluded.name;

insert into public.products (category_id,name,slug,description,price,image_url,stock,is_available)
select c.id, p.name, p.slug, p.description, p.price, p.image_url, 999, true
from (values
 ('Makanan','Kebab','kebab','Daging gurih, sayur segar, saus khas Mori.',18000,'assets/product-kebab.jpg'),
 ('Makanan','Burger','burger','Burger juicy dengan sayuran dan keju.',20000,'assets/product-burger.jpg'),
 ('Makanan','Sosis Bakar','sosis-bakar','Sosis bakar dengan olesan saus spesial.',15000,'assets/product-sausage.jpg'),
 ('Makanan','Makaroni Basah','makaroni-basah','Makaroni hangat dengan bumbu pilihan.',17000,'assets/product-macaroni.jpg'),
 ('Minuman','Kopi Susu Gula Aren','kopi-susu-gula-aren','Espresso, susu creamy, gula aren.',15000,'assets/product-coffee.jpg'),
 ('Minuman','Kopi Latte','kopi-latte','Kopi espresso dengan susu lembut.',17000,'assets/product-latte.jpg'),
 ('Minuman','Matcha Latte','matcha-latte','Matcha pilihan dengan susu segar.',17000,'assets/product-matcha.jpg'),
 ('Minuman','Red Velvet','red-velvet','Minuman red velvet manis dan creamy.',17000,'assets/product-red-velvet.jpg'),
 ('Minuman','Butterscotch Latte','butterscotch-latte','Latte dengan sentuhan butterscotch.',18000,'assets/product-coffee.jpg'),
 ('Minuman','Thai Tea','thai-tea','Teh Thailand klasik, creamy dan segar.',15000,'assets/product-latte.jpg'),
 ('Minuman','Kopi Susu Coklat','kopi-susu-coklat','Kopi susu dengan rasa cokelat.',17000,'assets/product-coffee.jpg')
) as p(category_name,name,slug,description,price,image_url)
join public.categories c on c.slug=lower(p.category_name)
on conflict (slug) do update set category_id=excluded.category_id, name=excluded.name,
  description=excluded.description, image_url=excluded.image_url;

-- Persistent account carts. Guest carts remain browser-local and are isolated by storage key.
create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(cart_id,product_id)
);
create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label varchar(120) not null default 'Alamat',
  recipient_name varchar(180) not null,
  phone varchar(40) not null,
  full_address text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists carts_user_id_unique on public.carts(user_id);
create unique index if not exists cart_items_cart_product_unique on public.cart_items(cart_id,product_id);

create sequence if not exists public.mori_order_number_seq;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number varchar(40) not null unique,
  user_id uuid references public.profiles(id),
  customer_email varchar(255),
  source varchar(16) not null default 'guest' check (source in ('guest','account')),
  client_order_key uuid not null,
  guest_claim_salt varchar(64),
  guest_claim_hash varchar(128),
  recipient_name varchar(180) not null,
  recipient_phone varchar(40) not null,
  delivery_address text,
  delivery_method varchar(20) not null check (delivery_method in ('delivery','pickup')),
  subtotal numeric(12,2) not null default 0,
  discount_amount numeric(12,2) not null default 0,
  delivery_fee numeric(12,2) not null default 0,
  delivery_fee_status varchar(20) not null default 'pending' check (delivery_fee_status in ('pending','confirmed')),
  total_amount numeric(12,2) not null default 0,
  payment_method varchar(40),
  payment_status varchar(30) not null default 'Belum dibayar',
  order_status varchar(40) not null default 'Menunggu konfirmasi',
  notes text,
  cancellation_reason text,
  cancellation_deadline timestamptz not null default (now() + interval '15 minutes'),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id, client_order_key)
);

-- These additions also make the migration work with the Mori Bites ERD tables
-- when categories/products/orders/order_items/notifications already exist.
alter table public.orders add column if not exists client_order_key uuid;
alter table public.orders add column if not exists customer_email varchar(255);
alter table public.orders add column if not exists source varchar(16) not null default 'guest';
alter table public.orders add column if not exists guest_claim_salt varchar(64);
alter table public.orders add column if not exists guest_claim_hash varchar(128);
alter table public.orders add column if not exists delivery_method varchar(20) not null default 'delivery';
alter table public.orders add column if not exists delivery_fee_status varchar(20) not null default 'pending';
alter table public.orders add column if not exists cancellation_reason text;
do $$ begin
  if exists(select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='address_id') then
    execute 'alter table public.orders alter column address_id drop not null';
  end if;
end $$;
create unique index if not exists orders_user_client_key_unique on public.orders(user_id,client_order_key);
create unique index if not exists orders_client_order_key_unique on public.orders(client_order_key);
create unique index if not exists orders_order_number_unique on public.orders(order_number);
alter table public.orders alter column user_id drop not null;
update public.orders set source=case when user_id is null then 'guest' else 'account' end;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='orders_source_check' and conrelid='public.orders'::regclass) then
    alter table public.orders add constraint orders_source_check check (source in ('guest','account'));
  end if;
end $$;
alter table public.notifications add column if not exists details jsonb not null default '{}'::jsonb;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name varchar(180) not null,
  product_price numeric(12,2) not null check (product_price >= 0),
  quantity integer not null check (quantity > 0),
  subtotal numeric(12,2) not null check (subtotal >= 0)
);

create table if not exists public.notification_settings (
  id boolean primary key default true check (id),
  admin_email varchar(255),
  admin_whatsapp varchar(32),
  email_enabled boolean not null default true,
  whatsapp_enabled boolean not null default true,
  dashboard_enabled boolean not null default true,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.notification_settings as current_settings (id,admin_email) values (true,'admin.moribites@gmail.com')
on conflict (id) do update set admin_email=coalesce(nullif(current_settings.admin_email,''),excluded.admin_email);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  title varchar(180) not null,
  message text not null,
  channel varchar(30) not null default 'dashboard',
  details jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  channel varchar(20) not null check (channel in ('email','whatsapp')),
  recipient varchar(255),
  status varchar(20) not null check (status in ('queued','processing','sent','failed','uncertain','disabled')),
  attempts integer not null default 0,
  provider_message_id text,
  last_error text,
  updated_at timestamptz not null default now(),
  unique(order_id,channel)
);

create table if not exists public.notification_attempts (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.notification_deliveries(id) on delete cascade,
  attempt_number integer not null,
  status varchar(20) not null,
  response_code integer,
  provider_message_id text,
  error_message text,
  created_at timestamptz not null default now(),
  unique(delivery_id,attempt_number)
);

create table if not exists public.guest_order_claim_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists guest_claim_attempts_order_actor_time on public.guest_order_claim_attempts(order_id,actor_id,created_at desc);

create unique index if not exists one_dashboard_notification_per_order
  on public.notifications(order_id) where channel='dashboard' and user_id is null;

create or replace function public.queue_order_notifications(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_settings public.notification_settings%rowtype;
  v_items jsonb;
  v_message text;
begin
  select * into v_order from public.orders where id=p_order_id;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  select * into v_settings from public.notification_settings where id=true;
  select jsonb_agg(jsonb_build_object('name',product_name,'quantity',quantity,'price',product_price,'subtotal',subtotal))
    into v_items from public.order_items where order_id=p_order_id;
  v_message := v_order.recipient_name||' memesan '||coalesce(jsonb_array_length(v_items),0)||' jenis menu.';

  if coalesce(v_settings.dashboard_enabled,true) then
    insert into public.notifications(user_id,order_id,title,message,channel,details)
    values(null,p_order_id,'Pesanan baru · '||v_order.order_number,v_message,'dashboard',jsonb_build_object(
      'order_number',v_order.order_number,'customer_name',v_order.recipient_name,
      'customer_email',v_order.customer_email,'source',v_order.source,
      'customer_phone',v_order.recipient_phone,'items',coalesce(v_items,'[]'::jsonb),
      'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,'total_amount',v_order.total_amount,
      'delivery_fee_status',v_order.delivery_fee_status,'address',v_order.delivery_address,
      'delivery_method',v_order.delivery_method,'created_at',v_order.created_at
    )) on conflict (order_id) where channel='dashboard' and user_id is null do nothing;
  end if;

  insert into public.notification_deliveries(order_id,channel,recipient,status)
  values
    (p_order_id,'email',coalesce(v_settings.admin_email,''),case when coalesce(v_settings.email_enabled,true) then 'queued' else 'disabled' end),
    (p_order_id,'whatsapp',coalesce(v_settings.admin_whatsapp,''),case when coalesce(v_settings.whatsapp_enabled,true) then 'queued' else 'disabled' end)
  on conflict(order_id,channel) do nothing;
end;
$$;

create or replace function public.place_mori_order(
  p_user_id uuid,
  p_customer_email text,
  p_client_order_key uuid,
  p_recipient_name text,
  p_recipient_phone text,
  p_delivery_address text,
  p_delivery_method text,
  p_notes text,
  p_items jsonb,
  p_guest_claim_salt text default null,
  p_guest_claim_hash text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_order_number text;
  v_product public.products%rowtype;
  v_item jsonb;
  v_quantity integer;
  v_subtotal numeric(12,2) := 0;
begin
  if p_client_order_key is null then raise exception 'Kunci checkout tidak valid'; end if;
  if p_delivery_method not in ('delivery','pickup') then raise exception 'Metode pengiriman tidak valid'; end if;
  if p_delivery_method='delivery' and coalesce(trim(p_delivery_address),'')='' then raise exception 'Alamat pengiriman wajib diisi'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Keranjang kosong'; end if;

  if p_user_id is null and (coalesce(p_guest_claim_salt,'')='' or coalesce(p_guest_claim_hash,'')='') then
    raise exception 'Kode klaim untuk pesanan guest wajib dibuat';
  end if;

  insert into public.orders (order_number,user_id,customer_email,source,client_order_key,guest_claim_salt,guest_claim_hash,recipient_name,recipient_phone,delivery_address,delivery_method,subtotal,discount_amount,delivery_fee,delivery_fee_status,total_amount,payment_status,order_status,notes,cancellation_deadline,created_at)
  values (
    'MB-'||to_char(now(),'YYMMDD')||'-'||lpad(nextval('public.mori_order_number_seq')::text,6,'0'),
    p_user_id,nullif(trim(p_customer_email),''),case when p_user_id is null then 'guest' else 'account' end,
    p_client_order_key,p_guest_claim_salt,p_guest_claim_hash,trim(p_recipient_name),trim(p_recipient_phone),nullif(trim(p_delivery_address),''),
    p_delivery_method,0,0,0,'pending',0,'Belum dibayar','Menunggu konfirmasi',nullif(trim(p_notes),''),now()+interval '15 minutes',now()
  )
  on conflict (client_order_key) do nothing
  returning id,order_number into v_order_id,v_order_number;

  if v_order_id is null then
    select id,order_number into v_order_id,v_order_number
    from public.orders where client_order_key=p_client_order_key;
    return jsonb_build_object('id',v_order_id,'order_number',v_order_number,'is_new',false);
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 50 then raise exception 'Jumlah produk tidak valid'; end if;
    select * into v_product from public.products
      where slug=v_item->>'slug' and is_available=true for share;
    if not found then raise exception 'Menu tidak tersedia: %',v_item->>'slug'; end if;
    insert into public.order_items (order_id,product_id,product_name,product_price,quantity,subtotal)
    values (v_order_id,v_product.id,v_product.name,v_product.price,v_quantity,v_product.price*v_quantity);
    v_subtotal := v_subtotal + v_product.price*v_quantity;
  end loop;

  update public.orders set subtotal=v_subtotal,total_amount=v_subtotal where id=v_order_id;
  return jsonb_build_object('id',v_order_id,'order_number',v_order_number,'is_new',true,'subtotal',v_subtotal,'total_amount',v_subtotal);
end;
$$;

create or replace function public.claim_notification_delivery(p_delivery_id uuid,p_allow_retry boolean default false,p_allow_uncertain boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.notification_deliveries%rowtype;
begin
  select * into v_row from public.notification_deliveries where id=p_delivery_id for update;
  if not found or v_row.attempts>=8 then return null; end if;
  if v_row.status='queued' then null;
  elsif v_row.status='failed' and p_allow_retry then null;
  elsif v_row.status='uncertain' and p_allow_uncertain then null;
  else return null;
  end if;
  update public.notification_deliveries
    set status='processing',attempts=attempts+1,updated_at=now(),last_error=null
    where id=p_delivery_id returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

drop function if exists public.place_mori_order(uuid,uuid,text,text,text,text,text,jsonb);
revoke all on function public.place_mori_order(uuid,text,uuid,text,text,text,text,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.place_mori_order(uuid,text,uuid,text,text,text,text,text,jsonb,text,text) to service_role;
revoke all on function public.claim_notification_delivery(uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.claim_notification_delivery(uuid,boolean,boolean) to service_role;
revoke all on function public.queue_order_notifications(uuid) from public,anon,authenticated;
grant execute on function public.queue_order_notifications(uuid) to service_role;

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.notification_attempts enable row level security;
alter table public.guest_order_claim_attempts enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.addresses enable row level security;

drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories" on public.categories for select to anon,authenticated using (is_active);
drop policy if exists "Public can read available products" on public.products;
create policy "Public can read available products" on public.products for select to anon,authenticated using (is_available);

drop policy if exists "Users manage own cart" on public.carts;
create policy "Users manage own cart" on public.carts for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists "Users manage own cart items" on public.cart_items;
create policy "Users manage own cart items" on public.cart_items for all to authenticated
  using (exists(select 1 from public.carts c where c.id=cart_id and c.user_id=(select auth.uid())))
  with check (exists(select 1 from public.carts c where c.id=cart_id and c.user_id=(select auth.uid())));
drop policy if exists "Users manage own addresses" on public.addresses;
create policy "Users manage own addresses" on public.addresses for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

drop policy if exists "Users read own orders" on public.orders;
create policy "Users read own orders" on public.orders for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists "Admins read all orders" on public.orders;
create policy "Admins read all orders" on public.orders for select to authenticated using ((select public.is_mori_admin()));
drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders" on public.orders for update to authenticated using ((select public.is_mori_admin())) with check ((select public.is_mori_admin()));
drop policy if exists "Users read own order items" on public.order_items;
create policy "Users read own order items" on public.order_items for select to authenticated using (exists(select 1 from public.orders o where o.id=order_id and o.user_id=(select auth.uid())));
drop policy if exists "Admins read all order items" on public.order_items;
create policy "Admins read all order items" on public.order_items for select to authenticated using ((select public.is_mori_admin()));

drop policy if exists "Admins manage notification settings" on public.notification_settings;
create policy "Admins manage notification settings" on public.notification_settings for all to authenticated using ((select public.is_mori_admin())) with check ((select public.is_mori_admin()));
drop policy if exists "Admins read notifications" on public.notifications;
create policy "Admins read notifications" on public.notifications for select to authenticated using ((select public.is_mori_admin()) and (user_id is null or user_id=(select auth.uid())));
drop policy if exists "Admins update notifications" on public.notifications;
create policy "Admins update notifications" on public.notifications for update to authenticated using ((select public.is_mori_admin()) and (user_id is null or user_id=(select auth.uid()))) with check ((select public.is_mori_admin()) and (user_id is null or user_id=(select auth.uid())));
drop policy if exists "Admins read delivery attempts" on public.notification_deliveries;
create policy "Admins read delivery attempts" on public.notification_deliveries for select to authenticated using ((select public.is_mori_admin()));
drop policy if exists "Admins read notification history" on public.notification_attempts;
create policy "Admins read notification history" on public.notification_attempts for select to authenticated using ((select public.is_mori_admin()));

grant select on public.categories,public.products to anon,authenticated;
grant select,insert,update,delete on public.carts,public.cart_items to authenticated;
grant select,insert,update,delete on public.addresses to authenticated;
grant select on public.orders,public.order_items,public.notifications,public.notification_deliveries,public.notification_attempts to authenticated;
grant update (order_status,delivery_fee,delivery_fee_status,total_amount) on public.orders to authenticated;
grant select,update on public.notifications to authenticated;
grant select,insert,update on public.notification_settings to authenticated;
grant all on public.categories,public.products,public.orders,public.order_items,public.notifications,public.notification_deliveries,public.notification_attempts to service_role;
grant all on public.guest_order_claim_attempts to service_role;
grant usage,select on sequence public.mori_order_number_seq to service_role;

create or replace function public.cancel_mori_order(p_order_id uuid,p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id=p_order_id for update;
  if not found or v_order.user_id<>(select auth.uid()) then raise exception 'Pesanan tidak ditemukan'; end if;
  if now()>v_order.cancellation_deadline then raise exception 'Batas pembatalan 15 menit telah lewat'; end if;
  if v_order.order_status<>'Menunggu konfirmasi' then raise exception 'Pesanan yang mulai diproses tidak dapat dibatalkan'; end if;
  update public.orders set order_status='Dibatalkan',cancelled_at=now(),cancellation_reason=nullif(trim(p_reason),'') where id=p_order_id;
end;
$$;
revoke all on function public.cancel_mori_order(uuid,text) from public,anon;
grant execute on function public.cancel_mori_order(uuid,text) to authenticated;

do $$ begin
  execute 'alter publication supabase_realtime add table public.notifications';
exception when duplicate_object then null;
when undefined_object then null;
end $$;
