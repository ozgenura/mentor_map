/**
 * Mentor Map · Program şablonu okuyucu (kurum şablonuna bağlı Apps Script).
 *
 * Kurulum (yönetici, bir kez): Uzantılar → Apps Script → bu kodu yapıştırın → Kaydet. Sayfayı yenileyin;
 * Mentor Map menüsü → Bağlantıyı kur → yöneticinin uygulamada (Profil → Program şablonu) ürettiği anahtarı girin.
 *
 * Kullanım: Mentor Map → Önizle (hiçbir şey yazmaz, nelerin değişeceğini gösterir) → Gönder.
 * Gönder ve "Durumu yenile", uygulamada tutulan bilgileri (iptal, toplantı/materyal linki) "Mentor Map durumu"
 * sütununa, uygulamadan eklenen oturumları sekmenin altındaki "Eklenen seanslar (Mentor Map)" bölümüne salt okunur yazar.
 * Her bootcamp sekmesindeki her oturum grubunun kalıcı kimliği gizli T, U, V sütunlarında; Genel'de I sütununda.
 * Her bootcamp sekmesinin üstünde dönemin Zoom linki (B5) ve materyal linki (B6) durur; yeni dönemde yenisi yazılır.
 * Gönderen kişi Google hesabından tanınır: yönetici her sekmeyi, PO yalnızca kendi bootcamp'ini gönderebilir.
 *
 * Otomatik gönderim (yönetici, bir kez: Mentor Map → Otomatik gönderimi aç): şablonda bir değişiklik olunca,
 * düzenleme 3 dakika durulduktan sonra program yöneticinin hesabıyla kendiliğinden gönderilir (5 dakikada bir bakılır).
 * Hatalı satırlar atlanır; onay gerektiren büyük değişiklik (toplu silme, dönemi değiştirmeden tarihleri kaydırma)
 * gönderilmez, bekletilir. Her denemenin sonucu "_Mentor Map günlüğü" sekmesine yazılır; sorun olursa yönetici
 * bir kez e-posta alır. Acil durumda menüden Gönder her zaman çalışır.
 */

const ADRES = 'https://SUPABASE_PROJE_REF.supabase.co/functions/v1/sablon-senkron';
const BETIK_SURUMU = 6;
const SESSIZLIK_MS = 3 * 60 * 1000;                  // son düzenlemeden sonra beklenen süre
const GUNLUK = '_Mentor Map günlüğü';                  // "_" ile başlayan sekmeler okunmaz
const ILK_SATIR = 10;                                  // bootcamp sekmelerinde ilk hafta satırı
const GRUPLAR = [['A', 4], ['B', 9], ['C', 14]];        // grup harfi, Tarih sütunu (D, I, N); ardından Saat, Tür, Konu, Eğitmen(ler)
const ID_SUTUN = { A: 20, B: 21, C: 22 };               // T, U, V
const GENEL = { ad: 'Genel', baslik: 5, ilk: 6, id: 9 }; // No, Tarih, Saat, Başlık, Açıklama, Konuşmacı(lar), Dış konuşmacı, Not | I: ID
// Tarih bazlı sekmeler (Genel ile aynı düzen; her satır bir gün): sekme adı → bootcamp kodu ve oturum türü.
// Dönem gerekmez; Hafta Sonu'nda Başlık = kurs adı, Konuşmacı(lar) = eğitmen(ler).
const TARIH_SEKMELERI = { 'Genel': { kod: 'Genel', tur: 'Etkinlik' }, 'Hafta Sonu': { kod: 'HS', tur: 'Ders' } };
function tarihSekmesi(ad) { return TARIH_SEKMELERI[ad] || null; }
const ATLA = ['Nasıl doldurulur', 'Eğitmenler'];
const DURUM_SUTUN = { bootcamp: 23, genel: 10 };          // W; Genel'de J
const EK_ISARET = 'Eklenen seanslar (Mentor Map)';         // A sütununda; okuyucu bu satırdan sonrasını okumaz
const EK_ISARET_ESKI = ['Ek oturumlar (Mentor Map)'];      // önceki betiğin yazdığı ad da tanınır

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Mentor Map')
    .addItem('Önizle (hiçbir şey yazmaz)', 'onizle')
    .addItem('Gönder', 'gonderMenu')
    .addItem('Durumu yenile (programı değiştirmez)', 'durumuYenile')
    .addSeparator()
    .addItem('Sekme korumalarını kur (yönetici)', 'korumalariKur')
    .addItem('Otomatik gönderimi aç (yönetici)', 'otomatikAc')
    .addItem('Otomatik gönderimi kapat', 'otomatikKapat')
    .addItem('Bağlantıyı kur', 'baglantiKur')
    .addToUi();
}

function baglantiKur() {
  const ui = SpreadsheetApp.getUi();
  const y = ui.prompt('Mentor Map bağlantısı', 'Yöneticinin uygulamada ürettiği şablon anahtarını yapıştırın:', ui.ButtonSet.OK_CANCEL);
  if (y.getSelectedButton() !== ui.Button.OK) return;
  const a = y.getResponseText().trim();
  if (!/^[0-9a-f]{64}$/.test(a)) { ui.alert('Anahtar 64 karakter olmalı (0-9, a-f).'); return; }
  PropertiesService.getDocumentProperties().setProperty('ANAHTAR', a);
  ui.alert('Bağlantı kuruldu. Mentor Map → Önizle ile deneyin.');
}

// ---------------------------------------------------------------- okuma

function tarihMetni(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Istanbul', 'yyyy-MM-dd');
  const s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : (s ? 'hatalı:' + s : '');
}

/** "20:30–23:00" -> ['20:30', '23:00']; bozuksa null. 24:00 gece yarısıdır. */
function saatAraligi(s) {
  const m = String(s || '').match(/^\s*(\d{1,2})[:.](\d{2})\s*[–—-]\s*(\d{1,2})[:.](\d{2})\s*$/);
  if (!m) return null;
  const iki = function (x) { return ('0' + x).slice(-2); };
  const bit = m[3] === '24' ? '00' : iki(m[3]);
  return [iki(m[1]) + ':' + m[2], bit + ':' + m[4]];
}

function adlar(s) {
  return String(s || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(String);
}

function bootcampSekmesiMi(sh) {
  return ATLA.indexOf(sh.getName()) < 0 && sh.getName().charAt(0) !== '_' &&
    String(sh.getRange('A2').getDisplayValue()).trim() === 'Kod';
}

// Ek oturumlar bölümünün başladığı satır (yoksa son satır + 1); program verisi bunun üstündedir.
function veriSonu(sh, ilk) {
  const son = sh.getLastRow();
  if (son < ilk) return son;
  const a = sh.getRange(ilk, 1, son - ilk + 1, 1).getDisplayValues();
  for (let i = 0; i < a.length; i++) {
    const v = String(a[i][0]).trim();
    if (v === EK_ISARET || EK_ISARET_ESKI.indexOf(v) >= 0) return ilk + i - 1;
  }
  return son;
}

function idSutunlariniHazirla(sh, ilkId, son, basliklar, basSatir) {
  if (sh.getMaxColumns() < son) sh.insertColumnsAfter(sh.getMaxColumns(), son - sh.getMaxColumns());
  sh.getRange(basSatir, ilkId, 1, basliklar.length).setValues([basliklar]);
  sh.hideColumns(ilkId, son - ilkId + 1);
}

/**
 * Tüm sekmeleri okur; kimliği olmayan ya da kopyalanmış (aynı kimlik iki kez) oturuma yeni kimlik yazar.
 * Döner: { sekmeler: [...], hucre: { kimlik: [sayfa, satır, sütun] } }
 */
function oku() {
  const ss = SpreadsheetApp.getActive();
  const sekmeler = [], hucre = {}, gorulen = {};
  ss.getSheets().forEach(function (sh) {
    if (tarihSekmesi(sh.getName())) { sekmeler.push(genelOku(sh, hucre, gorulen)); return; }
    if (!bootcampSekmesiMi(sh)) return;
    idSutunlariniHazirla(sh, ID_SUTUN.A, ID_SUTUN.C, ['ID A', 'ID B', 'ID C'], ILK_SATIR - 1);
    const son = veriSonu(sh, ILK_SATIR);
    const gor = sh.getRange(1, 1, Math.max(son, ILK_SATIR), ID_SUTUN.C).getDisplayValues();
    const ham = sh.getRange(1, 1, Math.max(son, ILK_SATIR), ID_SUTUN.C).getValues();
    const varsayilan = saatAraligi(gor[3][1]) || ['20:30', '23:00'];
    const oturumlar = [];
    let yazildi = false;
    for (let i = ILK_SATIR - 1; i < son; i++) {
      const satir = gor[i];
      GRUPLAR.forEach(function (g) {
        const harf = g[0], c = g[1] - 1;
        const tarih = tarihMetni(ham[i][c]);
        if (!tarih) return;
        const grupTuru = String(gor[6][c] || '').trim(), grupAdi = String(gor[7][c] || '').trim();
        if (!grupTuru && !grupAdi) return;  // kullanılmayan grup
        const saat = saatAraligi(satir[c + 1]) || varsayilan;
        let id = String(ham[i][ID_SUTUN[harf] - 1] || '').trim();
        if (!/^[0-9a-f-]{36}$/.test(id) || gorulen[id]) {
          id = Utilities.getUuid();
          sh.getRange(i + 1, ID_SUTUN[harf]).setValue(id);
          yazildi = true;
        }
        gorulen[id] = true;
        hucre[id] = [sh.getName(), i + 1, ID_SUTUN[harf]];
        oturumlar.push({
          id: id, satir: i + 1, grup: harf, hafta: String(satir[0]).trim(), modul: satir[1],
          tarih: tarih, baslangic: saat[0], bitis: saat[1],
          tur: String(satir[c + 2] || '').trim() || grupTuru || 'Ders',
          konu: String(satir[c + 3] || '').trim() || String(satir[2] || '').trim(),
          egitmenler: adlar(satir[c + 4]), konuklar: []
        });
      });
    }
    if (yazildi) SpreadsheetApp.flush();
    const sekme = { sekme: sh.getName(), kod: String(gor[1][1]).trim(), donem: String(gor[2][1]).trim(), oturumlar: oturumlar };
    // Dönemin linkleri: üst bilgide "Zoom linki" ve "Materyal linki" satırları (B5, B6). Satır yoksa gönderilmez.
    for (let i = 3; i < ILK_SATIR - 2; i++) {
      const etiket = String(gor[i][0]).trim().toLocaleLowerCase('tr');
      if (etiket.indexOf('zoom') >= 0) sekme.zoom = String(gor[i][1]).trim();
      else if (etiket.indexOf('materyal') >= 0) sekme.materyal = String(gor[i][1]).trim();
    }
    sekmeler.push(sekme);
  });
  return { sekmeler: sekmeler, hucre: hucre };
}

function genelOku(sh, hucre, gorulen) {
  idSutunlariniHazirla(sh, GENEL.id, GENEL.id, ['ID'], GENEL.baslik);
  const son = veriSonu(sh, GENEL.ilk);
  const oturumlar = [];
  if (son >= GENEL.ilk) {
    const n = son - GENEL.ilk + 1;
    const gor = sh.getRange(GENEL.ilk, 1, n, GENEL.id).getDisplayValues();
    const ham = sh.getRange(GENEL.ilk, 1, n, GENEL.id).getValues();
    const varsayilan = saatAraligi(sh.getRange('B3').getDisplayValue()) || ['20:30', '23:00'];
    for (let i = 0; i < n; i++) {
      const tarih = tarihMetni(ham[i][1]);
      if (!tarih) continue;
      let id = String(ham[i][GENEL.id - 1] || '').trim();
      if (!/^[0-9a-f-]{36}$/.test(id) || gorulen[id]) {
        id = Utilities.getUuid();
        sh.getRange(GENEL.ilk + i, GENEL.id).setValue(id);
      }
      gorulen[id] = true;
      hucre[id] = [sh.getName(), GENEL.ilk + i, GENEL.id];
      const saat = saatAraligi(gor[i][2]) || varsayilan;
      oturumlar.push({
        id: id, satir: GENEL.ilk + i, grup: 'E', hafta: String(gor[i][0]).trim(), tarih: tarih,
        baslangic: saat[0], bitis: saat[1], tur: tarihSekmesi(sh.getName()).tur, konu: String(gor[i][3]).trim(),
        aciklama: String(gor[i][4]).trim(), egitmenler: adlar(gor[i][5]), konuklar: adlar(gor[i][6])
      });
    }
  }
  return { sekme: sh.getName(), kod: tarihSekmesi(sh.getName()).kod, genel: true, oturumlar: oturumlar };
}

// ---------------------------------------------------------------- gönderim

function istek(yontem, govde) {
  const anahtar = PropertiesService.getDocumentProperties().getProperty('ANAHTAR');
  if (!anahtar) throw new Error('Bağlantı kurulmamış: Mentor Map → Bağlantıyı kur.');
  const y = UrlFetchApp.fetch(ADRES + (yontem === 'get' ? '?korumalar=1' : ''), {
    method: yontem, contentType: 'application/json', payload: govde ? JSON.stringify(govde) : undefined,
    headers: { 'X-Mentormap-Anahtar': anahtar, 'X-Mentormap-Tablo': SpreadsheetApp.getActive().getId() },
    muteHttpExceptions: true
  });
  let veri = {};
  try { veri = JSON.parse(y.getContentText()); } catch (e) { veri = { hata: y.getContentText().slice(0, 300) }; }
  return { kod: y.getResponseCode(), veri: veri };
}

function onizle() { gonder(true, false, false); }
function gonderMenu() { gonder(false, false, true); }
function durumuYenile() { gonder(true, false, true); }

// Şablonu okur, gönderir; gönderimse kimlikleri ve uygulamadaki değişiklikleri şablona işler.
// Arayüz göstermez: menü de otomatik gönderim de bunu kullanır. Aynı anda iki gönderim olmasın diye belge kilidi alır.
function gonderCekirdek(onizleme, onay, durumYaz, gonderen) {
  const kilit = LockService.getDocumentLock();
  if (!kilit.tryLock(30000)) return { kod: 423, veri: { hata: 'Başka bir gönderim sürüyor; birazdan tekrar deneyin.' } };
  try {
    if (!onizleme) PropertiesService.getDocumentProperties().deleteProperty('KIRLI'); // gönderim sırasındaki düzenleme yeniden işaretler
    const okunan = oku();
    let y;
    try {
      y = istek('post', {
        betik_surumu: BETIK_SURUMU, onizleme: onizleme, onay: onay,
        gonderen: gonderen, kaynak: SpreadsheetApp.getActive().getName(), sekmeler: okunan.sekmeler
      });
    } catch (e) {
      y = { kod: 0, veri: { hata: 'Mentor Map\'e ulaşılamadı: ' + e.message } };
    }
    if (y.kod !== 200) return y;
    const s = y.veri.sonuc;
    if (!onizleme) {
      // devralınan oturumlar: şablondaki kimlik Mentor Map'teki oturumun kimliğiyle değiştirilir
      (s.kimlik_degisimleri || []).forEach(function (k) {
        const h = okunan.hucre[k.eski];
        if (h) SpreadsheetApp.getActive().getSheetByName(h[0]).getRange(h[1], h[2]).setValue(k.yeni);
      });
    }
    // Aşama C: uygulamada değiştirilen tarih/saat/tür/konu/eğitmen şablondaki hücrelere yazılır (Gönder ve Durumu yenile).
    // Sunucu yalnızca şablonda son gönderimden beri değişmemiş alanları gönderir; PO'nun göndermediği düzenleme ezilmez.
    y.yazilan = (!onizleme || durumYaz) ? geriYaz(okunan, s.geri_yazim || []) : 0;
    if (durumYaz) durumlariYaz(okunan, s);
    return y;
  } finally {
    kilit.releaseLock();
  }
}

// onizleme: veritabanına yazılmaz. durumYaz: dönen durum ve ek oturumlar sekmelere yazılır.
function gonder(onizleme, onay, durumYaz) {
  const ui = SpreadsheetApp.getUi();
  const y = gonderCekirdek(onizleme, onay, durumYaz, Session.getActiveUser().getEmail());
  if (y.kod === 409 && y.veri.onay_gerekli) {
    const cevap = ui.alert('Onay gerekiyor', y.veri.hata + '\n\nYine de devam edilsin mi?', ui.ButtonSet.YES_NO);
    if (cevap === ui.Button.YES) gonder(onizleme, true, durumYaz);
    return;
  }
  if (y.kod !== 200) { ui.alert('Mentor Map', 'Gönderilemedi: ' + (y.veri.hata || y.kod), ui.ButtonSet.OK); return; }
  const s = y.veri.sonuc, yazilan = y.yazilan;
  if (!onizleme) {
    PropertiesService.getDocumentProperties().deleteProperty('BEKLEYEN');
    gunlugeYaz('Gönderildi (elle)', ozetSatiri(s));
  }
  if (durumYaz && onizleme) {
    ui.alert('Durum yenilendi', (s.durumlar || []).length + ' oturumun durumu ve ' +
      (s.ek_oturumlar || []).reduce(function (t, e) { return t + e.oturumlar.length; }, 0) +
      ' eklenen seans yazıldı.' + (yazilan ? ' Uygulamadaki ' + yazilan + ' değişiklik şablona işlendi.' : '') +
      ' Program Mentor Map\'e gönderilmedi.' + cakismaMetni(s), ui.ButtonSet.OK);
    return;
  }
  ui.alert(onizleme ? 'Önizleme (hiçbir şey yazılmadı)' : 'Gönderildi', ozetMetni(s) +
    (onizleme ? ((s.geri_yazim || []).length ? '\n\nGönderince uygulamadaki ' + s.geri_yazim.length + ' oturumun değişikliği şablona yazılacak.' : '')
              : (yazilan ? '\n\nUygulamadaki ' + yazilan + ' oturumun değişikliği şablona yazıldı.' : '')), ui.ButtonSet.OK);
}

// ---------------------------------------------------------------- otomatik gönderim

function otomatikAc() {
  const ui = SpreadsheetApp.getUi();
  if (!PropertiesService.getDocumentProperties().getProperty('ANAHTAR')) { ui.alert('Önce Mentor Map → Bağlantıyı kur.'); return; }
  const ss = SpreadsheetApp.getActive();
  otomatikTetikleyicileriSil();
  ScriptApp.newTrigger('degisti').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('degisti').forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger('zamanli').timeBased().everyMinutes(5).create();
  gunlugeYaz('Otomatik gönderim açıldı', 'Açan: ' + Session.getEffectiveUser().getEmail());
  ui.alert('Otomatik gönderim açık',
    'Şablonda bir değişiklik olunca, düzenleme 3 dakika durulduktan sonra program kendiliğinden Mentor Map\'e gider ' +
    '(en geç ~8 dakika). Gönderim sizin hesabınızla yapılır; her deneme "' + GUNLUK + '" sekmesine yazılır.\n\n' +
    'Onay gerektiren büyük değişiklikler (toplu silme, dönemi değiştirmeden tarihleri kaydırma) kendiliğinden gönderilmez; ' +
    'size e-posta gelir, menüden Gönder ile onaylarsınız.', ui.ButtonSet.OK);
}

function otomatikKapat() {
  otomatikTetikleyicileriSil();
  PropertiesService.getDocumentProperties().deleteProperty('KIRLI');
  gunlugeYaz('Otomatik gönderim kapatıldı', '');
  SpreadsheetApp.getUi().alert('Otomatik gönderim kapatıldı. Değişiklikleri menüden Gönder ile iletin.');
}

function otomatikTetikleyicileriSil() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['degisti', 'zamanli'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
}

/** Düzenleme tetikleyicisi: yalnızca "değişti" işareti koyar. Günlük sekmesindeki düzenlemeler sayılmaz. */
function degisti(e) {
  try { if (e && e.range && e.range.getSheet().getName() === GUNLUK) return; } catch (hata) { /* onChange'de range yok */ }
  PropertiesService.getDocumentProperties().setProperty('KIRLI', String(Date.now()));
}

/** 5 dakikada bir: değişiklik varsa ve son düzenlemeden beri 3 dakika geçtiyse gönderir. */
function zamanli() {
  const props = PropertiesService.getDocumentProperties();
  const kirli = props.getProperty('KIRLI');
  if (!kirli || Date.now() - Number(kirli) < SESSIZLIK_MS) return;
  const y = gonderCekirdek(false, false, true, Session.getEffectiveUser().getEmail());
  if (y.kod === 423) { props.setProperty('KIRLI', kirli); return; }                // elle gönderim sürüyor: sonra
  if (y.kod === 200) {
    const s = y.veri.sonuc;
    props.deleteProperty('BEKLEYEN');
    gunlugeYaz(s.hata_sayisi ? 'Gönderildi, ' + s.hata_sayisi + ' satır atlandı' : 'Gönderildi', ozetSatiri(s));
    if (s.hata_sayisi || s.acik_cakisma) uyar('Şablonda düzeltilecek satırlar var', ozetMetni(s));
    else props.deleteProperty('SON_UYARI');
    return;
  }
  if (y.kod === 409 && y.veri.onay_gerekli) {
    // Bekletilir: bir sonraki düzenlemede yeniden denenir; onay menüden Gönder ile verilir.
    props.setProperty('BEKLEYEN', y.veri.hata);
    gunlugeYaz('Bekletildi: onay gerekiyor', y.veri.hata);
    uyar('Program gönderilmedi: onay gerekiyor', y.veri.hata + '\n\nDeğişiklik bilerek yapıldıysa şablonda ' +
      'Mentor Map → Gönder ile onaylayın. Yanlışlıkla olduysa şablonu düzeltin; düzeltince kendiliğinden gönderilir.');
    return;
  }
  // Ağ ya da sunucu hatası: işaret geri konur, 5 dakika sonra yeniden denenir.
  props.setProperty('KIRLI', kirli);
  gunlugeYaz('Gönderilemedi, yeniden denenecek', String(y.veri.hata || y.kod));
  if (y.kod === 403 || y.kod === 401) uyar('Program gönderilemiyor', String(y.veri.hata || y.kod));
}

function ozetSatiri(s) {
  return (s.sekmeler || []).filter(function (x) { return x.yeni || x.guncellenen || x.devralinan || x.kalkan || x.cakisma; })
    .map(function (x) {
      return x.sekme + ': ' + [x.yeni && x.yeni + ' yeni', x.guncellenen && x.guncellenen + ' güncellenen',
        x.devralinan && x.devralinan + ' devralınan', x.kalkan && x.kalkan + ' kalkan', x.cakisma && x.cakisma + ' çakışma']
        .filter(Boolean).join(', ');
    }).join(' · ') || 'Değişiklik yok';
}

/** Yöneticiye e-posta: aynı sorun için bir kez. */
function uyar(konu, metin) {
  const props = PropertiesService.getDocumentProperties();
  const imza = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, konu + metin));
  if (props.getProperty('SON_UYARI') === imza) return;
  props.setProperty('SON_UYARI', imza);
  try {
    const ss = SpreadsheetApp.getActive();
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Mentor Map şablonu: ' + konu,
      metin + '\n\nŞablon: ' + ss.getUrl() + '\nGeçmiş: "' + GUNLUK + '" sekmesi.');
  } catch (e) { gunlugeYaz('E-posta gönderilemedi', e.message); }
}

/** Son 300 denemenin kaydı; en yenisi üstte. Yazılamazsa (ör. PO'nun yetkisi yok) sessizce geçer. */
function gunlugeYaz(durum, ayrinti) {
  try { gunlugeYazIc(durum, ayrinti); } catch (e) { /* günlük gönderimi bozmasın */ }
}

function gunlugeYazIc(durum, ayrinti) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(GUNLUK);
  if (!sh) {
    sh = ss.insertSheet(GUNLUK, ss.getSheets().length);
    sh.getRange(1, 1, 1, 3).setValues([['Zaman', 'Durum', 'Ayrıntı']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 140).setColumnWidth(2, 260).setColumnWidth(3, 700);
    sh.protect().setWarningOnly(true).setDescription('Mentor Map yazar');
  }
  sh.insertRowAfter(1);
  sh.getRange(2, 1, 1, 3).setValues([[Utilities.formatDate(new Date(), 'Europe/Istanbul', 'yyyy-MM-dd HH:mm'),
    durum, String(ayrinti || '').slice(0, 2000)]]);
  if (sh.getMaxRows() > 302) sh.deleteRows(302, sh.getMaxRows() - 301);
}

function cakismaMetni(s) {
  return s.acik_cakisma ? '\n\n' + s.acik_cakisma + ' çakışma Mentor Map\'te çözülmeyi bekliyor (PO paneli).' : '';
}

/** Uygulamadaki değişiklikleri hücrelere yazar. Döner: yazılan oturum sayısı. */
function geriYaz(okunan, liste) {
  const ss = SpreadsheetApp.getActive();
  let n = 0;
  liste.forEach(function (g) {
    const h = okunan.hucre[g.id];
    if (!h) return;
    const sh = ss.getSheetByName(h[0]), satir = h[1];
    let sut;  // tarih, saat, tür, konu, eğitmen(ler), konuk sütunları
    if (tarihSekmesi(h[0])) sut = { tarih: 2, saat: 3, tur: null, konu: 4, egitmen: 6, konuk: 7 };
    else {
      const grp = GRUPLAR.filter(function (x) { return x[0] === g.grup; })[0];
      if (!grp) return;
      const c = grp[1];
      sut = { tarih: c, saat: c + 1, tur: c + 2, konu: c + 3, egitmen: c + 4, konuk: null };
    }
    if (g.tarih !== undefined) { sh.getRange(satir, sut.tarih).setValue(g.tarih); sh.getRange(satir, sut.saat).setValue(g.saat || ''); }
    if (g.tur !== undefined && sut.tur) sh.getRange(satir, sut.tur).setValue(g.tur);
    if (g.konu !== undefined) sh.getRange(satir, sut.konu).setValue(g.konu);
    if (g.egitmenler !== undefined) {
      if (sut.konuk) {
        sh.getRange(satir, sut.egitmen).setValue(g.egitmenler);
        sh.getRange(satir, sut.konuk).setValue(g.konuklar || '');
      } else {
        sh.getRange(satir, sut.egitmen).setValue([g.egitmenler, g.konuklar].filter(String).join(', '));
      }
    }
    n++;
  });
  if (n) SpreadsheetApp.flush();
  return n;
}

// ---------------------------------------------------------------- durum geri yazımı (MM-54)

function durumMetni(d) {
  const p = [];
  if (d.iptal) p.push('İPTAL' + (d.gerekce ? ': ' + d.gerekce : ''));
  if (d.link) p.push('Toplantı: ' + d.link);
  if (d.materyal) p.push('Materyal: ' + d.materyal);
  return p.join(' · ');
}

function durumlariYaz(okunan, s) {
  const ss = SpreadsheetApp.getActive();
  const satirlar = {};  // sayfa → satır → [metin]
  (s.durumlar || []).forEach(function (d) {
    const h = okunan.hucre[d.id];
    if (!h) return;
    const genel = !!tarihSekmesi(h[0]), metin = durumMetni(d);
    if (!metin) return;
    const k = (satirlar[h[0]] = satirlar[h[0]] || {});
    (k[h[1]] = k[h[1]] || []).push(genel ? metin : d.grup + ': ' + metin);
  });
  const ekler = {};
  (s.ek_oturumlar || []).forEach(function (e) { ekler[e.sekme] = e.oturumlar; });
  okunan.sekmeler.forEach(function (x) {
    const sh = ss.getSheetByName(x.sekme);
    if (!sh) return;
    const genel = !!x.genel, sutun = genel ? DURUM_SUTUN.genel : DURUM_SUTUN.bootcamp;
    const ilk = genel ? GENEL.ilk : ILK_SATIR, baslik = ilk - 1;
    const son = veriSonu(sh, ilk);
    if (sh.getMaxColumns() < sutun) sh.insertColumnsAfter(sh.getMaxColumns(), sutun - sh.getMaxColumns());
    sh.showColumns(sutun);
    sh.getRange(baslik, sutun).setValue('Mentor Map durumu').setFontWeight('bold');
    if (son >= ilk) {
      const k = satirlar[x.sekme] || {}, degerler = [];
      for (let r = ilk; r <= son; r++) degerler.push([(k[r] || []).join('\n')]);
      sh.getRange(ilk, sutun, degerler.length, 1).setValues(degerler).setWrap(true).setFontColor('#b45309');
    }
    salt(sh, sh.getRange(baslik, sutun, Math.max(son, ilk) - baslik + 1, 1), 'durum');
    ekBolumuYaz(sh, son, genel ? GENEL.id - 1 : ID_SUTUN.C, ekler[x.sekme] || []);
  });
  SpreadsheetApp.flush();
}

// Uyarı korumalı alan: PO düzenlerse Sheets uyarır; bu alanı Mentor Map yazar.
function salt(sh, aralik, ad) {
  const aciklama = 'Mentor Map ' + ad + ' (otomatik; değiştirmeyin)';
  sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) {
    if (p.getDescription() === aciklama) p.remove();
  });
  aralik.protect().setDescription(aciklama).setWarningOnly(true);
}

function ekBolumuYaz(sh, veriSon, genislik, oturumlar) {
  // yalnızca önceki Ek oturumlar bölümü silinir (şablonun boş, biçimli satırlarına dokunulmaz)
  const son = sh.getLastRow();
  if (son > veriSon) sh.getRange(veriSon + 1, 1, son - veriSon, Math.max(genislik, 7)).clearContent().setBackground(null);
  if (!oturumlar.length) return;
  const bas = veriSon + 3;
  const satirlar = [[EK_ISARET, '', '', '', '', '', ''],
    ['Tarih', 'Saat', 'Tür', 'Konu', 'Eğitmen(ler)', 'Durum', '']];
  oturumlar.forEach(function (o) {
    satirlar.push([o.tarih, o.saat, o.tur, o.konu || '', o.anlaticilar || '',
      o.iptal ? 'İPTAL' + (o.gerekce ? ': ' + o.gerekce : '') : '', '']);
  });
  const aralik = sh.getRange(bas, 1, satirlar.length, 7);
  aralik.setValues(satirlar).setBackground('#f3f4f6').setFontColor('#374151');
  sh.getRange(bas, 1).setFontWeight('bold');
  sh.getRange(bas + 1, 1, 1, 6).setFontWeight('bold');
  salt(sh, sh.getRange(veriSon + 1, 1, satirlar.length + 2, 7), 'eklenen seanslar');
}

function ozetMetni(s) {
  const satirlar = (s.sekmeler || []).map(function (x) {
    return x.sekme + (x.donem ? ' (' + x.donem + ')' : '') + ': ' + x.yeni + ' yeni, ' + x.guncellenen + ' güncellenen, ' +
      x.devralinan + ' devralınan, ' + x.kalkan + ' kalkan' + (x.cakisma ? ', ' + x.cakisma + ' çakışma' : '');
  });
  if (s.hata_sayisi) {
    satirlar.push('', s.hata_sayisi + ' sorun:');
    s.hatalar.slice(0, 15).forEach(function (h) {
      satirlar.push('• ' + h.sekme + (h.satir ? ' satır ' + h.satir : '') + (h.grup ? ' ' + h.grup : '') + ': ' + h.mesaj);
    });
  }
  if ((s.eslesmeyen_adlar || []).length) {
    satirlar.push('', 'Mentor Map\'te bulunamayan adlar (konuk olarak yazıldı): ' + s.eslesmeyen_adlar.join(', '));
  }
  if (s.acik_cakisma) {
    satirlar.push('', s.acik_cakisma + ' çakışma: aynı alan hem şablonda hem Mentor Map\'te farklı değiştirildi. ' +
      'Oturum Mentor Map\'teki haliyle kaldı; hangisinin geçerli olduğunu Mentor Map → Program (PO paneli) içinde seçin.');
  }
  satirlar.push('', 'Gönderen: ' + (s.gonderen || '?'));
  return satirlar.join('\n');
}

// ---------------------------------------------------------------- sekme korumaları (MM-52)

function korumalariKur() {
  const ui = SpreadsheetApp.getUi();
  const y = istek('get');
  if (y.kod !== 200) { ui.alert('Korumalar alınamadı: ' + (y.veri.hata || y.kod)); return; }
  const yoneticiler = y.veri.yoneticiler || [], po = y.veri.bootcamplar || {};
  const rapor = [], atlanan = [];
  SpreadsheetApp.getActive().getSheets().forEach(function (sh) {
    let kod = null;
    if (tarihSekmesi(sh.getName())) kod = tarihSekmesi(sh.getName()).kod;
    else if (bootcampSekmesiMi(sh)) kod = String(sh.getRange('B2').getDisplayValue()).trim();
    const duzenleyenler = yoneticiler.concat(kod ? (po[kod] || []) : []);
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
    const k = sh.protect().setDescription('Mentor Map: ' + (kod ? kod + ' PO\'ları ve yönetici' : 'yalnızca yönetici'));
    k.getEditors().forEach(function (e) {
      if (duzenleyenler.indexOf(e.getEmail()) < 0) { try { k.removeEditor(e); } catch (hata) { /* dosya sahibi çıkarılamaz */ } }
    });
    // Tek tek eklenir: Google hesabı olmayan bir adres (ör. kurumsal ama Google'a bağlı olmayan) tüm listeyi düşürmesin.
    const eklenen = [];
    duzenleyenler.forEach(function (e) {
      try { k.addEditor(e); eklenen.push(e); } catch (hata) { if (atlanan.indexOf(e) < 0) atlanan.push(e); }
    });
    rapor.push(sh.getName() + ': ' + (eklenen.length ? eklenen.join(', ') : 'yalnızca dosya sahibi'));
  });
  ui.alert('Sekme korumaları kuruldu', rapor.join('\n') +
    (atlanan.length ? '\n\nGoogle hesabı olmadığı için eklenemeyenler: ' + atlanan.join(', ') +
      '. Bu kişilerin Google hesabıyla kullandığı adresi Mentor Map Program\'da yazın (yöneticinin ek adresi uygulamadan eklenir).' : '') +
    '\n\nE-postası yer tutucu olan PO\'lar eklenmedi.', ui.ButtonSet.OK);
}
