// Rapor sekmesinin ek görünümleri: yardımcı mentor özeti ve kullanım (recency / frequency).
// Yalnızca yönetici ve rapor izleyicisi (ör. Atilla Hoca) görür.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SEVIYE_RENGI } from "../components/DersNotu";
import { Bos, Segment } from "../components/ui";
import { YARDIMCI_SEVIYESI, type KullanimKisisi, type YardimciOzeti, type YardimciSeviyesi } from "../lib/api";
import { useBaglam } from "../lib/baglam";
import { bugunTR, gunEkle } from "../lib/time";

const kisaTarih = (ymd: string) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${ymd}T12:00:00Z`));

// ---------------------------------------------------------------- yardımcılar
export function Yardimcilar() {
  const { api } = useBaglam();
  const [gun, setGun] = useState<"30" | "90">("30");
  const bas = gunEkle(bugunTR(), -Number(gun) + 1);
  const q = useQuery({ queryKey: ["yardimci-ozeti", bas], queryFn: () => api.yardimciOzeti(bas) });
  const liste = q.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segment<"30" | "90"> etiket="Dönem" kucuk deger={gun} onDegis={setGun} secenekler={[["30", "Son 30 gün"], ["90", "Son 90 gün"]]} />
        <span className="text-xs text-soluk">Ana eğitmen ders sonu notunda değerlendirir; yardımcı görmez.</span>
      </div>
      {q.isLoading ? <Bos>Yükleniyor…</Bos>
        : q.isError ? <Bos>Yüklenemedi: {(q.error as Error).message}</Bos>
        : !liste.length ? <Bos>Bu dönemde yardımcı mentorlu ders yok.</Bos>
        : <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{liste.map((y) => <YardimciKarti key={y.kisi_id} y={y} />)}</div>}
    </div>
  );
}

function YardimciKarti({ y }: { y: YardimciOzeti }) {
  const [hepsi, setHepsi] = useState(false);
  const bekleyen = y.ders - y.degerlendirilen;
  const seviyeler = (Object.keys(YARDIMCI_SEVIYESI) as YardimciSeviyesi[]).filter((s) => y[s] > 0);
  const yorumlar = hepsi ? y.yorumlar : y.yorumlar.slice(0, 3);
  return (
    <section className="flex flex-col gap-3 rounded-kart bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-baslik text-base font-bold">{y.ad}</h3>
        <span className="text-xs text-soluk">{y.programlar.join(", ")}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Kutu n={y.ders} ad="ders" />
        <Kutu n={y.katildi} ad="katıldı" />
        <Kutu n={y.katilmadi} ad="katılmadı" vurgu={y.katilmadi > 0} />
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        {seviyeler.map((s) => <span key={s} className={`rounded-full px-2.5 py-1 ${SEVIYE_RENGI[s]}`}>{YARDIMCI_SEVIYESI[s]} · {y[s]}</span>)}
        {bekleyen > 0 && <span className="rounded-full border border-dashed border-[#D9CDC6] px-2.5 py-1 font-medium text-soluk">{bekleyen} ders değerlendirilmedi</span>}
      </div>
      {y.yorumlar.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-cizgi pt-3 text-sm">
          {yorumlar.map((c, i) => (
            <li key={i} className="flex flex-col gap-0.5">
              <span className="text-xs text-soluk">{kisaTarih(c.tarih)} · {c.kod} · {c.konu}{c.yazan ? ` · ${c.yazan}` : ""}</span>
              <span>{!c.katildi && <strong className="text-mercan-yazi">Katılmadı. </strong>}{c.yorum}</span>
            </li>
          ))}
          {y.yorumlar.length > 3 && (
            <button onClick={() => setHepsi(!hepsi)} className="self-start text-[13px] font-semibold underline">
              {hepsi ? "Daha az" : `Tüm yorumlar (${y.yorumlar.length})`}
            </button>
          )}
        </ul>
      )}
    </section>
  );
}

function Kutu({ n, ad, vurgu = false }: { n: number; ad: string; vurgu?: boolean }) {
  return (
    <div className={`rounded-xl px-2 py-2 ${vurgu ? "bg-mercan-acik text-mercan-koyu" : "bg-zemin"}`}>
      <span className="block font-baslik text-xl font-bold tabular-nums">{n}</span>
      <span className="text-xs opacity-80">{ad}</span>
    </div>
  );
}

// ---------------------------------------------------------------- kullanım
type Grup = "aktif" | "ara" | "kopuk" | "hic";
const GRUP: Record<Grup, { ad: string; aciklama: string; renk: string }> = {
  aktif: { ad: "Aktif", aciklama: "son 7 günde açtı", renk: "bg-nane text-nane-koyu" },
  ara: { ad: "Ara sıra", aciklama: "8–21 gün önce", renk: "bg-[#FFF1CC] text-[#7A5500]" },
  kopuk: { ad: "Kopuk", aciklama: "21 günden uzun", renk: "bg-mercan-acik text-mercan-yazi" },
  hic: { ad: "Hiç açmadı", aciklama: "henüz giriş yok", renk: "bg-cizgi text-[#4A3A36]" },
};

export function grubu(k: Pick<KullanimKisisi, "r">): Grup {
  if (k.r == null) return "hic";
  return k.r <= 7 ? "aktif" : k.r <= 21 ? "ara" : "kopuk";
}

function sonAcilis(r: number | null): string {
  if (r == null) return "Hiç açmadı";
  return r === 0 ? "Bugün" : r === 1 ? "Dün" : `${r} gün önce`;
}

/** Takvim uygulaması akışı son 3 günde çektiyse abonelik canlı sayılır. */
function takvimCanli(t: string | null): boolean {
  return !!t && Date.now() - Date.parse(t) < 3 * 864e5;
}

export function Kullanim() {
  const { api } = useBaglam();
  const q = useQuery({ queryKey: ["kullanim-raporu"], queryFn: api.kullanimRaporu });
  const [grup, setGrup] = useState<Grup | null>(null);
  if (q.isLoading) return <Bos>Yükleniyor…</Bos>;
  if (q.isError || !q.data) return <Bos>Yüklenemedi: {(q.error as Error)?.message}</Bos>;
  const kisiler = q.data.kisiler.filter((k) => k.rol !== "yonetici");
  const sayi = (g: Grup) => kisiler.filter((k) => grubu(k) === g).length;
  const gorunen = grup ? kisiler.filter((k) => grubu(k) === grup) : kisiler;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(GRUP) as Grup[]).map((g) => (
          <button key={g} onClick={() => setGrup(grup === g ? null : g)} aria-pressed={grup === g}
            className={`rounded-2xl px-3.5 py-3 text-left transition ${grup === g ? "ring-2 ring-yesil" : ""} ${g === "kopuk" && sayi(g) ? GRUP.kopuk.renk : "bg-white"}`}>
            <span className="block font-baslik text-[26px] font-bold leading-tight tabular-nums">{sayi(g)}</span>
            <span className="text-[13px] font-semibold">{GRUP[g].ad}</span>
            <span className="block text-xs opacity-70">{GRUP[g].aciklama}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-soluk">
        R: son açılıştan bu yana geçen gün. F: son 28 günde uygulamayı açtığı gün sayısı.
        Günlük takip {q.data.baslangic ? kisaTarih(q.data.baslangic) : "bugün"} tarihinde başladı; öncesi için yalnızca son giriş tarihi var.
      </p>
      <section className="overflow-hidden rounded-kart bg-white">
        <div className="hidden grid-cols-[minmax(0,1.6fr)_7rem_7.5rem_minmax(0,1.4fr)_6rem] gap-3 border-b border-cizgi px-4 py-2.5 text-xs font-semibold text-soluk sm:grid">
          <span>Eğitmen</span><span>Son açılış (R)</span><span>28 gün (F)</span><span>Bağlantılar</span><span className="text-right">Ders ±28 gün</span>
        </div>
        <ul className="divide-y divide-cizgi">
          {gorunen.map((k) => <KullanimSatiri key={k.id} k={k} />)}
        </ul>
        {!gorunen.length && <p className="px-4 py-6 text-center text-sm text-soluk">Bu grupta kimse yok.</p>}
      </section>
    </div>
  );
}

function KullanimSatiri({ k }: { k: KullanimKisisi }) {
  const g = grubu(k);
  const etiketler = [k.bildirim && "Bildirim açık", takvimCanli(k.takvim_son) && "Takvim bağlı"].filter(Boolean) as string[];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1.6fr)_7rem_7.5rem_minmax(0,1.4fr)_6rem] sm:items-center">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-semibold">{k.ad}</span>
        {k.dis && <span className="shrink-0 rounded bg-cizgi px-1.5 text-[11px]">dış</span>}
      </span>
      <span className="sm:order-none">
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${GRUP[g].renk}`}>{sonAcilis(k.r)}</span>
      </span>
      <span className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-soluk sm:contents">
        <span className="sm:text-sm sm:text-murekkep"><F n={k.f28} /> <span className="sm:hidden">28 günde</span></span>
        <span className="flex flex-wrap gap-1">
          {etiketler.length ? etiketler.map((e) => <span key={e} className="rounded-full bg-zemin px-2 py-0.5 text-[11px] font-medium text-murekkep">{e}</span>)
            : <span className="text-[11px]">—</span>}
        </span>
        <span className="sm:text-right sm:text-sm sm:text-murekkep">{k.ders28}<span className="sm:hidden"> ders (±28 gün)</span></span>
      </span>
    </li>
  );
}

function F({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      <span className="inline-block h-1.5 w-12 overflow-hidden rounded-full bg-ray align-middle">
        <i className="block h-full bg-yesil" style={{ width: `${Math.min(100, (n / 28) * 100 * 2)}%` }} />
      </span>
      {n} gün
    </span>
  );
}
