// DeclaraSinMiedo, versión web gratuita: "¿Debo declarar renta?".
//
// Las cifras (topes, reglas y fechas límite) no están escritas aquí:
// construir_web.py se las pide al motor de la app de escritorio y las deja
// dentro de index.html, en el bloque "datos-debo-declarar". Esta página solo
// compara lo que la persona escribe con esas cifras. No guarda nada y no
// habla con ningún servidor.
//
// Las funciones de cálculo (leerPesos, dosUltimosDigitos, evaluar,
// fechaLimite, direccionSegura y cifraAgrupada) también se cargan desde Node
// en las pruebas, que comparan su resultado con el del motor de Python caso por caso.
(function () {
  "use strict";

  // El mismo límite que acepta la app de escritorio.
  const MAXIMO_PESOS = 1e13;
  const ERROR_NUMERO = "no es un número válido";
  const ERROR_NEGATIVO = "no puede ser negativo";
  const ERROR_GRANDE = "tiene un valor sin sentido (revisa que no sobren ceros)";
  // 73324000 o 73.324.000 (también con espacios), con centavos opcionales: ",5" o ",25".
  const FORMA_PESOS = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

  function leerPesos(texto) {
    let limpio = String(texto == null ? "" : texto).trim();
    if (limpio.startsWith("$")) limpio = limpio.slice(1).trim();
    let negativo = false;
    if (limpio.startsWith("-")) {
      negativo = true;
      limpio = limpio.slice(1).trim();
    }
    limpio = limpio.replace(/[\s\u00a0]+/g, ".");
    if (!limpio && !negativo) return { ok: true, valor: 0 };
    const partes = FORMA_PESOS.exec(limpio);
    if (!partes) return { ok: false, error: ERROR_NUMERO };
    if (negativo) return { ok: false, error: ERROR_NEGATIVO };
    const valor = Number(partes[1].replace(/\./g, "") + (partes[2] ? "." + partes[2] : ""));
    if (!Number.isFinite(valor)) return { ok: false, error: ERROR_NUMERO };
    if (valor > MAXIMO_PESOS) return { ok: false, error: ERROR_GRANDE };
    return { ok: true, valor: valor };
  }

  // Igual que la app: se quitan puntos, espacios y guiones, y se toman los
  // dos últimos dígitos; una cédula de un dígito se completa con un cero.
  function dosUltimosDigitos(texto) {
    const soloDigitos = String(texto == null ? "" : texto).replace(/\D/g, "");
    if (!soloDigitos) return null;
    return soloDigitos.slice(-2).padStart(2, "0");
  }

  function evaluar(anio, valores, responsableIva) {
    const condiciones = anio.condiciones.map(function (c) {
      if (c.regla !== ">" && c.regla !== ">=") throw new Error("Regla desconocida: " + c.regla);
      const valor = Number(valores[c.clave]) || 0;
      const cumple = c.regla === ">=" ? valor >= c.tope : valor > c.tope;
      return { clave: c.clave, descripcion: c.descripcion, valor: valor, tope: c.tope, regla: c.regla, cumple: cumple };
    });
    const iva = responsableIva === true;
    return {
      obligado: iva || condiciones.some(function (c) { return c.cumple; }),
      condiciones: condiciones,
      responsable_iva: iva,
    };
  }

  function fechaLimite(anio, texto) {
    const digitos = dosUltimosDigitos(texto);
    if (digitos === null) return null;
    return Object.prototype.hasOwnProperty.call(anio.vencimientos, digitos) ? anio.vencimientos[digitos] : null;
  }

  // Si la página se abrió por http:// (sin candado), la misma dirección con
  // https://; null si ya es segura o si se está probando en este computador.
  // El alojamiento también debe forzar https (ver web/LEEME.txt): esto es
  // solo un respaldo por si no lo hace.
  const EQUIPO_LOCAL = ["localhost", "127.0.0.1", "[::1]"];
  function direccionSegura(lugar) {
    if (!lugar || lugar.protocol !== "http:" || EQUIPO_LOCAL.indexOf(lugar.hostname) !== -1) return null;
    return "https://" + lugar.host + lugar.pathname + lugar.search + lugar.hash;
  }

  // Mientras se escribe, la cifra se muestra con sus puntos de miles
  // (73324000 → 73.324.000) sin cambiar nunca lo que significa. Se agrupa si
  // lo escrito ya se lee como cifra, o si los únicos puntos que trae son los
  // que puso esta página (puntosPropios). Si la persona escribió sus propios
  // puntos de otra forma ("12.5") o algo que no es una cifra, se deja igual
  // (null) y se explica al salir de la casilla.
  function agrupar(texto) {
    const partes = String(texto).split(",");
    const digitos = partes[0].replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    const entero = digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return partes.length > 1 ? (entero || "0") + "," + partes[1] : entero;
  }

  function cifraAgrupada(texto, puntosPropios) {
    const valor = String(texto == null ? "" : texto);
    if (!/\d/.test(valor)) return null;
    if (leerPesos(valor).ok || (puntosPropios === true && /^[\d.]*(,\d{0,2})?$/.test(valor))) return agrupar(valor);
    return null;
  }

  const calculo = {
    leerPesos: leerPesos, dosUltimosDigitos: dosUltimosDigitos, evaluar: evaluar, fechaLimite: fechaLimite,
    direccionSegura: direccionSegura, cifraAgrupada: cifraAgrupada,
  };
  if (typeof module === "object" && module.exports) {
    module.exports = calculo;
    return;
  }

  // ---------------- la página ----------------

  const segura = direccionSegura(window.location);
  if (segura) {
    window.location.replace(segura);
    return;
  }

  const formatoPesos = new Intl.NumberFormat("es-CO", {
    style: "currency", currency: "COP", minimumFractionDigits: 0, maximumFractionDigits: 2,
  });
  const formatoCifra = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
  const formatoFecha = new Intl.DateTimeFormat("es-CO", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });

  const SVG = "http://www.w3.org/2000/svg";
  // Un dibujo de líneas (24 × 24) para cada pregunta.
  const DIBUJOS = {
    patrimonio_bruto: ["M3 10.5 12 3l9 7.5", "M5 9.5V20h14V9.5", "M10 20v-5h4v5"],
    ingresos_brutos: ["M3 17l6-6 4 4 8-8", "M15 7h6v6"],
    consumos_tarjeta_credito: ["M3 6h18v12H3z", "M3 10h18", "M7 14.5h4"],
    compras_y_consumos: ["M6 8h12l-1 12H7z", "M9 8V6a3 3 0 0 1 6 0v2"],
    consignaciones_depositos_inversiones: ["M3 9l9-5 9 5", "M4 9h16", "M6 9v8M10 9v8M14 9v8M18 9v8", "M3 20h18"],
  };
  // El resultado nombra cada condición en corto; la pregunta completa,
  // tal como la dice el motor, está en el formulario.
  const NOMBRE_CORTO = {
    patrimonio_bruto: "Patrimonio bruto",
    ingresos_brutos: "Ingresos brutos",
    consumos_tarjeta_credito: "Consumos con tarjeta de crédito",
    compras_y_consumos: "Compras y consumos",
    consignaciones_depositos_inversiones: "Consignaciones, depósitos e inversiones",
    responsable_iva: "Responsable de IVA",
  };
  // En el medidor de cada casilla el tope queda al 80 % del ancho, para que
  // se vea cuándo una cifra lo pasa.
  const LUGAR_DEL_TOPE = 0.8;

  function pesos(valor) {
    return formatoPesos.format(valor);
  }

  function fechaLarga(iso) {
    const [anio, mes, dia] = iso.split("-").map(Number);
    return formatoFecha.format(new Date(Date.UTC(anio, mes - 1, dia)));
  }

  function hoyIso() {
    const hoy = new Date();
    const dos = function (n) { return String(n).padStart(2, "0"); };
    return hoy.getFullYear() + "-" + dos(hoy.getMonth() + 1) + "-" + dos(hoy.getDate());
  }

  function textoRegla(condicion) {
    return condicion.regla === ">="
      ? "Obliga desde " + pesos(condicion.tope) + "."
      : "Obliga si pasa de " + pesos(condicion.tope) + ".";
  }

  function textoComparado(condicion) {
    const tope = pesos(condicion.tope);
    if (condicion.regla === ">=") return condicion.cumple ? "Cumple: llega a " + tope + "." : "No llega a " + tope + ".";
    return condicion.cumple ? "Cumple: pasa de " + tope + "." : "No pasa de " + tope + ".";
  }

  function crear(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto != null) nodo.textContent = texto;
    return nodo;
  }

  function dibujo(trazos) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("focusable", "false");
    trazos.forEach(function (d) {
      const trazo = document.createElementNS(SVG, "path");
      trazo.setAttribute("d", d);
      svg.append(trazo);
    });
    return svg;
  }

  function ultimaFecha(anio) {
    return Object.values(anio.vencimientos).sort().pop();
  }

  function enLista(palabras) {
    return palabras.length < 2 ? palabras.join("") : palabras.slice(0, -1).join(", ") + " y " + palabras[palabras.length - 1];
  }

  // El cursor queda después de la misma cantidad de cifras que tenía antes de agrupar.
  // La app de escritorio es solo para Windows: quien abre la página desde
  // otro equipo lo sabe antes de descargar nada.
  function textoDelEquipo(agente, toques) {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(agente) || (/Macintosh/i.test(agente) && toques > 1)) {
      return "Estás en un celular o una tableta: abre esta página desde un computador con Windows 10 u 11 para instalar la app.";
    }
    if (!/Windows/i.test(agente)) {
      return "La app solo funciona en Windows 10 u 11, no en Mac ni en Linux: abre esta página desde un computador con Windows para instalarla.";
    }
    return "Para computadores con Windows 10 u 11. No funciona en Mac, Linux ni celulares.";
  }

  // Solo el instalador publicado en GitHub, por https.
  const DESCARGA_OFICIAL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\/v[\d.]+\/[\w.-]+\.exe$/;

  function posicionEquivalente(antes, cursor, despues) {
    let cifras = 0;
    for (let i = 0; i < cursor && i < antes.length; i++) if (/[\d,]/.test(antes[i])) cifras++;
    if (cifras === 0) return 0;
    for (let i = 0; i < despues.length; i++) {
      if (/[\d,]/.test(despues[i]) && --cifras === 0) return i + 1;
    }
    return despues.length;
  }

  function iniciar() {
    if (window.top !== window.self) {
      document.getElementById("aviso-marco").hidden = false;
      return;
    }
    let datos;
    try {
      datos = JSON.parse(document.getElementById("datos-debo-declarar").textContent);
      if (!datos || !Array.isArray(datos.anios) || !datos.anios.length) throw new Error("sin años");
    } catch (error) {
      document.getElementById("aviso-datos").hidden = false;
      return;
    }

    const porId = function (id) { return document.getElementById(id); };
    const formulario = porId("formulario");
    const opcionesAnio = porId("opciones-anio");
    const campos = porId("campos");
    const tablero = porId("panel");
    const resultado = porId("resultado");
    const casillaIva = porId("responsable_iva");
    const cedula = porId("cedula");
    const hoy = hoyIso();

    datos.anios.forEach(function (anio, posicion) {
      const opcion = crear("label", "opcion-anio");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "anio";
      radio.value = String(anio.anio_gravable);
      radio.checked = posicion === 0;
      const yaPaso = ultimaFecha(anio) < hoy;
      opcion.append(
        radio,
        crear("span", "anio-numero", String(anio.anio_gravable)),
        crear("span", "anio-detalle", (yaPaso ? "se declaró en " : "se declara en ") + anio.anio_presentacion)
      );
      opcionesAnio.append(opcion);
    });
    porId("garantia-cifras").textContent = "Con las cifras oficiales de " +
      enLista(datos.anios.map(function (a) { return String(a.anio_gravable); }));

    // ---- una fila por condición: la pregunta, la casilla y su medidor ----

    const filas = {};
    const entradas = {};
    const previos = new WeakMap();
    const agrupados = new WeakMap();

    datos.anios[0].condiciones.forEach(function (condicion) {
      const clave = condicion.clave;
      const fila = crear("div", "fila");
      fila.id = "fila-" + clave;
      const icono = crear("span", "icono");
      icono.setAttribute("aria-hidden", "true");
      icono.append(dibujo(DIBUJOS[clave] || DIBUJOS.patrimonio_bruto));
      const texto = crear("div", "fila-texto");
      const etiqueta = crear("label");
      etiqueta.htmlFor = "campo-" + clave;
      const explica = crear("p", "explica");
      explica.id = "explica-" + clave;
      const sello = crear("span", "sello", "De tu exógena");
      sello.hidden = true;
      texto.append(sello, etiqueta, explica);

      const casilla = crear("div", "fila-casilla");
      const caja = crear("div", "entrada-pesos");
      const simbolo = crear("span", "simbolo", "$");
      simbolo.setAttribute("aria-hidden", "true");
      const entrada = document.createElement("input");
      entrada.type = "text";
      entrada.id = "campo-" + clave;
      entrada.name = clave;
      entrada.inputMode = "decimal";
      entrada.maxLength = 40;
      entrada.autocomplete = "off";
      entrada.spellcheck = false;
      entrada.setAttribute("aria-describedby", "explica-" + clave + " ayuda-" + clave + " error-" + clave);
      caja.append(simbolo, entrada);
      const medidor = crear("div", "medidor");
      medidor.setAttribute("aria-hidden", "true");
      const lleno = crear("span", "medidor-lleno");
      medidor.append(lleno, crear("span", "medidor-tope"));
      const ayuda = crear("p", "ayuda");
      ayuda.id = "ayuda-" + clave;
      const error = crear("p", "error");
      error.id = "error-" + clave;
      error.hidden = true;
      casilla.append(caja, medidor, ayuda, error);
      fila.append(icono, texto, casilla);
      campos.append(fila);

      filas[clave] = { fila: fila, etiqueta: etiqueta, explica: explica, ayuda: ayuda, lleno: lleno, sello: sello };
      entradas[clave] = entrada;
      agrupados.set(entrada, "");
    });

    // ---- el anillo: un tramo por condición, que se enciende si se cumple ----

    const anillo = porId("anillo");
    const tramos = [];
    const total = datos.anios[0].condiciones.length + 1;
    const vuelta = 2 * Math.PI * 42;
    const largo = vuelta / total;
    for (let i = 0; i < total; i++) {
      const tramo = document.createElementNS(SVG, "circle");
      tramo.setAttribute("cx", "50");
      tramo.setAttribute("cy", "50");
      tramo.setAttribute("r", "42");
      tramo.setAttribute("stroke-dasharray", (largo - 13).toFixed(2) + " " + (vuelta - largo + 13).toFixed(2));
      tramo.setAttribute("stroke-dashoffset", (-i * largo).toFixed(2));
      anillo.append(tramo);
      tramos.push(tramo);
    }
    porId("anillo-total").textContent = "de " + total;

    function anioElegido() {
      const elegido = formulario.querySelector("input[name=anio]:checked");
      const valor = elegido ? Number(elegido.value) : datos.anios[0].anio_gravable;
      return datos.anios.find(function (a) { return a.anio_gravable === valor; }) || datos.anios[0];
    }

    function marcarError(entrada, idError, texto) {
      const error = porId(idError);
      error.textContent = texto;
      error.hidden = false;
      entrada.setAttribute("aria-invalid", "true");
    }

    function quitarError(entrada, idError) {
      const error = porId(idError);
      error.hidden = true;
      error.textContent = "";
      entrada.removeAttribute("aria-invalid");
    }

    function limpiarErrores() {
      formulario.querySelectorAll(".error").forEach(function (error) {
        error.hidden = true;
        error.textContent = "";
      });
      formulario.querySelectorAll("[aria-invalid]").forEach(function (entrada) {
        entrada.removeAttribute("aria-invalid");
      });
    }

    function mensajeCifra(error) {
      return "El valor " + error + ". Escribe solo la cifra en pesos, por ejemplo 45.000.000.";
    }

    function itemCondicion(cumple, nombre, detalle) {
      const item = crear("li", cumple ? "cumple" : "no-cumple");
      const marca = crear("span", "marca", cumple ? "✓" : "–");
      marca.setAttribute("aria-hidden", "true");
      const texto = crear("div", "texto");
      texto.append(
        crear("span", "solo-lectores", cumple ? "Cumple: " : "No cumple: "),
        crear("strong", null, nombre),
        crear("span", "cifras", detalle)
      );
      item.append(marca, texto);
      return item;
    }

    function mostrarFecha(anio, textoCedula) {
      const caja = porId("resultado-fecha");
      caja.replaceChildren();
      caja.hidden = false;
      if (!textoCedula.trim()) {
        caja.append(crear("p", null, "Escribe los dos últimos dígitos de tu cédula para ver tu fecha límite."));
        return;
      }
      if (dosUltimosDigitos(textoCedula) === null) {
        caja.append(crear("p", null, "Escribe solo los números de tu cédula para ver tu fecha límite."));
        return;
      }
      const fecha = fechaLimite(anio, textoCedula);
      if (fecha === null) {
        caja.append(crear("p", null, "No encontramos tu fecha en el calendario. Consúltala en dian.gov.co."));
        return;
      }
      const principal = crear("p", "fecha-principal");
      principal.append(
        "Tu fecha límite es el ",
        crear("strong", null, fechaLarga(fecha)),
        " (cédula terminada en " + dosUltimosDigitos(textoCedula) + ")."
      );
      caja.append(principal);
      if (fecha < hoyIso()) {
        caja.append(crear("p", "alerta",
          "Esa fecha ya pasó. Si no declaraste, hazlo cuanto antes: declarar tarde tiene una sanción que crece con cada mes de retraso."));
        if (anio.excepcion_calamidad) {
          caja.append(crear("p", "nota",
            "Excepción: " + anio.excepcion_calamidad.descripcion + " (" + anio.excepcion_calamidad.fuente + ")."));
        }
      }
      if (anio.nota_calendario) caja.append(crear("p", "nota", anio.nota_calendario));
    }

    // ---- el resultado en vivo ----

    // Se vuelve true con "Ver mi resultado" o al leer la exógena: desde ahí las
    // casillas vacías ya son respuestas ($ 0) y se puede decir "No estás obligado".
    let confirmado = false;
    let ultimoAnuncio = null;

    // Lo que llenó la exógena: su año y las casillas que siguen con su cifra.
    const exogena = { anio: null, claves: new Set() };
    const descarga = datos.descarga_windows && DESCARGA_OFICIAL.test(String(datos.descarga_windows.url))
      ? datos.descarga_windows
      : null;

    function marcarExogena(clave, viene) {
      filas[clave].fila.classList.toggle("de-exogena", viene);
      filas[clave].sello.hidden = !viene;
      if (viene) exogena.claves.add(clave);
      else exogena.claves.delete(clave);
    }

    function textoDeOrigen(anio) {
      if (!exogena.claves.size) return "";
      if (anio.anio_gravable !== exogena.anio) {
        return "Estas cifras son de tu exógena de " + exogena.anio + ", pero elegiste el año " + anio.anio_gravable + ".";
      }
      if (exogena.claves.size < anio.condiciones.length) return "Con tu exógena de " + exogena.anio + " y lo que cambiaste.";
      return "Con las cifras de tu exógena de " + exogena.anio + ".";
    }

    function pintar() {
      const anio = anioElegido();
      const lecturas = {};
      const valores = {};
      anio.condiciones.forEach(function (c) {
        const texto = entradas[c.clave].value;
        const leido = leerPesos(texto);
        lecturas[c.clave] = { vacio: !texto.trim(), ok: leido.ok };
        valores[c.clave] = leido.ok ? leido.valor : 0;
      });
      const respuesta = evaluar(anio, valores, casillaIva.checked);
      const iva = respuesta.responsable_iva;
      const cumplidas = respuesta.condiciones.filter(function (c) { return c.cumple; }).length + (iva ? 1 : 0);
      const cuantas = respuesta.condiciones.length + 1;
      const claves = Object.keys(lecturas);
      const escrito = iva || claves.some(function (k) { return !lecturas[k].vacio; });
      const ilegible = claves.some(function (k) { return !lecturas[k].ok; });
      const conErrores = formulario.querySelector("[aria-invalid='true']") !== null;

      respuesta.condiciones.forEach(function (c) {
        const fila = filas[c.clave];
        const conValor = lecturas[c.clave].ok && !lecturas[c.clave].vacio;
        fila.fila.classList.toggle("cumple", conValor && c.cumple);
        fila.lleno.style.width = conValor ? (Math.min(LUGAR_DEL_TOPE * c.valor / c.tope, 1) * 100).toFixed(1) + "%" : "0%";
        fila.ayuda.textContent = conValor ? textoComparado(c) : textoRegla(c);
      });
      porId("fila-responsable_iva").classList.toggle("cumple", iva);

      let titulo;
      let resumen;
      let corto;
      if (respuesta.obligado) {
        titulo = "Sí, debes declarar renta del año " + anio.anio_gravable;
        resumen = "Cumples " + cumplidas + " de las " + cuantas + " condiciones. Con una sola ya debes declarar.";
        corto = "Debes declarar: cumples " + cumplidas + (cumplidas === 1 ? " condición." : " condiciones.");
      } else if (ilegible) {
        titulo = "Hasta ahora no cumples ninguna condición";
        resumen = "Hay una cifra que todavía no se entiende: revísala antes de ver tu resultado.";
        corto = "Revisa la cifra que no se entiende.";
      } else if (confirmado) {
        titulo = "No estás obligado a declarar renta del año " + anio.anio_gravable;
        resumen = exogena.claves.size
          ? "No cumples ninguna de las " + cuantas + " condiciones con las cifras de tu exógena. " +
            "Si al cierre del año eras responsable de IVA, márcalo: eso solo ya obliga."
          : "No cumples ninguna de las " + cuantas + " condiciones con las cifras que escribiste.";
        corto = "No estás obligado a declarar.";
      } else if (escrito) {
        titulo = "Hasta ahora no cumples ninguna condición";
        resumen = "Las casillas vacías cuentan como " + pesos(0) + ". Cuando termines, toca «Ver mi resultado».";
        corto = "Hasta ahora no cumples ninguna condición.";
      } else {
        titulo = "Aquí verás si debes declarar";
        resumen = "Escribe las cifras de tu año: el resultado cambia mientras escribes.";
        corto = "Escribe tus cifras para ver el resultado.";
      }
      if (conErrores) corto = "Revisa lo que está marcado en rojo.";

      resultado.hidden = conErrores;
      porId("panel-aviso").hidden = !conErrores;
      tablero.classList.toggle("obligado", respuesta.obligado && !conErrores);
      porId("resultado-titulo").textContent = titulo;
      porId("resultado-resumen").textContent = resumen;
      const origen = porId("resultado-origen");
      origen.textContent = textoDeOrigen(anio);
      origen.hidden = !origen.textContent;
      origen.classList.toggle("alerta", exogena.claves.size > 0 && anio.anio_gravable !== exogena.anio);
      porId("descarga").hidden = !(descarga && respuesta.obligado && !conErrores);
      // La oferta de "Lo hacemos por ti" (solo con el servicio encendido) va con la descarga.
      const oferta = porId("oferta-servicio");
      if (oferta) oferta.hidden = !(respuesta.obligado && !conErrores);
      // Con la exógena leída, la app y el servicio pasan a su recuadro, junto al
      // «Listo»: quedan a la vista apenas se lee, sin bajar por el resultado.
      const opciones = porId("exogena-opciones");
      const cajas = [porId("descarga"), oferta].filter(Boolean);
      if (exogena.anio !== null) {
        cajas.forEach(function (caja) {
          if (caja.parentNode !== opciones) opciones.append(caja);
        });
      }
      const ofrecidas = cajas.filter(function (caja) { return !caja.hidden; }).length;
      porId("exogena-siguiente").hidden = exogena.anio === null || ofrecidas === 0;
      porId("exogena-siguiente-titulo").textContent = "Con estas cifras debes declarar renta del año " +
        anio.anio_gravable + (ofrecidas > 1 ? ". Elige cómo hacerla:" : ". Así puedes hacerla:");
      // Lo que el resultado ya ofrece no se repite en las tarjetas del final.
      const appAlFinal = document.querySelector("main .siguiente:not(.siguiente-servicio)");
      const servicioAlFinal = document.querySelector("main .siguiente-servicio");
      if (appAlFinal) appAlFinal.hidden = !porId("descarga").hidden;
      if (servicioAlFinal) servicioAlFinal.hidden = Boolean(oferta) && !oferta.hidden;
      const caminos = document.querySelector("main > .caminos");
      if (caminos) caminos.hidden = Boolean(appAlFinal && appAlFinal.hidden && servicioAlFinal && servicioAlFinal.hidden);

      // Con el resultado ya listo (por la exógena o por el botón), el botón sobra:
      // desde ahí el resultado cambia solo. En el celular, donde el resultado queda
      // abajo, la barra sigue con el resultado corto y un enlace para bajar a verlo.
      porId("envio").classList.toggle("listo", confirmado);
      porId("ver-resultado").hidden = confirmado;
      porId("ir-resultado").hidden = !confirmado;

      // Las condiciones que ya obligan, a la vista sin abrir el detalle.
      const etiquetas = porId("resultado-cumplidas");
      const nombres = respuesta.condiciones
        .filter(function (c) { return c.cumple; })
        .map(function (c) { return NOMBRE_CORTO[c.clave] || c.descripcion; });
      if (iva) nombres.push(NOMBRE_CORTO.responsable_iva);
      etiquetas.replaceChildren();
      nombres.forEach(function (nombre) { etiquetas.append(crear("li", null, nombre)); });
      etiquetas.hidden = nombres.length === 0;

      const lista = porId("resultado-condiciones");
      lista.replaceChildren();
      respuesta.condiciones.forEach(function (c, i) {
        const lectura = lecturas[c.clave];
        let escritoAqui;
        if (!lectura.ok) escritoAqui = "Esta cifra todavía no se entiende. ";
        else if (lectura.vacio) escritoAqui = (confirmado ? "Lo dejaste en blanco: cuenta como " : "En blanco: cuenta como ") + pesos(0) + ". ";
        else escritoAqui = (exogena.claves.has(c.clave) ? "Tu exógena dice " : "Escribiste ") + pesos(c.valor) + ". ";
        lista.append(itemCondicion(c.cumple, NOMBRE_CORTO[c.clave] || c.descripcion, escritoAqui + textoRegla(c)));
        if (tramos[i]) tramos[i].classList.toggle("encendido", c.cumple);
      });
      lista.append(itemCondicion(iva, NOMBRE_CORTO.responsable_iva, iva ? "Marcaste que sí." : "Marcaste que no."));
      if (tramos[cuantas - 1]) tramos[cuantas - 1].classList.toggle("encendido", iva);
      porId("anillo-cuenta").textContent = String(cumplidas);
      porId("resultado-nota").textContent = anio.nota_topes;

      if (respuesta.obligado && !conErrores) {
        mostrarFecha(anio, cedula.value);
      } else {
        porId("resultado-fecha").replaceChildren();
        porId("resultado-fecha").hidden = true;
      }

      const estado = porId("estado-corto");
      estado.textContent = corto;
      estado.classList.toggle("obligado", respuesta.obligado && !conErrores);
      // Quien usa lector de pantalla oye el resultado solo cuando cambia.
      if (ultimoAnuncio !== null && corto !== ultimoAnuncio) porId("anuncio").textContent = corto;
      ultimoAnuncio = corto;
    }

    function mostrarAnio() {
      const anio = anioElegido();
      anio.condiciones.forEach(function (condicion) {
        filas[condicion.clave].etiqueta.textContent = condicion.descripcion;
        filas[condicion.clave].explica.textContent = condicion.ayuda;
      });
      porId("titulo-cifras").textContent = "Tus cifras de " + anio.anio_gravable + ", en pesos";
      porId("fuente-uvt").textContent = "Topes calculados con la UVT de " + anio.anio_gravable + ": " +
        pesos(anio.uvt.valor) + " (" + anio.uvt.fuente + ").";
      porId("tablero-anio").textContent = "Año " + anio.anio_gravable;
      pintar();
    }

    function agruparAlEscribir(entrada, evento) {
      const previo = previos.get(entrada);
      previos.delete(entrada);
      const tipo = evento.inputType || "";
      const puntoAjeno = String(evento.data || "").indexOf(".") !== -1 || tipo.indexOf("insertFrom") === 0;
      const propios = previo !== undefined && previo === agrupados.get(entrada) && !puntoAjeno;
      const texto = entrada.value;
      const nuevo = cifraAgrupada(texto, propios);
      if (nuevo === null || nuevo.length > entrada.maxLength) {
        agrupados.set(entrada, null);
        return;
      }
      if (nuevo !== texto) {
        const cursor = entrada.selectionStart;
        entrada.value = nuevo;
        if (document.activeElement === entrada && cursor !== null) {
          const lugar = posicionEquivalente(texto, cursor, nuevo);
          entrada.setSelectionRange(lugar, lugar);
        }
      }
      agrupados.set(entrada, nuevo);
    }

    Object.keys(entradas).forEach(function (clave) {
      const entrada = entradas[clave];
      entrada.addEventListener("beforeinput", function () {
        previos.set(entrada, entrada.value);
      });
      entrada.addEventListener("input", function (evento) {
        if (exogena.claves.has(clave)) marcarExogena(clave, false);
        agruparAlEscribir(entrada, evento);
        if (entrada.getAttribute("aria-invalid") === "true" && leerPesos(entrada.value).ok) {
          quitarError(entrada, "error-" + clave);
        }
        pintar();
      });
      entrada.addEventListener("blur", function () {
        const leido = leerPesos(entrada.value);
        if (leido.ok && leido.valor > 0) {
          entrada.value = formatoCifra.format(leido.valor);
          agrupados.set(entrada, entrada.value);
        } else if (!leido.ok) {
          marcarError(entrada, "error-" + clave, mensajeCifra(leido.error));
        }
        pintar();
      });
    });

    cedula.addEventListener("input", function () {
      if (cedula.getAttribute("aria-invalid") === "true" && (!cedula.value.trim() || dosUltimosDigitos(cedula.value) !== null)) {
        quitarError(cedula, "error-cedula");
      }
      pintar();
    });
    cedula.addEventListener("blur", function () {
      if (cedula.value.trim() && dosUltimosDigitos(cedula.value) === null) {
        marcarError(cedula, "error-cedula", "Escribe solo los números de tu cédula.");
      }
      pintar();
    });

    function responder(evento) {
      evento.preventDefault();
      limpiarErrores();
      const anio = anioElegido();
      let primero = null;
      anio.condiciones.forEach(function (condicion) {
        const entrada = entradas[condicion.clave];
        const leido = leerPesos(entrada.value);
        if (!leido.ok) {
          marcarError(entrada, "error-" + condicion.clave, mensajeCifra(leido.error));
          primero = primero || entrada;
        }
      });
      if (cedula.value.trim() && dosUltimosDigitos(cedula.value) === null) {
        marcarError(cedula, "error-cedula", "Escribe solo los números de tu cédula.");
        primero = primero || cedula;
      }
      if (primero) {
        pintar();
        primero.focus();
        return;
      }
      confirmado = true;
      pintar();
      porId("resultado-titulo").focus();
    }

    // ---- la exógena: se lee aquí mismo (exogena.js) y llena el formulario ----

    function mensajeDeLaExogena(error) {
      const codigo = error && error.codigo;
      if (codigo === "pesado") {
        return "Este archivo pesa más de 8 MB: no parece la exógena de la DIAN, que pesa mucho menos. Revisa que sea el archivo correcto.";
      }
      if (codigo === "pdf") return "Este archivo es un PDF. Sube el Excel (.xlsx) que se descarga en la DIAN con «Guardar».";
      if (codigo === "excel-antiguo") {
        return "Este archivo es un Excel antiguo (.xls) o tiene contraseña. Sube el .xlsx tal como lo descargaste de la DIAN.";
      }
      if (codigo === "no-excel") return "Este archivo no es un Excel. Sube el .xlsx tal como lo descargaste de la DIAN.";
      if (codigo === "navegador") return "Tu navegador no puede leer el archivo aquí. Actualízalo o escribe tus cifras a mano.";
      if (codigo === "sin-anio") {
        return "Tu exógena no dice de qué año es. Descárgala otra vez en la DIAN o escribe tus cifras a mano.";
      }
      if (codigo === "cifra") {
        return "La cifra de «" + (NOMBRE_CORTO[error.dato] || "una condición") + "» en tu exógena no se puede usar: " +
          "es negativa o demasiado grande. Revisa el archivo o escribe tus cifras a mano.";
      }
      return "Este archivo no parece la exógena de la DIAN. Sube el .xlsx tal como lo descargaste, sin cambiarlo, o escribe tus cifras a mano.";
    }

    function llenarConExogena(leida, avisar) {
      const anio = datos.anios.find(function (a) { return a.anio_gravable === leida.anio; });
      if (!anio) {
        avisar("error", "Tu exógena es del año " + leida.anio + " y esta página calcula " +
          enLista(datos.anios.map(function (a) { return String(a.anio_gravable); })) +
          ". Descarga en la DIAN la del año que vas a declarar.");
        return;
      }
      formulario.querySelectorAll("input[name=anio]").forEach(function (radio) {
        radio.checked = Number(radio.value) === anio.anio_gravable;
      });
      Object.keys(entradas).forEach(function (clave) {
        const entrada = entradas[clave];
        entrada.value = formatoCifra.format(leida.topes[clave] || 0);
        agrupados.set(entrada, entrada.value);
        quitarError(entrada, "error-" + clave);
        marcarExogena(clave, true);
      });
      // Solo los dos últimos dígitos, que es lo que pide la fecha límite.
      const digitos = leida.cedulaDeCiudadania ? dosUltimosDigitos(leida.documento) : null;
      if (digitos !== null) {
        cedula.value = digitos;
        quitarError(cedula, "error-cedula");
      }
      exogena.anio = anio.anio_gravable;
      confirmado = true;
      // Las cifras ya están escritas: "o escribe tus cifras a mano" ya no aplica.
      porId("o-escribe").hidden = true;
      porId("exogena-boton-texto").textContent = "Subir otra exógena (.xlsx)";
      // Ya la tiene, así que sabe bajarla: la explicación y la ayuda para
      // descargarla sobran. Subir otra sigue a mano, sin recargar la página.
      porId("exogena").classList.add("leida");
      ["exogena-explica", "exogena-dian", "exogena-privado", "exogena-como"].forEach(function (id) {
        porId(id).hidden = true;
      });
      mostrarAnio();
      avisar("ok", "Listo: tu exógena de " + anio.anio_gravable + " llenó tus cinco cifras" +
        (digitos !== null ? " y tu fecha límite" : "") +
        ". Revísalas y suma lo que nadie le haya reportado a la DIAN, como un pago en efectivo.");
    }

    function iniciarExogena() {
      const zona = porId("exogena");
      const selector = porId("archivo-exogena");
      const estado = porId("exogena-estado");
      const anuncio = porId("exogena-anuncio");
      const lector = window.DeclaraSinMiedoExogena;
      if (!lector || typeof lector.leer !== "function") {
        zona.hidden = true;
        porId("o-escribe").hidden = true;
        return;
      }
      // Si se suben dos archivos seguidos, solo cuenta el último.
      let turno = 0;

      function avisar(clase, texto) {
        estado.className = "exogena-estado " + clase;
        estado.textContent = texto;
        estado.hidden = false;
        anuncio.textContent = texto;
      }

      async function usar(archivo) {
        if (!archivo) return;
        const mio = ++turno;
        avisar("leyendo", "Leyendo tu exógena…");
        let leida;
        try {
          leida = await lector.leer(archivo);
        } catch (error) {
          if (mio === turno) avisar("error", mensajeDeLaExogena(error));
          return;
        }
        if (mio === turno) llenarConExogena(leida, avisar);
      }

      function conArchivos(evento) {
        const tipos = evento.dataTransfer && evento.dataTransfer.types;
        return Boolean(tipos) && Array.prototype.indexOf.call(tipos, "Files") !== -1;
      }

      selector.addEventListener("change", function () {
        const archivo = selector.files && selector.files[0];
        // Así se puede volver a subir el mismo archivo.
        selector.value = "";
        usar(archivo);
      });
      zona.addEventListener("dragover", function (evento) {
        if (!conArchivos(evento)) return;
        evento.preventDefault();
        evento.dataTransfer.dropEffect = "copy";
        zona.classList.add("encima");
      });
      zona.addEventListener("dragleave", function (evento) {
        if (!zona.contains(evento.relatedTarget)) zona.classList.remove("encima");
      });
      zona.addEventListener("drop", function (evento) {
        if (!conArchivos(evento)) return;
        evento.preventDefault();
        zona.classList.remove("encima");
        usar(evento.dataTransfer.files[0]);
      });
      // Un archivo soltado fuera del cuadro no reemplaza la página.
      ["dragover", "drop"].forEach(function (tipo) {
        window.addEventListener(tipo, function (evento) {
          if (conArchivos(evento) && !zona.contains(evento.target)) {
            evento.preventDefault();
            evento.dataTransfer.dropEffect = "none";
          }
        });
      });
    }

    if (descarga) {
      porId("descarga-enlace").href = descarga.url;
      porId("descarga-detalle").textContent = "Instalador oficial, versión " + descarga.version + ", unos " +
        descarga.megas + " MB. Después la app te avisa cuando hay una versión nueva.";
      porId("descarga-huella").textContent = descarga.sha256;
      porId("descarga-equipo").textContent = textoDelEquipo(navigator.userAgent || "", navigator.maxTouchPoints || 0);
    }

    const reforma = datos.reforma;
    if (reforma && typeof reforma.estado === "string") {
      const pie = porId("pie-reforma");
      const nombre = typeof reforma.titulo === "string" ? reforma.titulo + ". " : "";
      pie.textContent = "Reforma tributaria: " + nombre + reforma.estado + " Esta página calcula con la ley vigente para cada año.";
      pie.hidden = false;
    }
    opcionesAnio.addEventListener("change", mostrarAnio);
    casillaIva.addEventListener("change", pintar);
    formulario.addEventListener("submit", responder);
    // Al volver con "Atrás", el navegador puede conservar el año o la casilla de IVA.
    window.addEventListener("pageshow", pintar);
    iniciarExogena();
    mostrarAnio();
    formulario.hidden = false;
    tablero.hidden = false;

    if (window.isSecureContext && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(function () {
        // Sin trabajador de servicio la página igual funciona; solo no abre sin internet.
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
