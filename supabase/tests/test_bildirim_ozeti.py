"""Toplu değişikliklerde push özeti: kişiye onlarca ayrı bildirim yerine tek özet."""

from test_sablon import kurulu, oturum, sablon, sekme  # noqa: F401
from test_senkron import yonetici_var  # noqa: F401
from test_tabelalar import CAN, hat  # noqa: F401


def olaylar(db, *olay):
    for o in olay:
        db.execute("""insert into bildirim_kuyrugu (kisi_id, olay, oturum_id, detay)
                      select k.id, %s, (select id from oturumlar limit 1), '{}' from kisiler k where k.ad = 'Can Yıldız'""", (o,))


def bekleyenler(db, gecmis="3 minutes"):
    db.execute(f"update push_kuyrugu set olusturma = olusturma - interval '{gecmis}' where olay is not null")
    return db.execute("select push_bekleyenler()").fetchone()[0]


def gunduz(db):
    # q_acil_mi saati: testi gece çalıştırınca da gündüz say.
    db.execute("create or replace function public.q_acil_mi(p_acil boolean, p_saat int) returns boolean "
               "language sql immutable set search_path = '' as $$ select true $$")


def test_az_degisiklik_tek_tek_ama_kisa_beklemeyle(hat):
    db = hat
    gunduz(db)
    olaylar(db, "zaman_degisti", "atandin")
    assert db.execute("select push_bekleyenler()").fetchone()[0] == []             # 2 dk dolmadı
    gidenler = bekleyenler(db)
    assert sorted(g["baslik"].split(":")[0] for g in gidenler) == ["📌 Derse atandın", "🕒 Saat değişti"]


def test_toplu_degisiklik_tek_ozet(hat):
    db = hat
    gunduz(db)
    olaylar(db, *(["atandin"] * 5 + ["zaman_degisti"] * 2 + ["iptal"]))
    [g] = bekleyenler(db)
    assert g["baslik"] == "🗓️ Programında 8 değişiklik" and g["url"] == "/#degisenler"
    assert g["govde"] == "İK · 1 iptal, 2 saat değişikliği, 5 yeni atama. Ayrıntılar Bildirimler sekmesinde."
    assert db.execute("select acil from push_kuyrugu where olay = 'ozet'").fetchone()[0] is True   # iptal içeriyor
    assert db.execute("select count(*) from push_kuyrugu where hata = 'özette toplandı'").fetchone()[0] == 8
    assert bekleyenler(db) == [g]                       # gönderilene kadar özet bir daha üretilmez
    assert db.execute("select count(*) from push_kuyrugu where olay = 'ozet'").fetchone()[0] == 1


def test_yalniz_atamalarsa_baslik_ve_diger_pushlar_beklemez(hat):
    db = hat
    gunduz(db)
    olaylar(db, "atandin", "atandin", "atandin")
    db.execute("""select _push_ekle(id, '📣 İK anonsu', 'x', '/', false, 'anons:1') from kisiler where ad = 'Can Yıldız'""")
    hemen = db.execute("select push_bekleyenler()").fetchone()[0]
    assert [g["baslik"] for g in hemen] == ["📣 İK anonsu"]                          # anons hemen gider
    db.execute("update push_kuyrugu set gonderildi = now() where olay is null")
    [g] = bekleyenler(db)
    assert g["baslik"] == "📌 3 derse atandın"


def test_suren_dalga_bitene_kadar_bekler(hat):
    db = hat
    gunduz(db)
    olaylar(db, "atandin", "atandin")
    db.execute("update push_kuyrugu set olusturma = olusturma - interval '3 minutes'")
    olaylar(db, "atandin")                                                         # hâlâ geliyor
    assert db.execute("select push_bekleyenler()").fetchone()[0] == []
    db.execute("update push_kuyrugu set olusturma = olusturma - interval '8 minutes'")   # ilk değişiklik 11 dk önce
    [g] = db.execute("select push_bekleyenler()").fetchone()[0]
    assert g["baslik"] == "📌 3 derse atandın"
