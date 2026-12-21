-- Kullanım takibi (Atilla Hoca'nın istediği recency / frequency): kişi başına günde bir satır.
-- Uygulama açıldığında ve öne geldiğinde web istemcisi kullanim_isaretle() çağırır.
-- Takvim aboneliği ayrıca izlenir: takvim uygulaması .ics akışını en son ne zaman çekti.
-- Rapor yalnızca yönetici ve rapor izleyicisine döner (ders notları board'u ile aynı kural).

create table if not exists public.kullanim_gunleri (
  kisi_id uuid not null references public.kisiler (id) on delete cascade,
  gun date not null,
  ilk timestamptz not null default now(),
  son timestamptz not null default now(),
  acilis int not null default 1,
  primary key (kisi_id, gun)
);
alter table public.kullanim_gunleri enable row level security;
revoke all on public.kullanim_gunleri from anon, authenticated;

alter table public.takvim_tokenlari add column if not exists son_cekim timestamptz;

create or replace function public.kullanim_isaretle() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v uuid := public.mevcut_kisi_id();
begin
  if v is null then return; end if;
  insert into public.kullanim_gunleri (kisi_id, gun) values (v, (now() at time zone 'Europe/Istanbul')::date)
  on conflict (kisi_id, gun) do update set son = now(), acilis = public.kullanim_gunleri.acilis + 1;
end $$;

-- Kişi başına: son açılış günü, son 7 / 28 günde açtığı gün sayısı, toplam, bildirim ve takvim durumu.
create or replace function public.kullanim_raporu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_bugun date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if not (public.ozellik_acik('ders_notlari') and public._rapor_goren_mi()) then
    raise exception 'kullanım raporunu yalnızca yönetici ve rapor izleyicileri görür' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'bugun', v_bugun,
    'baslangic', (select min(gun) from public.kullanim_gunleri where acilis > 0 and gun >= date '2026-12-21'),
    'kisiler', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'ad', k.ad, 'rol', k.rol, 'dis', k.dis_egitmen,
        'son_gun', u.son_gun, 'r', v_bugun - u.son_gun,
        'f7', coalesce(u.f7, 0), 'f28', coalesce(u.f28, 0), 'toplam', coalesce(u.toplam, 0),
        'bildirim', exists (select 1 from public.push_abonelikleri p where p.kisi_id = k.id),
        'takvim_son', (select t.son_cekim from public.takvim_tokenlari t where t.kisi_id = k.id),
        'ders28', (select count(distinct a.oturum_id) from public.oturum_anlaticilari a
                     join public.oturumlar o on o.id = a.oturum_id
                    where a.kisi_id = k.id and o.durum = 'planli' and not o.excelden_kalkti
                      and o.tarih between v_bugun - 27 and v_bugun + 28))
        order by u.son_gun desc nulls last, k.ad)
      from public.kisiler k
      left join lateral (
        select max(g.gun) son_gun,
               count(*) filter (where g.gun > v_bugun - 7) f7,
               count(*) filter (where g.gun > v_bugun - 28) f28,
               count(*) toplam
          from public.kullanim_gunleri g where g.kisi_id = k.id) u on true
      where k.aktif), '[]'));
end $$;

-- Takvim akışı: her çekişte (saatte en fazla bir kez) son_cekim güncellenir. Gövde öncekiyle aynı.
create or replace function public._takvim_oturumlari_veri(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with sahip as (
    select k.id, k.ad from public.takvim_tokenlari t
    join public.kisiler k on k.id = t.kisi_id and k.aktif
    where t.token = p_token
  ),
  secili as (
    select a.oturum_id as id from public.oturum_anlaticilari a, sahip where a.kisi_id = sahip.id
    union
    select o.id from public.oturumlar o
    join public.bootcamp_yetkilileri y on y.bootcamp_id = o.bootcamp_id and y.yetki in ('asistan', 'po', 'ana_egitmen')
    join sahip on sahip.id = y.kisi_id
  )
  select case when not exists (select 1 from sahip) then null else jsonb_build_object(
    'ad', (select ad from sahip),
    'oturumlar', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'bootcamp_ad', g.bootcamp_ad, 'kisa_kod', g.kisa_kod, 'tarih', g.tarih,
               'baslangic', g.baslangic, 'bitis', g.bitis, 'tur', g.tur, 'konu', g.konu,
               'aciklama', g.aciklama, 'toplanti_linki', g.toplanti_linki, 'materyal_linki', g.materyal_linki,
               'durum', case when g.excelden_kalkti then 'iptal' else g.durum::text end,
               'iptal_gerekcesi', case when g.excelden_kalkti then 'Programdan kaldırıldı' else g.iptal_gerekcesi end,
               'surum', g.surum, 'guncelleme', g.guncelleme, 'anlaticilar', g.anlaticilar)
             order by g.tarih, g.baslangic)
      from public.oturum_gorunumu g
      where g.id in (select id from secili)
        and g.tarih >= (now() at time zone 'Europe/Istanbul')::date - 120), '[]'::jsonb))
  end
$$;

-- Dönüş türü aynı kaldığı için yerinde değiştirilir; mevcut yetkiler korunur.
create or replace function public.takvim_oturumlari(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.takvim_tokenlari set son_cekim = now()
   where token = p_token and (son_cekim is null or son_cekim < now() - interval '1 hour');
  return public._takvim_oturumlari_veri(p_token);
end $$;

-- Geçmiş için yaklaşık başlangıç: Supabase Auth'taki son giriş ve oturum yenileme zamanları (yalnızca canlıda var).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'auth' and table_name = 'users' and column_name = 'last_sign_in_at')
     and exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'sessions') then
    execute $q$
      insert into public.kullanim_gunleri (kisi_id, gun, ilk, son, acilis)
      select k.id, (t.an at time zone 'Europe/Istanbul')::date, min(t.an), max(t.an), 0
        from (select u.email, u.last_sign_in_at an from auth.users u where u.last_sign_in_at is not null
              union all
              select u.email, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at)
                from auth.sessions s join auth.users u on u.id = s.user_id) t
        join public.kisiler k on lower(k.eposta) = lower(t.email)
                              or lower(t.email) = any (select lower(x) from unnest(k.ek_epostalar) x)
       where t.an is not null
       group by 1, 2
      on conflict (kisi_id, gun) do nothing
    $q$;
  end if;
end $$;

revoke execute on function public._takvim_oturumlari_veri(text) from public, anon, authenticated;
revoke execute on function public.kullanim_isaretle(), public.kullanim_raporu() from public, anon;
grant execute on function public.kullanim_isaretle(), public.kullanim_raporu() to authenticated;
