// Tarayıcıda uygulamanın eski bir sürümü (servis çalışanı önbelleği) kalmışsa çerçeve onu açar; eski sürüm
// çerçevelenmeyi yasakladığı için ekran boş kalır. Sayfa açılınca güncellemeyi ister, yeni sürüm devreye girince
// çerçeveyi yeniden yükler.
(function () {
  var cerceve = document.querySelector("iframe");
  if (!cerceve || !("serviceWorker" in navigator)) return;
  var yenilendi = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (yenilendi) return;
    yenilendi = true;
    cerceve.src = "/?cerceve=" + Date.now();
  });
  navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }).catch(function () {});
})();
