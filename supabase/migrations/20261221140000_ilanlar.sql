-- İlanlar: Atilla Hoca (ve yönetici) iş/staj ilanı linklerini paylaşır, tüm eğitmenlere bildirim gider;
-- eğitmenler listeyi görür ve linki öğrencilerine iletir. Öğrenci verisi tutulmaz.
-- Özellik anahtarı 'ilanlar' kapalıyken yalnızca yönetici görür. Açmak ve Atilla Hoca'yı yazar yapmak için:
--   update public.uygulama_ayarlari set acik = true where anahtar = 'ilanlar';
--   update public.kisiler set ilan_yazari = true where ad = 'Atilla Yardımcı';

alter table public.kisiler add column if not exists ilan_yazari boolean not null default false;

insert into public.uygulama_ayarlari (anahtar, acik, aciklama)
values ('ilanlar', false, 'İlan paylaşım sayfası (Atilla Hoca paylaşır, eğitmenler görür)')
on conflict (anahtar) do nothing;

create table if not exists public.ilanlar (
  id bigint generated always as identity primary key,
  baslik text not null check (length(btrim(baslik)) between 1 and 200),
  link text not null check (link ~ '^https://[^\s]+$' and length(link) <= 1000),
  aciklama text check (length(aciklama) <= 1000),
  bootcamp_id uuid references public.bootcamp (id) on delete set null,
  yazan uuid references public.kisiler (id) on delete set null,
  olusturma timestamptz not null default now(),
  bitis date,
  silindi boolean not null default false
);
alter table public.ilanlar enable row level security;
revoke all on public.ilanlar from anon, authenticated;

create or replace function public._ilan_yazari_mi() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.yonetici_mi()
      or exists (select 1 from public.kisiler where id = public.mevcut_kisi_id() and ilan_yazari)
$$;

create or replace function public.ilanlar_durumu() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('acik', public.ozellik_acik('ilanlar') and public.mevcut_kisi_id() is not null,
                            'yazabilir', public.ozellik_acik('ilanlar') and public._ilan_yazari_mi())
$$;

-- Yayındaki ilanlar (süresi geçmemiş, silinmemiş), en yenisi üstte.
create or replace function public.ilanlar_listesi() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.ozellik_acik('ilanlar') or public.mevcut_kisi_id() is null then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'baslik', i.baslik, 'link', i.link, 'aciklama', i.aciklama,
        'bootcamp_id', i.bootcamp_id, 'kod', b.kisa_kod, 'renk', b.renk,
        'yazan', k.ad, 'olusturma', i.olusturma, 'bitis', i.bitis,
        'silebilir', i.yazan = public.mevcut_kisi_id() or public.yonetici_mi())
        order by i.olusturma desc)
      from (select * from public.ilanlar
             where not silindi and (bitis is null or bitis >= (now() at time zone 'Europe/Istanbul')::date)
             order by olusturma desc limit 100) i
      left join public.bootcamp b on b.id = i.bootcamp_id
      left join public.kisiler k on k.id = i.yazan), '[]'::jsonb) end
$$;

create or replace function public.ilan_ekle(p_baslik text, p_link text, p_aciklama text, p_bootcamp uuid, p_bitis date)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id bigint; v_ben uuid := public.mevcut_kisi_id(); v_kod text; k uuid;
  v_herkes boolean := coalesce((select acik from public.uygulama_ayarlari where anahtar = 'ilanlar'), false);
begin
  if not (public.ozellik_acik('ilanlar') and public._ilan_yazari_mi()) then
    raise exception 'ilanı yalnızca yetkili kişiler paylaşabilir' using errcode = '42501';
  end if;
  if btrim(coalesce(p_baslik, '')) = '' then raise exception 'ilan başlığı boş olamaz' using errcode = '22023'; end if;
  if btrim(coalesce(p_link, '')) !~ '^https://[^\s]+$' then
    raise exception 'link https:// ile başlamalı ve boşluk içermemeli' using errcode = '22023';
  end if;
  if p_bitis is not null and p_bitis < (now() at time zone 'Europe/Istanbul')::date then
    raise exception 'son tarih geçmiş olamaz' using errcode = '22023';
  end if;
  insert into public.ilanlar (baslik, link, aciklama, bootcamp_id, yazan, bitis)
  values (btrim(p_baslik), btrim(p_link), nullif(btrim(coalesce(p_aciklama, '')), ''), p_bootcamp, v_ben, p_bitis)
  returning id into v_id;
  select kisa_kod into v_kod from public.bootcamp where id = p_bootcamp;
  -- Özellik herkese açıksa tüm aktif eğitmenlere; önizlemedeyken yalnızca yöneticilere.
  for k in select id from public.kisiler where aktif and (v_herkes or rol = 'yonetici') and id is distinct from v_ben loop
    perform public._push_ekle(k, '💼 Yeni ilan', btrim(p_baslik) || coalesce(' · ' || v_kod, ''),
                              '/#ilanlar', false, 'ilan:' || v_id || ':' || k);
  end loop;
  return v_id;
end $$;

create or replace function public.ilan_sil(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.ilanlar set silindi = true
   where id = p_id and (yazan = public.mevcut_kisi_id() or public.yonetici_mi());
  if not found then raise exception 'bu ilanı kaldıramazsın' using errcode = '42501'; end if;
end $$;

revoke execute on function public._ilan_yazari_mi() from public, anon, authenticated;
revoke execute on function public.ilanlar_durumu(), public.ilanlar_listesi(),
  public.ilan_ekle(text, text, text, uuid, date), public.ilan_sil(bigint) from public, anon;
grant execute on function public.ilanlar_durumu(), public.ilanlar_listesi(),
  public.ilan_ekle(text, text, text, uuid, date), public.ilan_sil(bigint) to authenticated;
