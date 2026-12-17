(function () {
  let atti = [];
  let categoriaAttiva = new URLSearchParams(window.location.search).get("categoria") || "Tutti";
  let testoRicerca = "";

  // Scala virtuale del foglio A4: 2px per millimetro (210x297mm -> 420x594px)
  const MM = 2;
  const PT_TO_PX = (25.4 / 72) * MM;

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
    const c = (valore || "").toString().trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(c) || /^(rgb|hsl)a?\([\d\s.,%+-]+\)$/.test(c) || /^[a-zA-Z]{3,20}$/.test(c)) {
      return c;
    }
    return fallback;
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

  function risolviSegnaposto(testo, atto) {
    const valori = {
      titolo: atto.titolo || "",
      sottotitolo: atto.sommario || "",
      numero: atto.numero || "",
      anno: atto.anno || "",
      data: atto.dataEmanazione || "",
      categoria: atto.categoria || "",
      ente: atto.promulgatoDa || "",
      atto: atto.titolo || ""
    };
    return String(testo || "").replace(/\{(titolo|sottotitolo|numero|anno|data|categoria|ente|atto)\}/g,
      (_, chiave) => valori[chiave]);
  }

  function fontCss(nome) {
    const f = (nome || "helvetica").toLowerCase();
    if (f === "times" || f === "serif") return '"Times New Roman", "Source Serif 4", Georgia, serif';
    if (f === "courier" || f === "mono") return '"Courier New", Courier, monospace';
    return 'Helvetica, Arial, "Titillium Web", sans-serif';
  }

  function renderElementoCopertina(el, atto) {
    if (!el || typeof el !== "object") return "";
    const tipo = el.tipo;

    if (tipo === "rettangolo") {
      const x = (Number(el.x) || 0) * MM;
      const y = (Number(el.y) || 0) * MM;
      const w = (Number(el.w) || 0) * MM;
      const h = (Number(el.h) || 0) * MM;
      const bg = el.pieno ? coloreSicuro(el.riempimento, "transparent") : "transparent";
      const sp = (Number(el.spessore) || 0) * MM;
      const bordo = sp > 0 ? `${sp}px solid ${coloreSicuro(el.bordo, "#000000")}` : "none";
      return `<div class="copertina-el" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${bg};border:${bordo};"></div>`;
    }

    if (tipo === "linea") {
      const x1 = Number(el.x) || 0;
      const y1 = Number(el.y) || 0;
      const x2 = Number(el.x2) || 0;
      const y2 = Number(el.y2) || 0;
      const sp = Number(el.spessore) || 0.5;
      const col = coloreSicuro(el.colore, "#000000");
      return `<svg class="copertina-linea" viewBox="0 0 210 297" preserveAspectRatio="none">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${sp}" />
      </svg>`;
    }

    if (tipo === "immagine") {
      const src = urlImmagineSicuro(el.src);
      if (!src) return "";
      const x = (Number(el.x) || 0) * MM;
      const y = (Number(el.y) || 0) * MM;
      const w = (Number(el.w) || 0) * MM;
      const h = (Number(el.h) || 0) * MM;
      const adatta = (el.adatta || "contieni").toLowerCase();
      const fit = adatta === "copri" || adatta === "cover"
        ? "cover"
        : adatta === "stira" || adatta === "riempi" || adatta === "fill"
          ? "fill"
          : "contain";
      return `<img class="copertina-el" src="${escHtml(src)}" alt="" loading="lazy"
        style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;object-fit:${fit};"
        onerror="this.style.display='none'">`;
    }

    if (tipo === "testo") {
      const x = (Number(el.x) || 0) * MM;
      const sizePx = (Number(el.size) || 12) * PT_TO_PX;
      // In jsPDF la coordinata y corrisponde alla baseline della prima riga
      const y = (Number(el.y) || 0) * MM - sizePx * 0.85;
      const w = (Number(el.w) || 150) * MM;
      const col = coloreSicuro(el.colore, "#000000");
      const stile = (el.stile || "normal").toLowerCase();
      const weight = stile.includes("bold") ? "700" : "400";
      const fStyle = stile.includes("italic") || stile.includes("oblique") ? "italic" : "normal";
      const align = ["left", "center", "right"].includes(el.align) ? el.align : "left";
      const contenuto = escHtml(risolviSegnaposto(el.testo, atto));
      return `<div class="copertina-el copertina-testo" style="left:${x}px;top:${y}px;width:${w}px;font-size:${sizePx.toFixed(2)}px;color:${col};font-family:${fontCss(el.font)};font-weight:${weight};font-style:${fStyle};text-align:${align};">${contenuto}</div>`;
    }

    return "";
  }

  function renderCopertina(atto) {
    if (!haCopertinaPersonalizzata(atto)) return "";
    const cop = atto.copertina;
    const bg = coloreSicuro(cop.sfondo, "#ffffff");
    const imgSfondo = urlImmagineSicuro(cop.immagineSfondo);
    const elementi = Array.isArray(cop.elementi) ? cop.elementi : [];
    const corniceAttiva = Boolean(cop.cornice && cop.cornice.attiva);

    // Caso rapido: sola immagine di copertina a pagina piena (es. CC.png)
    if (imgSfondo && !elementi.length && !corniceAttiva) {
      return `
        <div class="scheda-atto__copertina" aria-hidden="true" style="background:${bg};">
          <img class="copertina-solo-img" src="${escHtml(imgSfondo)}" alt="" loading="lazy"
               onerror="this.closest('.scheda-atto__copertina').style.display='none'">
        </div>`;
    }

    let htmlCornice = "";
    if (corniceAttiva) {
      const m = (Number(cop.cornice.margine) || 10) * MM;
      const sp = (Number(cop.cornice.spessore) || 1) * MM;
      const col = coloreSicuro(cop.cornice.colore, "#0b3d6e");
      htmlCornice = `<div class="copertina-el" style="left:${m}px;top:${m}px;width:${420 - m * 2}px;height:${594 - m * 2}px;border:${sp}px solid ${col};"></div>`;
    }

    const htmlSfondoImg = imgSfondo
      ? `<img class="copertina-sfondo-img" src="${escHtml(imgSfondo)}" alt="" loading="lazy" onerror="this.style.display='none'">`
      : "";

    const htmlElementi = elementi.map(el => renderElementoCopertina(el, atto)).join("");

    return `
      <div class="scheda-atto__copertina" aria-hidden="true">
        <div class="copertina-foglio" style="background:${bg};">
          ${htmlSfondoImg}
          ${htmlCornice}
          ${htmlElementi}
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
        <div class="scheda-atto__corpo">
          <div class="scheda-atto__meta">
            <span class="badge-categoria">${escHtml(atto.categoria)}</span>
            ${badge}
            <span>n. ${escHtml(atto.numero)}/${escHtml(atto.anno)} &middot; ${escHtml(atto.dataEmanazione)}</span>
          </div>
          <h3 class="scheda-atto__titolo">${escHtml(atto.titolo)}</h3>
          <p class="scheda-atto__sommario">${escHtml(atto.sommario)}</p>
        </div>
        ${copertinaHtml}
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