// DeclaraSinMiedo, versión web: la página "Lo hacemos por ti" (servicio.html).
//
// Precios, plazos, festivos y documentos no están escritos aquí: vienen en el
// bloque "datos-servicio" de servicio.html; los años y las fechas límite, en
// "datos-debo-declarar", el mismo de la página principal. Las funciones de cálculo también se
// cargan desde Node en las pruebas, que comparan cada resultado con el de la
// herramienta de Python. Las fechas son texto "AAAA-MM-DD" y se cuentan en
// UTC, así el huso del equipo no cambia el resultado.
(function () {
  "use strict";

  const MILISEGUNDOS_DEL_DIA = 86400000;
  // Si no se confirma el mismo día, se confirma a más tardar a esta hora del siguiente hábil.
  const HORA_CONFIRMACION_SIGUIENTE = "12:00";
  const DIAS_DE_FESTIVOS_NECESARIOS = 90;
  const ALFABETO_REFERENCIA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const LARGO_REFERENCIA = 6;

  // ---------------- precio y documentos ----------------

  function nivelDeIngresos(ingresos) {
    return ingresos.every((i) => i === "salario") ? "sencilla" : "varios_ingresos";
  }

  function precioTotal(datos, nivel, acompanamiento, urgente) {
    const precios = datos.precios;
    return precios[nivel] + (acompanamiento ? precios.acompanamiento : 0) + (urgente ? precios.urgente : 0);
  }

  // Las respuestas sin repetir y en el orden fijo de la página.
  function elegidos(opciones, marcadas) {
    return opciones.map((o) => o.clave).filter((clave) => marcadas.includes(clave));
  }

  function documentosNecesarios(datos, r) {
    const tablas = datos.documentos;
    const textos = tablas.textos;
    const ingresos = elegidos(datos.ingresos, r.ingresos);
    const obligatorias = new Set(tablas.siempre_obligatorias);
    const detalles = new Map();
    const advertencias = [];

    function carpeta(id) {
      if (!detalles.has(id)) detalles.set(id, []);
      return detalles.get(id);
    }

    tablas.siempre_obligatorias.concat(tablas.siempre_sugeridas).forEach(carpeta);
    for (const ingreso of ingresos) {
      tablas.obligatorias_por_ingreso[ingreso].forEach((id) => obligatorias.add(id));
      tablas.por_ingreso[ingreso].forEach(carpeta);
    }
    for (const bien of elegidos(datos.bienes, r.bienes)) {
      if (bien === "medicina_prepagada" && !r.autorizaSalud) {
        advertencias.push(textos.advertencia_salud);
        continue;
      }
      let detalle = tablas.detalles_por_bien[bien];
      if (bien === "dependientes") {
        if (!r.autorizaMenores) {
          detalle = textos.detalle_solo_mayores;
          advertencias.push(textos.advertencia_menores);
        }
        if (!r.autorizaSalud) advertencias.push(textos.advertencia_discapacidad);
      }
      tablas.por_bien[bien].forEach((id) => carpeta(id).push(detalle));
    }

    const documentos = Array.from(detalles.keys())
      .sort((a, b) => tablas.carpetas[a].orden - tablas.carpetas[b].orden)
      .map((id) => ({
        id: id,
        nombre: tablas.carpetas[id].nombre_visible,
        descripcion: id === "10_DEPENDIENTES" && !r.autorizaSalud
          ? textos.descripcion_dependientes_sin_salud
          : tablas.carpetas[id].descripcion,
        obligatorio: obligatorias.has(id),
        detalles: detalles.get(id),
      }));
    const casosEspeciales = ingresos.flatMap((ingreso) => tablas.casos_especiales[ingreso] || []);
    return { documentos: documentos, advertencias: advertencias, casosEspeciales: casosEspeciales };
  }

  // Una pregunta sin responder (null) no saca a nadie del servicio.
  function fueraDeAlcance(r) {
    if (r.residente === false) return "no_residente";
    if (r.contabilidad === true) return "contabilidad";
    return null;
  }

  // ---------------- días hábiles y plazos ----------------
  //
  // Solo se conocen los festivos desde el 1 de enero del primer año publicado
  // hasta "festivos_hasta". Fuera de ahí las funciones devuelven null.

  function numeroDeDia(iso) {
    const [anio, mes, dia] = iso.split("-").map(Number);
    return Date.UTC(anio, mes - 1, dia) / MILISEGUNDOS_DEL_DIA;
  }

  function isoDeDia(numero) {
    return new Date(numero * MILISEGUNDOS_DEL_DIA).toISOString().slice(0, 10);
  }

  function hayFestivos(datos, iso) {
    return iso >= datos.festivos[0].slice(0, 4) + "-01-01" && iso <= datos.festivos_hasta;
  }

  function esDiaHabil(datos, iso) {
    if (!hayFestivos(datos, iso)) return null;
    const semana = new Date(numeroDeDia(iso) * MILISEGUNDOS_DEL_DIA).getUTCDay();
    return semana !== 0 && semana !== 6 && !datos.festivos.includes(iso);
  }

  function siguienteDiaHabil(datos, iso) {
    let numero = numeroDeDia(iso);
    let habil = false;
    let dia = iso;
    while (habil === false) {
      dia = isoDeDia(++numero);
      habil = esDiaHabil(datos, dia);
    }
    return habil ? dia : null;
  }

  function sumarDiasHabiles(datos, iso, n) {
    if (n < 0 || !hayFestivos(datos, iso)) return null;
    let dia = iso;
    for (let i = 0; i < n && dia !== null; i++) dia = siguienteDiaHabil(datos, dia);
    return dia;
  }

  function limiteConfirmacion(datos, f) {
    if (!hayFestivos(datos, f.fecha)) return null;
    const plazos = datos.plazos;
    if (esDiaHabil(datos, f.fecha) && f.hora < plazos.hora_corte_confirmacion) {
      return { fecha: f.fecha, hora: plazos.hora_fin };
    }
    const fecha = siguienteDiaHabil(datos, f.fecha);
    return fecha === null ? null : { fecha: fecha, hora: HORA_CONFIRMACION_SIGUIENTE };
  }

  // Acepta null en "f" para poder encadenarla con limiteConfirmacion.
  function fechaEntrega(datos, f, urgente) {
    if (f === null || !hayFestivos(datos, f.fecha)) return null;
    const plazos = datos.plazos;
    const base = esDiaHabil(datos, f.fecha) && f.hora < plazos.hora_fin ? f.fecha : siguienteDiaHabil(datos, f.fecha);
    if (base === null) return null;
    const fecha = sumarDiasHabiles(datos, base, urgente ? plazos.dias_entrega_urgente : plazos.dias_entrega_normal);
    return fecha === null ? null : { fecha: fecha, hora: plazos.hora_fin };
  }

  // Si la entrega no se puede calcular con los festivos publicados, la
  // respuesta es "no_alcanza": no se promete ni se ofrece pagar el urgente.
  function estadoDePlazo(datos, ahora, fechaLimite) {
    if (fechaLimite === null) return "sin_fecha";
    if (fechaLimite < ahora.fecha) return "vencido";
    const confirmacion = limiteConfirmacion(datos, ahora);

    function ultimoDiaNecesario(urgente) {
      const entrega = fechaEntrega(datos, confirmacion, urgente);
      return entrega && sumarDiasHabiles(datos, entrega.fecha, datos.plazos.margen_vencimiento_dias_habiles);
    }

    const normal = ultimoDiaNecesario(false);
    if (!normal) return "no_alcanza";
    if (normal <= fechaLimite) return "normal";
    if (datos.urgente_disponible) {
      const urgente = ultimoDiaNecesario(true);
      if (urgente && urgente <= fechaLimite) return "solo_urgente";
    }
    return "no_alcanza";
  }

  function cubreFechas(datos, ahora) {
    return hayFestivos(datos, ahora.fecha)
      && numeroDeDia(datos.festivos_hasta) - numeroDeDia(ahora.fecha) >= DIAS_DE_FESTIVOS_NECESARIOS;
  }

  // ---------------- el correo de la solicitud ----------------

  function nuevaReferencia(bytes) {
    return Array.from(bytes.slice(0, LARGO_REFERENCIA), (b) => ALFABETO_REFERENCIA[b % ALFABETO_REFERENCIA.length])
      .join("");
  }

  function siNo(valor) {
    return valor ? "sí" : "no";
  }

  // El bloque tiene que ser idéntico al de texto_solicitud: la herramienta lo lee.
  function componerSolicitud(datos, r, referencia) {
    const nivel = nivelDeIngresos(r.ingresos);
    const precio = String(precioTotal(datos, nivel, r.acompanamiento, r.urgente))
      .replace(/\B(?=(\d{3})+$)/g, ".");
    const asunto = "Lo hacemos por ti · " + datos.niveles[nivel] + " · Ref " + referencia;
    const cuerpo = [
      "Hola, quiero que preparen mi declaración de renta.",
      "",
      "--- Datos de tu solicitud ---",
      "Referencia: " + referencia,
      "Año gravable: " + r.anio,
      "Nivel: " + datos.niveles[nivel],
      "Ingresos: " + (elegidos(datos.ingresos, r.ingresos).join(", ") || "ninguno"),
      "Bienes y deducciones: " + (elegidos(datos.bienes, r.bienes).join(", ") || "ninguno"),
      "Acompañamiento: " + siNo(r.acompanamiento),
      "Urgente: " + siNo(r.urgente),
      "Precio mostrado: $" + precio + " (" + datos.iva_texto + ")",
      "Precios: " + datos.version_precios,
      "Condiciones: " + datos.version_condiciones,
      "Dígitos finales de cédula: " + r.digitos,
      "Plazo DIAN vencido: " + siNo(r.plazoVencido),
      "Acepto las condiciones y autorizo el tratamiento de mis datos: " + siNo(r.acepta),
      "Autorizo datos de salud: " + siNo(r.autorizaSalud),
      "Autorizo datos de mis hijos menores: " + siNo(r.autorizaMenores),
      "--- Fin ---",
      "",
      "Adjunta a este correo tus documentos (PDF o fotos legibles).",
    ].join("\n");
    const mailto = "mailto:" + datos.correo + "?subject=" + encodeURIComponent(asunto)
      + "&body=" + encodeURIComponent(cuerpo.replace(/\n/g, "\r\n"));
    return { asunto: asunto, cuerpo: cuerpo, mailto: mailto };
  }

  const calculo = {
    nivelDeIngresos: nivelDeIngresos,
    precioTotal: precioTotal,
    documentosNecesarios: documentosNecesarios,
    fueraDeAlcance: fueraDeAlcance,
    esDiaHabil: esDiaHabil,
    sumarDiasHabiles: sumarDiasHabiles,
    limiteConfirmacion: limiteConfirmacion,
    fechaEntrega: fechaEntrega,
    estadoDePlazo: estadoDePlazo,
    cubreFechas: cubreFechas,
    nuevaReferencia: nuevaReferencia,
    componerSolicitud: componerSolicitud,
  };
  if (typeof module === "object" && module.exports) {
    module.exports = calculo;
    return;
  }

  // ---------------- la página ----------------

  // El video de TI.MO SOLUTIONS que muestra cómo se descarga la exógena, paso a paso.
  const VIDEO_EXOGENA = "https://www.timosolutionssas.com/declarasinmiedo/#exogena";
  const NO_DISPONIBLE = "No disponible por ahora";
  const AVISO_SOLO_URGENTE = "Con el plazo normal no alcanzamos antes de tu fecha límite: marca Urgente.";
  const AVISO_NO_ALCANZA = "No alcanzamos a entregarte a tiempo.";
  const AVISO_VENCIDO = "Tu fecha límite ya pasó: igual podemos prepararla, pero la sanción por "
    + "extemporaneidad corre por tu cuenta.";
  const SIN_PRECIO_FUERA = "Sin precio: este caso no lo cubrimos.";

  const formatoPesos = new Intl.NumberFormat("es-CO", {
    style: "currency", currency: "COP", minimumFractionDigits: 0, maximumFractionDigits: 0,
  });
  const formatoFecha = new Intl.DateTimeFormat("es-CO", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
  const relojDeColombia = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });

  // Las horas se comparan como texto: siempre dos cifras, de 00 a 23.
  function ahoraEnColombia() {
    const p = {};
    relojDeColombia.formatToParts(new Date()).forEach(function (parte) { p[parte.type] = parte.value; });
    return { fecha: p.year + "-" + p.month + "-" + p.day, hora: p.hour + ":" + p.minute };
  }

  function fechaLarga(iso) {
    return formatoFecha.format(new Date(numeroDeDia(iso) * MILISEGUNDOS_DEL_DIA));
  }

  function horaLegible(hora) {
    const [h, minutos] = hora.split(":").map(Number);
    return (h % 12 || 12) + ":" + String(minutos).padStart(2, "0") + (h < 12 ? " a. m." : " p. m.");
  }

  function conMayuscula(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  function crear(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto != null) nodo.textContent = texto;
    return nodo;
  }

  // Solo se reescribe lo que cambia, para que el lector de pantalla no lo repita.
  function escribir(nodo, texto) {
    if (nodo.textContent !== texto) nodo.textContent = texto;
  }

  function enlaceExterno(direccion, texto) {
    const enlace = crear("a", null, texto);
    enlace.href = direccion;
    enlace.rel = "noopener noreferrer";
    enlace.target = "_blank";
    return enlace;
  }

  function leerBloque(id) {
    return JSON.parse(document.getElementById(id).textContent);
  }

  // El último día de declarar ese año (la fecha límite más tardía).
  function ultimaFecha(anio) {
    return Object.values(anio.vencimientos).sort().pop();
  }

  function iniciar() {
    const porId = function (nombre) { return document.getElementById("servicio-" + nombre); };
    const seccion = document.getElementById("servicio");
    // Dentro de otra página no se usa, igual que el formulario gratuito.
    if (window.top !== window.self) {
      seccion.hidden = true;
      document.getElementById("aviso-marco").hidden = false;
      return;
    }
    let datos;
    let anios;
    try {
      datos = leerBloque("datos-servicio");
      anios = leerBloque("datos-debo-declarar").anios;
      if (datos.formato !== 1 || !anios.length) throw new Error("datos que no se entienden");
    } catch (error) {
      escribir(porId("plazo"), NO_DISPONIBLE);
      return;
    }

    const enviar = porId("enviar");
    const copiar = porId("copiar");
    const cajaTexto = porId("texto");
    const campoCedula = porId("cedula");
    let referencia = null;
    let actual = null; // las respuestas con las que se puede enviar, o null
    let listaPintada = "";

    seccion.querySelectorAll("[data-vendedor]").forEach(function (hueco) {
      const clave = hueco.getAttribute("data-vendedor");
      hueco.textContent = clave === "correo" ? datos.correo : datos.vendedor[clave];
    });
    porId("campo-urgente").hidden = !datos.urgente_disponible;

    // El año, como en la página principal: el más reciente, marcado.
    const hoy = ahoraEnColombia().fecha;
    anios.forEach(function (anio, posicion) {
      const opcion = crear("label", "opcion-anio");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "servicio-anio";
      radio.value = String(anio.anio_gravable);
      radio.checked = posicion === 0;
      opcion.append(
        radio,
        crear("span", "anio-numero", String(anio.anio_gravable)),
        crear("span", "anio-detalle", (ultimaFecha(anio) < hoy ? "se declaró en " : "se declara en ")
          + anio.anio_presentacion)
      );
      porId("anios").append(opcion);
    });

    function siONo(nombre) {
      const marcada = seccion.querySelector("input[name=servicio-" + nombre + "]:checked");
      return marcada ? marcada.value === "si" : null;
    }

    function marcadas(grupo) {
      return Array.from(seccion.querySelectorAll("input[name=servicio-" + grupo + "]:checked"), function (c) {
        return c.value;
      });
    }

    function anioElegido() {
      const elegido = seccion.querySelector("input[name=servicio-anio]:checked");
      return anios.find(function (a) { return elegido && a.anio_gravable === Number(elegido.value); }) || anios[0];
    }

    function itemDocumento(doc) {
      const item = crear("li", "documento" + (doc.obligatorio ? " obligatorio" : ""));
      const cabeza = crear("div", "documento-cabeza");
      cabeza.append(
        crear("strong", null, doc.nombre),
        crear("span", "marca-documento", doc.obligatorio ? "Obligatorio" : "Si lo tienes")
      );
      item.append(cabeza, crear("p", "descripcion", doc.descripcion));
      if (doc.detalles.length) {
        const detalles = crear("ul");
        doc.detalles.forEach(function (detalle) { detalles.append(crear("li", "detalle", detalle)); });
        item.append(detalles);
      }
      if (doc.id === "18_EXOGENA_DIAN") {
        const video = enlaceExterno(VIDEO_EXOGENA, "Cómo descargarla: video paso a paso (1:26)");
        video.className = "enlace-video";
        const linea = crear("p", "documento-enlace");
        linea.append(
          "O entra tú mismo a ", enlaceExterno("https://www.dian.gov.co/", "dian.gov.co"),
          ", opción «Portal Transaccional», con tu usuario y contraseña. Nunca nos envíes tu contraseña."
        );
        item.append(video, linea);
      }
      return item;
    }

    function pintarDocumentos(lista) {
      const firma = JSON.stringify(lista);
      if (firma === listaPintada) return;
      listaPintada = firma;
      const caja = porId("documentos");
      caja.replaceChildren();
      if (!lista) {
        caja.append(crear("p", "nota", "Este caso no lo cubrimos, así que no hay documentos que enviar."));
        return;
      }
      const documentos = crear("ul", "lista-documentos");
      lista.documentos.forEach(function (doc) { documentos.append(itemDocumento(doc)); });
      caja.append(documentos);
      lista.advertencias.forEach(function (advertencia) { caja.append(crear("p", "aviso", advertencia)); });
      if (lista.casosEspeciales.length) {
        caja.append(crear("h3", null, "Casos especiales"));
        lista.casosEspeciales.forEach(function (caso) {
          const parrafo = crear("p", "caso-especial");
          parrafo.append(crear("strong", null, caso.titulo), ". " + caso.recomendacion);
          caja.append(parrafo);
        });
      }
    }

    function preciosVencidos(ahora) {
      return ahora.fecha > datos.precios_validos_hasta;
    }

    // El precio en el resumen: la cifra grande, qué declaración es y hasta cuándo vale.
    function pintarPrecio(r, sinPrecio) {
      const caja = porId("precio");
      const vacio = porId("sin-precio");
      const pegado = porId("precio-pegado");
      if (sinPrecio) {
        if (caja.textContent) caja.replaceChildren();
        escribir(vacio, sinPrecio);
        vacio.hidden = false;
        pegado.hidden = true;
        return;
      }
      vacio.hidden = true;
      const nivel = nivelDeIngresos(r.ingresos);
      const total = formatoPesos.format(precioTotal(datos, nivel, r.acompanamiento, r.urgente));
      const extras = [];
      if (r.acompanamiento) extras.push("el acompañamiento");
      if (r.urgente) extras.push("la entrega urgente");
      const lineas = [
        ["precio-valor", total],
        ["precio-tipo", "Declaración " + datos.niveles[nivel] + (extras.length ? ", con " + extras.join(" y ") : "") + "."],
        ["precio-iva", conMayuscula(datos.iva_texto) + ". Antes de pagar te confirmamos el precio."],
        ["precio-validez", "Precio válido hasta el " + fechaLarga(datos.precios_validos_hasta) + "."],
      ];
      const firma = lineas.map(function (l) { return l[1]; }).join("");
      if (caja.textContent !== firma) {
        caja.replaceChildren.apply(caja, lineas.map(function (l) { return crear("p", l[0], l[1]); }));
      }
      escribir(porId("precio-corto"), total + " · " + datos.niveles[nivel]);
      pegado.hidden = false;
    }

    // Devuelve el estado del plazo y las líneas que lo explican.
    function revisarPlazo(ahora, anio, digitos, urgente) {
      // Con los precios vencidos tampoco hay oferta, aunque la página siga abierta o guardada.
      if (preciosVencidos(ahora) || !cubreFechas(datos, ahora)) {
        return { estado: "sin_cobertura", lineas: [NO_DISPONIBLE] };
      }
      if (digitos === null) {
        return { estado: "sin_fecha", lineas: ["Escribe los dos últimos dígitos de tu cédula para ver tu plazo."] };
      }
      const limite = anio.vencimientos[digitos] || null;
      const estado = estadoDePlazo(datos, ahora, limite);
      if (estado === "sin_fecha") {
        return { estado: estado, lineas: ["No encontramos tu fecha límite. Consúltala en dian.gov.co."] };
      }
      const lineas = ["Tu fecha límite con la DIAN es el " + fechaLarga(limite) + "."];
      if (estado === "no_alcanza") return { estado: estado, lineas: lineas.concat(AVISO_NO_ALCANZA) };
      if (estado === "vencido") lineas.push(AVISO_VENCIDO);
      if (estado === "solo_urgente" && !urgente) return { estado: estado, lineas: lineas.concat(AVISO_SOLO_URGENTE) };
      const entrega = fechaEntrega(datos, limiteConfirmacion(datos, ahora), urgente);
      if (entrega === null) return { estado: "sin_cobertura", lineas: [NO_DISPONIBLE] };
      lineas.push("Te entregamos tu guía a más tardar el " + fechaLarga(entrega.fecha) + ".");
      return { estado: estado, lineas: lineas, entrega: entrega };
    }

    function pintarPlazo(plazo) {
      const caja = porId("plazo");
      const lineas = plazo ? plazo.lineas.slice() : [];
      if (plazo && plazo.entrega) {
        lineas.push("Esa fecha vale si nos envías ya todos los documentos y pagas antes de las "
          + horaLegible(datos.plazos.hora_fin) + " del día en que te confirmemos. Si te demoras, la fecha se corre.");
      }
      // El color dice cómo va: bien, con cuidado (solo urgente o vencido) o sin forma de cumplir.
      const tono = !plazo || plazo.estado === "sin_fecha" ? "" : plazo.estado === "normal" ? "bien"
        : ["no_alcanza", "sin_cobertura"].includes(plazo.estado) ? "mal" : "cuidado";
      caja.className = "plazo" + (tono ? " " + tono : "");
      caja.hidden = lineas.length === 0;
      const texto = lineas.join("");
      if (caja.textContent === texto) return;
      caja.replaceChildren.apply(caja, lineas.map(function (linea, i) {
        return crear("span", plazo.entrega && i === lineas.length - 1 ? "nota" : null, linea);
      }));
    }

    function enumerar(cosas) {
      return cosas.length > 1 ? cosas.slice(0, -1).join(", ") + " y " + cosas[cosas.length - 1] : cosas[0];
    }

    function correoActual() {
      return componerSolicitud(datos, actual, referencia);
    }

    function textoCompleto(correo) {
      return "Para: " + datos.correo + "\nAsunto: " + correo.asunto + "\n\n" + correo.cuerpo;
    }

    function pintarEnvio() {
      enviar.hidden = copiar.hidden = porId("adjuntar").hidden = actual === null;
      // La referencia se crea al tocar un botón; hasta entonces el enlace solo lleva la dirección.
      enviar.href = actual && referencia ? correoActual().mailto : "mailto:" + datos.correo;
      if (actual === null) cajaTexto.hidden = true;
      else if (!cajaTexto.hidden) escribir(cajaTexto, textoCompleto(correoActual()));
    }

    function actualizar() {
      const ahora = ahoraEnColombia();
      const anio = anioElegido();
      escribir(porId("resumen-anio"), "Año " + anio.anio_gravable);

      const escrito = campoCedula.value.trim();
      const digitos = /^\d{2}$/.test(escrito) ? escrito : null;
      const errorCedula = porId("error-cedula");
      // Mientras se escribe el primer dígito todavía no es un error.
      errorCedula.hidden = digitos !== null || escrito === "" || /^\d$/.test(escrito);
      escribir(errorCedula, errorCedula.hidden ? "" : "Escribe solo los dos últimos dígitos de tu cédula.");
      if (errorCedula.hidden) campoCedula.removeAttribute("aria-invalid");
      else campoCedula.setAttribute("aria-invalid", "true");

      const r = {
        residente: siONo("residente"),
        contabilidad: siONo("contabilidad"),
        ingresos: marcadas("ingreso"),
        bienes: marcadas("bien"),
        anio: anio.anio_gravable,
        digitos: digitos,
        acompanamiento: porId("acompanamiento").checked,
        urgente: datos.urgente_disponible && porId("urgente").checked,
        acepta: porId("acepto").checked,
        autorizaSalud: porId("salud").checked,
        autorizaMenores: porId("menores").checked,
      };
      const fuera = fueraDeAlcance(r) !== null;
      porId("fuera").hidden = !fuera;
      escribir(porId("fuera"), fuera ? "Este caso no lo cubrimos." : "");
      pintarPrecio(r, fuera ? SIN_PRECIO_FUERA : preciosVencidos(ahora) ? NO_DISPONIBLE : "");
      pintarDocumentos(fuera ? null : documentosNecesarios(datos, r));
      const plazo = fuera ? null : revisarPlazo(ahora, anio, digitos, r.urgente);
      pintarPlazo(plazo);

      const vencido = plazo !== null && plazo.estado === "vencido";
      porId("campo-vencido").hidden = !vencido;
      if (!vencido) porId("vencido-acepto").checked = false;
      r.plazoVencido = vencido;

      // Sin una fecha de entrega que se pueda cumplir (o sin la sanción
      // aceptada) no hay botón.
      // "sin_fecha" con los dos dígitos escritos: el calendario no los trae.
      const seAlcanza = plazo !== null && !["no_alcanza", "sin_cobertura"].includes(plazo.estado)
        && !(plazo.estado === "sin_fecha" && digitos !== null);
      const faltan = [];
      if (r.residente === null) faltan.push("responder si viviste en Colombia");
      if (r.contabilidad === null) faltan.push("responder si llevas contabilidad");
      if (digitos === null) faltan.push("escribir los dos últimos dígitos de tu cédula");
      if (plazo !== null && plazo.estado === "solo_urgente" && !r.urgente) faltan.push("marcar «La necesito urgente»");
      if (!r.acepta) faltan.push("aceptar las condiciones");
      if (vencido && !porId("vencido-acepto").checked) faltan.push("marcar que tu fecha límite ya pasó");

      actual = seAlcanza && !faltan.length ? r : null;
      porId("falta").hidden = !seAlcanza || !faltan.length;
      escribir(porId("falta"), porId("falta").hidden ? "" : "Para enviar te falta " + enumerar(faltan) + ".");
      pintarEnvio();
    }

    function cambio() {
      escribir(porId("estado"), "");
      actualizar();
    }

    function asegurarReferencia() {
      if (referencia === null) referencia = nuevaReferencia(crypto.getRandomValues(new Uint8Array(LARGO_REFERENCIA)));
    }

    // Se vuelve a calcular en el momento: la página pudo quedar abierta días.
    function preparar(evento) {
      actualizar();
      if (actual === null) {
        evento.preventDefault();
        return false;
      }
      asegurarReferencia();
      pintarEnvio();
      return true;
    }

    function tocarEnviar(evento) {
      if (!preparar(evento)) return;
      cajaTexto.hidden = false;
      pintarEnvio();
    }

    function tocarCopiar(evento) {
      if (!preparar(evento)) return;
      cajaTexto.hidden = false;
      pintarEnvio();
      const estado = porId("estado");
      const fallo = function () {
        escribir(estado, "No se pudo copiar solo. Selecciona el texto de abajo y cópialo.");
      };
      if (!navigator.clipboard) return fallo();
      navigator.clipboard.writeText(cajaTexto.textContent).then(function () {
        escribir(estado, "Copiado. Pégalo en un correo nuevo, adjunta tus documentos y envíalo.");
      }, fallo);
    }

    enviar.addEventListener("click", tocarEnviar);
    // Clic del medio o menú del enlace: también deben llevar el correo completo.
    enviar.addEventListener("auxclick", preparar);
    enviar.addEventListener("contextmenu", preparar);
    copiar.addEventListener("click", tocarCopiar);
    seccion.addEventListener("input", cambio);
    seccion.addEventListener("change", cambio);
    // Al volver a la página el navegador puede haber conservado las respuestas.
    window.addEventListener("pageshow", cambio);
    // Una pestaña que se retoma otro día no puede seguir mostrando la fecha de entrega de antes.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") actualizar();
    });
    actualizar();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
