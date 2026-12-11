/**
 * SASA AI Takımı Etkinlik Takvimi — kayıt kodu.
 * Apps Script projesine AYRI bir dosya olarak eklenir (Dosya + > Komut dosyası > "Etkinlik").
 * Code.gs'teki YONETIM_SIFRESI, temiz(), kayitNo() bu dosyada da kullanılır.
 *
 * Sayfalar (ilk kullanımda kendiliğinden oluşur):
 *   EtkListe   : etkinlik ve kişi listesi (Tür, Kimlik, Ad, Tarih, Aktif)
 *   EtkKatilim : seçim ve katılım izi (Zaman, Etkinlik, Kişi, Durum, Kaydeden) — satır silinmez, son kayıt geçerlidir
 *   EtkYorum   : fikir ve yorumlar (Zaman, Kayıt No, Etkinlik, Kişi, Tür, Metin)
 */
const ETK_LISTE = 'EtkListe';
const ETK_KATILIM = 'EtkKatilim';
const ETK_YORUM = 'EtkYorum';
const ETK_TZ = 'Europe/Istanbul';
const ETK_METIN_SINIRI = 8000;

/* İlk kurulumda tabloya yazılan başlangıç listesi (ekran görüntüsündeki tablo). */
const ETK_BASLANGIC = {
  etkinlikler: [
    ['e1', 'Dijital Dönüşüm Semineri', '2026-12-15'],
    ['e2', 'Dijital Dönüşüm Eğitimi', '2026-12-24']
  ],
  kisiler: ['Ali Telek', 'Ali Polat', 'Ali Çetin', 'Emre Aytan', 'Ergin Erdoğan', 'Sabah Yetkin Yazıcı',
    'Yılmaz Toksoz', 'Okan Karagul', 'Kübra Mete', 'Serhan Kuyumcu'],
  katilim: []   // [etkinlik, kişi sırası]; seçimleri yönetici sayfadan yapar
};

/* doGet içinden çağrılır: islem "etk_" ile başlayan istekler. */
function etkinlikGet(p) {
  switch (String(p.islem)) {
    case 'etk_durum': return etkDurum();
    case 'etk_sifre': return etkYetkili(p) ? { ok: true } : { ok: false, hata: 'yetkisiz' };
    case 'etk_sec': return etkSec(p);
    case 'etk_ekle': return etkEkle(p);
    case 'etk_gizle': return etkGizle(p);
    case 'etk_katildi': return etkKatildi(p);
    case 'etk_yorumvar': return etkYorumVar(p);
    case 'etk_yorumsil': return etkYorumSil(p);
    default: return { ok: false, hata: 'bilinmeyen islem' };
  }
}

/* doPost içinden çağrılır: uzun metinli fikir/yorum gönderimi. */
function etkinlikPost(v) {
  if (v.islem === 'etk_yorum') return etkYorumYaz(v);
  return { ok: false, hata: 'bilinmeyen islem' };
}

function etkYetkili(p) {
  return YONETIM_SIFRESI !== 'DEGISTIR' && String(p.anahtar || '') === YONETIM_SIFRESI;
}

function etkBugun() {
  return Utilities.formatDate(new Date(), ETK_TZ, 'yyyy-MM-dd');
}

function etkTarih(d) {
  if (d instanceof Date) return Utilities.formatDate(d, ETK_TZ, 'yyyy-MM-dd');
  const s = String(d || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function etkSayfa(ad, baslik) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ad);
  if (!sh) {
    sh = ss.insertSheet(ad);
    sh.appendRow(baslik);
  }
  return sh;
}

function etkListeSayfasi() {
  const sh = etkSayfa(ETK_LISTE, ['Tür', 'Kimlik', 'Ad', 'Tarih', 'Aktif']);
  if (sh.getLastRow() < 2) {
    const kilit = LockService.getScriptLock();
    kilit.waitLock(10000);
    try {
      if (sh.getLastRow() < 2) {
        ETK_BASLANGIC.etkinlikler.forEach(function (e) { sh.appendRow(['etkinlik', e[0], e[1], e[2], 1]); });
        ETK_BASLANGIC.kisiler.forEach(function (k, i) { sh.appendRow(['kisi', 'k' + (i + 1), k, '', 1]); });
        const ksh = etkSayfa(ETK_KATILIM, ['Zaman', 'Etkinlik', 'Kişi', 'Durum', 'Kaydeden']);
        ETK_BASLANGIC.katilim.forEach(function (x) { ksh.appendRow([new Date(), x[0], 'k' + x[1], 'katilacak', 'baslangic']); });
      }
    } finally {
      kilit.releaseLock();
    }
  }
  return sh;
}

function etkListe() {
  const satir = etkListeSayfasi().getDataRange().getValues().slice(1);
  const etkinlikler = [], kisiler = [];
  satir.forEach(function (r) {
    if (!Number(r[4])) return;
    if (r[0] === 'etkinlik') etkinlikler.push({ id: String(r[1]), ad: String(r[2]), tarih: etkTarih(r[3]) });
    else if (r[0] === 'kisi') kisiler.push({ id: String(r[1]), ad: String(r[2]) });
  });
  etkinlikler.sort(function (a, b) { return a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : 0; });
  return { etkinlikler: etkinlikler, kisiler: kisiler };
}

/* Her (etkinlik, kişi) için son durum. */
function etkKatilimHaritasi() {
  const sh = etkSayfa(ETK_KATILIM, ['Zaman', 'Etkinlik', 'Kişi', 'Durum', 'Kaydeden']);
  const h = {};
  sh.getDataRange().getValues().slice(1).forEach(function (r) {
    h[String(r[1]) + '|' + String(r[2])] = String(r[3] || '');
  });
  return h;
}

function etkDurum() {
  const l = etkListe();
  const h = etkKatilimHaritasi();
  const katilim = [];
  Object.keys(h).forEach(function (k) {
    if (h[k]) { const a = k.split('|'); katilim.push({ e: a[0], k: a[1], d: h[k] }); }
  });
  const ysh = etkSayfa(ETK_YORUM, ['Zaman', 'Kayıt No', 'Etkinlik', 'Kişi', 'Tür', 'Metin']);
  const yorumlar = ysh.getDataRange().getValues().slice(1)
    .filter(function (r) { return String(r[1]).indexOf('SILINDI') !== 0; })
    .map(function (r) {
      return { zaman: (r[0] instanceof Date) ? r[0].toISOString() : String(r[0]), id: String(r[1]), e: String(r[2]),
        k: String(r[3]), tur: String(r[4]), metin: String(r[5]) };
    });
  return { ok: true, bugun: etkBugun(), etkinlikler: l.etkinlikler, kisiler: l.kisiler, katilim: katilim, yorumlar: yorumlar };
}

function etkVarMi(liste, id) {
  return liste.some(function (x) { return x.id === id; });
}

/* Yönetici: kişiyi etkinliğe seçer (d=katilacak) ya da seçimi kaldırır (d boş). */
function etkSec(p) {
  // Katılımcı seçmek herkese açık; yalnız "katıldı" olmuş kaydı değiştirmek yönetici işi.
  const yon = etkYetkili(p);
  const e = String(p.e || ''), k = String(p.k || '');
  const d = ['katilacak', 'katildi', ''].indexOf(String(p.d || '')) >= 0 ? String(p.d || '') : null;
  if (d === null) return { ok: false, hata: 'gecersiz durum' };
  const l = etkListe();
  if (!etkVarMi(l.etkinlikler, e) || !etkVarMi(l.kisiler, k)) return { ok: false, hata: 'bulunamadi' };
  if (!yon) {
    if (d === 'katildi') return { ok: false, hata: 'yetkisiz' };
    if ((etkKatilimHaritasi()[e + '|' + k] || '') === 'katildi') return { ok: false, hata: 'yetkisiz' };
  }
  etkSayfa(ETK_KATILIM, ['Zaman', 'Etkinlik', 'Kişi', 'Durum', 'Kaydeden']).appendRow([new Date(), e, k, d, yon ? 'yonetici' : 'sayfa']);
  return { ok: true };
}

/* Yönetici: yeni etkinlik (ad + tarih) ya da yeni kişi ekler. */
function etkEkle(p) {
  if (!etkYetkili(p)) return { ok: false, hata: 'yetkisiz' };
  const tur = String(p.tur || '');
  const ad = temiz(p.ad, 120);
  if (ad.length < 3) return { ok: false, hata: 'ad gerekli' };
  if (tur !== 'etkinlik' && tur !== 'kisi') return { ok: false, hata: 'gecersiz tur' };
  const tarih = tur === 'etkinlik' ? etkTarih(p.tarih) : '';
  if (tur === 'etkinlik' && !tarih) return { ok: false, hata: 'tarih gerekli' };
  const kilit = LockService.getScriptLock();
  kilit.waitLock(10000);
  try {
    const sh = etkListeSayfasi();
    const satir = sh.getDataRange().getValues().slice(1);
    const onek = tur === 'etkinlik' ? 'e' : 'k';
    let en = 0;
    satir.forEach(function (r) { if (r[0] === tur) en = Math.max(en, Number(String(r[1]).slice(1)) || 0); });
    const id = onek + (en + 1);
    sh.appendRow([tur, id, ad, tarih, 1]);
    return { ok: true, id: id };
  } finally {
    kilit.releaseLock();
  }
}

/* Yönetici: etkinliği ya da kişiyi listeden kaldırır (satır silinmez, Aktif=0 olur). */
function etkGizle(p) {
  if (!etkYetkili(p)) return { ok: false, hata: 'yetkisiz' };
  const id = String(p.id || '');
  const sh = etkListeSayfasi();
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][1]) === id) { sh.getRange(i + 1, 5, 1, 1).setValues([[0]]); return { ok: true }; }
  }
  return { ok: false, hata: 'bulunamadi' };
}

/* Katılımcı: etkinlik günü geldiyse "katıldım" işaretler. Yalnız seçilmiş kişiler. */
function etkKatildi(p) {
  const e = String(p.e || ''), k = String(p.k || '');
  const l = etkListe();
  const etk = l.etkinlikler.filter(function (x) { return x.id === e; })[0];
  if (!etk || !etkVarMi(l.kisiler, k)) return { ok: false, hata: 'bulunamadi' };
  const d = etkKatilimHaritasi()[e + '|' + k] || '';
  if (d === 'katildi') return { ok: true, tekrar: true };
  if (d !== 'katilacak') return { ok: false, hata: 'secili degil' };
  if (etk.tarih > etkBugun()) return { ok: false, hata: 'etkinlik tarihi gelmedi' };
  etkSayfa(ETK_KATILIM, ['Zaman', 'Etkinlik', 'Kişi', 'Durum', 'Kaydeden']).appendRow([new Date(), e, k, 'katildi', 'kisi']);
  return { ok: true };
}

function etkYorumIdleri(sh) {
  const son = sh.getLastRow();
  if (son < 2) return [];
  return sh.getRange(2, 2, son - 1, 1).getValues().map(function (r) { return String(r[0]); });
}

/* Katılımcı: etkinlikle ilgili fikir ya da yorum gönderir. Yalnız seçilmiş kişiler, etkinlik günü ve sonrasında. */
function etkYorumYaz(v) {
  const id = kayitNo(v.id);
  const e = String(v.e || ''), k = String(v.k || '');
  const tur = v.tur === 'fikir' ? 'fikir' : 'yorum';
  const metin = temiz(v.metin, ETK_METIN_SINIRI);
  if (id.length < 6) return { ok: false, hata: 'kayit no gerekli' };
  if (metin.length < 5) return { ok: false, hata: 'metin gerekli' };
  const l = etkListe();
  const etk = l.etkinlikler.filter(function (x) { return x.id === e; })[0];
  if (!etk || !etkVarMi(l.kisiler, k)) return { ok: false, hata: 'bulunamadi' };
  const d = etkKatilimHaritasi()[e + '|' + k] || '';
  if (d !== 'katilacak' && d !== 'katildi') return { ok: false, hata: 'secili degil' };
  if (etk.tarih > etkBugun()) return { ok: false, hata: 'etkinlik tarihi gelmedi' };
  const kilit = LockService.getScriptLock();
  kilit.waitLock(10000);
  try {
    const sh = etkSayfa(ETK_YORUM, ['Zaman', 'Kayıt No', 'Etkinlik', 'Kişi', 'Tür', 'Metin']);
    if (etkYorumIdleri(sh).indexOf(id) >= 0) return { ok: true, tekrar: true };
    sh.appendRow([new Date(), id, e, k, tur, metin]);
    if (d === 'katilacak') etkSayfa(ETK_KATILIM, ['Zaman', 'Etkinlik', 'Kişi', 'Durum', 'Kaydeden']).appendRow([new Date(), e, k, 'katildi', 'kisi']);
  } finally {
    kilit.releaseLock();
  }
  return { ok: true };
}

function etkYorumVar(p) {
  const id = kayitNo(p.id);
  if (id.length < 6) return { ok: false, hata: 'kayit no gerekli' };
  return { ok: true, var: etkYorumIdleri(etkSayfa(ETK_YORUM, ['Zaman', 'Kayıt No', 'Etkinlik', 'Kişi', 'Tür', 'Metin'])).indexOf(id) >= 0 };
}

/* Yönetici: uygunsuz yorumu yayından kaldırır (satır silinmez, kayıt numarasının başına SILINDI yazılır). */
function etkYorumSil(p) {
  if (!etkYetkili(p)) return { ok: false, hata: 'yetkisiz' };
  const id = kayitNo(p.id);
  const sh = etkSayfa(ETK_YORUM, ['Zaman', 'Kayıt No', 'Etkinlik', 'Kişi', 'Tür', 'Metin']);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][1]) === id) { sh.getRange(i + 1, 2, 1, 1).setValues([['SILINDI_' + id]]); return { ok: true }; }
  }
  return { ok: false, hata: 'bulunamadi' };
}
