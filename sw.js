// DeclaraSinMiedo, versión web gratuita: el trabajador de servicio (service worker).
//
// Lo arma construir_web.py con la versión y la lista de archivos de esta
// publicación, cada uno con su huella SHA-256. Hace dos cosas:
//   1. Al instalarse, guarda una copia de TODOS los archivos de la versión,
//      verificando cada huella. Si uno no coincide, la instalación falla
//      entera y se sigue usando la versión anterior: nunca se mezclan dos.
//   2. Sirve la página desde esa copia, así abre sin internet.
// La página no guarda nada de lo que la persona escribe, así que una versión
// nueva entra apenas está completa: se ve desde la siguiente visita.

const VERSION = "1.4.4.0-69b3dec63667";
const ARCHIVOS = [{"ruta": "condiciones.html", "integridad": "sha256-vnLqwMFlSXdN55kgj+flA/xncrB2NHtDj3wBzpOMhJQ="}, {"ruta": "debo_declarar.js", "integridad": "sha256-nqQ3wOGRmTdfK6IYBllziF8YZEudXR+OMWSy1LAAt9g="}, {"ruta": "exogena.js", "integridad": "sha256-amfCZAmdStz3Ug7XhSWkG8bPv/yQkK+gkyrlSF/E3To="}, {"ruta": "favicon.ico", "integridad": "sha256-JAQvgoluaOvD5DlQHT4WXsBhgMp7FuYj82v9GRMnkX0="}, {"ruta": "img/icono-192.png", "integridad": "sha256-3SqZXl8hoSodub0JNm4LNEP6tdII6Z4K3xWr4RNPAYs="}, {"ruta": "img/icono-512.png", "integridad": "sha256-1sS7cB6AapUcnux/Lsf0QDzd4YRSHWSoQnfviC8FtlE="}, {"ruta": "img/icono-64.png", "integridad": "sha256-lJ3/5zMfgB7O9Xb8p9tRngEAw2lxCNPv3s8K4a3meys="}, {"ruta": "img/icono-maskable-512.png", "integridad": "sha256-eF2mDSHsumMl1LHZm/XdBuHlgteXUWwZR4NiSDlWfFc="}, {"ruta": "index.html", "integridad": "sha256-eRKTAjEGMl69rNdfHwYTYEtdtVa3Ca+fl4WGrCFH6mU="}, {"ruta": "manifest.webmanifest", "integridad": "sha256-4KcC6fktArsLRpLGJIe2UhdaHxYauDaVHW9uAX9z8Z8="}, {"ruta": "privacidad.html", "integridad": "sha256-TVdnG6HL5kAGCmlqZNjkYGryARms0SgJ5ROE3gCosp8="}, {"ruta": "servicio.css", "integridad": "sha256-gnNbyDTMcQiDA4+X5MiTgjES4+PGe3WvRZ39zO6nRfg="}, {"ruta": "servicio.html", "integridad": "sha256-vNNr50rXVg+BRIolcq7eAr0GByozxthlJeDBTS+1tLA="}, {"ruta": "servicio.js", "integridad": "sha256-bU2Xl1hnkTXAfceX9AkRB1igR/dbEvbqlOfWsk0CUBQ="}, {"ruta": "web.css", "integridad": "sha256-Qp1/GbsX2KhJm+t6sy2fiT3c8TfSSdpChABJyWxMeck="}];
const PREFIJO = "declarasinmiedo-";
const CACHE = `${PREFIJO}${VERSION}`;

const urlDe = (ruta) => new URL(ruta, self.registration.scope).href;

async function guardarCopia(cache, archivo) {
  const respuesta = await fetch(new Request(urlDe(archivo.ruta), { cache: "reload", integrity: archivo.integridad }));
  if (!respuesta.ok) throw new Error(`${archivo.ruta}: ${respuesta.status}`);
  // Una respuesta que llegó por redirección no se puede usar para abrir la
  // página: se guarda solo el contenido, con sus cabeceras.
  const limpia = respuesta.redirected
    ? new Response(await respuesta.blob(), { status: 200, statusText: "OK", headers: respuesta.headers })
    : respuesta;
  await cache.put(urlDe(archivo.ruta), limpia);
}

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(ARCHIVOS.map((archivo) => guardarCopia(cache, archivo)));
      } catch (error) {
        await caches.delete(CACHE);
        throw error;
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n.startsWith(PREFIJO) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  if (pedido.method !== "GET") return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;
  evento.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const guardada = await cache.match(url.href, { ignoreSearch: true });
      if (guardada) return guardada;
      // Abrir la página (con o sin "index.html" al final) usa la de esta versión.
      const sinConsulta = url.href.split(/[?#]/)[0];
      if (pedido.mode === "navigate" && (sinConsulta === self.registration.scope || sinConsulta === urlDe("index.html"))) {
        const indice = await cache.match(urlDe("index.html"));
        if (indice) return indice;
      }
      return fetch(pedido);
    })()
  );
});
