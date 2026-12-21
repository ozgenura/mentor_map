// İlanlar: Atilla Hoca (ve yönetici) iş / staj ilanı linki paylaşır; tüm eğitmenlere bildirim gider.
// Eğitmenler ilanı açar ya da tek dokunuşla "başlık + link" metnini kopyalayıp öğrencilerine iletir.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { SayfaUstu } from "../components/Kabuk";
import { Baslik, BootcampEtiketi, Bos, Ikon, Kart } from "../components/ui";
import type { Ilan } from "../lib/api";
import { useBaglam } from "../lib/baglam";
import { bugunTR, gorece } from "../lib/time";

const SON_GORULME = "mm-ilan-son-gorulme";
function sonGorulme(): number {
  try { return Number(localStorage.getItem(SON_GORULME)) || 0; } catch { return 0; }
}
function goruldu() {
  try { localStorage.setItem(SON_GORULME, String(Date.now())); } catch { /* yoksay */ }
}

function useIlanlar() {
  const { api, ilanlar } = useBaglam();
  return useQuery({ queryKey: ["ilanlar"], queryFn: api.ilanlar, enabled: ilanlar.acik, refetchInterval: 10 * 60_000 });
}

const sonTarih = (ymd: string) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${ymd}T12:00:00Z`));

export function Ilanlar() {
  const { api, ilanlar } = useBaglam();
  const q = useIlanlar();
  const herkese = useQuery({ queryKey: ["ozellik-herkese", "ilanlar"], queryFn: () => api.ozellikHerkeseAcik("ilanlar"), staleTime: 10 * 60_000 });
  const [ilk] = useState(sonGorulme);
  useEffect(goruldu, []);
  const [form, setForm] = useState(false);
  const liste = q.data ?? [];
  return (
    <>
      <SayfaUstu baslik="İlanlar"
        ust={herkese.data === false ? <span className="rounded bg-mercan-zemin px-1.5 py-0.5 font-semibold text-mercan-koyu">Önizleme · eğitmenler henüz görmüyor</span> : "Öğrencilerinle paylaşabileceğin iş ve staj ilanları"}
        sag={ilanlar.yazabilir && !form && (
          <button onClick={() => setForm(true)} className="flex h-11 items-center gap-2 rounded-2xl bg-yesil px-4 text-sm font-bold text-white">
            <Ikon ad="arti" boyut={18} /> İlan paylaş
          </button>
        )} />
      <div className="flex max-w-3xl flex-col gap-3 px-3 pb-6 pt-4 lg:px-10">
        {form && <IlanFormu onKapat={() => setForm(false)} />}
        {q.isLoading ? <Bos>Yükleniyor…</Bos>
          : q.isError ? <Bos>İlanlar yüklenemedi: {(q.error as Error).message}</Bos>
          : !liste.length ? <Bos>Şu an yayında ilan yok. Yeni ilan paylaşılınca bildirim gelir.</Bos>
          : liste.map((i) => <IlanKarti key={i.id} i={i} yeni={Date.parse(i.olusturma) > ilk} />)}
      </div>
    </>
  );
}

export function IlanKarti({ i, yeni = false, kompakt = false }: { i: Ilan; yeni?: boolean; kompakt?: boolean }) {
  const { api } = useBaglam();
  const qc = useQueryClient();
  const [kopyalandi, setKopyalandi] = useState(false);
  async function kopyala() {
    const metin = `${i.baslik}\n${i.aciklama ? `${i.aciklama}\n` : ""}${i.link}`;
    try {
      await navigator.clipboard.writeText(metin);
      setKopyalandi(true);
      setTimeout(() => setKopyalandi(false), 2000);
    } catch { /* pano kapalı: link açılarak paylaşılabilir */ }
  }
  async function sil() {
    if (!confirm("Bu ilan listeden kaldırılsın mı?")) return;
    try {
      await api.ilanSil(i.id);
      await qc.invalidateQueries({ queryKey: ["ilanlar"] });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Kaldırılamadı.");
    }
  }
  let alan = "";
  try { alan = new URL(i.link).hostname.replace(/^www\./, ""); } catch { /* geçersiz link sunucuda reddedilir */ }
  return (
    <article className={`flex flex-col gap-2 ${kompakt ? "px-4 py-3.5" : "rounded-kart bg-white p-4"}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-soluk">
        {i.kod && i.renk && <BootcampEtiketi kod={i.kod} renk={i.renk} />}
        {yeni && <span className="rounded-full bg-mercan px-2 py-0.5 font-bold text-[#3A0A10]">Yeni</span>}
        <span>{gorece(i.olusturma)}{i.yazan ? ` · ${i.yazan}` : ""}</span>
        {i.bitis && <span className={i.bitis <= bugunTR() ? "font-semibold text-mercan-yazi" : ""}>Son başvuru {sonTarih(i.bitis)}</span>}
      </div>
      <h3 className="font-baslik text-[17px] font-bold leading-snug">{i.baslik}</h3>
      {i.aciklama && !kompakt && <p className="whitespace-pre-line text-sm">{i.aciklama}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <a href={i.link} target="_blank" rel="noopener noreferrer"
          className="flex h-10 items-center gap-1.5 rounded-xl bg-yesil px-3.5 text-[13px] font-bold text-white">
          <Ikon ad="link" boyut={16} /> İlanı aç{alan && <span className="font-medium opacity-80">· {alan}</span>}
        </a>
        <button onClick={kopyala} className="flex h-10 items-center gap-1.5 rounded-xl border border-[#D9CDC6] bg-white px-3.5 text-[13px] font-semibold">
          <Ikon ad="kopyala" boyut={16} /> {kopyalandi ? "Kopyalandı" : kompakt ? "Kopyala" : "Paylaşmak için kopyala"}
        </button>
        {i.silebilir && !kompakt && (
          <button onClick={sil} className="ml-auto h-10 rounded-xl px-2 text-[13px] font-semibold text-soluk underline">Kaldır</button>
        )}
      </div>
    </article>
  );
}

function IlanFormu({ onKapat }: { onKapat: () => void }) {
  const { api, tum } = useBaglam();
  const qc = useQueryClient();
  const programlar = useMemo(() => {
    const m = new Map<string, { id: string; kod: string; ad: string }>();
    for (const o of tum) if (o.kisa_kod !== "Genel") m.set(o.bootcamp_id, { id: o.bootcamp_id, kod: o.kisa_kod, ad: o.bootcamp_ad });
    return [...m.values()].sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  }, [tum]);
  const [baslik, setBaslik] = useState("");
  const [link, setLink] = useState("");
  const [aciklama, setAciklama] = useState("");
  const [program, setProgram] = useState("");
  const [bitis, setBitis] = useState("");
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  async function gonder(e: React.FormEvent) {
    e.preventDefault();
    const l = link.trim();
    if (!baslik.trim()) { setHata("Başlık yaz (ör. Junior Data Analyst · Şirket adı)."); return; }
    if (!/^https:\/\/\S+$/.test(l)) { setHata("Link https:// ile başlamalı."); return; }
    setBekliyor(true);
    setHata(null);
    try {
      await api.ilanEkle({ baslik: baslik.trim(), link: l, aciklama: aciklama.trim(), bootcamp_id: program || null, bitis: bitis || null });
      await qc.invalidateQueries({ queryKey: ["ilanlar"] });
      onKapat();
    } catch (err) {
      setHata(err instanceof Error ? err.message : "Paylaşılamadı.");
    } finally {
      setBekliyor(false);
    }
  }

  const alan = "w-full rounded-xl border-[1.5px] border-cizgi bg-zemin px-3 py-2.5 text-base font-normal outline-none focus:border-yesil";
  return (
    <form onSubmit={gonder} className="flex flex-col gap-4 rounded-kart bg-white p-4">
      <div>
        <h2 className="font-baslik text-lg font-bold">Yeni ilan</h2>
        <p className="text-xs text-soluk">Paylaşınca tüm eğitmenlere bildirim gider.</p>
      </div>
      <label className="flex flex-col gap-2 text-sm font-semibold">
        İlan linki
        <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.linkedin.com/jobs/view/…" className={alan} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold">
        Başlık
        <input value={baslik} onChange={(e) => setBaslik(e.target.value)} maxLength={200} placeholder="Junior Data Analyst · Şirket adı" className={alan} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold">
        <span>Kısa not <span className="font-normal text-soluk">· isteğe bağlı</span></span>
        <textarea rows={2} value={aciklama} onChange={(e) => setAciklama(e.target.value)} maxLength={1000}
          placeholder="Kimlere uygun, nelere dikkat etsinler…" className={alan} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-2 text-sm font-semibold">
          <span>Program <span className="font-normal text-soluk">· isteğe bağlı</span></span>
          <select value={program} onChange={(e) => setProgram(e.target.value)} className={alan}>
            <option value="">Tüm programlar</option>
            {programlar.map((p) => <option key={p.id} value={p.id}>{p.kod} · {p.ad}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          <span>Son başvuru <span className="font-normal text-soluk">· isteğe bağlı</span></span>
          <input type="date" min={bugunTR()} value={bitis} onChange={(e) => setBitis(e.target.value)} className={alan} />
        </label>
      </div>
      {hata && <p role="alert" className="text-sm text-mercan-yazi">{hata}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onKapat} className="h-11 rounded-[14px] border border-[#D9CDC6] text-sm font-semibold">Vazgeç</button>
        <button type="submit" disabled={bekliyor} className="h-11 rounded-[14px] bg-yesil text-sm font-bold text-white disabled:opacity-50">
          {bekliyor ? "Bekle…" : "Paylaş"}
        </button>
      </div>
    </form>
  );
}

/** Bugün ekranı: en yeni 2 ilan ve "Tümü". İlan yoksa yazara paylaş düğmesi, diğerlerine hiçbir şey. */
export function IlanlarOzeti() {
  const { ilanlar, git } = useBaglam();
  const q = useIlanlar();
  if (!ilanlar.acik) return null;
  const liste = q.data ?? [];
  if (!liste.length && !ilanlar.yazabilir) return null;
  const ilk = sonGorulme();
  const yeni = liste.filter((i) => Date.parse(i.olusturma) > ilk).length;
  return (
    <section className="flex flex-col gap-2.5 px-2 lg:px-0">
      <Baslik sag={<button onClick={() => git("ilanlar")} className="text-[13px] font-semibold underline">{liste.length ? "Tümü" : "İlan paylaş"}</button>}>
        İlanlar {yeni > 0 && <span className="rounded-full bg-mercan px-2 py-0.5 text-xs font-bold text-[#3A0A10]">{yeni} yeni</span>}
      </Baslik>
      {liste.length ? (
        <Kart className="divide-y divide-cizgi">
          {liste.slice(0, 2).map((i) => <IlanKarti key={i.id} i={i} kompakt yeni={Date.parse(i.olusturma) > ilk} />)}
        </Kart>
      ) : <Bos>Henüz ilan yok.</Bos>}
    </section>
  );
}
