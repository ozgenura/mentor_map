// İlan linkinden başlık çıkarma (Deno edge function ve web ortak; saf fonksiyonlar, ağ yok).
// Atilla Hoca yalnızca linki yapıştırır; sayfanın og:title / <title> bilgisinden okunur bir başlık üretilir.
// Sayfa okunamazsa (LinkedIn giriş duvarı, zaman aşımı) linkin kendisinden yedek başlık çıkarılır.

const VARLIK: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML varlıklarını çözer; LinkedIn gibi iki kez kodlanmış metin (&amp;amp;) için birkaç tur döner. */
export function varlikCoz(s: string): string {
  for (let i = 0; i < 3; i++) {
    const c = varlikCozTek(s);
    if (c === s) break;
    s = c;
  }
  return s;
}

function varlikCozTek(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k: string) => {
    if (k[0] === "#") {
      const n = k[1].toLowerCase() === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return VARLIK[k.toLowerCase()] ?? m;
  });
}

function meta(html: string, ad: string): string | null {
  // <meta property="og:title" content="..."> ve ters sıralı öznitelikler
  // İçerik kendi tırnağıyla kapanır: çift tırnaklı değerde tek tırnak (L'Oréal) olabilir.
  const a = new RegExp(`<meta[^>]+(?:property|name)=["']${ad}["'][^>]*content=("([^"]*)"|'([^']*)')`, "i").exec(html);
  const b = new RegExp(`<meta[^>]+content=("([^"]*)"|'([^']*)')[^>]*(?:property|name)=["']${ad}["']`, "i").exec(html);
  const m = a ?? b;
  return m ? (m[2] ?? m[3] ?? null) : null;
}

/** Giriş / kayıt duvarı başlıkları ilan başlığı sayılmaz. */
function duvarMi(t: string): boolean {
  return /^(linkedin|sign ?in|sign ?up|log ?in|giriş yap|oturum aç|kaydol|join linkedin)\b|security verification|access denied|just a moment/i.test(t);
}

export function basligiTemizle(ham: string, linkedin = false): string {
  let t = varlikCoz(ham).replace(/\s+/g, " ").trim();
  // Sondaki site adı: "… | LinkedIn" (dikey çizgiden sonrası hep), "… - Kariyer.net" (tireden sonra yalnızca site adıysa)
  t = t.replace(/\s+\|\s+[^|]{2,30}$/, "")
    .replace(/\s+[–—-]\s+(linkedin|indeed|glassdoor|youthall|secretcv|kariyer\.net|eleman\.net|[\w-]+\.(com|net|org|io)(\.tr)?)$/i, "")
    .trim();
  // LinkedIn iş ilanı: "Acme hiring Junior Data Analyst in Istanbul, Türkiye" → "Junior Data Analyst · Acme"
  const m = /^(.+?) hiring (.+?)(?: in [^|]+)?$/i.exec(t);
  if (m) t = `${m[2].trim()} · ${m[1].trim()}`;
  else if (linkedin) {
    // "Data & Analytics Manager at L'Oréal — Istanbul, Türkiye" → "Data & Analytics Manager · L'Oréal"
    const a = /^(.+) at (.+?)(?:\s+[—–]\s+.+)?$/.exec(t);
    if (a) t = `${a[1].trim()} · ${a[2].trim()}`;
  }
  return t.length > 160 ? `${t.slice(0, 157).trimEnd()}…` : t;
}

/** HTML'den başlık; bulunamazsa ya da giriş duvarıysa null. */
export function htmldenBaslik(html: string, link = ""): string | null {
  const ham = meta(html, "og:title") ?? meta(html, "twitter:title") ?? /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? null;
  if (!ham) return null;
  let linkedin = false;
  try { linkedin = /(^|\.)linkedin\.com$/.test(new URL(link).hostname); } catch { /* link verilmedi */ }
  const t = basligiTemizle(ham, linkedin);
  return t && !duvarMi(t) ? t : null;
}

const buyukHarf = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_, b: string, h: string) => b + h.toLocaleUpperCase("tr"));

/** Sayfa okunamadığında linkten yedek başlık. */
export function linktenBaslik(link: string): string {
  let u: URL;
  try { u = new URL(link); } catch { return "İlan"; }
  const host = u.hostname.replace(/^www\.|^[a-z]{2}\./, "");
  if (/(^|\.)linkedin\.com$/.test(host)) {
    // /jobs/view/junior-data-analyst-at-acme-4012345678
    const slug = /\/jobs\/view\/([a-z0-9-]+?)-\d{6,}\/?$/i.exec(u.pathname)?.[1];
    if (slug) {
      const [rol, sirket] = slug.split(/-at-/);
      const kelime = (s: string) => buyukHarf(s.replace(/-/g, " "));
      return sirket ? `${kelime(rol)} · ${kelime(sirket)}` : kelime(rol);
    }
    if (/^\/(jobs|comm\/jobs)/.test(u.pathname)) return "LinkedIn iş ilanı";
    return "LinkedIn paylaşımı";
  }
  return `${host} ilanı`;
}

/** Sunucunun çekmesine izin verilen link: https, alan adı (IP değil), yerel ağ adı değil. */
export function cekilebilirMi(link: string): boolean {
  let u: URL;
  try { u = new URL(link); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|corp|supabase\.co|supabase\.in)$/.test(h);
}
