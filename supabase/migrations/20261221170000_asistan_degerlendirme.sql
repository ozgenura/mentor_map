-- Değerlendirilecek "yardımcılar", dersin yardımcı anlatıcıları değil bootcamp'e asistan olarak atanan kişilerdir
-- (Mentor Map Program → Bootcamp'ler → Asistan). Dersin ana eğitmeni olan asistan listeye girmez.
-- Önceden kaydedilmiş bir değerlendirme, kişi artık asistan olmasa da görünmeye devam eder.

create or replace function public._degerlendirilir_mi(p_oturum uuid, p_kisi uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.oturumlar o
                   join public.bootcamp_yetkilileri y on y.bootcamp_id = o.bootcamp_id and y.yetki = 'asistan'
                  where o.id = p_oturum and y.kisi_id = p_kisi
                    and not exists (select 1 from public.oturum_anlaticilari a
                                     where a.oturum_id = o.id and a.kisi_id = p_kisi and a.rol = 'ana'))
      or exists (select 1 from public.yardimci_degerlendirmeleri d where d.oturum_id = p_oturum and d.kisi_id = p_kisi)
$$;

create or replace function public._yardimcilar_json(p_oturum uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'kisi_id', k.id, 'ad', k.ad, 'katildi', d.katildi, 'seviye', d.seviye, 'yorum', d.yorum)
           order by k.ad), '[]')
    from public.kisiler k
    left join public.yardimci_degerlendirmeleri d on d.oturum_id = p_oturum and d.kisi_id = k.id
   where public._degerlendirilir_mi(p_oturum, k.id)
$$;

create or replace function public.ders_notu_kaydet(p_oturum uuid, p_plan text, p_nabiz text, p_katilim int,
                                                   p_islenen text, p_dikkat text, p_yardimcilar jsonb default null)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare o record; y jsonb; v_kisi uuid; v_katildi boolean;
begin
  if not public.ozellik_acik('ders_notlari') then
    raise exception 'ders notları henüz açık değil' using errcode = '42501';
  end if;
  if not public._ders_notu_yazari_mi(p_oturum) then
    raise exception 'bu dersin notunu yalnızca ana eğitmeni yazabilir' using errcode = '42501';
  end if;
  select tur, durum, baslangic, tarih into o from public.oturumlar where id = p_oturum;
  if not public._notlu_tur_mu(o.tur) or o.durum <> 'planli' then
    raise exception 'bu oturum için not alınmıyor' using errcode = '22023';
  end if;
  if not coalesce(o.baslangic <= now(), o.tarih <= (now() at time zone 'Europe/Istanbul')::date) then
    raise exception 'not ders başladıktan sonra yazılabilir' using errcode = '22023';
  end if;
  insert into public.ders_notlari (oturum_id, plan, nabiz, katilim, islenen, dikkat, yazan)
  values (p_oturum, p_plan, p_nabiz, p_katilim, btrim(coalesce(p_islenen, '')),
          nullif(btrim(coalesce(p_dikkat, '')), ''), public.mevcut_kisi_id())
  on conflict (oturum_id) do update set plan = excluded.plan, nabiz = excluded.nabiz, katilim = excluded.katilim,
    islenen = excluded.islenen, dikkat = excluded.dikkat, yazan = excluded.yazan, guncelleme = now();

  if p_yardimcilar is null then return; end if;
  if jsonb_typeof(p_yardimcilar) <> 'array' then
    raise exception 'yardımcı değerlendirmesi liste olmalı' using errcode = '22023';
  end if;
  for y in select * from jsonb_array_elements(p_yardimcilar) loop
    v_kisi := (y ->> 'kisi_id')::uuid;
    v_katildi := (y ->> 'katildi')::boolean;
    if not public._degerlendirilir_mi(p_oturum, v_kisi) then
      raise exception 'bu kişi bu programın asistanı değil' using errcode = '22023';
    end if;
    if v_katildi is null then
      raise exception 'yardımcının katılıp katılmadığını seç' using errcode = '22023';
    end if;
    insert into public.yardimci_degerlendirmeleri (oturum_id, kisi_id, katildi, seviye, yorum, yazan)
    values (p_oturum, v_kisi, v_katildi,
            case when v_katildi then nullif(y ->> 'seviye', '') end,
            nullif(btrim(coalesce(y ->> 'yorum', '')), ''), public.mevcut_kisi_id())
    on conflict (oturum_id, kisi_id) do update set katildi = excluded.katildi, seviye = excluded.seviye,
      yorum = excluded.yorum, yazan = excluded.yazan, guncelleme = now();
  end loop;
end $$;


-- Asistan özeti: başlangıç tarihinden bugüne, asistanı olduğu programların yapılmış ve not alınan dersleri.
create or replace function public.yardimci_ozeti(p_baslangic date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_bugun date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if not (public.ozellik_acik('ders_notlari') and public._rapor_goren_mi()) then
    raise exception 'yardımcı özetini yalnızca yönetici ve rapor izleyicileri görür' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x ->> 'ad') from (
      select jsonb_build_object(
        'kisi_id', k.id, 'ad', k.ad,
        'ders', count(*),
        'degerlendirilen', count(d.kisi_id),
        'katildi', count(*) filter (where d.katildi),
        'katilmadi', count(*) filter (where d.katildi = false),
        'gelismeli', count(*) filter (where d.seviye = 'gelismeli'),
        'iyi', count(*) filter (where d.seviye = 'iyi'),
        'cok_iyi', count(*) filter (where d.seviye = 'cok_iyi'),
        'programlar', jsonb_agg(distinct b.kisa_kod),
        'yorumlar', coalesce(jsonb_agg(jsonb_build_object('tarih', o.tarih, 'kod', b.kisa_kod, 'konu', coalesce(nullif(o.konu, ''), o.tur::text),
                                                          'seviye', d.seviye, 'katildi', d.katildi, 'yorum', d.yorum,
                                                          'yazan', (select ad from public.kisiler where id = d.yazan))
                                       order by o.tarih desc) filter (where d.yorum is not null or d.katildi = false), '[]')) x
        from public.oturumlar o
        join public.bootcamp b on b.id = o.bootcamp_id
        join public.kisiler k on public._degerlendirilir_mi(o.id, k.id)
        left join public.yardimci_degerlendirmeleri d on d.oturum_id = o.id and d.kisi_id = k.id
       where o.durum = 'planli' and not o.excelden_kalkti and public._notlu_tur_mu(o.tur)
         and o.tarih between p_baslangic and v_bugun
         and coalesce(o.baslangic <= now(), o.tarih <= v_bugun)
       group by k.id, k.ad) t), '[]');
end $$;

revoke execute on function public._degerlendirilir_mi(uuid, uuid), public._yardimcilar_json(uuid) from public, anon, authenticated;
