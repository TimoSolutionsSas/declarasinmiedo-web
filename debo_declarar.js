// DeclaraSinMiedo, versión web gratuita: "¿Debo declarar renta?".
//
// Las cifras (topes, reglas y fechas límite) no están escritas aquí:
// construir_web.py se las pide al motor de la app de escritorio y las deja
// dentro de index.html, en el bloque "datos-debo-declarar". Esta página solo
// compara lo que la persona escribe con esas cifras. No guarda nada y no
// habla con ningún servidor.
//
// Las funciones de cálculo (leerPesos, dosUltimosDigitos, evaluar,
// fechaLimite y direccionSegura) también se cargan desde Node en las
// pruebas, que comparan su resultado con el del motor de Python caso por caso.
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

  const calculo = {
    leerPesos: leerPesos, dosUltimosDigitos: dosUltimosDigitos, evaluar: evaluar, fechaLimite: fechaLimite,
    direccionSegura: direccionSegura,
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

  function crear(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto != null) nodo.textContent = texto;
    return nodo;
  }

  function ultimaFecha(anio) {
    return Object.values(anio.vencimientos).sort().pop();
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

    const formulario = document.getElementById("formulario");
    const opcionesAnio = document.getElementById("opciones-anio");
    const campos = document.getElementById("campos");
    const resultado = document.getElementById("resultado");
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

    const entradas = {};
    datos.anios[0].condiciones.forEach(function (condicion) {
      const clave = condicion.clave;
      const campo = crear("div", "campo");
      const etiqueta = crear("label", null, condicion.descripcion);
      etiqueta.htmlFor = "campo-" + clave;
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
      entrada.setAttribute("aria-describedby", "ayuda-" + clave + " error-" + clave);
      entrada.addEventListener("blur", function () {
        const leido = leerPesos(entrada.value);
        if (leido.ok && leido.valor > 0) entrada.value = formatoCifra.format(leido.valor);
      });
      caja.append(simbolo, entrada);
      const ayuda = crear("p", "ayuda");
      ayuda.id = "ayuda-" + clave;
      const error = crear("p", "error");
      error.id = "error-" + clave;
      error.hidden = true;
      campo.append(etiqueta, caja, ayuda, error);
      campos.append(campo);
      entradas[clave] = entrada;
    });

    function anioElegido() {
      const elegido = formulario.querySelector("input[name=anio]:checked");
      const valor = elegido ? Number(elegido.value) : datos.anios[0].anio_gravable;
      return datos.anios.find(function (a) { return a.anio_gravable === valor; }) || datos.anios[0];
    }

    function mostrarAnio() {
      const anio = anioElegido();
      anio.condiciones.forEach(function (condicion) {
        document.getElementById("ayuda-" + condicion.clave).textContent =
          condicion.ayuda + " " + textoRegla(condicion);
      });
      document.getElementById("pie-uvt").textContent =
        "Topes del año " + anio.anio_gravable + ", calculados con la UVT de ese año: " +
        pesos(anio.uvt.valor) + " (" + anio.uvt.fuente + ").";
      resultado.hidden = true;
    }

    function marcarError(entrada, idError, texto) {
      const error = document.getElementById(idError);
      error.textContent = texto;
      error.hidden = false;
      entrada.setAttribute("aria-invalid", "true");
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

    function itemCondicion(cumple, descripcion, detalle) {
      const item = crear("li", cumple ? "cumple" : "no-cumple");
      const marca = crear("span", "marca", cumple ? "✓" : "–");
      marca.setAttribute("aria-hidden", "true");
      const texto = crear("div", "texto");
      texto.append(
        crear("span", "solo-lectores", cumple ? "Cumple: " : "No cumple: "),
        crear("strong", null, descripcion),
        crear("span", "cifras", detalle)
      );
      item.append(marca, texto);
      return item;
    }

    function mostrarFecha(anio, cedula) {
      const caja = document.getElementById("resultado-fecha");
      caja.replaceChildren();
      if (!cedula.trim()) {
        caja.append(crear("p", null, "Escribe los dos últimos dígitos de tu cédula para ver tu fecha límite."));
        caja.hidden = false;
        return;
      }
      const fecha = fechaLimite(anio, cedula);
      if (fecha === null) {
        caja.append(crear("p", null, "No encontramos tu fecha en el calendario. Consúltala en dian.gov.co."));
        caja.hidden = false;
        return;
      }
      const principal = crear("p", "fecha-principal");
      principal.append(
        "Tu fecha límite es el ",
        crear("strong", null, fechaLarga(fecha)),
        " (cédula terminada en " + dosUltimosDigitos(cedula) + ")."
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
      caja.hidden = false;
    }

    function responder(evento) {
      evento.preventDefault();
      limpiarErrores();
      const anio = anioElegido();
      const valores = {};
      const enBlanco = {};
      let primero = null;
      anio.condiciones.forEach(function (condicion) {
        const entrada = entradas[condicion.clave];
        const leido = leerPesos(entrada.value);
        if (leido.ok) {
          valores[condicion.clave] = leido.valor;
          enBlanco[condicion.clave] = !entrada.value.trim();
        } else {
          marcarError(entrada, "error-" + condicion.clave,
            "El valor " + leido.error + ". Escribe solo la cifra en pesos, por ejemplo 45.000.000.");
          primero = primero || entrada;
        }
      });
      const cedula = document.getElementById("cedula");
      if (cedula.value.trim() && dosUltimosDigitos(cedula.value) === null) {
        marcarError(cedula, "error-cedula", "Escribe solo los números de tu cédula.");
        primero = primero || cedula;
      }
      if (primero) {
        resultado.hidden = true;
        primero.focus();
        return;
      }

      const respuesta = evaluar(anio, valores, document.getElementById("responsable_iva").checked);
      const cumplidas = respuesta.condiciones.filter(function (c) { return c.cumple; }).length +
        (respuesta.responsable_iva ? 1 : 0);
      const total = respuesta.condiciones.length + 1;
      resultado.classList.toggle("obligado", respuesta.obligado);
      document.getElementById("resultado-titulo").textContent = respuesta.obligado
        ? "Sí, debes declarar renta del año " + anio.anio_gravable
        : "No estás obligado a declarar renta del año " + anio.anio_gravable;
      document.getElementById("resultado-resumen").textContent = respuesta.obligado
        ? "Cumples " + cumplidas + " de las " + total + " condiciones. Con una sola ya debes declarar."
        : "No cumples ninguna de las " + total + " condiciones con las cifras que escribiste.";

      const lista = document.getElementById("resultado-condiciones");
      lista.replaceChildren();
      respuesta.condiciones.forEach(function (c) {
        const escrito = enBlanco[c.clave] ? "Lo dejaste en blanco: cuenta como " + pesos(0) + ". " : "Escribiste " + pesos(c.valor) + ". ";
        lista.append(itemCondicion(c.cumple, c.descripcion, escrito + textoRegla(c)));
      });
      lista.append(itemCondicion(respuesta.responsable_iva, anio.responsable_iva.descripcion,
        respuesta.responsable_iva ? "Marcaste que sí." : "Marcaste que no."));
      document.getElementById("resultado-nota").textContent = anio.nota_topes;

      const caja = document.getElementById("resultado-fecha");
      if (respuesta.obligado) {
        mostrarFecha(anio, cedula.value);
      } else {
        caja.replaceChildren();
        caja.hidden = true;
      }
      resultado.hidden = false;
      document.getElementById("resultado-titulo").focus();
    }

    if (datos.reforma) {
      const pie = document.getElementById("pie-reforma");
      pie.textContent = "Reforma tributaria: " + datos.reforma + " Esta página calcula con la ley vigente para cada año.";
      pie.hidden = false;
    }
    opcionesAnio.addEventListener("change", mostrarAnio);
    formulario.addEventListener("submit", responder);
    mostrarAnio();
    formulario.hidden = false;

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
