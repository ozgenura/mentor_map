// İlan önizleme: ilan paylaşabilen kişi linki yapıştırınca sayfanın başlığını okur.
//   POST { link } (Authorization: kullanıcı oturumu) -> { baslik, kaynak: "sayfa" | "link" }
// Yalnızca ilan yazarı çağırabilir (ilanlar_durumu().yazabilir). Yalnızca https ve herkese açık alan adları;
// yönlendirmeler elle, en fazla 3 kez ve her adımda yeniden denetlenir; 6 sn ve 512 KB sınırı.

import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { cekilebilirMi, htmldenBaslik, linktenBaslik } from "../_shared/ilan.ts";

const IZINLI = ["https://mentor-map.oac.workers.dev", "http://localhost:5173"];
const SINIR = 512 * 1024;

async function sayfaBasligi(link: string): Promise<string | null> {
  let url = link;
  const bitis = Date.now() + 6000;
  for (let adim = 0; adim < 4; adim++) {
    if (!cekilebilirMi(url)) return null;
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), Math.max(500, bitis - Date.now()));
    try {
      const r = await fetch(url, {
        redirect: "manual", signal: ctrl.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; MentorMapOnizleme/1.0)", "accept": "text/html", "accept-language": "en-US,en;q=0.8,tr;q=0.6" },
      });
      if (r.status >= 300 && r.status < 400) {
        const yer = r.headers.get("location");
        await r.body?.cancel();
        if (!yer) return null;
        url = new URL(yer, url).toString();
        continue;
      }
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("html") || !r.body) { await r.body?.cancel(); return null; }
      // Başlık sayfanın başında olur: ilk 512 KB yeter.
      const okuyucu = r.body.getReader();
      const parcalar: Uint8Array[] = [];
      let n = 0;
      while (n < SINIR) {
        const { done, value } = await okuyucu.read();
        if (done) break;
        parcalar.push(value);
        n += value.length;
      }
      await okuyucu.cancel().catch(() => {});
      const tum = new Uint8Array(n);
      let i = 0;
      for (const p of parcalar) { tum.set(p, i); i += p.length; }
      const html = new TextDecoder().decode(tum);
      return htmldenBaslik(html, url);
    } catch {
      return null;
    } finally {
      clearTimeout(zaman);
    }
  }
  return null;
}

Deno.serve(async (req) => {
  const koken = req.headers.get("origin") ?? "";
  const cors = {
    "access-control-allow-origin": IZINLI.includes(koken) ? koken : IZINLI[0],
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization, apikey, x-client-info",
    "vary": "origin",
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ hata: "Yalnızca POST" }, 405);

  const yetki = req.headers.get("authorization") ?? "";
  if (!yetki.startsWith("Bearer ")) return json({ hata: "Giriş gerekli" }, 401);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { authorization: yetki } },
  });
  const { data: durum, error } = await db.rpc("ilanlar_durumu");
  if (error || !(durum as { yazabilir?: boolean } | null)?.yazabilir) return json({ hata: "Yetki yok" }, 403);

  let link = "";
  try { link = String((await req.json()).link ?? "").trim().slice(0, 1000); } catch { return json({ hata: "Link eksik" }, 400); }
  if (!/^https:\/\/\S+$/.test(link)) return json({ hata: "Link https:// ile başlamalı" }, 400);

  const baslik = await sayfaBasligi(link);
  return json(baslik ? { baslik, kaynak: "sayfa" } : { baslik: linktenBaslik(link), kaynak: "link" });
});
