// Ders kartındaki "Ders sonu notu": ana eğitmen (ve yönetici) ders başladıktan sonra 1 dakikalık not bırakır;
// yönetici ve rapor izleyicisi aynı notu salt okunur görür.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  NABIZ, PLAN_ADI, YARDIMCI_SEVIYESI, type DersNotu, type DersNotuGirdi, type DersPlani, type SinifNabzi,
  type YardimciDegerlendirmesi, type YardimciGirdi, type YardimciSeviyesi,
} from "../lib/api";
import { useBaglam } from "../lib/baglam";
import type { Oturum } from "../lib/types";

export const PLAN_RENGI: Record<DersPlani, string> = {
  tamam: "bg-nane text-nane-koyu",
  kismen: "bg-[#FFF1CC] text-[#7A5500]",
  geride: "bg-mercan-acik text-mercan-yazi",
};

export function DersNotuKarti({ o }: { o: Oturum }) {
  const { api, ben } = useBaglam();
  const q = useQuery({ queryKey: ["ders-notu", o.id], queryFn: () => api.dersNotu(o.id) });
  const [form, setForm] = useState(false);
  const d = q.data;
  if (!d) return null;
  if (!d.yazabilir && !d.not) return null;
  if (d.yazabilir && !d.basladi) return null;

  if (form) return <NotFormu o={o} eski={d.not} yardimcilar={d.yardimcilar ?? []} onKapat={() => setForm(false)} />;
  if (!d.not) {
    return (
      <button onClick={() => setForm(true)}
        className="flex h-14 items-center justify-between gap-3 rounded-2xl bg-mercan px-4 text-left text-[15px] font-bold text-[#3A0A10]">
        Ders sonu notu bırak <span className="text-[13px] font-medium opacity-80">~1 dk</span>
      </button>
    );
  }
  return (
    <section className="flex flex-col gap-2 rounded-kart bg-white p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-baslik text-base font-bold">Ders sonu notu</h3>
        {d.yazabilir && <button onClick={() => setForm(true)} className="h-9 rounded-xl border border-[#D9CDC6] px-3 text-[13px] font-semibold">Düzenle</button>}
      </div>
      <NotOzeti n={d.not} />
      <YardimciOzeti y={d.yardimcilar ?? []} />
      {d.not.yazan && d.not.yazan !== ben?.ad && <span className="text-xs text-soluk">{d.not.yazan}</span>}
    </section>
  );
}

export function NotOzeti({ n }: { n: DersNotu }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        <span className={`rounded-full px-2.5 py-1 ${PLAN_RENGI[n.plan]}`}>Plana göre: {PLAN_ADI[n.plan]}</span>
        <span className="rounded-full bg-cizgi px-2.5 py-1">{NABIZ[n.nabiz].yuz} {NABIZ[n.nabiz].ad}</span>
        {n.katilim != null && <span className="rounded-full bg-cizgi px-2.5 py-1">{n.katilim} kişi</span>}
      </div>
      {n.islenen && <p className="whitespace-pre-line">{n.islenen}</p>}
      {n.dikkat && <p className="whitespace-pre-line rounded-xl bg-mercan-acik px-3 py-2 text-mercan-koyu"><strong>Dikkat: </strong>{n.dikkat}</p>}
    </div>
  );
}

/** Not özetinin altında: yardımcı mentorların katılımı ve değerlendirmesi (yardımcının kendisi görmez). */
export function YardimciOzeti({ y }: { y: YardimciDegerlendirmesi[] }) {
  const dolu = y.filter((x) => x.katildi != null);
  if (!dolu.length) return null;
  return (
    <ul className="flex flex-col gap-1.5 border-t border-cizgi pt-2">
      {dolu.map((x) => (
        <li key={x.kisi_id} className="flex flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <span className="text-sm">{x.ad}</span>
            <span className="rounded-full bg-cizgi px-2 py-0.5 font-medium">Yardımcı</span>
            {x.katildi
              ? x.seviye && <span className={`rounded-full px-2 py-0.5 ${SEVIYE_RENGI[x.seviye]}`}>{YARDIMCI_SEVIYESI[x.seviye]}</span>
              : <span className="rounded-full bg-mercan-acik px-2 py-0.5 text-mercan-yazi">Katılmadı</span>}
          </span>
          {x.yorum && <span className="whitespace-pre-line text-[13px]">{x.yorum}</span>}
        </li>
      ))}
    </ul>
  );
}

export const SEVIYE_RENGI: Record<YardimciSeviyesi, string> = {
  gelismeli: "bg-[#FFF1CC] text-[#7A5500]",
  iyi: "bg-cizgi",
  cok_iyi: "bg-nane text-nane-koyu",
};

function Secim<T extends string>({ etiket, deger, onDegis, secenekler }: {
  etiket: string; deger: T | null; onDegis: (v: T) => void; secenekler: [T, React.ReactNode][];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{etiket}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${secenekler.length}, minmax(0, 1fr))` }}>
        {secenekler.map(([v, ad]) => (
          <button key={v} type="button" aria-pressed={deger === v} onClick={() => onDegis(v)}
            className={`min-h-12 rounded-[14px] border-[1.5px] px-1.5 py-2 text-sm transition ${
              deger === v ? "border-yesil bg-nane font-bold text-nane-koyu" : "border-cizgi bg-zemin font-medium"}`}>
            {ad}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function NotFormu({ o, eski, yardimcilar, onKapat }: {
  o: Oturum; eski: DersNotu | null; yardimcilar: YardimciDegerlendirmesi[]; onKapat: () => void;
}) {
  const { api } = useBaglam();
  const qc = useQueryClient();
  const [plan, setPlan] = useState<DersPlani | null>(eski?.plan ?? null);
  const [nabiz, setNabiz] = useState<SinifNabzi | null>(eski?.nabiz ?? null);
  const [katilim, setKatilim] = useState(eski?.katilim != null ? String(eski.katilim) : "");
  const [islenen, setIslenen] = useState(eski?.islenen ?? "");
  const [dikkat, setDikkat] = useState(eski?.dikkat ?? "");
  const [yar, setYar] = useState<Record<string, { katildi: boolean | null; seviye: YardimciSeviyesi | null; yorum: string }>>(() =>
    Object.fromEntries(yardimcilar.map((y) => [y.kisi_id, { katildi: y.katildi, seviye: y.seviye, yorum: y.yorum ?? "" }])));
  const [bekliyor, setBekliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  async function kaydet(e: React.FormEvent) {
    e.preventDefault();
    if (!plan || !nabiz) { setHata("Plan durumunu ve sınıfın durumunu seç."); return; }
    const k = katilim.trim() ? Number(katilim) : null;
    if (k != null && (!Number.isInteger(k) || k < 0)) { setHata("Katılım bir sayı olmalı."); return; }
    const eksik = yardimcilar.find((y) => yar[y.kisi_id]?.katildi == null);
    if (eksik) { setHata(`${eksik.ad} derse katıldı mı, seç.`); return; }
    const yGirdi: YardimciGirdi[] = yardimcilar.map((y) => {
      const v = yar[y.kisi_id];
      return { kisi_id: y.kisi_id, katildi: v.katildi!, seviye: v.katildi ? v.seviye : null, yorum: v.yorum.trim() };
    });
    setBekliyor(true);
    setHata(null);
    try {
      const n: DersNotuGirdi = { plan, nabiz, katilim: k, islenen: islenen.trim(), dikkat: dikkat.trim(),
        yardimcilar: yardimcilar.length ? yGirdi : undefined };
      await api.dersNotuKaydet(o.id, n);
      await Promise.all([qc.invalidateQueries({ queryKey: ["ders-notu", o.id] }), qc.invalidateQueries({ queryKey: ["ders-notlari-hafta"] })]);
      onKapat();
    } catch (err) {
      setHata(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setBekliyor(false);
    }
  }

  const alan = "w-full rounded-xl border-[1.5px] border-cizgi bg-zemin px-3 py-2.5 text-base outline-none focus:border-yesil";
  return (
    <form onSubmit={kaydet} className="flex flex-col gap-4 rounded-kart bg-white p-4">
      <h3 className="font-baslik text-lg font-bold">Ders sonu notu</h3>
      <Secim etiket="Plana göre" deger={plan} onDegis={setPlan}
        secenekler={(Object.keys(PLAN_ADI) as DersPlani[]).map((p) => [p, PLAN_ADI[p]])} />
      <Secim etiket="Sınıfın durumu" deger={nabiz} onDegis={setNabiz}
        secenekler={(Object.keys(NABIZ) as SinifNabzi[]).map((v) => [v, <><span className="block text-xl leading-tight">{NABIZ[v].yuz}</span>{NABIZ[v].ad}</>])} />
      <label className="flex flex-col gap-2 text-sm font-semibold">
        <span>Katılım <span className="font-normal text-soluk">· isteğe bağlı, yaklaşık</span></span>
        <input inputMode="numeric" value={katilim} onChange={(e) => setKatilim(e.target.value.replace(/\D/g, ""))} className={`${alan} max-w-[8rem]`} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold">
        Ders nasıl geçti?
        <textarea rows={3} value={islenen} onChange={(e) => setIslenen(e.target.value)} maxLength={2000}
          placeholder="Kendi cümlelerinle kısaca özetle" className={`${alan} font-normal`} />
      </label>
      <label className="flex flex-col gap-2 text-sm font-semibold">
        <span>Dikkat gerektiren <span className="font-normal text-soluk">· isteğe bağlı, raporda en üstte çıkar</span></span>
        <textarea rows={2} value={dikkat} onChange={(e) => setDikkat(e.target.value)} maxLength={2000}
          placeholder="Öğrenci, teknik sorun, materyal eksiği…" className={`${alan} font-normal`} />
      </label>
      {yardimcilar.map((y) => {
        const v = yar[y.kisi_id] ?? { katildi: null, seviye: null, yorum: "" };
        const degis = (d: Partial<typeof v>) => setYar({ ...yar, [y.kisi_id]: { ...v, ...d } });
        return (
          <div key={y.kisi_id} className="flex flex-col gap-3 rounded-2xl bg-zemin p-3">
            <div>
              <h4 className="text-sm font-bold">Yardımcı mentor: {y.ad}</h4>
              <p className="text-xs text-soluk">Bunu yalnızca sen ve program sorumluları görür, {y.ad.split(" ")[0]} görmez.</p>
            </div>
            <Secim<"evet" | "hayir"> etiket="Derse katıldı mı?" deger={v.katildi == null ? null : v.katildi ? "evet" : "hayir"}
              onDegis={(x) => degis({ katildi: x === "evet" })} secenekler={[["evet", "Katıldı"], ["hayir", "Katılmadı"]]} />
            {v.katildi && (
              <>
                <Secim etiket="Katkısı nasıldı?" deger={v.seviye} onDegis={(x) => degis({ seviye: x })}
                  secenekler={(Object.keys(YARDIMCI_SEVIYESI) as YardimciSeviyesi[]).map((s) => [s, YARDIMCI_SEVIYESI[s]])} />
                <label className="flex flex-col gap-2 text-sm font-semibold">
                  <span>Kısa yorum <span className="font-normal text-soluk">· isteğe bağlı</span></span>
                  <input value={v.yorum} onChange={(e) => degis({ yorum: e.target.value })} maxLength={1000}
                    placeholder="Soruları topladı, breakout odalarını yönetti…" className={`${alan} bg-white font-normal`} />
                </label>
              </>
            )}
          </div>
        );
      })}
      {hata && <p role="alert" className="text-sm text-mercan-yazi">{hata}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onKapat} className="h-11 rounded-[14px] border border-[#D9CDC6] text-sm font-semibold">Vazgeç</button>
        <button type="submit" disabled={bekliyor} className="h-11 rounded-[14px] bg-yesil text-sm font-bold text-white disabled:opacity-50">
          {bekliyor ? "Bekle…" : "Kaydet"}
        </button>
      </div>
    </form>
  );
}
