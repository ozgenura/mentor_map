"""Kullanım takibi (R/F), yardımcı mentor değerlendirmesi ve ilanlar."""

import datetime as dt
import json

import psycopg
import pytest

from conftest import as_user
from test_ders_notlari import CAN, DUN, ders, hafta  # noqa: F401
from test_sablon import hata_bekle, kurulu, oturum, sablon, sekme  # noqa: F401
from test_senkron import AYSE, YONETICI, yonetici_var  # noqa: F401


def kisi(rapor, ad):
    return next(k for k in rapor["kisiler"] if k["ad"] == ad)


# ---------------------------------------------------------------- kullanım
def test_kullanim_isaretlenir_ve_yalnizca_izleyici_gorur(ders):
    db, _ = ders
    with as_user(db, CAN):
        db.execute("select kullanim_isaretle()")
        db.execute("select kullanim_isaretle()")
        with hata_bekle(db, psycopg.errors.InsufficientPrivilege, "yalnızca yönetici"):
            db.execute("select kullanim_raporu()")
    db.execute("""insert into kullanim_gunleri (kisi_id, gun)
                  select id, (now() at time zone 'Europe/Istanbul')::date - 10 from kisiler where ad = 'Can Yıldız'""")
    db.execute("""update uygulama_ayarlari set deger = to_char(current_date - 30, 'YYYY-MM-DD')
                  where anahtar = 'kullanim_baslangic'""")
    with as_user(db, YONETICI):
        r = db.execute("select kullanim_raporu()").fetchone()[0]
    can = kisi(r, "Can Yıldız")
    assert (can["r"], can["f7"], can["f28"], can["toplam"], can["bildirim"]) == (0, 1, 2, 2, True)
    assert db.execute("select acilis from kullanim_gunleri where gun = (now() at time zone 'Europe/Istanbul')::date").fetchone()[0] == 2
    ayse = kisi(r, "Ayşe Kaya")
    assert (ayse["son_gun"], ayse["r"], ayse["f28"]) == (None, None, 0)        # hiç açmadı
    assert can["ders28"] == 1


def test_milattan_once_sayilmaz_epostasiz_isaretlenir(ders):
    db, _ = ders
    db.execute("""insert into kullanim_gunleri (kisi_id, gun)
                  select id, (now() at time zone 'Europe/Istanbul')::date - 3 from kisiler where ad = 'Can Yıldız'""")
    db.execute("""insert into kullanim_gunleri (kisi_id, gun, acilis)                -- eski giriş kaydından geçmiş: sayılmaz
                  select id, (now() at time zone 'Europe/Istanbul')::date, 0 from kisiler where ad = 'Ayşe Kaya'""")
    db.execute("""update uygulama_ayarlari set deger = to_char((now() at time zone 'Europe/Istanbul')::date - 1, 'YYYY-MM-DD')
                  where anahtar = 'kullanim_baslangic'""")
    db.execute("update kisiler set eposta = 'ayse@eposta-bekleniyor.invalid' where ad = 'Ayşe Kaya'")
    with as_user(db, YONETICI):
        r = db.execute("select kullanim_raporu()").fetchone()[0]
    assert r["pencere"] == 2
    can, ayse = kisi(r, "Can Yıldız"), kisi(r, "Ayşe Kaya")
    assert (can["son_gun"], can["f28"], can["eposta_yok"]) == (None, 0, False)     # milattan önce açmış
    assert (ayse["son_gun"], ayse["eposta_yok"]) == (None, True)


def test_takvim_cekimi_kaydedilir(ders):
    db, _ = ders
    token = db.execute("select t.token from takvim_tokenlari t join kisiler k on k.id = t.kisi_id where k.ad = 'Can Yıldız'").fetchone()[0]
    assert db.execute("select takvim_oturumlari(%s)", (token,)).fetchone()[0]["ad"] == "Can Yıldız"
    assert db.execute("select takvim_oturumlari('yok')").fetchone()[0] is None
    with as_user(db, YONETICI):
        assert kisi(db.execute("select kullanim_raporu()").fetchone()[0], "Can Yıldız")["takvim_son"] is not None
        assert kisi(db.execute("select kullanim_raporu()").fetchone()[0], "Ayşe Kaya")["takvim_son"] is None


# ---------------------------------------------------------------- yardımcı değerlendirmesi
def kaydet(db, oid, yardimcilar):
    db.execute("select ders_notu_kaydet(%s, 'tamam', 'iyi', 20, 'iyi geçti', null, %s)",
               (oid, None if yardimcilar is None else json.dumps(yardimcilar)))


def ayse_id(db):
    return str(db.execute("select id from kisiler where ad = 'Ayşe Kaya'").fetchone()[0])


def test_ana_egitmen_asistani_degerlendirir(ders):
    db, oid = ders
    aid = ayse_id(db)
    # Liste dersin yardımcı anlatıcılarından değil, bootcamp'in asistanlarından gelir.
    db.execute("delete from oturum_anlaticilari where rol = 'yardimci'")
    with as_user(db, CAN):
        assert db.execute("select ders_notu(%s)", (oid,)).fetchone()[0]["yardimcilar"] == []
    db.execute("""insert into bootcamp_yetkilileri (bootcamp_id, kisi_id, yetki)
                  select o.bootcamp_id, k.id, 'asistan' from oturumlar o, kisiler k
                   where o.id = %s and k.ad in ('Ayşe Kaya', 'Can Yıldız')""", (oid,))   # Can dersin ana eğitmeni: listede yok
    with as_user(db, CAN):
        assert db.execute("select ders_notu(%s)", (oid,)).fetchone()[0]["yardimcilar"] \
            == [{"kisi_id": aid, "ad": "Ayşe Kaya", "katildi": None, "seviye": None, "yorum": None}]
        kaydet(db, oid, [{"kisi_id": aid, "katildi": True, "seviye": "cok_iyi", "yorum": "Soruları çok iyi topladı"}])
        kaydet(db, oid, None)                                               # null: değerlendirmeye dokunmaz
        [y] = db.execute("select ders_notu(%s)", (oid,)).fetchone()[0]["yardimcilar"]
        assert (y["katildi"], y["seviye"], y["yorum"]) == (True, "cok_iyi", "Soruları çok iyi topladı")
        # Asistan olmayan (ya da dersin ana eğitmeni olan) kişi değerlendirilemez; katılmadıysa seviye tutulmaz.
        can_id = str(db.execute("select id from kisiler where ad = 'Can Yıldız'").fetchone()[0])
        with hata_bekle(db, psycopg.errors.InvalidParameterValue, "asistanı değil"):
            kaydet(db, oid, [{"kisi_id": can_id, "katildi": True}])
        kaydet(db, oid, [{"kisi_id": aid, "katildi": False, "seviye": "iyi"}])
        [y] = db.execute("select ders_notu(%s)", (oid,)).fetchone()[0]["yardimcilar"]
        assert (y["katildi"], y["seviye"]) == (False, None)
    # Yardımcı kendi değerlendirmesini görmez.
    with as_user(db, AYSE):
        assert db.execute("select ders_notu(%s)", (oid,)).fetchone()[0] is None
        with hata_bekle(db, psycopg.errors.InsufficientPrivilege, "yalnızca yönetici"):
            db.execute("select yardimci_ozeti(current_date - 30)")
    with as_user(db, YONETICI):
        [s] = hafta(db)
        assert s["yardimcilar"][0]["katildi"] is False
        [o] = db.execute("select yardimci_ozeti(current_date - 30)").fetchone()[0]
        assert (o["ad"], o["ders"], o["degerlendirilen"], o["katilmadi"], o["programlar"]) == ("Ayşe Kaya", 1, 1, 1, ["İK"])
        assert o["yorumlar"][0]["yazan"] == "Can Yıldız"


# ---------------------------------------------------------------- ilanlar
def ilan(db, baslik="Junior Data Analyst · Acme", link="https://www.linkedin.com/jobs/view/1", bitis=None):
    return db.execute("select ilan_ekle(%s, %s, 'Yeni mezunlara uygun', null, %s)", (baslik, link, bitis)).fetchone()[0]


def test_ilan_onizlemede_yalnizca_yonetici(ders):
    db, _ = ders
    with as_user(db, CAN):
        assert db.execute("select ilanlar_durumu()").fetchone()[0] == {"acik": False, "yazabilir": False}
        assert db.execute("select ilanlar_listesi()").fetchone()[0] == []
    with as_user(db, YONETICI):
        assert db.execute("select ilanlar_durumu()").fetchone()[0] == {"acik": True, "yazabilir": True}
        ilan(db)
        assert len(db.execute("select ilanlar_listesi()").fetchone()[0]) == 1
    assert db.execute("select count(*) from push_kuyrugu where anahtar like 'ilan:%'").fetchone()[0] == 0
    with as_user(db, CAN):
        assert db.execute("select ilanlar_listesi()").fetchone()[0] == []


def test_ilan_yazari_paylasir_egitmenlere_bildirim_gider(ders):
    db, _ = ders
    db.execute("update uygulama_ayarlari set acik = true where anahtar = 'ilanlar'")
    with as_user(db, CAN), hata_bekle(db, psycopg.errors.InsufficientPrivilege, "yalnızca yetkili"):
        ilan(db)
    db.execute("update kisiler set ilan_yazari = true where ad = 'Ayşe Kaya'")
    with as_user(db, AYSE):
        assert db.execute("select ilanlar_durumu()").fetchone()[0] == {"acik": True, "yazabilir": True}
        with hata_bekle(db, psycopg.errors.InvalidParameterValue, "https://"):
            ilan(db, link="linkedin.com/jobs/1")
        iid = ilan(db)
        ilan(db, baslik="Eski ilan", bitis=dt.date.today() + dt.timedelta(days=1))
    db.execute("update ilanlar set bitis = current_date - 1 where baslik = 'Eski ilan'")
    alanlar = db.execute("""select k.ad, q.baslik, q.govde, q.url from push_kuyrugu q join kisiler k on k.id = q.kisi_id
                            where q.anahtar like %s order by k.ad""", (f"ilan:{iid}:%",)).fetchall()
    assert alanlar == [("Can Yıldız", "💼 Yeni ilan", "Junior Data Analyst · Acme", "/#ilanlar"),
                       ("Özge", "💼 Yeni ilan", "Junior Data Analyst · Acme", "/#ilanlar")]   # yazana gitmez
    with as_user(db, CAN):
        [i] = db.execute("select ilanlar_listesi()").fetchone()[0]              # süresi geçen görünmez
        assert (i["baslik"], i["yazan"], i["silebilir"]) == ("Junior Data Analyst · Acme", "Ayşe Kaya", False)
        with hata_bekle(db, psycopg.errors.InsufficientPrivilege, "kaldıramazsın"):
            db.execute("select ilan_sil(%s)", (iid,))
    with as_user(db, AYSE):
        db.execute("select ilan_sil(%s)", (iid,))
    with as_user(db, CAN):
        assert db.execute("select ilanlar_listesi()").fetchone()[0] == []
