import { describe, expect, it } from "vitest";
import { basligiTemizle, cekilebilirMi, htmldenBaslik, linktenBaslik } from "../../../supabase/functions/_shared/ilan.ts";

describe("ilan başlığı", () => {
  it("LinkedIn iş ilanı og:title'ını sadeleştirir", () => {
    const html = `<html><head><meta property="og:title" content="Acme Teknoloji hiring Junior Data Analyst in Istanbul, Istanbul, T&#xfc;rkiye | LinkedIn" /></head></html>`;
    expect(htmldenBaslik(html)).toBe("Junior Data Analyst · Acme Teknoloji");
  });
  it("öznitelik sırası ve <title> yedeği", () => {
    expect(htmldenBaslik(`<meta content="Veri Analisti &amp; BI Uzmanı - Kariyer.net" name="twitter:title">`)).toBe("Veri Analisti & BI Uzmanı");
    expect(htmldenBaslik(`<title>\n  Stajyer - Pazarlama | Örnek A.Ş.\n</title>`)).toBe("Stajyer - Pazarlama");
  });
  it("tireden sonraki şirket adını silmez", () => {
    expect(basligiTemizle("Junior Data Analyst - Acme")).toBe("Junior Data Analyst - Acme");
  });
  it("giriş duvarını başlık saymaz", () => {
    expect(htmldenBaslik(`<title>LinkedIn Login, Sign in | LinkedIn</title>`)).toBeNull();
    expect(htmldenBaslik(`<title>Sign Up | LinkedIn</title>`)).toBeNull();
    expect(htmldenBaslik(`<p>başlıksız</p>`)).toBeNull();
  });
  it("sayfa okunamazsa linkten yedek başlık", () => {
    expect(linktenBaslik("https://www.linkedin.com/jobs/view/junior-data-analyst-at-acme-teknoloji-4012345678/")).toBe("Junior Data Analyst · Acme Teknoloji");
    expect(linktenBaslik("https://tr.linkedin.com/jobs/view/4012345678")).toBe("LinkedIn iş ilanı");
    expect(linktenBaslik("https://www.linkedin.com/posts/atilla_hiring-activity-7123")).toBe("LinkedIn paylaşımı");
    expect(linktenBaslik("https://www.kariyer.net/is-ilani/x")).toBe("kariyer.net ilanı");
  });
  it("sunucu yalnızca herkese açık https adreslerini çeker", () => {
    expect(cekilebilirMi("https://www.linkedin.com/jobs/view/1")).toBe(true);
    for (const l of ["http://linkedin.com", "https://127.0.0.1/x", "https://localhost/x", "https://[::1]/", "https://a:b@site.com",
      "https://site.com:8443/", "https://intranet/", "https://abc.supabase.co/rest/v1/", "not a url"]) {
      expect(cekilebilirMi(l), l).toBe(false);
    }
  });
});
