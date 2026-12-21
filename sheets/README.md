# Google Sheets şablonu

- `sablon_uret.py`: canlı veritabanından doldurulmuş şablonu (.xlsx) üretir; Drive'a yüklenince Google Sheets'e dönüşür.
- `MentorMap.gs`: şablona eklenen Apps Script. Her düzenlemeden ~1 dakika sonra tüm sayfayı `sheets-senkron`
  Edge Function'ına gönderir; sonucu "Senkron" sekmesine yazar, hatalı satırları boyar.

Akış: Sheets → Apps Script → `functions/v1/sheets-senkron` (X-Mentormap-Anahtar) → `public.sheets_senkron(jsonb)`.
Anahtarı yönetici uygulamada Profil → Google Sheets bağlantısı kartında üretir; veritabanında yalnızca sha256 özeti durur.

## Kurum program şablonu

- `program_sablonu.py`: kurum dosyası şablonunu (.xlsx) üretir. Sekmeler: Nasıl doldurulur, Eğitmenler, bootcamp
  sekmeleri (örnek DA, boş `_YENİ BOOTCAMP`), Genel (bootcamp'e bağlı olmayan etkinlikler).
- Drive .xlsx'i Google Sheets'e çevirirken **başka sekmeye bağlanan açılır listeleri düşürür** (Eğitmen sütunları).
  Yükledikten sonra bu listeleri Sheets API ile ekleyin: `ONE_OF_RANGE` → `='Eğitmenler'!$A$2:$A`, `strict: false`
  (bootcamp sekmelerinde H, L, P, X sütunları 10. satırdan; Genel'de F sütunu 6. satırdan).
- `SablonOkuyucu.gs`: kurum şablonuna eklenen Apps Script. Menü: Önizle, Gönder, Durumu yenile, Sekme korumalarını kur,
  **Otomatik gönderimi aç/kapat**. Otomatik gönderim yöneticinin hesabıyla çalışır: düzenleme 3 dakika durulunca
  (5 dakikada bir bakılır) program gönderilir; onay gerektiren büyük değişiklikler bekletilir ve yöneticiye bir kez
  e-posta gider. Her deneme `_Mentor Map günlüğü` sekmesine yazılır. Ders değişikliği bildirimleri sunucuda
  toplanır: bir kişiye kısa sürede 3+ değişiklik düşerse tek özet push gider (`20261221160000_bildirim_ozeti.sql`).
