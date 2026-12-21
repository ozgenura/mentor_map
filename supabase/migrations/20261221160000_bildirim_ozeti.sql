-- Toplu değişikliklerde (yeni dönem, toplu atama, program kayması) kişiye onlarca ayrı push gitmesin.
-- Ders değişikliği pushları kısa bir süre bekler; kişinin bekleyen değişiklikleri 3 veya daha fazlaysa
-- tek bir özet push gider, ayrıntılar uygulamadaki Bildirimler sekmesinde tek tek durur.
--   * Bekleme: kişinin son değişikliğinin üzerinden 2 dk geçince (en geç ilk değişiklikten 10 dk sonra).
--   * Sessiz saatlerde (TR 23–08) yalnızca acil olanlar (iptal) değerlendirilir; diğerleri sabah tek özet olur.
--   * Hatırlatma, anons, ilan gibi pushlar bu kurala girmez, eskisi gibi hemen gider.

alter table public.push_kuyrugu add column if not exists olay text, add column if not exists kod text;

create or replace function public._bildirimden_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o record; v_baslik text; v_govde text;
begin
  select g.konu, g.tur, g.kisa_kod, g.tarih, g.baslangic, g.bitis, g.iptal_gerekcesi into o
    from public.oturum_gorunumu g where g.id = new.oturum_id;
  if not found then return new; end if;
  v_govde := o.kisa_kod || ' · ' || to_char(o.tarih, 'DD.MM') ||
             case when o.baslangic is null then '' else ' ' || public._saat_metni(o.baslangic, o.bitis) end;
  v_baslik := case new.olay
    when 'iptal' then '❌ İptal: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'iptal_geri_alma' then '✅ Yeniden programda: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'zaman_degisti' then '🕒 Saat değişti: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'atandin' then '📌 Derse atandın: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'atamadan_cikarildin' then 'Dersten çıkarıldın: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'yan_seans_eklendi' then '➕ Yeni seans: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    when 'yan_seans_degisti' then 'Seans güncellendi: ' || coalesce(nullif(o.konu, ''), o.tur::text)
    else null end;
  if v_baslik is null then return new; end if;
  if new.olay = 'iptal' and o.iptal_gerekcesi is not null then v_govde := v_govde || ' · ' || o.iptal_gerekcesi; end if;
  insert into public.push_kuyrugu (kisi_id, baslik, govde, url, acil, olay, kod)
  select new.kisi_id, left(v_baslik, 120), left(v_govde, 240), '/?oturum=' || new.oturum_id, new.olay = 'iptal',
         new.olay::text, o.kisa_kod
   where exists (select 1 from public.push_abonelikleri where kisi_id = new.kisi_id);
  return new;
end $$;

create or replace function public.push_bekleyenler(p_limit int default 200) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_saat int := extract(hour from now() at time zone 'Europe/Istanbul');
  r record; v_parcalar text[]; v_kodlar text;
begin
  update public.push_kuyrugu set gonderildi = now(), hata = 'süresi geçti'
   where gonderildi is null and olusturma < now() - interval '1 day';

  -- Değişiklik pushları: önce kimlerinki hazır, bakılır; 3+ biriken kişiye tek özet.
  for r in
    with bekleyen as (
      select q.* from public.push_kuyrugu q
       where q.gonderildi is null and q.olay is not null and q.olay <> 'ozet' and public.q_acil_mi(q.acil, v_saat)),
    hazir as (
      select kisi_id from bekleyen group by kisi_id
      having max(olusturma) <= now() - interval '2 minutes' or min(olusturma) <= now() - interval '10 minutes')
    select b.kisi_id, array_agg(b.id) as idler, bool_or(b.acil) as acil, count(*) as n,
           array_agg(distinct b.kod order by b.kod) filter (where b.kod is not null) as kodlar,
           count(*) filter (where b.olay = 'iptal') as iptal,
           count(*) filter (where b.olay = 'iptal_geri_alma') as geri,
           count(*) filter (where b.olay = 'zaman_degisti') as saat,
           count(*) filter (where b.olay = 'atandin') as atandin,
           count(*) filter (where b.olay = 'atamadan_cikarildin') as cikarildin,
           count(*) filter (where b.olay = 'yan_seans_eklendi') as yan_yeni,
           count(*) filter (where b.olay = 'yan_seans_degisti') as yan_degisti
      from bekleyen b join hazir h using (kisi_id)
     group by b.kisi_id having count(*) >= 3
  loop
    v_parcalar := array_remove(array[
      case when r.iptal > 0 then r.iptal || ' iptal' end,
      case when r.saat > 0 then r.saat || ' saat değişikliği' end,
      case when r.atandin > 0 then r.atandin || ' yeni atama' end,
      case when r.cikarildin > 0 then r.cikarildin || ' dersten çıkarılma' end,
      case when r.geri > 0 then r.geri || ' yeniden programa alınan' end,
      case when r.yan_yeni > 0 then r.yan_yeni || ' yeni seans' end,
      case when r.yan_degisti > 0 then r.yan_degisti || ' seans güncellemesi' end], null);
    v_kodlar := array_to_string(r.kodlar[1:4], ', ') || case when cardinality(r.kodlar) > 4 then '…' else '' end;
    update public.push_kuyrugu set gonderildi = now(), hata = 'özette toplandı' where id = any (r.idler);
    insert into public.push_kuyrugu (kisi_id, baslik, govde, url, acil, olay, anahtar)
    values (r.kisi_id,
            case when r.atandin = r.n then '📌 ' || r.n || ' derse atandın'
                 else '🗓️ Programında ' || r.n || ' değişiklik' end,
            left(coalesce(v_kodlar || ' · ', '') || array_to_string(v_parcalar, ', ') || '. Ayrıntılar Bildirimler sekmesinde.', 240),
            '/#degisenler', r.acil, 'ozet', 'ozet:' || r.kisi_id || ':' || (select min(i) from unnest(r.idler) i));
  end loop;

  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'baslik', q.baslik, 'govde', q.govde, 'url', q.url,
            'abonelikler', (select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                              from public.push_abonelikleri s where s.kisi_id = q.kisi_id)))
    from (select * from public.push_kuyrugu k
           where k.gonderildi is null and public.q_acil_mi(k.acil, v_saat)
             and (k.olay is null or k.olay = 'ozet'
                  or exists (select 1 from public.push_kuyrugu d                       -- kişinin değişiklikleri hazır
                              where d.kisi_id = k.kisi_id and d.gonderildi is null and d.olay is not null and d.olay <> 'ozet'
                             having max(d.olusturma) <= now() - interval '2 minutes'
                                 or min(d.olusturma) <= now() - interval '10 minutes'))
           order by k.olusturma limit p_limit) q), '[]');
end $$;
