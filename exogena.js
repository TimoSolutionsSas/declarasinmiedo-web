// DeclaraSinMiedo, versión web gratuita: lee la información exógena.
//
// La persona sube el Excel de "Información exógena" que descarga de la DIAN y
// esta página saca de él lo mismo que lee la app de escritorio
// (app/extraccion/parser_exogena_dian.py): de la hoja «Reporte», el año (C4),
// el tipo y el número de documento (C6 y C7) y los cinco «Topes» (F15 a F19).
// El nombre de la persona no se lee.
//
// La lectura ocurre en el navegador: el archivo no se envía a ningún lado. Un .xlsx es
// un .zip con archivos XML; aquí se abre sin librerías de afuera y con
// límites, para que un archivo armado a propósito (una "bomba" de compresión,
// un XML con entidades o un zip que miente sobre su tamaño) no pueda trabar la
// página: se rechaza y se explica.
//
// normalizarMoneda también se carga desde Node en las pruebas, que la comparan
// con normalizar_moneda de la app caso por caso.
(function () {
  "use strict";

  // ---------------- las cifras escritas como texto, igual que la app ----------------

  // Los espacios que quita str.strip() de Python, ni uno más ni uno menos.
  const ESPACIOS_A_LOS_LADOS = /^[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;

  // app/extraccion/normalizacion.py, _resolver_separador_unico: dos cifras
  // después de un único separador son centavos; si no, son miles.
  function separadorUnico(texto, separador) {
    const partes = texto.split(separador);
    const decimal = partes.length === 2 && partes[1].length === 2;
    return partes.join(decimal ? "." : "");
  }

  // app/extraccion/normalizacion.py, normalizar_moneda. null si no hay nada que
  // leer con confianza: nunca adivina.
  function normalizarMoneda(valor) {
    if (valor === null || valor === undefined) return null;
    if (typeof valor === "number") return valor;
    if (typeof valor === "boolean") return valor ? 1 : 0;
    let limpio = String(valor).replace(ESPACIOS_A_LOS_LADOS, "");
    if (!limpio) return null;
    let negativo = false;
    if (limpio.startsWith("(") && limpio.endsWith(")")) {
      negativo = true;
      limpio = limpio.replace(/^[()]+|[()]+$/g, "");
    }
    if (limpio.startsWith("-")) {
      negativo = true;
      limpio = limpio.slice(1);
    }
    limpio = limpio.replace(/[^0-9.,]/g, "");
    if (!limpio) return null;
    const conComa = limpio.indexOf(",") !== -1;
    const conPunto = limpio.indexOf(".") !== -1;
    let numero = limpio;
    if (conComa && conPunto) {
      numero = limpio.lastIndexOf(",") > limpio.lastIndexOf(".")
        ? limpio.split(".").join("").split(",").join(".")
        : limpio.split(",").join("");
    } else if (conComa) {
      numero = separadorUnico(limpio, ",");
    } else if (conPunto) {
      numero = separadorUnico(limpio, ".");
    }
    // Lo que acepta float() de Python con solo cifras y puntos.
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(numero)) return null;
    const resultado = Number(numero);
    return negativo ? -resultado : resultado;
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { normalizarMoneda: normalizarMoneda };
    return;
  }

  // ---------------- el archivo .xlsx, con límites ----------------

  const LIMITE = {
    // La exógena de la DIAN pesa unos cientos de KB.
    archivo: 8 * 1024 * 1024,
    entradas: 500,
    // Lo que se descomprime de cada parte y de todas juntas.
    porParte: 16 * 1024 * 1024,
    total: 32 * 1024 * 1024,
  };
  // El mismo límite que acepta la app de escritorio para una cifra.
  const MAXIMO_PESOS = 1e13;
  const NOMBRE_HOJA = "Reporte";
  // Fila de cada «Tope» en la hoja y la casilla de la página que llena
  // (parser_exogena_dian.py, _NOMBRES_TOPES y _TOPE_A_CAMPO_OBLIGACION).
  const TOPES = [
    [15, "ingresos_brutos"],
    [16, "patrimonio_bruto"],
    [17, "consumos_tarjeta_credito"],
    [18, "consignaciones_depositos_inversiones"],
    [19, "compras_y_consumos"],
  ];
  const ULTIMA_FILA = 19;

  function falla(codigo, dato) {
    const error = new Error(codigo);
    error.codigo = codigo;
    error.dato = dato;
    return error;
  }

  function soportado() {
    if (typeof DecompressionStream !== "function" || typeof Blob !== "function" ||
        typeof Blob.prototype.stream !== "function") return false;
    try {
      new DecompressionStream("deflate-raw");
      return true;
    } catch (error) {
      return false;
    }
  }

  function empiezaCon(bytes, firma) {
    if (bytes.length < firma.length) return false;
    for (let i = 0; i < firma.length; i++) if (bytes[i] !== firma[i]) return false;
    return true;
  }

  // Las partes del zip, según su directorio central (el que manda en un zip).
  function directorio(bytes, vista) {
    const largo = bytes.length;
    if (largo < 22) throw falla("formato");
    let fin = -1;
    for (let i = largo - 22, hasta = Math.max(0, largo - 22 - 0xffff); i >= hasta; i--) {
      if (vista.getUint32(i, true) === 0x06054b50) {
        fin = i;
        break;
      }
    }
    if (fin < 0) throw falla("formato");
    const total = vista.getUint16(fin + 10, true);
    const tamano = vista.getUint32(fin + 12, true);
    const inicio = vista.getUint32(fin + 16, true);
    // Sin zips partidos en varios discos ni zip64: una exógena no los usa.
    if (vista.getUint16(fin + 4, true) !== 0 || vista.getUint16(fin + 6, true) !== 0 ||
        vista.getUint16(fin + 8, true) !== total || total === 0xffff ||
        tamano === 0xffffffff || inicio === 0xffffffff) throw falla("formato");
    if (total > LIMITE.entradas || inicio + tamano > fin) throw falla("formato");
    const nombres = new TextDecoder("utf-8");
    const partes = new Map();
    let p = inicio;
    for (let n = 0; n < total; n++) {
      if (p + 46 > fin || vista.getUint32(p, true) !== 0x02014b50) throw falla("formato");
      const largoNombre = vista.getUint16(p + 28, true);
      const siguiente = p + 46 + largoNombre + vista.getUint16(p + 30, true) + vista.getUint16(p + 32, true);
      if (siguiente > fin) throw falla("formato");
      const nombre = nombres.decode(bytes.subarray(p + 46, p + 46 + largoNombre));
      // Dos partes con el mismo nombre: no se sabe cuál es la buena.
      if (partes.has(nombre)) throw falla("formato");
      partes.set(nombre, {
        marcas: vista.getUint16(p + 8, true),
        metodo: vista.getUint16(p + 10, true),
        comprimido: vista.getUint32(p + 20, true),
        tamano: vista.getUint32(p + 24, true),
        local: vista.getUint32(p + 42, true),
      });
      p = siguiente;
    }
    return partes;
  }

  function unir(trozos, total) {
    const salida = new Uint8Array(total);
    let lugar = 0;
    trozos.forEach(function (trozo) {
      salida.set(trozo, lugar);
      lugar += trozo.length;
    });
    return salida;
  }

  // Descomprime sin pasar del tamaño que la parte dice tener: si el archivo
  // miente, se detiene apenas lo nota.
  async function inflar(datos, esperado) {
    const lector = new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const trozos = [];
    let total = 0;
    try {
      for (;;) {
        const leido = await lector.read();
        if (leido.done) break;
        total += leido.value.length;
        if (total > esperado) throw falla("formato");
        trozos.push(leido.value);
      }
    } catch (error) {
      lector.cancel().catch(function () {});
      throw error && error.codigo ? error : falla("formato");
    }
    if (total !== esperado) throw falla("formato");
    return unir(trozos, total);
  }

  async function sacar(bytes, vista, parte, presupuesto) {
    // Cifrada, o con tamaños de zip64: no es una exógena tal como la entrega la DIAN.
    if ((parte.marcas & 0x0001) !== 0 || parte.comprimido === 0xffffffff ||
        parte.tamano === 0xffffffff || parte.local === 0xffffffff) throw falla("formato");
    if (parte.tamano > LIMITE.porParte || parte.tamano > presupuesto.restante) throw falla("formato");
    const p = parte.local;
    if (p + 30 > bytes.length || vista.getUint32(p, true) !== 0x04034b50) throw falla("formato");
    const inicio = p + 30 + vista.getUint16(p + 26, true) + vista.getUint16(p + 28, true);
    const fin = inicio + parte.comprimido;
    if (fin > bytes.length) throw falla("formato");
    let salida;
    if (parte.metodo === 0 && parte.comprimido === parte.tamano) {
      salida = bytes.subarray(inicio, fin);
    } else if (parte.metodo === 8) {
      salida = await inflar(bytes.subarray(inicio, fin), parte.tamano);
    } else {
      throw falla("formato");
    }
    presupuesto.restante -= salida.length;
    return salida;
  }

  const TEXTO_UTF8 = new TextDecoder("utf-8", { fatal: true });

  // ---------------- un lector de XML pequeño y estricto ----------------
  //
  // Entiende solo lo que trae un .xlsx: etiquetas, atributos entre comillas,
  // texto, CDATA, comentarios e instrucciones. Sin DOCTYPE ni entidades
  // propias, así nada puede crecer al leerse, y un XML mal formado se rechaza.
  // (El lector del navegador, ante un XML roto, arma un aviso con estilos
  // escritos adentro, que la política de contenido de esta página bloquea.)

  const PIEZA = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s<>\/]+)\s*>|<([^\s<>\/!?]+)((?:\s+[^\s<>\/=]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
  const ATRIBUTO = /([^\s<>\/=]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;
  const ENTIDADES = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };

  function decodificar(texto) {
    if (texto.indexOf("&") === -1) return texto;
    return texto.replace(/&(?:(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z]+);)?/g, function (todo, nombre) {
      if (!nombre) throw falla("formato");
      if (nombre.charAt(0) === "#") {
        const codigo = nombre.charAt(1) === "x" ? parseInt(nombre.slice(2), 16) : parseInt(nombre.slice(1), 10);
        if (codigo > 0x10ffff || (codigo >= 0xd800 && codigo <= 0xdfff) ||
            (codigo < 0x20 && codigo !== 0x9 && codigo !== 0xa && codigo !== 0xd)) throw falla("formato");
        return String.fromCodePoint(codigo);
      }
      if (!Object.prototype.hasOwnProperty.call(ENTIDADES, nombre)) throw falla("formato");
      return ENTIDADES[nombre];
    });
  }

  // "r:id" → "id"
  function nombreLocal(nombre) {
    return nombre.slice(nombre.indexOf(":") + 1);
  }

  function atributosDe(texto) {
    const lista = [];
    ATRIBUTO.lastIndex = 0;
    for (let encontrado = ATRIBUTO.exec(texto); encontrado; encontrado = ATRIBUTO.exec(texto)) {
      lista.push([encontrado[1], decodificar(encontrado[2] !== undefined ? encontrado[2] : encontrado[3])]);
    }
    return lista;
  }

  function atributo(nodo, nombre) {
    for (let i = 0; i < nodo.atributos.length; i++) if (nodo.atributos[i][0] === nombre) return nodo.atributos[i][1];
    return null;
  }

  // Un árbol simple: cada nodo con su nombre sin prefijo, sus atributos, sus
  // hijos y su texto.
  function leerXml(bytes) {
    let texto;
    try {
      texto = TEXTO_UTF8.decode(bytes);
    } catch (error) {
      throw falla("formato");
    }
    if (/<!DOCTYPE|<!ENTITY/i.test(texto)) throw falla("formato");
    const documento = { nombre: "", completo: "", atributos: [], hijos: [], textos: [] };
    const pila = [documento];
    let posicion = 0;
    while (posicion < texto.length) {
      PIEZA.lastIndex = posicion;
      const pieza = PIEZA.exec(texto);
      if (!pieza) throw falla("formato");
      posicion = PIEZA.lastIndex;
      const actual = pila[pila.length - 1];
      if (pieza[3] !== undefined) {
        // Un XML tiene una sola raíz.
        if (actual === documento && documento.hijos.length) throw falla("formato");
        const nodo = { nombre: nombreLocal(pieza[3]), completo: pieza[3], atributos: atributosDe(pieza[4]), hijos: [], textos: [] };
        actual.hijos.push(nodo);
        if (!pieza[5]) pila.push(nodo);
      } else if (pieza[2] !== undefined) {
        if (actual === documento || actual.completo !== pieza[2]) throw falla("formato");
        pila.pop();
      } else if (pieza[1] !== undefined) {
        if (actual === documento) throw falla("formato");
        actual.textos.push(pieza[1]);
      } else if (pieza[6] !== undefined) {
        if (actual !== documento) actual.textos.push(decodificar(pieza[6]));
        else if (/\S/.test(pieza[6])) throw falla("formato");
      }
    }
    if (pila.length !== 1 || documento.hijos.length !== 1) throw falla("formato");
    return documento;
  }

  // Los descendientes con ese nombre, en el orden del archivo.
  function nodos(raiz, nombre, soloElPrimero) {
    const encontrados = [];
    const pendientes = raiz.hijos.slice().reverse();
    while (pendientes.length) {
      const nodo = pendientes.pop();
      if (nodo.nombre === nombre) {
        encontrados.push(nodo);
        if (soloElPrimero) break;
      }
      for (let i = nodo.hijos.length - 1; i >= 0; i--) pendientes.push(nodo.hijos[i]);
    }
    return encontrados;
  }

  function primero(raiz, nombre) {
    return nodos(raiz, nombre, true)[0] || null;
  }

  function textoDe(nodo) {
    return nodo.textos.join("");
  }

  // "xl/" + "worksheets/sheet1.xml" → "xl/worksheets/sheet1.xml"
  function resolver(carpeta, destino) {
    const partes = (destino.charAt(0) === "/" ? destino.slice(1) : carpeta + destino).split("/");
    const limpio = [];
    partes.forEach(function (parte) {
      if (parte === "..") limpio.pop();
      else if (parte && parte !== ".") limpio.push(parte);
    });
    return limpio.join("/");
  }

  function relaciones(documento, carpeta) {
    return nodos(documento, "Relationship")
      .filter(function (r) { return atributo(r, "TargetMode") !== "External" && atributo(r, "Target"); })
      .map(function (r) {
        return { id: atributo(r, "Id"), tipo: atributo(r, "Type") || "", destino: resolver(carpeta, atributo(r, "Target")) };
      });
  }

  function idDeRelacion(hoja) {
    for (let i = 0; i < hoja.atributos.length; i++) {
      const nombre = hoja.atributos[i][0];
      if (nombre.indexOf(":") !== -1 && nombreLocal(nombre) === "id") return hoja.atributos[i][1];
    }
    return null;
  }

  // El texto de una celda con formato (varios trozos), sin la guía de
  // pronunciación (rPh), como lo lee openpyxl.
  function textoRico(nodo) {
    let texto = "";
    const pendientes = nodo.hijos.slice().reverse();
    while (pendientes.length) {
      const hijo = pendientes.pop();
      if (hijo.nombre === "rPh") continue;
      if (hijo.nombre === "t") {
        texto += textoDe(hijo);
        continue;
      }
      for (let i = hijo.hijos.length - 1; i >= 0; i--) pendientes.push(hijo.hijos[i]);
    }
    return texto;
  }

  function columnaDe(letras) {
    let numero = 0;
    for (let i = 0; i < letras.length; i++) numero = numero * 26 + (letras.charCodeAt(i) - 64);
    return numero;
  }

  // El valor de una celda como lo entrega openpyxl: null, texto, verdadero o
  // falso, o un número que recuerda si venía con decimales.
  function valorDe(celda, compartidos) {
    const tipo = atributo(celda, "t") || "n";
    if (tipo === "inlineStr") {
      const enLinea = primero(celda, "is");
      return enLinea ? textoRico(enLinea) : null;
    }
    const v = primero(celda, "v");
    if (!v) return null;
    const crudo = textoDe(v);
    if (tipo === "s") {
      const posicion = Number(crudo);
      if (!Number.isInteger(posicion) || posicion < 0 || posicion >= compartidos.length) throw falla("formato");
      return compartidos[posicion];
    }
    if (tipo === "str" || tipo === "e") return crudo;
    if (tipo === "b") return crudo.trim() === "1";
    if (tipo !== "n") throw falla("formato");
    if (!crudo.trim()) return null;
    const numero = Number(crudo);
    if (!Number.isFinite(numero)) throw falla("formato");
    return { numero: numero, conDecimales: /[.eE]/.test(crudo) };
  }

  // Las celdas que se necesitan (C4, C6, C7 y F15 a F19), sin recorrer las
  // miles de filas de partidas que vienen después.
  function celdasDe(hoja, compartidos) {
    const datos = primero(hoja, "sheetData");
    if (!datos) throw falla("formato");
    const celdas = new Map();
    let numeroFila = 0;
    for (let f = 0; f < datos.hijos.length; f++) {
      const fila = datos.hijos[f];
      if (fila.nombre !== "row") continue;
      const r = Number(atributo(fila, "r"));
      numeroFila = Number.isInteger(r) && r > numeroFila ? r : numeroFila + 1;
      if (numeroFila > ULTIMA_FILA) break;
      let numeroColumna = 0;
      for (let c = 0; c < fila.hijos.length; c++) {
        const celda = fila.hijos[c];
        if (celda.nombre !== "c") continue;
        const referencia = /^([A-Z]{1,3})(\d+)$/.exec(atributo(celda, "r") || "");
        numeroColumna = referencia ? columnaDe(referencia[1]) : numeroColumna + 1;
        if (numeroColumna === 3 || numeroColumna === 6) {
          celdas.set((numeroColumna === 3 ? "C" : "F") + numeroFila, valorDe(celda, compartidos));
        }
      }
    }
    return celdas;
  }

  // str(valor or "") de Python, para el año y el documento.
  function comoTextoDePython(valor) {
    if (valor === null || valor === undefined || valor === "" || valor === false) return "";
    if (valor === true) return "True";
    if (typeof valor === "object") {
      if (valor.numero === 0) return "";
      if (!valor.conDecimales) return String(valor.numero);
      return Number.isInteger(valor.numero) && Math.abs(valor.numero) < 1e16
        ? valor.numero.toFixed(0) + ".0"
        : String(valor.numero);
    }
    return String(valor);
  }

  async function leerLibro(bytes) {
    const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const partes = directorio(bytes, vista);
    const presupuesto = { restante: LIMITE.total };
    async function parte(nombre) {
      const encontrada = partes.get(nombre);
      return encontrada ? leerXml(await sacar(bytes, vista, encontrada, presupuesto)) : null;
    }
    const raiz = await parte("_rels/.rels");
    const principal = raiz && relaciones(raiz, "").find(function (r) { return /\/officeDocument$/.test(r.tipo); });
    if (!principal) throw falla("formato");
    const rutaLibro = principal.destino;
    const carpetaLibro = rutaLibro.slice(0, rutaLibro.lastIndexOf("/") + 1);
    const libro = await parte(rutaLibro);
    const relacionesLibro = await parte(carpetaLibro + "_rels/" + rutaLibro.slice(carpetaLibro.length) + ".rels");
    if (!libro || !relacionesLibro) throw falla("formato");
    const lista = relaciones(relacionesLibro, carpetaLibro);
    const hoja = nodos(libro, "sheet").find(function (h) { return atributo(h, "name") === NOMBRE_HOJA; });
    const id = hoja && idDeRelacion(hoja);
    const deLaHoja = id && lista.find(function (r) { return r.id === id; });
    if (!deLaHoja) throw falla("formato");
    const deLosTextos = lista.find(function (r) { return /\/sharedStrings$/.test(r.tipo); });
    const textos = deLosTextos ? await parte(deLosTextos.destino) : null;
    const compartidos = textos ? nodos(textos, "si").map(textoRico) : [];
    const documentoHoja = await parte(deLaHoja.destino);
    if (!documentoHoja) throw falla("formato");
    return celdasDe(documentoHoja, compartidos);
  }

  // Lee la exógena y entrega el año, si el documento es una cédula de
  // ciudadanía, los dígitos del documento y las cinco cifras. Si algo no
  // cuadra, falla con un código que la página explica en palabras.
  async function leer(archivo) {
    if (!archivo || typeof archivo.size !== "number") throw falla("formato");
    if (archivo.size > LIMITE.archivo) throw falla("pesado");
    if (!soportado()) throw falla("navegador");
    const bytes = new Uint8Array(await archivo.arrayBuffer());
    if (empiezaCon(bytes, [0x25, 0x50, 0x44, 0x46])) throw falla("pdf");
    if (empiezaCon(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) throw falla("excel-antiguo");
    if (!empiezaCon(bytes, [0x50, 0x4b, 0x03, 0x04])) throw falla("no-excel");
    const celdas = await leerLibro(bytes);

    const textoAnio = comoTextoDePython(celdas.get("C4")).replace(ESPACIOS_A_LOS_LADOS, "");
    if (!/^\d{1,6}$/.test(textoAnio)) throw falla("sin-anio");
    const tipo = comoTextoDePython(celdas.get("C6")).normalize("NFC").replace(ESPACIOS_A_LOS_LADOS, "");
    const documento = comoTextoDePython(celdas.get("C7")).replace(/\D/g, "");

    const topes = {};
    TOPES.forEach(function (tope) {
      const celda = celdas.get("F" + tope[0]);
      const valor = normalizarMoneda(celda && typeof celda === "object" ? celda.numero : celda);
      const cifra = valor === null ? 0 : valor;
      if (!Number.isFinite(cifra) || cifra < 0 || cifra > MAXIMO_PESOS) throw falla("cifra", tope[1]);
      topes[tope[1]] = cifra;
    });
    return {
      anio: Number(textoAnio),
      cedulaDeCiudadania: /^c\.?\s*c\.?$|ciudadan/i.test(tipo),
      documento: documento,
      topes: topes,
    };
  }

  window.DeclaraSinMiedoExogena = Object.freeze({ leer: leer });
})();
