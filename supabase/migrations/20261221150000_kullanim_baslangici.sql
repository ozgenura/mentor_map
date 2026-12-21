-- Kullanım istatistiklerinin başlangıç günü (milat): bu günden önceki açılışlar raporda sayılmaz.
-- Uygulamanın herkese açıldığı gün ayarlanır:
--   update public.uygulama_ayarlari set deger = '2027-01-05' where anahtar = 'kullanim_baslangic';
-- Ayrıca şablonda gerçek e-postası olmayan (eposta-bekleniyor) kişiler ayrı işaretlenir: giriş yapamazlar.

alter table public.uygulama_ayarlari add column if not exists deger text;

insert into public.uygulama_ayarlari (anahtar, acik, aciklama, deger)
values ('kullanim_baslangic', true, 'Kullanım istatistiklerinin başladığı gün (YYYY-MM-DD)',
        to_char((now() at time zone 'Europe/Istanbul')::date, 'YYYY-MM-DD'))
on conflict (anahtar) do nothing;

create or replace function public.kullanim_raporu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_bugun date := (now() at time zone 'Europe/Istanbul')::date;
  v_bas date;
  v_pencere int;
begin
  if not (public.ozellik_acik('ders_notlari') and public._rapor_goren_mi()) then
    raise exception 'kullanım raporunu yalnızca yönetici ve rapor izleyicileri görür' using errcode = '42501';
  end if;
  begin
    v_bas := (select deger::date from public.uygulama_ayarlari where anahtar = 'kullanim_baslangic');
  exception when others then v_bas := null;
  end;
  v_bas := coalesce(v_bas, v_bugun);
  -- F penceresi: son 28 gün, ama milattan geriye gitmez (ilk haftalarda "5 / 5 gün" gibi okunur).
  v_pencere := greatest(0, least(28, v_bugun - v_bas + 1));
  return jsonb_build_object(
    'bugun', v_bugun,
    'baslangic', v_bas,
    'pencere', v_pencere,
    'kisiler', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'ad', k.ad, 'rol', k.rol, 'dis', k.dis_egitmen,
        'eposta_yok', k.eposta ilike '%@eposta-bekleniyor.invalid'
                      and not exists (select 1 from unnest(k.ek_epostalar) x where x not ilike '%@eposta-bekleniyor.invalid'),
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
          from public.kullanim_gunleri g
         where g.kisi_id = k.id and g.gun >= v_bas and g.acilis > 0) u on true
      where k.aktif), '[]'));
end $$;
