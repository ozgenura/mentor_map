// Rapor sekmesinin ek görünümleri: yardımcı mentor özeti ve kullanım (recency / frequency).
// Yalnızca yönetici ve rapor izleyicisi (ör. Atilla Hoca) görür.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SEVIYE_RENGI } from "../components/DersNotu";
import { Bos, Ikon, Segment } from "../components/ui";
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
        <span className="text-xs text-soluk">Programa asistan olarak atanan kişiler. Ana eğitmen ders sonu notunda değerlendirir; asistan görmez.</span>
      </div>
      {q.isLoading ? <Bos>Yükleniyor…</Bos>
        : q.isError ? <Bos>Yüklenemedi: {(q.error as Error).message}</Bos>
        : !liste.length ? <Bos>Bu dönemde asistanı olan programda not alınan ders yok.</Bos>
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
type Grup = "aktif" | "ara" | "kopuk" | "hic" | "eposta";
const GRUP: Record<Grup, { ad: string; aciklama: string; renk: string; nokta: string }> = {
  aktif: { ad: "Aktif", aciklama: "son 7 günde açtı", renk: "bg-nane text-nane-koyu", nokta: "#0B5A3E" },
  ara: { ad: "Ara sıra", aciklama: "8–21 gün önce açtı", renk: "bg-[#FFF1CC] text-[#7A5500]", nokta: "#D9A300" },
  kopuk: { ad: "Kopuk", aciklama: "21 günden uzun süredir açmadı", renk: "bg-mercan-acik text-mercan-yazi", nokta: "#F08891" },
  hic: { ad: "Hiç açmadı", aciklama: "takip başladığından beri giriş yok", renk: "bg-cizgi text-[#4A3A36]", nokta: "#8F807A" },
  eposta: { ad: "E-posta adresi yok", aciklama: "şablonda e-postası girilmemiş, giriş yapamaz", renk: "bg-cizgi text-[#4A3A36]", nokta: "#D9CDC6" },
};

export function grubu(k: Pick<KullanimKisisi, "r" | "eposta_yok">): Grup {
  if (k.eposta_yok) return "eposta";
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
  const [acik, setAcik] = useState<Set<Grup>>(new Set());
  if (q.isLoading) return <Bos>Yükleniyor…</Bos>;
  if (q.isError || !q.data) return <Bos>Yüklenemedi: {(q.error as Error)?.message}</Bos>;
  const r = q.data;
  const kisiler = r.kisiler.filter((k) => k.rol !== "yonetici");
  const girebilen = kisiler.filter((k) => !k.eposta_yok);
  const yedi = girebilen.filter((k) => k.r != null && k.r < 7).length;
  const basladi = r.pencere > 0;
  const degis = (g: Grup) => {
    const y = new Set(acik);
    if (y.has(g)) y.delete(g); else y.add(g);
    setAcik(y);
  };
  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-kart bg-white p-4">
        {basladi ? (
          <>
            <span className="block font-baslik text-[26px] font-bold leading-tight tabular-nums">{yedi} / {girebilen.length}</span>
            <span className="text-sm">eğitmen son 7 günde uygulamayı açtı</span>
          </>
        ) : <span className="text-sm font-semibold">Takip {kisaTarih(r.baslangic)} tarihinde başlıyor.</span>}
        <p className="mt-2 text-xs text-soluk">
          İstatistikler {kisaTarih(r.baslangic)} tarihinden itibaren sayılır. R: son açılıştan bu yana geçen gün.
          F: son {Math.max(r.pencere, 1)} günde uygulamayı açtığı gün sayısı. Gruba dokununca kişiler açılır.
        </p>
      </section>
      {(Object.keys(GRUP) as Grup[]).map((g) => {
        const liste = kisiler.filter((k) => grubu(k) === g);
        if (g === "eposta" && !liste.length) return null;
        const a = acik.has(g);
        return (
          <section key={g} className="overflow-hidden rounded-kart bg-white">
            <button onClick={() => degis(g)} aria-expanded={a} disabled={!liste.length}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left disabled:cursor-default">
              <i className="h-3 w-3 shrink-0 rounded-full" style={{ background: GRUP[g].nokta }} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">{GRUP[g].ad}</span>
                <span className="text-xs text-soluk">{GRUP[g].aciklama}</span>
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${liste.length ? GRUP[g].renk : "bg-zemin text-soluk"}`}>{liste.length}</span>
              <Ikon ad="sag" boyut={18} className={`shrink-0 text-soluk transition ${a ? "rotate-90" : ""} ${liste.length ? "" : "opacity-0"}`} />
            </button>
            {a && liste.length > 0 && (
              g === "eposta" ? (
                <div className="border-t border-cizgi px-4 py-3 text-sm">
                  <p className="mb-2 text-xs text-soluk">Bu kişiler uygulamaya giriş yapamaz. Program şablonunda (Eğitmenler sekmesi) gerçek e-posta adresi girilince listeye katılırlar.</p>
                  <ul className="flex flex-wrap gap-1.5">{liste.map((k) => <li key={k.id} className="rounded-full bg-zemin px-2.5 py-1 font-medium">{k.ad}</li>)}</ul>
                </div>
              ) : (
                <>
                  <div className="hidden grid-cols-[minmax(0,1.6fr)_7rem_7.5rem_minmax(0,1.4fr)_6rem] gap-3 border-y border-cizgi bg-zemin/60 px-4 py-2 text-xs font-semibold text-soluk sm:grid">
                    <span>Eğitmen</span><span>Son açılış (R)</span><span>{Math.max(r.pencere, 1)} gün (F)</span><span>Bağlantılar</span><span className="text-right">Ders ±28 gün</span>
                  </div>
                  <ul className="divide-y divide-cizgi border-t border-cizgi sm:border-t-0">
                    {liste.map((k) => <KullanimSatiri key={k.id} k={k} pencere={Math.max(r.pencere, 1)} />)}
                  </ul>
                </>
              )
            )}
          </section>
        );
      })}
    </div>
  );
}

function KullanimSatiri({ k, pencere }: { k: KullanimKisisi; pencere: number }) {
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
        <span className="sm:text-sm sm:text-murekkep"><F n={k.f28} pencere={pencere} /> <span className="sm:hidden">{pencere} günde</span></span>
        <span className="flex flex-wrap gap-1">
          {etiketler.length ? etiketler.map((e) => <span key={e} className="rounded-full bg-zemin px-2 py-0.5 text-[11px] font-medium text-murekkep">{e}</span>)
            : <span className="text-[11px]">—</span>}
        </span>
        <span className="sm:text-right sm:text-sm sm:text-murekkep">{k.ders28}<span className="sm:hidden"> ders (±28 gün)</span></span>
      </span>
    </li>
  );
}

function F({ n, pencere }: { n: number; pencere: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      <span className="inline-block h-1.5 w-12 overflow-hidden rounded-full bg-ray align-middle">
        <i className="block h-full bg-yesil" style={{ width: `${Math.min(100, (n / pencere) * 100)}%` }} />
      </span>
      {n} gün
    </span>
  );
}
