"""Yeni dönem: PO aynı sekmede dönem numarasını artırıp tarihleri değiştirirse eski dönemin oturumları korunur."""

import datetime as dt
import uuid

from test_sablon import kurulu, oturum, sablon, sekme  # noqa: F401
from test_senkron import GUN, yonetici_var  # noqa: F401

SONRA = (dt.date.fromisoformat(GUN) + dt.timedelta(days=70)).isoformat()


def durum(db):
    return sorted(db.execute("""select d.kod, o.tarih::text, o.excelden_kalkti from oturumlar o
                                join donem d on d.id = o.donem_id where o.kaynak <> 'uygulama'""").fetchall())


def test_ayni_sekmede_yeni_donem_eskiyi_ezmez(kurulu):
    db = kurulu
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    sablon(db, [sekme([oturum(a, hafta=1), oturum(b, hafta=2, grup="B")], donem="İK3")])
    # PO aynı sekmede B3'ü İK4 yaptı, tarihleri 10 hafta ileri aldı; satırların kimlikleri aynı kaldı.
    r = sablon(db, [sekme([oturum(a, hafta=1, tarih=SONRA), oturum(b, hafta=2, grup="B", tarih=SONRA)], donem="İK4")])
    assert r["hata_sayisi"] == 0, r["hatalar"]
    assert durum(db) == [("İK3", GUN, False), ("İK3", GUN, False), ("İK4", SONRA, False), ("İK4", SONRA, False)]
    degisen = r["kimlik_degisimleri"]
    assert sorted(k["eski"] for k in degisen) == sorted([a, b])        # betik yeni kimlikleri hücrelere yazar
    yeni_idler = [k["yeni"] for k in degisen]
    # Sonraki gönderimde yeni kimliklerle aynı İK4 oturumları güncellenir, çoğalmaz.
    r = sablon(db, [sekme([oturum(yeni_idler[0], hafta=1, tarih=SONRA, konu="Python"),
                           oturum(yeni_idler[1], hafta=2, grup="B", tarih=SONRA)], donem="İK4")])
    assert r["hata_sayisi"] == 0 and len(durum(db)) == 4
    assert db.execute("select konu from oturumlar where id = %s", (a,)).fetchone()[0] == "SQL"   # eski dönem dokunulmadı


def test_sekme_kopyalanip_yeni_donem_yazilir(kurulu):
    db = kurulu
    a = str(uuid.uuid4())
    sablon(db, [sekme([oturum(a)], donem="İK3")])
    # Kopya sekmede betik çift kimliği yeniler; eski sekme aynen gönderilmeye devam eder.
    r = sablon(db, [sekme([oturum(a)], donem="İK3"),
                    sekme([oturum(tarih=SONRA)], donem="İK4", sekme="İK (2)")])
    assert r["hata_sayisi"] == 0, r["hatalar"]
    assert durum(db) == [("İK3", GUN, False), ("İK4", SONRA, False)]
