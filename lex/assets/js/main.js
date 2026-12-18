(function () {
  let atti = [];
  let categoriaAttiva = new URLSearchParams(window.location.search).get("categoria") || "Tutti";
  let testoRicerca = "";

  // Stesse misure A4 di pdf-export.js (210x297 mm, 1 pt = 0.3528 mm),
  // disegnate a 5 px/mm (1050x1485 px) e poi ridotte in scala CSS.
  const PW = 210;
  const PH = 297;
  const PT_MM = 0.3528;
  const PX_MM = 5;

  const escHtml = t => (t == null ? "" : String(t)).replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function urlImmagineSicuro(valore) {
    const u = (valore || "").toString().trim();
    if (!u) return "";
    if (/^(https?:)?\/\//i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return "";
    return u;
  }

  function coloreSicuro(valore, fallback) {
    let c = (valore || "").toString().trim();
    if (!c) return fallback;
    if (/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) c = "#" + c;
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)) return c;
    if (/^(?:rgb|hsl)a?\(\s*[\d.\s,%/-]+\s*\)$/i.test(c)) return c;
    if (/^[a-z]{3,25}$/i.test(c)) return c;
    return fallback;
  }

  function sfondoSicuro(valore, fallback) {
    const c = (valore || "").toString().trim();
    if (!c) return fallback;
    if (/^(?:linear|radial)-gradient\([^;"'<>\\]+\)$/i.test(c) && !/url\s*\(/i.test(c)) return c;
    return coloreSicuro(c, fallback);
  }

  function num(v, d) {
    const n = parseFloat(v);
    return isFinite(n) ? n : d;
  }

  function htmlInTesto(html) {
    const src = (html == null ? "" : String(html))
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr)>/gi, "\n");
    const t = new DOMParser().parseFromString(src, "text/html").body.textContent || "";
    return t.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function haCopertinaPersonalizzata(atto) {
    const cop = atto && atto.copertina;
    if (!cop || typeof cop !== "object") return false;
    const modo = cop.modo || (cop.attiva ? "personalizzata" : "nessuna");
    if (modo !== "personalizzata") return false;
    const haSfondoImg = Boolean(urlImmagineSicuro(cop.immagineSfondo));
    const haElementi = Array.isArray(cop.elementi) && cop.elementi.length > 0;
    return haSfondoImg || haElementi;
  }

  function varsAtto(atto) {
    return {
      titolo: atto.titolo || "",
      sottotitolo: atto.sommario || "",
      numero: atto.numero || "",
      anno: atto.anno || "",
      data: atto.dataEmanazione || "",
      categoria: atto.categoria || "",
      ente: atto.promulgatoDa || "",
      atto: atto.titolo || ""
    };
  }

  function sost(testo, vars) {
    return (testo == null ? "" : String(testo)).replace(/\{(\w+)\}/g,
      (_, k) => (vars && vars[k] != null ? vars[k] : ""));
  }

  // Solo apici singoli: non rompe mai style="..."
  function fontCss(nome) {
    const raw = (nome || "helvetica").toString().trim();
    const f = raw.toLowerCase();
    if (f === "times" || f === "times new roman" || f === "serif") {
      return "'Times New Roman', 'Source Serif 4', Georgia, serif";
    }
    if (f === "courier" || f === "courier new" || f === "mono" || f === "monospace") {
      return "'Courier New', Courier, monospace";
    }
    if (f === "helvetica" || f === "arial" || f === "sans" || f === "sans-serif") {
      return "Helvetica, Arial, sans-serif";
    }
    const pulito = raw.replace(/["';<>\\{}]/g, "").trim();
    return pulito ? `'${pulito}', Helvetica, Arial, sans-serif` : "Helvetica, Arial, sans-serif";
  }

  function renderElementoCopertina(el, vars) {
    if (!el || typeof el !== "object") return "";
    const x = num(el.x, 0);
    const yy = num(el.y, 0);

    if (el.tipo === "testo") {
      const size = Math.min(120, Math.max(4, num(el.size, 14)));
      const w = Math.max(10, num(el.w, PW - x - 20));
      const stile = (el.stile || "normal").toString().trim().toLowerCase();
      const alignRaw = (el.align || "left").toString().trim().toLowerCase();
      const align = ["left", "center", "right"].includes(alignRaw) ? alignRaw : "left";
      const col = coloreSicuro(el.colore, "#000000");
      const weight = stile.includes("bold") ? "700" : "400";
      const fStyle = stile.includes("italic") || stile.includes("oblique") ? "italic" : "normal";
      const sizePx = size * PT_MM * PX_MM;
      const contenuto = escHtml(htmlInTesto(sost(el.testo, vars)));
      const styleStr = [
        `left:${x * PX_MM}px`,
        `top:${yy * PX_MM}px`,
        `width:${w * PX_MM}px`,
        `font-size:${sizePx.toFixed(2)}px`,
        `line-height:1.25`,
        `color:${col}`,
        `font-family:${fontCss(el.font)}`,
        `font-weight:${weight}`,
        `font-style:${fStyle}`,
        `text-align:${align}`
      ].join(";");
      return `<div class="copertina-el copertina-testo" style="${escHtml(styleStr)}">${contenuto}</div>`;
    }

    if (el.tipo === "immagine") {
      const w = Math.max(1, num(el.w, 60));
      const h = Math.max(1, num(el.h, 60));
      const url = urlImmagineSicuro(sost(el.src, vars));
      if (!url) return "";
      const fit = (el.adatta || "").toString().toLowerCase() === "riempi" ? "cover" : "contain";
      return `<img class="copertina-el" src="${escHtml(url)}" alt="" loading="lazy"
        style="left:${x * PX_MM}px;top:${yy * PX_MM}px;width:${w * PX_MM}px;height:${h * PX_MM}px;object-fit:${fit};object-position:center;"
        onerror="this.style.display='none'">`;
    }

    if (el.tipo === "rettangolo") {
      const w = num(el.w, 0);
      const h = num(el.h, 0);
      const sp = num(el.spessore, 0);
      const pieno = el.pieno !== false && el.pieno !== "false";
      if (!pieno && sp <= 0) return "";
      const bg = pieno ? coloreSicuro(el.riempimento, "#0b3d6e") : "transparent";
      const bordo = sp > 0 ? `${(sp * PX_MM).toFixed(2)}px solid ${coloreSicuro(el.bordo, "#000000")}` : "none";
      return `<div class="copertina-el" style="left:${x * PX_MM}px;top:${yy * PX_MM}px;width:${w * PX_MM}px;height:${h * PX_MM}px;background:${escHtml(bg)};border:${escHtml(bordo)};"></div>`;
    }

    if (el.tipo === "linea") {
      const col = coloreSicuro(el.colore, "#c9a227");
      const sp = Math.max(0.1, num(el.spessore, 1));
      const x2 = num(el.x2, x);
      const y2 = num(el.y2, yy);
      return `<svg class="copertina-linea" viewBox="0 0 ${PW} ${PH}" preserveAspectRatio="none">
        <line x1="${x}" y1="${yy}" x2="${x2}" y2="${y2}" stroke="${escHtml(col)}" stroke-width="${sp}" />
      </svg>`;
    }

    return "";
  }

  function renderCopertina(atto) {
    if (!haCopertinaPersonalizzata(atto)) return "";
    const cop = atto.copertina;
    const vars = varsAtto(atto);
    const bg = sfondoSicuro(cop.sfondo, "#ffffff");
    const imgSfondo = urlImmagineSicuro(cop.immagineSfondo);
    const elementi = Array.isArray(cop.elementi) ? cop.elementi : [];
    const co = cop.cornice;
    const corniceAttiva = Boolean(co && co.attiva);

    if (imgSfondo && !elementi.length && !corniceAttiva) {
      return `
        <div class="scheda-atto__copertina" aria-hidden="true" style="background:${escHtml(bg)};">
          <img class="copertina-solo-img" src="${escHtml(imgSfondo)}" alt="" loading="lazy"
               onerror="var c=this.closest('.scheda-atto');this.closest('.scheda-atto__copertina').remove();if(c)c.classList.remove('scheda-atto--con-copertina');">
        </div>`;
    }

    const htmlSfondoImg = imgSfondo
      ? `<img class="copertina-sfondo-img" src="${escHtml(imgSfondo)}" alt="" loading="lazy" onerror="this.style.display='none'">`
      : "";

    const htmlElementi = elementi.map(el => renderElementoCopertina(el, vars)).join("");

    let htmlCornice = "";
    if (corniceAttiva) {
      const m = Math.max(0, num(co.margine, 10));
      const sp = Math.max(0.1, num(co.spessore, 1));
      const col = coloreSicuro(co.colore, "#0b3d6e");
      htmlCornice = `<div class="copertina-el" style="left:${m * PX_MM}px;top:${m * PX_MM}px;width:${(PW - 2 * m) * PX_MM}px;height:${(PH - 2 * m) * PX_MM}px;border:${(sp * PX_MM).toFixed(2)}px solid ${escHtml(col)};"></div>`;
    }

    return `
      <div class="scheda-atto__copertina" aria-hidden="true">
        <div class="copertina-foglio" style="background:${escHtml(bg)};">
          ${htmlSfondoImg}
          ${htmlElementi}
          ${htmlCornice}
        </div>
      </div>`;
  }

  function categorieDisponibili() {
    return ["Tutti", ...new Set(atti.map(a => a.categoria))];
  }

  function filtrati() {
    const q = testoRicerca.trim().toLowerCase();
    return atti
      .filter(a => {
        const okCat = categoriaAttiva === "Tutti" || a.categoria === categoriaAttiva;
        const okTxt = !q
          || (a.titolo || "").toLowerCase().includes(q)
          || (a.sommario || "").toLowerCase().includes(q)
          || (a.categoria || "").toLowerCase().includes(q);
        return okCat && okTxt;
      })
      .sort((a, b) => Number(a.numero) - Number(b.numero));
  }

  function scheda(atto) {
    const badge = atto.stato === "vigente"
      ? `<span class="badge-stato">vigente</span>`
      : atto.stato === "annullato"
        ? `<span class="badge-stato annullato">annullato</span>`
        : `<span class="badge-stato abrogato">abrogato</span>`;
    const copertinaHtml = renderCopertina(atto);
    const classeCopertina = copertinaHtml ? " scheda-atto--con-copertina" : "";

    return `
      <a class="scheda-atto${classeCopertina}" href="atto.html?id=${encodeURIComponent(atto.id)}">
        ${copertinaHtml}
        <div class="scheda-atto__corpo">
          <div class="scheda-atto__meta">
            <span class="badge-categoria">${escHtml(atto.categoria)}</span>
            ${badge}
            <span>n. ${escHtml(atto.numero)}/${escHtml(atto.anno)} &middot; ${escHtml(atto.dataEmanazione)}</span>
          </div>
          <h3 class="scheda-atto__titolo">${escHtml(atto.titolo)}</h3>
          <p class="scheda-atto__sommario">${escHtml(atto.sommario)}</p>
        </div>
      </a>`;
  }

  function renderFiltri() {
    const el = document.getElementById("filtri-root");
    el.innerHTML = categorieDisponibili().map(cat =>
      `<button type="button" class="filtro ${cat === categoriaAttiva ? "attivo" : ""}" data-categoria="${escHtml(cat)}">${escHtml(cat)}</button>`
    ).join("");
    el.querySelectorAll(".filtro").forEach(btn => {
      btn.addEventListener("click", () => {
        categoriaAttiva = btn.dataset.categoria;
        renderFiltri();
        renderElenco();
      });
    });
  }

  function renderElenco() {
    const el = document.getElementById("elenco-root");
    const r = filtrati();
    document.getElementById("conteggio-risultati").textContent =
      r.length === atti.length ? `${atti.length} atti pubblicati` : `${r.length} risultati su ${atti.length} atti`;
    el.innerHTML = r.length === 0
      ? `<div class="nessun-risultato">Nessun atto corrisponde alla ricerca effettuata.</div>`
      : r.map(scheda).join("");
  }

  function renderStatistiche() {
    const vigenti = atti.filter(a => a.stato === "vigente").length;
    const categorie = new Set(atti.map(a => a.categoria)).size;
    document.getElementById("stat-totale").textContent = atti.length;
    document.getElementById("stat-vigenti").textContent = vigenti;
    document.getElementById("stat-categorie").textContent = categorie;
  }

  async function init() {
    renderTestata(
      categoriaAttiva === "Statuto Costituzionale" ? "statuto"
      : categoriaAttiva === "Regolamento" ? "regolamenti"
      : categoriaAttiva === "Codice" ? "codici"
      : "home"
    );
    renderFooter();

    try {
      atti = await API.loadAtti();
    } catch (e) {
      console.error(e);
      const dettaglio = e && e.message ? e.message : "errore sconosciuto";
      document.getElementById("elenco-root").innerHTML =
        `<div class="nessun-risultato">Errore nel caricamento degli atti (${dettaglio}). Controlla la console del browser e la configurazione delle variabili d'ambiente su Vercel (BIN_ID, API_KEY).</div>`;
      return;
    }

    renderStatistiche();
    renderFiltri();
    renderElenco();

    const input = document.getElementById("campo-ricerca");
    document.getElementById("form-ricerca").addEventListener("submit", e => {
      e.preventDefault();
      testoRicerca = input.value;
      renderElenco();
    });
    input.addEventListener("input", () => {
      testoRicerca = input.value;
      renderElenco();
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})(); 