// Vercel Serverless Function: legge QUALSIASI JSON dal repo privato RETEFORLIVESE/DATA
// (atti, organi, ctsu, piani economici, dossier, wiki...) e lo restituisce al browser, senza mai esporre il token.
// Uso: /api/data?file=atti.json  |  ?file=a.json,b.json  |  ?elenco=1  |  ?cerca=1&q=...  (vedi in fondo e "QUALI JSON SI POSSONO LEGGERE")
// In piu': con ?cerca=1 fa da motore di ricerca su EWS, IMG e DATA (vedi cercaTutto).
//
// Variabili d'ambiente (Vercel > Project > Settings > Environment Variables):
//   GITHUB_TOKEN  (obbligatoria)  token fine-grained con sola lettura "Contents" sul repo DATA
//   DATA_REPO     (facoltativa)   default "RETEFORLIVESE/DATA"
//   DATA_BRANCH   (facoltativa)   default: il ramo predefinito del repo
//   _ACCESS_KEY   (facoltativa)   se impostata, la ricerca richiede ?k=<chiave>
//   SITO_IMG      (facoltativa)   indirizzo online delle immagini (default: lo stesso di NormAktiv)
// ---- QUALI JSON SI POSSONO LEGGERE ----
// Ogni .json della repo DATA e' leggibile (anche nelle sottocartelle), tranne:
//   - unitext.json (bozze) e i nomi elencati in DATA_BLOCK (variabile d'ambiente, separati da virgola)
//   - file o cartelle che iniziano con "." o "_"; cartelle chiamate privato/privati/bozze/draft/backup/secret
//   - nomi che sembrano credenziali (password, token, secret, session, utenti, users, account...)
// Per la modalita' restrittiva imposta DATA_SOLO="atti.json,organi.json,piani/" (file esatti o cartelle che finiscono con "/"):
// allora si legge SOLO cio' che e' elencato.
const { timingSafeEqual } = require('crypto');
// confronto a tempo costante (la chiave di ricerca non si indovina misurando i tempi di risposta)
const uguali = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && timingSafeEqual(x, y); };
// intestazioni di sicurezza su ogni risposta
const sicura = (res) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY'); };
const BLOCCATI = ['unitext.json'].concat((process.env.DATA_BLOCK || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const SOLO = (process.env.DATA_SOLO || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const CARTELLE_PRIVATE = /^(privat[oie]|bozze|drafts?|backups?|segret[oi]|secrets?|node_modules)$/i;
const NOMI_SENSIBILI = /(password|passwd|secret|token|credenzial|session|utenti|users|account)/i;
function nomeConsentito(x) {
  if (!x || x.length > 120 || !/\.json$/i.test(x) || x.includes('..') || x.includes('\\')) return false;
  const seg = x.split('/');
  if (seg.some((p) => !p || /^[._]/.test(p) || !/^[\w\-. ]+$/.test(p))) return false;
  const basso = x.toLowerCase();
  if (BLOCCATI.includes(basso) || BLOCCATI.includes(seg[seg.length - 1].toLowerCase())) return false;
  if (seg.slice(0, -1).some((p) => CARTELLE_PRIVATE.test(p)) || NOMI_SENSIBILI.test(x)) return false;
  if (SOLO.length && !SOLO.some((r) => (r.endsWith('/') ? basso.startsWith(r) : basso === r))) return false;
  return true;
}

// ---------------------------------------------------------------- RICERCA
const SITO = 'https://ews-rose.vercel.app';                 // dove vive NormAktiv (repo EWS)
const SITO_IMG = (process.env.SITO_IMG || SITO).replace(/\/+$/, '');   // dove vivono online le immagini (repo IMG)
const ICONA = process.env.SITO_LOGO || '';                   // ultima riserva per il logo (facoltativa); il logo vero si legge dall'HTML della pagina
const ICONA_SENTENZE = SITO + '/lex/CorteCostituzionale.png';   // favicon delle sentenze
const ICONA_CTSU = process.env.CTSU_LOGO || 'https://raw.githubusercontent.com/RETEFORLIVESE/EWS/refs/heads/main/lex/CTSU.png';   // logo del CTSU (indirizzo completo); la variabile CTSU_LOGO, se impostata su Vercel, ha la precedenza
const SCADENZA = 10 * 60 * 1000;                             // cache in memoria: 10 minuti
const ESCLUSI = ['unitext.json'];                            // bozze: mai nei risultati
const IGNORATI = /(^|\/)(node_modules|\.git|\.github|api)\//i;   // cartelle tecniche: mai nei risultati
const JSONF = /\.(json|jsonl|geojson)$/i;                    // file JSON: mai nei risultati (i dati di DATA si cercano come schede)
const SCRIPT = /\.(m?js|cjs|jsx|tsx?|css|scss|sass|less|map)$/i;   // codice e stili (.js, .css...): mai cercati, mai letti, mai nei risultati
// Dati di DATA che si cercano come "schede": ognuna descrive dove sta la lista nel JSON,
// come si presenta il risultato e a quale pagina del SITO rimanda.
const via = (...v) => v.filter(Boolean).join(' · ');
const DATASET = {
  'atti.json': {
    chiave: 'atti', tipo: 'atto', allegati: true, label: 'Apri su NormAktiv', pagina: '/lex/atto.html',
    scheda: (it) => ({
      name: it.titolo || it.nome || it.id,
      path: via(it.categoria, it.numero && it.anno ? 'n. ' + it.numero + '/' + it.anno : '', it.stato),
      snippet: it.sommario || it.descrizione || '',
      url: SITO + '/lex/atto.html?id=' + encodeURIComponent(it.id),
    }),
  },
  'progetti.json': {
    chiave: 'progetti', tipo: 'progetto', label: 'Apri su NormAktiv', pagina: '/lex/progetto.html',
    scheda: (it) => ({
      name: it.titolo || it.nome || it.id,
      path: via(it.categoria, it.numero && it.anno ? 'n. ' + it.numero + '/' + it.anno : '', it.stato),
      snippet: it.sommario || it.descrizione || '',
      url: SITO + '/lex/progetto.html?id=' + encodeURIComponent(it.id),
    }),
  },
  'ctsu.json': {                                             // progetti del CTSU -> /lex/ctsu.html?id=<id>
    chiave: 'progetti', tipo: 'progetto', label: 'Apri sul CTSU', pagina: '/lex/ctsu.html',
    pagine: ['/lex/ctsu.html', '/lex/CTSU.html', 'lex/progetto.html', '/CTSU.html'],   // pagine da cui leggere il logo (si prova la prima che ne ha uno)
    icona: ICONA_CTSU,
    escludi: ['copertina', 'galleria'], html: true,          // niente indirizzi di immagini nel testo cercato; i tag HTML delle sezioni vengono tolti
    scheda: (it) => ({
      name: it.titolo || it.nome || it.id,
      path: via('CTSU', it.categoria, it.stato, it.organo_responsabile),
      snippet: it.sommario || it.descrizione || '',
      url: SITO + '/lex/progetto.html?id=' + encodeURIComponent(it.id) + '#' + encodeURIComponent(it.id),   // id sia come parametro sia come #: la pagina legge quello che usa (da confermare con ctsu.html)
    }),
  },
  'notizie.json': {                                          // Agenzia di Stampa -> /stampa.html#id
    chiave: 'notizie', tipo: 'notizia', label: 'Apri la notizia', pagina: '/SUPG.html',
    scheda: (it) => ({
      name: it.titolo || it.id,
      path: via(it.testata || 'SUPG', it.categoria, it.luogo, it.data),
      snippet: it.sommario || '',
      url: SITO + '/SUPG.html#' + encodeURIComponent(it.id),
    }),
  },
  'wiki.json': {                                             // pagine della wiki -> /lex/wiki.html#id
    chiave: 'pagine', tipo: 'wiki', label: 'Apri sulla Wiki', pagina: '/lex/wiki.html',
    scheda: (it) => ({
      name: it.titolo || it.id,
      path: via(it.categoria, ...(Array.isArray(it.tag) ? it.tag : [])),
      snippet: it.sommario || '',
      url: SITO + '/lex/wiki.html#' + encodeURIComponent(it.id),
    }),
  },
  'elezioni.json': {                                         // consultazioni -> /CEPU.html?tipo=..&data=..&comune=..
    chiave: 'elezioni', tipo: 'elezione', label: 'Apri i risultati', pagina: '/CEPU.html',
    scheda: (it) => {
      const partiti = (it.risultati_partiti || []).map((p) => p.nome).filter(Boolean);
      return {
        name: via(it.tipo, it.comune, it.data),
        path: via(it.data, it.affluenza ? 'affluenza ' + it.affluenza : '', it.id_organo),
        snippet: via(it.area, it.candidato_vincente ? 'Vincitore: ' + it.candidato_vincente : '', partiti.length ? partiti.join(', ') : ''),
        url: SITO + '/CEPU.html?' + new URLSearchParams({ tipo: it.tipo_codice || '', data: it.data || '', comune: it.comune || '' }).toString(),
      };
    },
  },
};

// prima immagine (https) di un testo markdown: ![](https://...)
// testo "da leggere" di una scheda: niente link, immagini o marcatori wiki (per cercare e per mostrare l'estratto)
const testoPulito = (s) => String(s || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')                     // immagini markdown
  .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1')                 // [testo](url) -> testo
  .replace(/https?:\/\/\S+/g, ' ')                           // indirizzi nudi
  .replace(/\{\{infobox[^\n]*\n?|\}\}|\[\[|\]\]|[#*{}|]/g, ' ')
  .replace(/\s+/g, ' ').trim();

// piccolo estratto attorno alla prima parola trovata
function estratto(plain, termini) {
  const basso = plain.toLowerCase();
  let i = -1;
  for (const t of termini) { i = basso.indexOf(t); if (i >= 0) break; }
  if (i < 0) return plain.slice(0, 160);
  const da = Math.max(0, i - 60);
  return (da > 0 ? '… ' : '') + plain.slice(da, da + 180) + (da + 180 < plain.length ? ' …' : '');
}

// ---- sentenze della Corte Costituzionale e dossier, scritti dentro atti.json ----
// Si riconoscono in 3 modi: (a) liste dentro ogni atto con una chiave tipo "sentenze", "dossier", "corte_costituzionale";
// (b) liste a livello alto del file (accanto a "atti"); (c) atti la cui categoria/tipo dice "sentenza" o "dossier".
const RX_ALLEGATI = /pronunc|sentenz|dossier|cortecost|corte_cost|corte-cost|consulta/i;   // nel tuo atti.json: "pronunce" (sentenze), "dossier" e "dossiers"
const NON_TESTO = (k, v) => (k === 'logo' || k === 'colore' || k === 'immagine' || k === 'contenuto' ? undefined : v);
const primo = (...v) => v.find((x) => typeof x === 'string' && x.trim()) || '';
const soloHttp = (s) => (/^https?:\/\//i.test(String(s || '').trim()) ? String(s).trim() : '');
const RUMORE = new Set(['copertina', 'creataIl', 'aggiornato', 'firmataDa', 'statoPrecedente', 'etichettaPrima', 'etichettaDopo', 'colore', 'livello', 'modifiche', 'marcaPdf']);
const testoDi = (o, escludi) => JSON.stringify(o, (k, v) => (escludi && escludi(k) ? undefined : NON_TESTO(k, v)), ' ').replace(/[{}\[\]":,]/g, ' ').replace(/\s+/g, ' ');

function classifica(it) {                                   // un atto che e' in realta' una sentenza o un dossier
  const c = [it.categoria, it.tipo, it.tipologia, it.fonte, it.organo].filter((x) => typeof x === 'string').join(' ');
  if (/dossier/i.test(c)) return 'dossier';
  if (/sentenz|corte\s*costituzionale/i.test(c)) return 'sentenza';
  return null;
}
const ETICHETTA = { sentenza: 'Sentenza', dossier: 'Dossier' };

// Pagine dedicate: la sentenza si apre da /lex/corte.html?id=<id della sentenza>,
// il dossier da /lex/dossier.html?id=<id dell'ATTO> (l'id interno del dossier, es. "principale", non basta: e' univoco solo dentro l'atto).
function urlAllegato(e, tipo, genitore) {
  if (tipo === 'sentenza' && e && e.id) return SITO + '/lex/corte.html?id=' + encodeURIComponent(e.id);
  if (tipo === 'dossier') {
    const idAtto = (genitore && genitore.id) || (e && (e.id_atto || e.atto_id || e.atto));
    if (idAtto) return SITO + '/lex/dossier.html?id=' + encodeURIComponent(idAtto);
  }
  return '';
}

function schedaAllegato(e, tipo, genitore, urlGenitore, cfg) {
  if (typeof e === 'string') e = soloHttp(e) ? { url: e } : { titolo: e };
  const nGen = genitore && (genitore.titolo || genitore.nome || genitore.id) ? String(genitore.titolo || genitore.nome || genitore.id) : '';
  const num = e.numero && e.anno ? 'n. ' + e.numero + '/' + e.anno : e.numero ? 'n. ' + e.numero : '';
  let name;
  if (tipo === 'sentenza') {                               // pronunce: "Sentenza n. 1/2026 — oggetto"
    const ogg = primo(e.oggetto, e.titolo, e.nome);
    name = ogg ? via('Sentenza ' + num, ogg).replace(' · ', ' — ') : via('Sentenza', num, nGen);
  } else {
    name = primo(e.titolo, e.nome, e.oggetto, e.denominazione) || via('Dossier', num, nGen);
  }
  const proprio = soloHttp(e.url || e.link || e.pdf || e.href);
  const plain = testoPulito(primo(e.testo, e.contenuto));
  const s = {
    name,
    path: tipo === 'sentenza'
      ? via('Corte Costituzionale', num, e.data || '', e.effetto || '', nGen ? 'in: ' + nGen : '')
      : via('Dossier', e.ente || '', e.data || '', nGen ? 'in: ' + nGen : ''),
    snippet: testoPulito(primo(e.massima, e.sommario, e.sintesi, e.presentazione, e.motivazione, e.descrizione, e.dispositivo, e.sottotitolo)),
    url: proprio || urlAllegato(e, tipo, genitore) || urlGenitore,
  };
  const labelPagina = tipo === 'sentenza' ? 'Apri sulla Corte Costituzionale' : tipo === 'dossier' ? 'Apri il dossier' : cfg.label;
  return { tipo, label: proprio ? 'Apri il documento' : labelPagina, s, plain, dati: testoDi(e, (k) => RUMORE.has(k)), proprio: !!proprio };
}

function allegatiDi(json, lista, cfg) {
  const out = [];
  const urlPagina = SITO + cfg.pagina;
  // (a) dentro ogni atto
  for (const it of lista) {
    for (const [k, v] of Object.entries(it)) {
      if (!RX_ALLEGATI.test(k) || v == null || v === '') continue;
      const els = Array.isArray(v) ? v : [v];
      const tipo = /dossier/i.test(k) ? 'dossier' : 'sentenza';
      for (const e of els) if (e && (typeof e === 'object' || typeof e === 'string')) out.push(schedaAllegato(e, tipo, it, cfg.scheda(it).url, cfg));
    }
  }
  // (b) liste a livello alto del file
  if (json && !Array.isArray(json)) {
    for (const [k, v] of Object.entries(json)) {
      if (k === cfg.chiave || !Array.isArray(v) || !RX_ALLEGATI.test(k)) continue;
      const tipo = /dossier/i.test(k) ? 'dossier' : 'sentenza';
      for (const e of v) {
        const idg = e && typeof e === 'object' ? e.id_atto || e.atto_id || e.atto : '';
        const gen = idg ? lista.find((a) => a.id === idg) : null;
        out.push(schedaAllegato(e, tipo, gen, gen ? cfg.scheda(gen).url : urlPagina, cfg));
      }
    }
  }
  return out;
}

// ---- PANNELLO WIKI (come il riquadro di Google): se la ricerca coincide con una pagina della wiki ----
const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// quanto la pagina corrisponde a cio' che si cerca: 3 = titolo (o id) identico, 2 = il titolo inizia con le parole cercate,
// 1 = tutte le parole cercate sono nel titolo, 0 = no. (Le parole parziali non contano: scrivendo "ita" non compare "Italia".)
function rangoWiki(it, nome, termini) {
  const n = norm(termini.join(' ')), t = norm(nome);
  if (!n || !t) return 0;
  if (t === n || norm(it.id) === n) return 3;
  if (t.startsWith(n + ' ')) return 2;
  const parole = t.split(' ');
  return norm(termini.join(' ')).split(' ').every((w) => parole.includes(w)) ? 1 : 0;
}

// markup wiki/markdown -> testo semplice
const senzaMarkup = (x) => String(x || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\{\{[^}]*\}\}/g, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/https?:\/\/\S+/g, ' ')
  .replace(/'{2,}|\*{1,3}|_{2,}|`/g, '').replace(/\s+/g, ' ').trim();

function accorcia(x, max) {
  if (x.length <= max) return x;
  const taglio = x.slice(0, max);
  const punto = Math.max(taglio.lastIndexOf('. '), taglio.lastIndexOf('! '), taglio.lastIndexOf('? '));
  if (punto > max * 0.5) return taglio.slice(0, punto + 1);
  return taglio.replace(/\s+\S*$/, '') + '…';
}

function pannelloWiki(it, s) {
  const md = typeof it.contenuto === 'string' ? it.contenuto : '';
  const AL = /^\{(?:sx|sinistra|dx|destra|centro|centrato)\}\s*/i;                 // allineamento a inizio riga: {sx} {dx} {centro}
  const buona = (u) => (u && !/CEPU\.html/i.test(u) ? soloHttp(u) : '');           // i grafici CEPU sono "immagini" nel testo ma non fotografie
  // scheda infobox (sintassi di wiki-core.js): {{infobox Titolo  ... }}
  //   "Etichetta: valore" = riga dati · "![](https://...)" = immagine · "## Sezione" = intestazione · testo semplice = didascalia
  const blocco = (md.match(/\{\{\s*infobox[\s\S]*?\}\}/i) || [''])[0];
  let img = soloHttp(it.immagine) || soloHttp(it.copertina);   // "Immagine in testa" per prima, poi "Immagine di copertina"
  for (const grezza of blocco.split('\n').slice(1)) {      // dell'infobox serve solo l'eventuale immagine (la tabella non si mostra)
    const im = grezza.trim().replace(AL, '').match(/^!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/);
    if (im && !img) img = buona(im[1]);
  }
  const corpo = md.replace(blocco, ' ');
  if (!img) img = soloHttp(it.logo);
  if (!img) { const re = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)/g; let mm; while (!img && (mm = re.exec(corpo))) img = buona(mm[1]); }
  // estratto: primo paragrafo di testo vero (niente titoli, immagini, elenchi, citazioni, tabelle)
  let estratto = '';
  for (const b of corpo.split(/\n\s*\n/)) {
    const t = senzaMarkup(b.split('\n').map((r) => r.trim().replace(AL, '')).filter((r) => !/^(#|>|---|[-*+]\s|\d+\.\s|\||!|\{\{|\}\})/.test(r)).join(' '));
    if (t.length >= 40) { estratto = accorcia(t, 480); break; }
  }
  // descrizione = il sommario scritto in redazione; estratto = l'inizio vero del testo dell'articolo (sotto la descrizione)
  let descrizione = accorcia(senzaMarkup(it.sommario), 220);
  if (descrizione && estratto && (norm(estratto).startsWith(norm(descrizione)) || norm(descrizione).startsWith(norm(estratto)))) descrizione = '';   // niente doppioni
  return {
    titolo: s.name,
    categoria: it.categoria || '',
    tag: (Array.isArray(it.tag) ? it.tag : []).slice(0, 4),
    descrizione, estratto, immagine: img,
    url: s.url, label: 'Leggi sulla Wiki', icon: '',
  };
}

const memoria = {};

const nomeFile = (p) => p.split('/').pop().toLowerCase();
const datasetDi = (p) => DATASET[nomeFile(p)];
const escluso = (p) => ESCLUSI.includes(nomeFile(p)) || SCRIPT.test(p) || JSONF.test(p) || IGNORATI.test(p);

// indirizzo pubblico sul SITO (non sulla repo): lex/atto.html -> https://sito/lex/atto.html
// (index.html diventa la cartella: lex/index.html -> https://sito/lex/)
function urlSito(base, p) {
  const pulito = p.replace(/(^|\/)index\.html?$/i, '$1');
  return base + '/' + pulito.split('/').map(encodeURIComponent).join('/');
}

// nome leggibile: "legge-regionale_2024.html" -> "legge regionale 2024"
const nomeBello = (p) => {
  const f = p.split('/').pop().replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  return f || p.split('/').pop();
};

function intestazioni(raw) {
  const h = {
    Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'User-Agent': 'ews-data-proxy',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (process.env.GITHUB_TOKEN) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  return h;
}

async function inMemoria(chiave, calcola) {
  const c = memoria[chiave];
  if (c && Date.now() - c.t < SCADENZA) return c.v;
  const v = await calcola();
  memoria[chiave] = { t: Date.now(), v };
  return v;
}

const tipoFile = (p) =>
  /\.(png|apng|jpe?g|jfif|gif|webp|svg|avif|bmp|ico)$/i.test(p) ? 'img' :
  /\.html?$/i.test(p) ? 'pagina' :
  /\.(pdf|docx?|txt|md)$/i.test(p) ? 'documento' :
  /\.(json|csv|xlsx?|geojson)$/i.test(p) ? 'dato' : 'altro';

function elencoFile(repo) {
  return inMemoria('albero:' + repo, async () => {
    const ramo = repo === dataRepo() && process.env.DATA_BRANCH ? process.env.DATA_BRANCH : 'HEAD';
    const r = await fetch('https://api.github.com/repos/' + repo + '/git/trees/' + encodeURIComponent(ramo) + '?recursive=1', { headers: intestazioni(false) });
    if (!r.ok) throw new Error(repo + ': GitHub ' + r.status);
    return (await r.json()).tree.filter((n) => n.type === 'blob').map((n) => n.path);
  });
}

const dataRepo = () => process.env.DATA_REPO || 'RETEFORLIVESE/DATA';

async function cercaNeiDataset(repo, termini) {
  const risultati = [];
  let migliore = null, nCand = 0;
  const ref = process.env.DATA_BRANCH ? '?ref=' + encodeURIComponent(process.env.DATA_BRANCH) : '';
  const file = (await elencoFile(repo)).filter(datasetDi);
  for (const percorso of file) {
    const cfg = datasetDi(percorso);
    const schede = await inMemoria('ds:' + percorso, async () => {
      const r = await fetch('https://api.github.com/repos/' + repo + '/contents/' + encodeURI(percorso) + ref, { headers: intestazioni(true) });
      if (!r.ok) throw new Error(percorso + ': GitHub ' + r.status);
      const json = await r.json();
      const lista = (Array.isArray(json) ? json : json[cfg.chiave] || []).filter((it) => !eBozza(it));   // le bozze (stato "stesura") non si cercano
      const nested = (k) => (cfg.allegati && RX_ALLEGATI.test(k)) || (cfg.escludi && cfg.escludi.includes(k));   // sentenze/dossier sono risultati a parte; copertina/galleria non sono testo
      const voci = lista.map((it) => {
        const s = cfg.scheda(it);
        const plain = testoPulito(it.contenuto);
        const dati = cfg.html ? testoDi(it, nested).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ') : testoDi(it, nested);
        return {
          tipo: (cfg.allegati && classifica(it)) || cfg.tipo, label: cfg.label, proprio: false,
          raw: cfg.tipo === 'wiki' ? it : null,
          s, plain,
          titolo: String(s.name || '').toLowerCase(),
          sommario: String(s.snippet || '').toLowerCase(),
          testo: (s.name + ' ' + s.path + ' ' + dati + ' ' + plain + ' ' + (it.numero || '') + '/' + (it.anno || '')).toLowerCase(),
        };
      });
      if (cfg.allegati) {
        for (const a of allegatiDi(json, lista, cfg)) {
          voci.push({
            tipo: a.tipo, label: a.label, proprio: a.proprio, s: a.s, plain: a.plain,
            titolo: String(a.s.name || '').toLowerCase(),
            sommario: String(a.s.snippet || '').toLowerCase(),
            testo: (a.s.name + ' ' + a.s.path + ' ' + a.dati + ' ' + a.plain).toLowerCase(),
          });
        }
      }
      return voci;
    });
    for (const { tipo, label, proprio, raw, s, plain, titolo, sommario, testo } of schede) {
      if (!termini.every((t) => testo.includes(t))) continue;
      if (raw) {                                             // pagina della wiki: candidata al pannello
        const rg = rangoWiki(raw, s.name, termini);
        if (rg) {
          nCand++;
          if (!migliore || rg > migliore.rg || (rg === migliore.rg && String(s.name).length < String(migliore.s.name).length)) migliore = { rg, raw, s };
        }
      }
      let score = 20;
      for (const t of termini) score += titolo.includes(t) ? 20 : sommario.includes(t) ? 8 : 0;
      risultati.push({
        repo: 'DATA',
        type: tipo,
        name: s.name,
        path: s.path,
        snippet: s.snippet || estratto(plain, termini),
        url: s.url,
        label,
        icon: '',
        _url: s.url.startsWith(SITO) ? SITO + cfg.pagina : '', _rp: cfg.pagina.slice(1),   // pagina da cui leggere il logo
        _alt: cfg.pagine || null, _ico: cfg.icona || '',
        score,
      });
    }
  }
  // pannello: titolo identico o che inizia con le parole cercate; se e' solo "contiene le parole", solo quando e' l'unica candidata
  if (migliore && (migliore.rg >= 2 || nCand === 1)) {
    try { risultati.panel = pannelloWiki(migliore.raw, migliore.s); } catch (e) { console.error('pannello wiki:', e); }   // il pannello e' un extra: se fallisce, la ricerca funziona lo stesso
  }
  return risultati;
}

async function cercaNellaRepo(nome, repo, termini, q, soloImg) {
  const trovati = new Map();
  const file = (await elencoFile(repo)).filter((p) => !datasetDi(p) && !escluso(p) && !(soloImg && tipoFile(p) !== 'img'));   // atti/progetti = schede; bozze, script, JSON e cartelle tecniche = mai
  // variabili delle pagine del sito EWS (nome, descrizione, tag): lette dal loro <head>
  const infos = new Map();
  if (nome === 'EWS' && !soloImg) {
    const pagine = file.filter((p) => tipoFile(p) === 'pagina').slice(0, 300);
    await inParallelo(pagine, 8, async (p) => { const i = await infoPagina(urlSito(SITO, p), p); if (i) infos.set(p, i); });
  }
  for (const p of file) {
    const basso = p.toLowerCase();
    const i = infos.get(p);
    const extra = i ? (i.nome + ' ' + i.descrizione + ' ' + i.tag.join(' ')).toLowerCase() : '';
    if (termini.every((t) => basso.includes(t) || extra.includes(t))) {
      const f = nomeFile(p);
      const sc = 10 + termini.filter((t) => f.includes(t)).length * 5
        + (i ? termini.filter((t) => i.nome.toLowerCase().includes(t)).length * 8 + termini.filter((t) => i.tag.some((g) => g.toLowerCase().includes(t))).length * 6 : 0);
      trovati.set(p, { path: p, score: sc });
    }
  }
  if (nome !== 'IMG' && !soloImg) {                          // ricerca nel contenuto: non serve per le immagini
    try {
      const r = await fetch('https://api.github.com/search/code?per_page=30&q=' + encodeURIComponent(q) + '+repo:' + repo, { headers: intestazioni(false) });
      if (r.ok) {
        for (const it of (await r.json()).items || []) {
          if (datasetDi(it.path) || escluso(it.path)) continue;
          const gia = trovati.get(it.path);
          if (gia) gia.score += 3; else trovati.set(it.path, { path: it.path, score: 4 });
        }
      }
    } catch (_) { /* la ricerca nel contenuto e' facoltativa */ }
  }
  return [...trovati.values()].filter((o) => !(infos.get(o.path) || {}).nascondi).map((o) => {
    const tipo = tipoFile(o.path);
    const info = infos.get(o.path);
    // EWS e IMG: si apre il SITO online. DATA e' privata e non ha un sito: resta il link alla repo.
    const sulSito = nome === 'EWS' ? urlSito(SITO, o.path) : nome === 'IMG' ? urlSito(SITO_IMG, o.path) : null;
    return {
      repo: nome,
      path: o.path,
      score: o.score,
      name: (info && info.nome) || (tipo === 'pagina' || tipo === 'documento' ? nomeBello(o.path) : o.path.split('/').pop()),
      descrizione: (info && info.descrizione) || o.path,    // riga grigia sotto il titolo: di base il percorso
      tags: info ? info.tag : [],
      file: o.path.split('/').pop(),
      type: tipo,
      url: sulSito || 'https://github.com/' + repo + '/blob/HEAD/' + o.path,
      label: sulSito ? (tipo === 'img' ? 'Apri immagine' : 'Apri pagina') : '',
      raw: tipo === 'img' ? sulSito : null,               // anteprima: dal sito
      // anteprima di riserva se il sito non serve il file (le immagini del sito e di IMG sono anche su GitHub)
      alt: tipo === 'img' && sulSito ? 'https://raw.githubusercontent.com/' + repo + '/HEAD/' + o.path.split('/').map(encodeURIComponent).join('/') : '',
      icon: '',
      _url: sulSito && tipo === 'pagina' ? sulSito : '', _rp: o.path,   // pagina da cui leggere il logo
    };
  });
}

// ---------------------------------------------------------------- LOGO DELLA PAGINA
// Si legge l'HTML della pagina che si apre e si prende il <link rel="icon"> (poi apple-touch-icon).
function iconaDaHtml(html, base) {
  const tag = String(html).slice(0, 80000).match(/<link\b[^>]*>/gi) || [];
  let scelta = '', apple = '';
  for (const t of tag) {
    const a = {};
    t.replace(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, k, d, s, n) => { a[k.toLowerCase()] = d ?? s ?? n; return ''; });
    const rel = String(a.rel || '').toLowerCase().split(/\s+/);          // "shortcut icon" -> ['shortcut','icon']
    const ic = rel.includes('icon'), ap = rel.includes('apple-touch-icon');
    if (!a.href || (!ic && !ap)) continue;
    const href = String(a.href).trim().replace(/&amp;/g, '&');
    let url;
    if (/^data:image\//i.test(href)) { if (href.length > 4000) continue; url = href; }      // icona incorporata nella pagina
    else { try { url = new URL(href, base).href; } catch (_) { continue; } if (!/^https?:/i.test(url)) continue; }
    if (ic && !scelta) scelta = url; else if (ap && !apple) apple = url;
  }
  return scelta || apple;
}

// HTML della pagina: prima dal sito online, poi (se non risponde) dal repo EWS
async function htmlDi(url, percorsoRepo) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'ews-data-proxy', Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(3000) });
    if (r.ok) return { html: await r.text(), base: r.url || url };
  } catch (_) { /* si prova il repo */ }
  if (percorsoRepo) {
    try {
      const org = dataRepo().split('/')[0];
      const r = await fetch('https://api.github.com/repos/' + org + '/EWS/contents/' + percorsoRepo.split('/').map(encodeURIComponent).join('/'),
        { headers: intestazioni(true), signal: AbortSignal.timeout(3000) });
      if (r.ok) return { html: await r.text(), base: url };
    } catch (_) { /* nessun logo */ }
  }
  return null;
}
// ---- variabili della pagina, scritte nel suo <head>:
//   <meta name="ews-nome" content="UniText">                     nome mostrato nella ricerca
//   <meta name="ews-descrizione" content="Bozze e testi">        riga grigia sotto il titolo (se manca: il percorso, es. lex/unitext.html)
//   <meta name="ews-tag" content="uni, testi, bozze">            parole extra per trovare la pagina (separate da virgola o ;)
//   <meta name="ews-nascondi" content="true">                    la pagina non compare mai nei risultati
const decodifica = (s) => String(s).replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
function metaDaHtml(html) {
  const out = { nome: '', descrizione: '', tag: [], nascondi: false };
  const tag = String(html).slice(0, 80000).match(/<meta\b[^>]*>/gi) || [];
  for (const t of tag) {
    const a = {};
    t.replace(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, k, dq, sq, n) => { a[k.toLowerCase()] = dq ?? sq ?? n; return ''; });
    const nome = String(a.name || '').toLowerCase();
    if (a.content == null) continue;
    const v = decodifica(a.content);
    if (nome === 'ews-nome') out.nome = v;
    else if (nome === 'ews-descrizione') out.descrizione = v;
    else if (nome === 'ews-nascondi') out.nascondi = /^(true|1|si|sì|yes)$/i.test(v);
    else if (nome === 'ews-tag') out.tag = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  }
  return out;
}
// icona + variabili di una pagina: si legge l'HTML una volta sola (cache 10 minuti)
const infoPagina = (url, percorsoRepo) => inMemoria('info:' + url, async () => {
  const h = await htmlDi(url, percorsoRepo);
  return h ? { icon: iconaDaHtml(h.html, h.base), ...metaDaHtml(h.html) } : null;
});
const logoDi = async (url, percorsoRepo) => (await infoPagina(url, percorsoRepo))?.icon || '';

// esegue lavori con al massimo n richieste in parallelo
async function inParallelo(lista, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const x = lista[i++]; try { await fn(x); } catch (_) { /* pagina non leggibile: si usano i valori di base */ } }
  }));
}

// assegna a ogni risultato il logo letto dalla SUA pagina; se non c'e', quello della home del sito
async function arricchisciIcone(lista) {
  const bersagli = new Map();                                // pagina -> percorso nel repo (massimo 30 pagine diverse per ricerca)
  for (const d of lista) if (d._url && !bersagli.has(d._url) && bersagli.size < 30) bersagli.set(d._url, d._rp);
  const trovate = new Map();
  const [logoHome] = await Promise.all([
    logoDi(SITO + '/', 'index.html'),
    ...[...bersagli].map(async ([u, p]) => { trovate.set(u, await logoDi(u, p)); }),
  ]);
  // risultati con piu' pagine possibili (es. CTSU): si prova una dopo l'altra, la prima con un logo vince
  const alternative = new Map();
  for (const d of lista) {
    if (!d._alt || d._ico || d.type === 'img') continue;
    const k = d._alt.join('|');
    if (!alternative.has(k)) {
      alternative.set(k, (async () => {
        for (const p of d._alt) { const ic = await logoDi(SITO + p, p.slice(1)).catch(() => ''); if (ic) return ic; }
        return '';
      })());
    }
    d._altIcona = await alternative.get(k);
  }
  for (const d of lista) {
    const delSito = d.url.startsWith(SITO) || d.url.startsWith(SITO_IMG);
    d.icon = d.type === 'img' ? '' : d._ico || d._altIcona || (d._url && trovate.get(d._url)) || (delSito ? logoHome : '') || (delSito ? ICONA : '');
    if (d.type === 'sentenza') d.icon = ICONA_SENTENZE;          // le sentenze usano sempre il logo della Corte Costituzionale
    delete d._url; delete d._rp; delete d._alt; delete d._ico; delete d._altIcona;
  }
}

const PRIORITA = { pagina: 0, wiki: 1, progetto: 2, elezione: 2, documento: 2, img: 2, atto: 3, sentenza: 3, dossier: 3, dato: 4, altro: 4 };

async function cercaTutto(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const chiave = process.env._ACCESS_KEY;
    if (chiave && !uguali(req.query.k || req.headers['x-access-key'], chiave)) return res.status(401).json({ error: 'Chiave non valida' });

    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.status(400).json({ error: 'Scrivi almeno 2 caratteri' });
    if (q.length > 200) return res.status(400).json({ error: 'Ricerca troppo lunga' });
    const termini = q.toLowerCase().split(/\s+/).slice(0, 8);

    const repoData = dataRepo();
    const org = repoData.split('/')[0];
    const tutte = { EWS: org + '/EWS', IMG: org + '/IMG', DATA: repoData };
    const voluta = String(req.query.repo || 'all').toUpperCase();
    // ?tipo=img = sezione Immagini: tutte le immagini di EWS e IMG (DATA e' privata e non ha un sito: niente anteprime)
    const soloImg = String(req.query.tipo || '').toLowerCase() === 'img';
    const nomi = Object.keys(tutte).filter((n) => (voluta === 'ALL' || n === voluta) && !(soloImg && n === 'DATA'));

    const lavori = nomi.map((n) => cercaNellaRepo(n, tutte[n], termini, q, soloImg));
    if (!soloImg && nomi.includes('DATA')) lavori.push(cercaNeiDataset(repoData, termini));
    const esiti = await Promise.allSettled(lavori);

    const results = esiti.flatMap((e) => (e.status === 'fulfilled' ? e.value : []));
    const errors = esiti.filter((e) => e.status === 'rejected').map((e) => e.reason.message);
    let panel = null;                                         // riquadro "dalla wiki" (solo nella sezione Tutti)
    if (!soloImg) {
      try {
        panel = esiti.map((e) => (e.status === 'fulfilled' && e.value && e.value.panel) || null).find(Boolean) || null;
        if (panel) panel.icon = (await logoDi(SITO + '/lex/wiki.html', 'lex/wiki.html').catch(() => '')) || ICONA;
      } catch (e) { console.error('pannello wiki:', e); panel = null; }
    }
    // i siti (pagine) vengono per primi; atti, sentenze e dossier in fondo; a parita' di gruppo conta il punteggio
    results.sort((a, b) => (PRIORITA[a.type] ?? 4) - (PRIORITA[b.type] ?? 4) || b.score - a.score || String(a.name).localeCompare(String(b.name)));
    const fuori = results.slice(0, soloImg ? 400 : 200);
    if (!soloImg) await arricchisciIcone(fuori);              // logo della pagina (letto dal suo HTML)
    else fuori.forEach((d) => { delete d._url; delete d._rp; });
    res.status(200).json({ count: results.length, results: fuori, errors, panel });
  } catch (e) {
    console.error('ricerca:', e);
    res.status(500).json({ error: e.message });
  }
}

// ---------------------------------------------------------------- LETTURA JSON (qualsiasi file della repo)
//   /api/data?file=atti.json                 -> il file cosi' com'e'
//   /api/data?file=atti.json&campi=id,titolo  -> solo quei campi di ogni voce (risposta piu' leggera)
//   /api/data?file=atti.json,organi.json     -> { "atti.json": {...}, "organi.json": {...} } (fino a 8 file in una sola richiesta)
//   /api/data?file=piani/2026.json           -> anche dentro le sottocartelle
//   /api/data?elenco=1                       -> { files: [ ...tutti i JSON leggibili... ] }
//   /api/data?cerca=1&q=...                  -> ricerca (invariata)
// Atti in "stesura" = bozze: mai nelle letture pubbliche (siti generati, ricerca). Li vede solo l'editor di
// redazione, che passa da /api/atti con il token di sessione (vedi api/atti.js).
const eBozza = (it) => !!it && typeof it === 'object' && String(it.stato || '').trim().toLowerCase() === 'stesura';
function togliBozze(j) {
  if (Array.isArray(j)) return j.filter((it) => !eBozza(it));
  if (j && typeof j === 'object') return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Array.isArray(v) ? v.filter((it) => !eBozza(it)) : v]));
  return j;
}
function senzaBozzeTesto(testo) {
  if (!/stesura/i.test(testo)) return testo;                 // nessuna bozza: il file resta identico a prima
  try { return JSON.stringify(togliBozze(JSON.parse(testo))); } catch (_) { return testo; }
}

async function leggiJson(wanted) {
  const repo = dataRepo();
  const ref = process.env.DATA_BRANCH ? '?ref=' + encodeURIComponent(process.env.DATA_BRANCH) : '';
  const seg = wanted.split('/'), ultimo = seg.pop();
  const prova = async (name) => {
    const r = await fetch('https://api.github.com/repos/' + repo + '/contents/' + name.split('/').map(encodeURIComponent).join('/') + ref, { headers: intestazioni(true) });
    return r.ok ? await r.text() : null;
  };
  // come prima: nome minuscolo, poi con l'iniziale maiuscola (nessuna chiamata in piu' per i file gia' in uso)
  for (const name of [wanted, seg.concat(ultimo.charAt(0).toUpperCase() + ultimo.slice(1)).join('/')]) {
    const t = await prova(name);
    if (t != null) return t;
  }
  // novita': nomi con maiuscole in altre posizioni o dentro sottocartelle (si cerca il nome vero nell'albero del repo)
  try {
    const reale = (await elencoFile(repo)).find((p) => p.toLowerCase() === wanted);
    if (reale && reale !== wanted) return await prova(reale);
  } catch (_) { /* nessun altro tentativo */ }
  return null;
}

// Risposta leggera: con ?campi=id,titolo,stato restituisce solo quei campi di ogni voce delle liste del file
// (es. /api/data?file=atti.json&campi=id,titolo,stato). Il file sulla repo resta intero e non va tenuto in doppio.
function soloCampi(testo, campi) {
  const lista = String(campi || '').split(',').map((x) => x.trim()).filter((x) => /^[\w-]+$/.test(x)).slice(0, 30);
  if (!lista.length) return testo;
  try {
    const scegli = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(lista.filter((c) => c in o).map((c) => [c, o[c]])) : o);
    const j = JSON.parse(testo);
    const out = Array.isArray(j) ? j.map(scegli) : Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Array.isArray(v) ? v.map(scegli) : v]));
    return JSON.stringify(out);
  } catch (_) { return testo; }      // se qualcosa non torna, si restituisce il file intero come prima
}

// ---------------------------------------------------------------- REDAZIONE (#redazione del Site Builder)
// /api/data?lib=redazione serve al browser il convertitore Markdown <-> JSON (ex redazione-md.js) e l'editor.
// Le due funzioni vengono inviate come testo: non devono usare nulla definito fuori dal loro corpo.
const creaRedMD = function () {
  'use strict';

  var FM_ATTO = ['id', 'categoria', 'numero', 'anno', 'titolo', 'dataEmanazione', 'entrataInVigore', 'promulgatoDa', 'stato', 'luogo', 'immagine', 'didascalia', 'sommario', 'tag'];
  var FM_DOS = ['id', 'titolo', 'sottotitolo', 'ente', 'data', 'pubblicazione', 'etichettaPrima', 'etichettaDopo'];
  var SEZ_DOS = ['Presentazione', 'Iter', 'Testo', 'Sezioni', 'Fonti', 'Glossario'];
  var ITER_COL = [['fase', 'Fase'], ['organo', 'Organo'], ['riferimento', 'Riferimento'], ['data', 'Data'], ['esito', 'Esito'], ['colore', 'Colore']];

  // Tag: "lavoro, #Ambiente  trasporti" (o una lista) -> ["#lavoro", "#ambiente", "#trasporti"]
  var TAG_STRIP;
  try { TAG_STRIP = new RegExp('[^\\p{L}\\p{N}_-]', 'gu'); } catch (e) { TAG_STRIP = /[^a-z0-9\u00c0-\u024f_-]/g; }
  function tagList(v) {
    var L = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,;]+/), out = [];
    L.forEach(function (t) {
      var p = String(t == null ? '' : t).trim().replace(/^#+/, '').toLowerCase().replace(TAG_STRIP, '');
      if (p && out.indexOf('#' + p) < 0) out.push('#' + p);
    });
    return out;
  }

  function ErroreMd(msg) { this.name = 'ErroreMd'; this.message = msg; this.stack = (new Error(msg)).stack; }
  ErroreMd.prototype = Object.create(Error.prototype);
  ErroreMd.prototype.constructor = ErroreMd;
  var err = function (n, m) { return new ErroreMd(n ? 'Riga ' + n + ': ' + m : m); };

  var S = function (v) { return v == null ? '' : String(v); };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var isObj = function (o) { return o && typeof o === 'object' && !Array.isArray(o); };
  var righeDi = function (md) { return S(md).replace(/\r\n?/g, '\n').split('\n'); };
  var nonVuota = function (l) { return l.trim() !== ''; };

  /* ---------- escape per testi su una sola riga (titoli, celle, righe dei dossier) ---------- */
  var MAPPA = { '\\': '\\', n: '\n', r: '\r', t: '\t', s: ' ', '>': '>', '[': '[', ']': ']', '#': '#', '|': '|', '-': '-' };
  var unesc = function (t) { return S(t).replace(/\\([\\nrts>\[\]#|-])/g, function (m, c) { return MAPPA[c]; }); };
  var esc = function (t) { return S(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t'); };
  var escNum = function (t) { return esc(t).replace(/ -(?= )/g, ' \\-'); };   // nel numero un " - " romperebbe la divisione col titolo
  var escEt = function (t) { return esc(t).replace(/\]/g, '\\]'); };
  var escRiga = function (t, lead) {
    var x = esc(t).replace(/>>>/g, '\\>>>');
    if (lead) x = x.replace(/^[\[#]/, '\\$&').replace(/^ +/, function (m) { return '\\s'.repeat(m.length); });
    return x;
  };

  /* ---------- scheda iniziale (front matter) ---------- */
  function valFm(v) { v = S(v); return (v !== v.trim() || /[\n\r]/.test(v) || v.charAt(0) === '"') ? JSON.stringify(v) : v; }
  function schedaMd(chiavi, obj, extra) {
    var out = ['---'];
    (extra || []).forEach(function (kv) { out.push(kv[0] + ':' + (kv[1] === '' ? '' : ' ' + valFm(kv[1]))); });
    chiavi.forEach(function (k) { var v = valFm(obj[k]); out.push(k + ':' + (v === '' ? '' : ' ' + v)); });
    out.push('---');
    return out;
  }
  function leggiScheda(L, chiavi, ammessiExtra) {
    var i = 0;
    while (i < L.length && !nonVuota(L[i])) i++;
    if (i >= L.length || L[i].trim() !== '---') throw err(i + 1, 'il testo deve iniziare con la scheda tra due righe «---» (id, titolo, …).');
    var fm = {}, j = i + 1, chiuso = false;
    for (; j < L.length; j++) {
      var l = L[j];
      if (l.trim() === '---') { chiuso = true; break; }
      if (!nonVuota(l)) continue;
      var m = /^([A-Za-z][A-Za-z0-9_]*):(?: (.*))?$/.exec(l);
      if (!m) throw err(j + 1, 'nella scheda ogni riga deve essere «campo: valore».');
      var k = m[1], v = m[2] == null ? '' : m[2];
      if (chiavi.indexOf(k) < 0 && (ammessiExtra || []).indexOf(k) < 0) throw err(j + 1, 'campo sconosciuto «' + k + '». Campi ammessi: ' + chiavi.join(', ') + '.');
      if (v.charAt(0) === '"') { try { var p = JSON.parse(v); if (typeof p === 'string') v = p; } catch (e) { /* resta com'è */ } }
      else v = v.trim();
      fm[k] = v;
    }
    if (!chiuso) throw err(0, 'la scheda iniziale non è chiusa: manca la seconda riga «---».');
    return { fm: fm, resto: j + 1 };
  }
  function fondiScheda(res, orig, chiavi, fm) {
    chiavi.forEach(function (k) {
      var nuovo = fm[k] == null ? '' : fm[k];
      var ha = orig && Object.prototype.hasOwnProperty.call(orig, k);
      if (ha) res[k] = (S(orig[k]) === nuovo) ? orig[k] : nuovo;
      else if (nuovo !== '') res[k] = nuovo;
      else if (!orig) res[k] = '';
    });
  }

  /* ---------- ATTO: articoli e commi ---------- */
  var escLine = function (l) { return (l.trim() === '' || /^[\\#]/.test(l) || /^-( |$)/.test(l)) ? '\\' + l : l; };
  var escCont = function (l) { return (l.trim() === '' || l.charAt(0) === '\\') ? '\\' + l : l; };
  var unescL = function (l) { return l.charAt(0) === '\\' ? l.slice(1) : l; };

  function commaMd(c) {
    var out = [];
    S(c && c.testo).split('\n').forEach(function (l) { out.push(escLine(l)); });
    ((c && c.sottocommi) || []).forEach(function (s) {
      var ls = S(s).split('\n');
      out.push('- ' + escCont(ls[0]));
      ls.slice(1).forEach(function (l) { out.push('  ' + escCont(l)); });
    });
    return out;
  }
  function articoliMd(arts) {
    var out = [];
    (arts || []).forEach(function (a) {
      if (a && a.tipo === 'titolo') { out.push('## ' + esc(a.testo), ''); return; }
      out.push('### Art. ' + escNum(a.numero) + (S(a.rubrica) !== '' ? ' - ' + esc(a.rubrica) : ''));
      (a.commi || []).forEach(function (c) { out.push.apply(out, commaMd(c)); out.push(''); });
      if (!(a.commi || []).length) out.push('');
    });
    return out;
  }
  function leggiComma(blk) {
    var i = 0, t = [];
    while (i < blk.length && !/^-( |$)/.test(blk[i].l)) { t.push(unescL(blk[i].l)); i++; }
    var sub = [];
    for (; i < blk.length; i++) {
      var l = blk[i].l;
      if (/^-( |$)/.test(l)) sub.push([unescL(l.slice(2))]);
      else if (l.indexOf('  ') === 0 && sub.length) sub[sub.length - 1].push(unescL(l.slice(2)));
      else throw err(blk[i].n, 'dopo un elenco con «- » non può esserci altro testo nello stesso comma: lascia una riga vuota per iniziare un nuovo comma.');
    }
    return { testo: t.join('\n'), sottocommi: sub.map(function (x) { return x.join('\n'); }) };
  }
  function intestaArticolo(s, n, prefisso, qual) {
    var m = /^Art\.(?: (.*))?$/.exec(s);
    if (!m) throw err(n, 'atteso «' + prefisso + ' Art. numero - ' + qual + '».');
    var r = m[1] == null ? '' : m[1], i = r.indexOf(' - ');
    return i < 0 ? { numero: unesc(r), rif: '' } : { numero: unesc(r.slice(0, i)), rif: unesc(r.slice(i + 3)) };
  }
  function origArt(orig, i, tipoTitolo, numero) {
    var o = orig && orig[i];
    if (!isObj(o)) return {};
    if (tipoTitolo) return o.tipo === 'titolo' ? clone(o) : {};
    return (o.tipo !== 'titolo' && S(o.numero) === numero) ? clone(o) : {};
  }
  function leggiArticoliAtto(L, da, orig) {
    var res = [], cur = null, corpo = [];
    function chiudi() {
      if (!cur) return;
      var blocchi = [], b = [];
      corpo.forEach(function (x) { if (nonVuota(x.l)) b.push(x); else if (b.length) { blocchi.push(b); b = []; } });
      if (b.length) blocchi.push(b);
      var oc = cur.base.commi || [];
      cur.art.commi = blocchi.map(function (bl, k) {
        var c = leggiComma(bl), base = isObj(oc[k]) ? clone(oc[k]) : {};
        base.testo = c.testo; base.sottocommi = c.sottocommi;
        return base;
      });
      res.push(cur.art); cur = null; corpo = [];
    }
    for (var i = da; i < L.length; i++) {
      var l = L[i], n = i + 1, m;
      if ((m = /^## ?(.*)$/.exec(l)) && l.indexOf('###') !== 0) {
        chiudi();
        var bt = origArt(orig, res.length, true);
        bt.tipo = 'titolo'; bt.testo = unesc(m[1]);
        res.push(bt);
      } else if (/^###(?: |$)/.test(l)) {
        chiudi();
        var h = intestaArticolo(l.slice(4), n, '###', 'rubrica');
        var base = origArt(orig, res.length, false, h.numero);
        base.numero = h.numero; base.rubrica = h.rif;
        var art = {};
        // ordine delle chiavi: quello dell'originale, poi le nuove
        Object.keys(base).forEach(function (k) { art[k] = base[k]; });
        if (!('commi' in art)) art.commi = [];
        cur = { art: art, base: base };
      } else if (nonVuota(l)) {
        if (!cur) throw err(n, 'testo fuori da un articolo: ogni articolo inizia con «### Art. numero - rubrica», ogni titolo con «## ».');
        corpo.push({ l: l, n: n });
      } else if (cur) corpo.push({ l: l, n: n });
    }
    chiudi();
    return res;
  }

  /* ---------- ATTO ---------- */
  function attoToMd(atto) {
    var a = atto || {};
    var a2 = {};
    Object.keys(a).forEach(function (k) { a2[k] = a[k]; });
    a2.tag = tagList(a.tag).join(' ');   // nella scheda i tag stanno su una riga: «tag: #lavoro #ambiente»
    var out = schedaMd(FM_ATTO, a2);
    out.push('');
    out.push.apply(out, articoliMd(a.articoli));
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }
  function mdToAtto(md, orig) {
    var L = righeDi(md), sc = leggiScheda(L, FM_ATTO);
    var res = orig ? clone(orig) : {};
    fondiScheda(res, orig, FM_ATTO.filter(function (k) { return k !== 'tag'; }), sc.fm);
    var nt = tagList(sc.fm.tag), ot = tagList(orig && orig.tag);
    if (nt.join(' ') !== ot.join(' ')) { if (nt.length) res.tag = nt; else delete res.tag; }   // invariati: restano com'erano
    res.articoli = leggiArticoliAtto(L, sc.resto, orig && orig.articoli);
    return res;
  }

  /* ---------- DOSSIER ---------- */
  var escLib = function (l) { return /^[\\#]/.test(l) ? '\\' + l : l; };
  function liberoMd(t) { t = S(t); return t === '' ? [] : t.split('\n').map(escLib); }
  function leggiLibero(lines) {
    var x = lines.map(function (o) { return o.l; });
    if (x.length && !nonVuota(x[x.length - 1])) x.pop();
    return x.map(unescL).join('\n');
  }
  function cellaMd(v) { return esc(v).replace(/\|/g, '\\|'); }
  function dividiPipe(s) {
    s = s.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    var fine = /(\\*)\|$/.exec(s);
    if (fine && fine[1].length % 2 === 0) s = s.slice(0, -1);
    var celle = [], cur = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '\\' && i + 1 < s.length) { cur += c + s.charAt(i + 1); i++; }
      else if (c === '|') { celle.push(cur); cur = ''; }
      else cur += c;
    }
    celle.push(cur);
    return celle.map(function (x) { return unesc(x.trim()); });
  }
  function rigaMd(r) {
    var liv = Math.max(0, parseInt(r && r.livello, 10) || 0);
    var et = S(r && r.etichetta), p = S(r && r.prima), d = S(r && r.dopo);
    var pref = et !== '' ? '[' + escEt(et) + ']' : '', corpo;
    if (p === d) corpo = p === '' ? '' : escRiga(p, true);
    else corpo = (p === '' ? '' : escRiga(p, true) + ' ') + '>>>' + (d === '' ? '' : ' ' + escRiga(d, false));
    var riga = pref ? pref + (corpo ? ' ' + corpo : '') : (corpo === '' ? '[]' : corpo);
    return '  '.repeat(liv) + riga;
  }
  function leggiRiga(l, base) {
    var m = /^( *)(.*)$/.exec(l), liv = Math.floor(m[1].length / 2), rest = m[2], et = '';
    var ml = /^\[((?:\\.|[^\]\\])*)\] ?/.exec(rest);
    if (ml) { et = unesc(ml[1]); rest = rest.slice(ml[0].length); }
    var p, d, dm = /(^|\s)>>>(\s|$)/.exec(rest);
    if (dm) { p = unesc(rest.slice(0, dm.index)); d = unesc(rest.slice(dm.index + dm[0].length)); }
    else { p = d = unesc(rest); }
    var o = isObj(base) ? clone(base) : {};
    o.prima = p; o.dopo = d; o.etichetta = et; o.livello = liv;
    return o;
  }
  function dossierToMd(d, atto) {
    d = d || {};
    var extra = atto && atto.id ? [['atto', atto.id]] : [];
    var out = schedaMd(FM_DOS, d, extra);
    out.push('');
    out.push('## Presentazione'); out.push.apply(out, liberoMd(d.presentazione)); out.push('');
    out.push('## Iter');
    out.push('| ' + ITER_COL.map(function (c) { return c[1]; }).join(' | ') + ' |');
    out.push('|' + ITER_COL.map(function () { return '---'; }).join('|') + '|');
    (d.iter || []).forEach(function (x) { out.push('| ' + ITER_COL.map(function (c) { return cellaMd(x[c[0]]); }).join(' | ') + ' |'); });
    out.push('');
    out.push('## Testo');
    (d.articoli || []).forEach(function (a) {
      if (a && a.tipo === 'titolo') { out.push('### ' + esc(a.testo)); return; }
      out.push('#### Art. ' + escNum(a.numero) + (S(a.riferimento) !== '' ? ' - ' + esc(a.riferimento) : ''));
      (a.righe || []).forEach(function (r) { out.push(rigaMd(r)); });
      out.push('');
    });
    out.push('');
    out.push('## Sezioni');
    (d.sezioni || []).forEach(function (s) { out.push('### ' + esc(s.titolo)); out.push.apply(out, liberoMd(s.testo)); out.push(''); });
    out.push('');
    out.push('## Fonti'); out.push.apply(out, liberoMd(d.fonti)); out.push('');
    out.push('## Glossario');
    (d.glossario || []).forEach(function (g) { out.push('- ' + esc(g.termine) + (S(g.definizione) !== '' ? ' :: ' + esc(g.definizione) : ' ::')); });
    out.push('');
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }

  function leggiIter(lines, orig) {
    var rows = lines.filter(function (o) { return nonVuota(o.l); });
    rows.forEach(function (o) { if (o.l.trim().charAt(0) !== '|') throw err(o.n, 'in «## Iter» ogni riga deve essere una riga di tabella che inizia con «|».'); });
    var isSep = function (o) { return /^\|?[\s:|-]+\|?$/.test(o.l.trim()) && o.l.indexOf('-') >= 0; };
    if (rows.length && !isSep(rows[0])) rows.shift();
    if (rows.length && isSep(rows[0])) rows.shift();
    var res = [];
    rows.forEach(function (o, i) {
      var celle = dividiPipe(o.l);
      if (celle.every(function (c) { return c === ''; })) return;
      var x = isObj(orig && orig[res.length]) ? clone(orig[res.length]) : {};
      ITER_COL.forEach(function (c, k) { x[c[0]] = celle[k] == null ? '' : celle[k]; });
      res.push(x);
    });
    return res;
  }
  function leggiTesto(lines, orig) {
    var res = [], cur = null, m;
    lines.forEach(function (o) {
      var l = o.l;
      if (/^### ?/.test(l) && l.indexOf('####') !== 0) {
        var oo = orig && orig[res.length];
        var b = (isObj(oo) && oo.tipo === 'titolo') ? clone(oo) : {};
        b.tipo = 'titolo'; b.testo = unesc(l.replace(/^### ?/, ''));
        res.push(b); cur = null;
      } else if (/^####(?: |$)/.test(l)) {
        var h = intestaArticolo(l.slice(5), o.n, '####', 'riferimento');
        var oa = orig && orig[res.length];
        var ba = (isObj(oa) && oa.tipo !== 'titolo' && S(oa.numero) === h.numero) ? clone(oa) : {};
        if (!('tipo' in ba)) ba.tipo = 'articolo';
        ba.numero = h.numero; ba.riferimento = h.rif;
        var righeOrig = Array.isArray(ba.righe) ? ba.righe : [];
        ba.righe = []; cur = { art: ba, orig: righeOrig };
        res.push(ba);
      } else if (nonVuota(l)) {
        if (!cur) throw err(o.n, 'riga di testo fuori da un articolo: ogni articolo inizia con «#### Art. numero - riferimento».');
        cur.art.righe.push(leggiRiga(l, cur.orig[cur.art.righe.length]));
      }
    });
    return res;
  }
  function leggiSezioni(lines, orig) {
    var x = lines.slice();
    if (x.length && !nonVuota(x[x.length - 1].l)) x.pop();
    var res = [], cur = null;
    function chiudi() {
      if (!cur) return;
      var t = cur.t.slice();
      if (t.length && !nonVuota(t[t.length - 1].l)) t.pop();
      var b = isObj(orig && orig[res.length]) ? clone(orig[res.length]) : {};
      b.titolo = cur.titolo; b.testo = t.map(function (o) { return unescL(o.l); }).join('\n');
      res.push(b); cur = null;
    }
    x.forEach(function (o) {
      if (/^###(?: |$)/.test(o.l)) { chiudi(); cur = { titolo: unesc(o.l.slice(4)), t: [] }; }
      else if (cur) cur.t.push(o);
      else if (nonVuota(o.l)) throw err(o.n, 'in «## Sezioni» ogni sezione inizia con «### Titolo».');
    });
    chiudi();
    return res;
  }
  function leggiGlossario(lines, orig) {
    var res = [];
    lines.forEach(function (o) {
      if (!nonVuota(o.l)) return;
      if (o.l.indexOf('- ') !== 0) throw err(o.n, 'in «## Glossario» ogni voce è «- termine :: definizione».');
      var s = o.l.slice(2), i = s.indexOf(' ::'), term, def;
      if (i < 0) { term = s; def = ''; }
      else { term = s.slice(0, i); def = s.slice(i + 3); if (def.charAt(0) === ' ') def = def.slice(1); }
      var g = isObj(orig && orig[res.length]) ? clone(orig[res.length]) : {};
      g.termine = unesc(term); g.definizione = unesc(def);
      res.push(g);
    });
    return res;
  }
  var senzaAgg = function (d) { var c = clone(d); delete c.aggiornato; return JSON.stringify(c); };
  function mdToDossier(md, orig) {
    var L = righeDi(md), sc = leggiScheda(L, FM_DOS, ['atto']);
    var sez = {}, cur = null;
    for (var i = sc.resto; i < L.length; i++) {
      var l = L[i], n = i + 1, m = /^## (.*)$/.exec(l);
      if (m && l.indexOf('###') !== 0) {
        var nome = m[1].trim();
        if (SEZ_DOS.indexOf(nome) < 0) throw err(n, 'sezione sconosciuta «' + nome + '». Sezioni ammesse: ' + SEZ_DOS.join(', ') + '.');
        if (sez[nome]) throw err(n, 'la sezione «' + nome + '» è ripetuta.');
        cur = sez[nome] = [];
      } else if (cur) cur.push({ l: l, n: n });
      else if (nonVuota(l)) throw err(n, 'testo fuori da una sezione: usa «## Presentazione», «## Iter», «## Testo», «## Sezioni», «## Fonti», «## Glossario».');
    }
    var res = orig ? clone(orig) : {};
    fondiScheda(res, orig, FM_DOS, sc.fm);
    var o = orig || {};
    if (sez.Presentazione) res.presentazione = leggiLibero(sez.Presentazione);
    else if (!orig) res.presentazione = '';
    if (sez.Iter) res.iter = leggiIter(sez.Iter, o.iter); else if (!orig) res.iter = [];
    if (sez.Testo) res.articoli = leggiTesto(sez.Testo, o.articoli); else if (!orig) res.articoli = [];
    if (sez.Sezioni) res.sezioni = leggiSezioni(sez.Sezioni, o.sezioni); else if (!orig) res.sezioni = [];
    if (sez.Fonti) res.fonti = leggiLibero(sez.Fonti); else if (!orig) res.fonti = '';
    if (sez.Glossario) res.glossario = leggiGlossario(sez.Glossario, o.glossario); else if (!orig) res.glossario = [];
    // "aggiornato" cambia solo se il dossier è davvero cambiato
    if (!orig || senzaAgg(res) !== senzaAgg(orig)) res.aggiornato = new Date().toISOString();
    return res;
  }

  /* ---------- identificatori ---------- */
  function idDaTitolo(titolo, esistenti) {
    var base = S(titolo).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'atto';
    var usati = new Set(esistenti || []), id = base, n = 2;
    while (usati.has(id)) id = base + '-' + (n++);
    return id;
  }
  function nuovoIdDossier() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- dossier dentro l'atto ---------- */
  function elencoDossier(atto) {
    var a = atto || {};
    if (Array.isArray(a.dossiers) && a.dossiers.length) return a.dossiers.map(function (d, i) { return { chiave: 'dossiers', indice: i, dossier: d }; });
    if (Array.isArray(a.dossier)) return a.dossier.map(function (d, i) { return { chiave: 'dossier', indice: i, dossier: d }; });
    if (isObj(a.dossier)) return [{ chiave: 'dossier', indice: -1, dossier: a.dossier }];
    return [];
  }
  function applicaDossier(atto, d, loc) {
    var a = clone(atto);
    if (loc && loc.chiave === 'dossiers' && Array.isArray(a.dossiers) && a.dossiers[loc.indice]) a.dossiers[loc.indice] = d;
    else if (loc && loc.chiave === 'dossier' && Array.isArray(a.dossier) && a.dossier[loc.indice]) a.dossier[loc.indice] = d;
    else if (loc && loc.chiave === 'dossier' && isObj(a.dossier)) a.dossier = d;
    else if (!loc) {
      if (isObj(a.dossier) && !(Array.isArray(a.dossiers) && a.dossiers.length)) { a.dossiers = [a.dossier]; delete a.dossier; }
      if (!Array.isArray(a.dossiers)) a.dossiers = [];
      a.dossiers.push(d);
    } else throw new ErroreMd('Dossier da sostituire non trovato nell\'atto.');
    return a;
  }
  function sostituisciAtto(lista, atto, idOriginale) {
    var l = (lista || []).slice(), i = idOriginale ? l.findIndex(function (x) { return x.id === idOriginale; }) : -1;
    if (idOriginale && i < 0) throw new ErroreMd('L\'atto «' + idOriginale + '» non esiste più nell\'elenco: qualcuno potrebbe averlo eliminato.');
    if (l.some(function (x, k) { return x.id === atto.id && k !== i; })) throw new ErroreMd('Esiste già un atto con id «' + atto.id + '».');
    if (i >= 0) l[i] = atto; else l.push(atto);
    return l;
  }

  /* ---------- controlli prima di pubblicare ---------- */
  var ID_OK = /^[A-Za-z0-9._-]+$/;
  function valida(atto, opz) {
    opz = opz || {};
    var e = [], w = [], a = atto || {};
    if (!S(a.id)) e.push('Manca l\'id.');
    else if (!ID_OK.test(a.id)) e.push('L\'id può contenere solo lettere, numeri, punto, trattino e underscore (niente spazi).');
    if (opz.idOriginale && a.id !== opz.idOriginale) e.push('L\'id di un atto esistente non si può cambiare: romperebbe i link già pubblicati.');
    if (!opz.idOriginale && opz.lista && opz.lista.some(function (x) { return x.id === a.id; })) e.push('Esiste già un atto con id «' + a.id + '».');
    if (!S(a.titolo).trim()) e.push('Manca il titolo.');
    if (!S(a.categoria).trim()) e.push('Manca la categoria.');
    if (!S(a.stato).trim()) w.push('Lo stato è vuoto (di solito «vigente» o «annullato»).');
    var vis = {};
    (a.articoli || []).forEach(function (r, i) {
      if (r.tipo === 'titolo') { if (!S(r.testo).trim()) e.push('Titolo n. ' + (i + 1) + ' vuoto.'); return; }
      if (!S(r.numero).trim()) e.push('Un articolo non ha il numero.');
      else if (vis[r.numero]) w.push('Il numero «' + r.numero + '» compare più di una volta.'); else vis[r.numero] = 1;
    });
    if (!(a.articoli || []).some(function (r) { return r.tipo !== 'titolo'; })) w.push('L\'atto non ha ancora articoli.');
    return { errori: e, avvisi: w };
  }
  function validaDossier(d, atto, opz) {
    opz = opz || {};
    var e = [], w = [], x = d || {}, altri = elencoDossier(atto).filter(function (o) { return !(opz.loc && o.chiave === opz.loc.chiave && o.indice === opz.loc.indice); });
    if (!S(x.titolo).trim()) e.push('Manca il titolo del dossier.');
    if (S(x.id) && !ID_OK.test(x.id)) e.push('L\'id del dossier può contenere solo lettere, numeri, punto, trattino e underscore.');
    if (S(x.id) && altri.some(function (o) { return o.dossier && o.dossier.id === x.id; })) e.push('Esiste già un dossier con id «' + x.id + '» in questo atto.');
    if ((altri.length + 1) > 1 && !S(x.id)) e.push('Quando l\'atto ha più dossier ognuno deve avere un id.');
    (x.articoli || []).forEach(function (r) {
      if (r.tipo !== 'titolo' && !S(r.numero).trim()) e.push('Un articolo del dossier non ha il numero.');
    });
    return { errori: e, avvisi: w };
  }

  /* ---------- modelli per i nuovi elementi ---------- */
  function modelloAtto() {
    return attoToMd({ id: '', categoria: '', numero: '', anno: String(new Date().getFullYear()), titolo: '', dataEmanazione: '', entrataInVigore: '', promulgatoDa: '', stato: 'vigente', luogo: '', immagine: '', didascalia: '', sommario: '', tag: '',
      articoli: [{ tipo: 'titolo', testo: 'TITOLO I - DISPOSIZIONI GENERALI' }, { numero: '1', rubrica: 'Oggetto', commi: [{ testo: 'Scrivi qui il primo comma.', sottocommi: [] }] }] });
  }
  function modelloDossier(atto) {
    return dossierToMd({ id: nuovoIdDossier(), titolo: '', sottotitolo: '', ente: '', data: '', pubblicazione: '', etichettaPrima: 'Testo vigente', etichettaDopo: 'Testo modificato',
      presentazione: '', iter: [], articoli: [{ tipo: 'articolo', numero: '1', riferimento: '', righe: [{ prima: 'Testo vigente.', dopo: 'Testo modificato.', etichetta: '', livello: 0 }] }], sezioni: [], fonti: '', glossario: [] }, atto);
  }

  return { ErroreMd: ErroreMd, attoToMd: attoToMd, mdToAtto: mdToAtto, dossierToMd: dossierToMd, mdToDossier: mdToDossier,
    valida: valida, validaDossier: validaDossier, elencoDossier: elencoDossier, applicaDossier: applicaDossier, sostituisciAtto: sostituisciAtto,
    idDaTitolo: idDaTitolo, nuovoIdDossier: nuovoIdDossier, modelloAtto: modelloAtto, modelloDossier: modelloDossier };
};

const creaRedazione = function (box) {
  'use strict';
  
  if (!box) return;
  var ssGet = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  var ssSet = function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} };
  var ssDel = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };
  var ALIAS_L = { UNIONE: 'ESTJI', 'TRD-TRN-HTR': 'TDR-TRN-HTR', 'EBHAN-KLN': 'EBHN-KLN' };
  var normL = function (v) { var s = String(v || '').trim().toUpperCase(); return s ? (ALIAS_L[s] || s) : ''; };
  var cfg = box.dataset || {}, org = normL(cfg.organo || '');
  var kTok = 'red_token' + (org ? '_' + org : ''), kLuo = 'red_luoghi' + (org ? '_' + org : '');
  var R = window.RedMD, token = ssGet(kTok), luoghi = null, lista = [], cur = null, pulito = '';
  try { luoghi = JSON.parse(ssGet(kLuo) || 'null'); } catch (e) { luoghi = null; }
  var glob = function () { return !Array.isArray(luoghi) || luoghi.indexOf('*') >= 0; };
  var el = function (tag, testo, padre) { var e = document.createElement(tag); if (testo) e.textContent = testo; if (padre) padre.appendChild(e); return e; };
  var stile = el('style', '.ews-redazione{padding:12px 16px}.ews-redazione select,.ews-redazione input,.ews-redazione button{font:inherit;padding:.4rem;margin:0 6px 8px 0;max-width:100%}.ews-redazione textarea{box-sizing:border-box;width:100%;height:65vh;font:14px/1.5 monospace;padding:10px}.ews-redazione .area{display:flex;flex-wrap:wrap;gap:12px}.ews-redazione .area>*{flex:1 1 320px;min-width:0}.ews-redazione .vista{height:65vh;overflow:auto;white-space:pre-wrap}.ews-redazione pre{white-space:pre-wrap}[id^=red-login-]{display:flex;flex-direction:column;align-items:center;justify-content:center;max-width:340px;margin:24px auto;text-align:center}[id^=red-login-]>*{margin-left:auto;margin-right:auto;max-width:100%}[id^=red-login-] canvas,[id^=red-login-] img,[id^=red-login-] svg{display:block;margin:0 auto}.ews-redazione .msg{text-align:center}.ews-redazione table{width:100%;border-collapse:collapse;table-layout:fixed;white-space:pre-wrap}.ews-redazione th,.ews-redazione td{border:1px solid #bbb;padding:.4rem;vertical-align:top;word-break:break-word;overflow-wrap:break-word;overflow-wrap:anywhere}.ews-redazione .via{background:#fde3e3;color:#611;text-decoration:line-through}.ews-redazione .su{background:#e1f4e1;color:#141}.ews-redazione .msg{white-space:pre-wrap;font-weight:700}@media(max-width:380px){.ews-redazione .area{display:block}.ews-redazione textarea{display:block;width:100vw;max-width:none;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw);border-left:0;border-right:0;border-radius:0}.ews-redazione .vista{margin-top:12px}}', box);
  var accesso = el('div', '', box), editor = el('div', '', box), msg = el('p', '', box); msg.className = 'msg';
  // ---- organo che scrive (scelto nel blocco del Builder; gerarchia rigida per amministrazione luogo)
  var mio = function (a) {
    var l = normL(a && a.luogo);
    if (!glob()) return !!l && luoghi.indexOf(l) >= 0 && (!org || l === org);
    return !org || l === org || (cfg.sotto !== 'no' && l.indexOf(org + '-') === 0);
  };
  var vietato = function () {
    var cons = glob() ? (org || 'tutti') : (luoghi || []).join(', ');
    return new Error('Questa redazione può lavorare solo sugli atti di: ' + cons + ' (campo «luogo», gerarchia rigida).');
  };
  function modello() {
    var defOrg = org || (!glob() && luoghi && luoghi.length === 1 ? luoghi[0] : '');
    var a = R.mdToAtto(R.modelloAtto(), null), suoi = lista.filter(function (x) { return defOrg && normL(x.luogo) === defOrg; }), u = suoi[suoi.length - 1] || {}, oggi = new Date();
    var mesi = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
    a.luogo = defOrg; a.categoria = cfg.categoria || ''; a.promulgatoDa = cfg.promulga || u.promulgatoDa || ''; a.immagine = cfg.stemma || u.immagine || '';
    a.dataEmanazione = oggi.getDate() + ' ' + mesi[oggi.getMonth()] + ' ' + oggi.getFullYear();
    return R.attoToMd(a);
  }
  if (org) el('h3', 'Redazione di ' + (cfg.nome || org), editor);
  var tipo = el('select', '', editor); [['atto', 'Atti'], ['dossier', 'Dossier']].forEach(function (x) { el('option', x[1], tipo).value = x[0]; });
  var cerca = el('input', '', editor); cerca.placeholder = 'Cerca…';
  var scelta = el('select', '', editor);
  var nuovo = el('button', 'Nuovo', editor), pubblica = el('button', 'Pubblica', editor);
  var esci = el('button', 'Esci', editor);

  // ---- Esporta PDF: stessa finestra «Colonna intera / Due colonne» dell'atto pubblicato, applicata all'anteprima
  var pdfB = el('button', '\u2b07 Esporta PDF', editor); editor.insertBefore(pdfB, esci);
  pdfB.title = 'Scarica l\u2019anteprima in PDF, a una o a due colonne';
  pdfB.onclick = function () {
    if (!vista.textContent.trim()) return dici('Apri o crea prima un elemento: il PDF si fa dall\u2019anteprima.');
    try { if (!window.PVW) throw new Error('motore PDF non caricato in questa pagina'); if (!PVW.pdfAsk) PVW(PVW.A || '/'); PVW.pdfAsk(vista, pdfB); }
    catch (e) { dici('Impossibile preparare il PDF: ' + e.message); }
  };
  var testo = el('textarea', '', editor); testo.spellcheck = true;
  editor.hidden = true;
  var dici = function (t) { msg.textContent = t || ''; };
  var sporco = function () { return testo.value !== pulito; };
  var lascia = function () { return !sporco() || confirm('Ci sono modifiche non pubblicate. Scartarle?'); };
  addEventListener('beforeunload', function (e) { if (sporco()) { e.preventDefault(); e.returnValue = ''; } });

  function chiama(corpo) {
    var opz = corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(corpo) } : { cache: 'no-store', headers: token ? { Authorization: 'Bearer ' + token } : {} };   // il token fa includere anche le bozze
    return fetch('/api/atti', opz).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) { var e = new Error(d.message || 'Errore ' + r.status); e.stato = r.status; throw e; } return d; });
    });
  }
  function voci() {
    if (tipo.value === 'atto') return lista.filter(mio).map(function (a) { return { nome: a.titolo || a.id, atto: a }; });
    var out = [];
    lista.filter(mio).forEach(function (a) { R.elencoDossier(a).forEach(function (o) { out.push({ nome: (o.dossier.titolo || o.dossier.id || 'dossier') + ' (' + a.id + ')', atto: a, loc: o }); }); });
    return out;
  }
  function riempi() {
    var q = cerca.value.toLowerCase(); scelta.textContent = '';
    el('option', 'Scegli da modificare…', scelta).value = '';
    voci().forEach(function (v, i) { if (v.nome.toLowerCase().indexOf(q) >= 0) el('option', v.nome, scelta).value = i; });
  }
  function apri(c, md) { cur = c; testo.value = pulito = md; dici(''); anteprima(); }

  scelta.onchange = function () {
    var v = voci()[scelta.value];
    if (scelta.value === '' || !v || !lascia()) return;
    try {
      if (tipo.value === 'atto') apri({ tipo: 'atto', id: v.atto.id, foto: JSON.stringify(v.atto) }, R.attoToMd(v.atto));
      else apri({ tipo: 'dossier', id: v.atto.id, loc: { chiave: v.loc.chiave, indice: v.loc.indice }, foto: JSON.stringify(v.loc.dossier) }, R.dossierToMd(v.loc.dossier, v.atto));
    } catch (e) { dici(e.message); }
  };
  nuovo.onclick = function () {
    if (!lascia()) return;
    if (tipo.value === 'atto') return apri({ tipo: 'atto' }, modello());
    var id = prompt('ID dell’atto a cui aggiungere il dossier:');
    var a = lista.filter(function (x) { return x.id === id && mio(x); })[0];
    if (!a) return id !== null && dici('Atto non trovato.');
    apri({ tipo: 'dossier', id: a.id }, R.modelloDossier(a));
  };
  tipo.onchange = cerca.oninput = riempi;

  // ---- anteprima e guida
  var area = el('div', '', editor); area.className = 'area'; area.appendChild(testo);
  var vista = el('div', '', area); vista.className = 'vista';
  var guida = el('details', '', editor); el('summary', 'Guida alla sintassi', guida);
  el('pre', [
    'SCHEDA: tra due righe ---, una riga «campo: valore» per ogni dato. L’id di un atto esistente non si cambia.',
    '', 'ATTI', '## TITOLO I - NOME          titolo', '### Art. 1 - Rubrica        articolo',
    'Ogni paragrafo è un comma (riga vuota per separare).', '- voce                      sottocomma',
    '', 'DOSSIER', 'Sezioni: ## Presentazione, ## Iter, ## Testo, ## Sezioni, ## Fonti, ## Glossario',
    'In ## Testo: ### titolo, #### Art. 1 - riferimento', 'testo                       riga invariata',
    'vecchio >>> nuovo           riga modificata', '>>> nuovo                   riga inserita',
    'vecchio >>>                 riga eliminata', '[a)] testo                  riga con etichetta',
    'Due spazi iniziali = un livello di rientro.', 'Glossario: - termine :: definizione'
  ].join('\n'), guida);
  var attesa;
  function anteprima() {
    vista.textContent = ''; vista.__item = null;
    if (!cur) return;
    try {
      var x = cur.tipo === 'atto' ? R.mdToAtto(testo.value, null) : R.mdToDossier(testo.value, null);
      var orig = cur.foto ? JSON.parse(cur.foto) : {}, padre = cur.tipo === 'dossier' ? lista.filter(function (q) { return q.id === cur.id; })[0] : null;
      vista.__item = Object.assign({}, padre, orig);
      ['titolo', 'sottotitolo', 'categoria', 'numero', 'anno'].forEach(function (k) { if (x[k]) vista.__item[k] = x[k]; });
      if (cur.tipo === 'dossier') vista.__item.categoria = 'Dossier';
      vista.__item.copertina = orig.copertina;
      el('h2', x.titolo || '(senza titolo)', vista);
      el('p', x.sommario || x.sottotitolo || x.presentazione || '', vista);
      (x.articoli || []).forEach(function (a) {
        if (a.tipo === 'titolo') return el('h3', a.testo, vista);
        el('h4', 'Art. ' + a.numero + ((a.rubrica || a.riferimento) ? ' - ' + (a.rubrica || a.riferimento) : ''), vista);
        (a.commi || []).forEach(function (c) {
          el('p', c.testo, vista);
          if (c.sottocommi.length) { var ul = el('ul', '', vista); c.sottocommi.forEach(function (t) { el('li', t, ul); }); }
        });
        if (cur.tipo !== 'dossier') return;
        var tab = el('table', '', vista), tr = el('tr', '', tab);
        el('th', x.etichettaPrima || 'Testo vigente', tr); el('th', x.etichettaDopo || 'Testo modificato', tr);
        (a.righe || []).forEach(function (r) {
          var tr = el('tr', '', tab), et = r.etichetta ? r.etichetta + ' ' : '', rientro = (0.5 + r.livello * 1.2) + 'em';
          var cella = function (v, cls) { var td = el('td', v ? et + v : '—', tr); td.className = cls; td.style.paddingLeft = rientro; return td; };
          if (r.prima === r.dopo) cella(r.prima, '').colSpan = 2;
          else { cella(r.prima, r.prima ? 'via' : ''); cella(r.dopo, r.dopo ? 'su' : ''); }
        });
      });
    } catch (e) { el('p', e.message, vista); }
  }
  testo.oninput = function () { clearTimeout(attesa); attesa = setTimeout(anteprima, 400); };

  // Rilegge dal server, controlla i conflitti e sostituisce il solo elemento modificato
  function prepara(c, sorgente, fresca) {
    var atto = fresca.filter(function (a) { return a.id === c.id; })[0], esito, finale, dopo;
    var conflitto = new Error('Conflitto: l’elemento è stato cambiato da altri dopo l’apertura. Copia il tuo testo e riaprilo.');
    if (c.id && !atto) throw conflitto;
    if (c.id && !mio(atto)) throw vietato();
    if (c.tipo === 'atto') {
      if (c.id && JSON.stringify(atto) !== c.foto) throw conflitto;
      finale = R.mdToAtto(sorgente, c.id ? atto : null);
      if (!finale.luogo) finale.luogo = org || (!glob() && luoghi && luoghi.length === 1 ? luoghi[0] : '');
      if (!mio(finale)) throw vietato();
      if (!finale.id) finale.id = R.idDaTitolo(finale.titolo, fresca.map(function (a) { return a.id; }));
      esito = R.valida(finale, { idOriginale: c.id, lista: fresca });
      dopo = { tipo: 'atto', id: finale.id, foto: JSON.stringify(finale) };
    } else {
      var vecchio = null;
      if (c.loc) {
        var o = R.elencoDossier(atto).filter(function (x) { return x.chiave === c.loc.chiave && x.indice === c.loc.indice; })[0];
        if (!o || JSON.stringify(o.dossier) !== c.foto) throw conflitto;
        vecchio = o.dossier;
      }
      var d = R.mdToDossier(sorgente, vecchio);
      esito = R.validaDossier(d, atto, { loc: c.loc });
      finale = R.applicaDossier(atto, d, c.loc);
      var tutti = R.elencoDossier(finale), loc = c.loc || tutti[tutti.length - 1];
      dopo = { tipo: 'dossier', id: c.id, loc: { chiave: loc.chiave, indice: loc.indice }, foto: JSON.stringify(d) };
    }
    return { esito: esito, lista: R.sostituisciAtto(fresca, finale, c.id), dopo: dopo };
  }
  pubblica.onclick = function () {
    if (!cur) return dici('Apri o crea prima un elemento.');
    var c = cur, sorgente = testo.value;
    pubblica.disabled = nuovo.disabled = scelta.disabled = esci.disabled = true; dici('Controllo…');
    chiama().then(function (r) {
      var p = prepara(c, sorgente, r.atti);
      if (p.esito.errori.length) throw new Error(p.esito.errori.join('\n'));
      if (!confirm(p.esito.avvisi.concat('Pubblicare subito sul database?').join('\n'))) return dici('Pubblicazione annullata.');
      return chiama({ azione: 'salva', atti: p.lista }).then(function () {
        lista = p.lista; cur = p.dopo; pulito = sorgente; riempi(); dici('Pubblicato.');
      });
    }).catch(function (e) {
      if (e.stato === 401) { entra(); dici(e.message + ' Il testo resta qui sotto.'); } else dici(e.message);
    }).then(function () { pubblica.disabled = nuovo.disabled = scelta.disabled = esci.disabled = false; });
  };

  esci.onclick = function () {
    if (!lascia()) return;
    cur = null; lista = []; testo.value = pulito = ''; cerca.value = ''; scelta.textContent = '';
    editor.hidden = true; anteprima(); dici(''); entra();
  };

  function carica() {
    editor.hidden = false; accesso.textContent = '';
    if (lista.length) return;
    chiama().then(function (r) { lista = r.atti; riempi(); if (!testo.value) apri({ tipo: 'atto' }, modello()); }).catch(function (e) { dici(e.message); });
  }
  function entra() {
    token = null; luoghi = null; ssDel(kTok); ssDel(kLuo);
    accesso.textContent = '';
    var qr = el('div', '', accesso); qr.id = 'red-login-' + (window.__rl = (window.__rl || 0) + 1);
    var monta = function () {
      window.EstjiLogin.mount('#' + box.querySelector('[id^=red-login-]').id, { clientId: 'normaktiv', scopes: ['profile.basic', 'normaktiv.edit'], onLogin: function (res) {
        chiama({ azione: 'login-estji', id_token: res.id_token, organo: org }).then(function (r) {
          token = r.token; luoghi = Array.isArray(r.luoghi) ? r.luoghi : ['*'];
          ssSet(kTok, token); ssSet(kLuo, JSON.stringify(luoghi)); dici(''); carica();
        }).catch(function (e) { dici(e.message); var rb = el('button', 'Riprova con un’altra identità', accesso); rb.onclick = function () { dici(''); entra(); }; });
      } });
    };
    if (window.EstjiLogin) return monta();
    var q = window.__estjiLoginQ;
    if (q) { q.push([monta, function () { dici('estji-login.js non trovato sul sito.'); }]); return; }
    q = window.__estjiLoginQ = [[monta, function () { dici('estji-login.js non trovato sul sito.'); }]];
    var s = el('script', '', document.head); s.src = '/estji-login.js';
    s.onload = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[0](); }); };
    s.onerror = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[1](); }); };
  }
  if (token) carica(); else entra();
};

const creaRedazioneCorte = function (box) {
  'use strict';
  
  var ssGet = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  var ssSet = function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} };
  var ssDel = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };
  var R = window.RedMD, token = ssGet('red_token_cc'), atti = [], atto = null, pulito = '';
  var el = function (tag, t, p) { var e = document.createElement(tag); if (t) e.textContent = t; if (p) p.appendChild(e); return e; };
  el('style', '.ews-redazione{padding:12px 16px}.ews-redazione select,.ews-redazione input,.ews-redazione button{font:inherit;padding:.4rem;margin:0 6px 8px 0;max-width:100%}.ews-redazione textarea{box-sizing:border-box;width:100%;height:65vh;font:14px/1.5 monospace;padding:10px}.ews-redazione .area{display:flex;flex-wrap:wrap;gap:12px}.ews-redazione .area>*{flex:1 1 320px;min-width:0}.ews-redazione .vista{height:65vh;overflow:auto;white-space:pre-wrap}.ews-redazione table{width:100%;border-collapse:collapse;table-layout:fixed}.ews-redazione th,.ews-redazione td{border:1px solid #bbb;padding:.4rem;vertical-align:top;word-break:break-word;overflow-wrap:break-word;overflow-wrap:anywhere}[id^=red-login-]{display:flex;flex-direction:column;align-items:center;justify-content:center;max-width:340px;margin:24px auto;text-align:center}[id^=red-login-]>*{margin-left:auto;margin-right:auto;max-width:100%}[id^=red-login-] canvas,[id^=red-login-] img,[id^=red-login-] svg{display:block;margin:0 auto}.ews-redazione .msg{font-weight:700;text-align:center;white-space:pre-wrap}@media(max-width:380px){.ews-redazione .area{display:block}.ews-redazione textarea{display:block;width:100vw;max-width:none;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw);border-left:0;border-right:0;border-radius:0}.ews-redazione .vista{margin-top:12px}}', box);
  var accesso = el('div', '', box), editor = el('div', '', box), msg = el('p', '', box); msg.className = 'msg'; editor.hidden = true;
  el('h3', 'Redazione della Corte Costituzionale', editor);
  var cerca = el('input', '', editor); cerca.placeholder = 'Cerca atto…';
  var scelta = el('select', '', editor), pubblica = el('button', 'Pubblica sentenza', editor), esci = el('button', 'Esci', editor);
  var area = el('div', '', editor); area.className = 'area';
  var testo = el('textarea', '', area), vista = el('div', '', area); vista.className = 'vista';

  // ---- Esporta PDF: stessa finestra «Colonna intera / Due colonne» dell'atto pubblicato, applicata all'anteprima
  var pdfB = el('button', '\u2b07 Esporta PDF', editor); editor.insertBefore(pdfB, esci);
  pdfB.title = 'Scarica l\u2019anteprima in PDF, a una o a due colonne';
  pdfB.onclick = function () {
    if (!vista.textContent.trim()) return dici('Apri o crea prima un elemento: il PDF si fa dall\u2019anteprima.');
    try { if (!window.PVW) throw new Error('motore PDF non caricato in questa pagina'); if (!PVW.pdfAsk) PVW(PVW.A || '/'); PVW.pdfAsk(vista, pdfB); }
    catch (e) { dici('Impossibile preparare il PDF: ' + e.message); }
  };
  var dici = function (t) { msg.textContent = t || ''; };
  var lascia = function () { return testo.value === pulito || confirm('Ci sono modifiche non pubblicate. Scartarle?'); };
  addEventListener('beforeunload', function (e) { if (testo.value !== pulito) { e.preventDefault(); e.returnValue = ''; } });

  function chiama(query, corpo) {
    var opz = { cache: 'no-store', headers: token ? { Authorization: 'Bearer ' + token } : {} };
    if (corpo) { opz.method = 'POST'; opz.headers['Content-Type'] = 'application/json'; opz.body = JSON.stringify(corpo); }
    return fetch('/api/corte' + query, opz).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) { var e = new Error(d.message || 'Errore ' + r.status); e.stato = r.status; throw e; } return d; });
    });
  }
  function errore(e) { if (e.stato === 401 && token) { entra(); dici(e.message + ' Il testo resta qui sotto.'); } else dici(e.message); }
  function riempi() {
    var q = cerca.value.toLowerCase(); scelta.textContent = '';
    el('option', 'Scegli l’atto…', scelta).value = '';
    atti.forEach(function (a) { if (a.stato !== 'annullato' && String(a.titolo).toLowerCase().indexOf(q) >= 0) el('option', a.titolo + (a.stato === 'abrogato' ? ' (abrogato)' : ''), scelta).value = a.id; });
  }
  function leggi() {
    var m = testo.value.replace(/\r/g, '').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) throw new Error('Manca la scheda tra le due righe ---.');
    var d = {};
    m[1].split('\n').forEach(function (r) { var i = r.indexOf(':'); if (i > 0) d[r.slice(0, i).trim()] = r.slice(i + 1).trim(); });
    var parti = m[2].split(/^## Testo[ \t]*$/m), capo = parti[0].split(/^## (Motivazione|Dispositivo)[ \t]*$/m);
    for (var i = 1; i < capo.length; i += 2) d[capo[i].toLowerCase()] = capo[i + 1].trim();
    d.tipo = String(d.tipo || '').toLowerCase();
    if (d.tipo === 'modifica') {
      var scheda = R.attoToMd(atto).match(/^---[\s\S]*?\n---\n/)[0];
      d.articoli = R.mdToAtto(scheda + '\n' + (parti[1] || '').trim(), atto).articoli;
    }
    return d;
  }
  function piatto(a) { return a ? [a.rubrica].concat((a.commi || []).map(function (c) { return [c.testo].concat(c.sottocommi || []).join('\n– '); })).filter(Boolean).join('\n') : ''; }
  function anteprima() {
    vista.textContent = '';
    if (!atto) return;
    try {
      var d = leggi();
      el('h2', 'Sentenza ' + (d.numero || '?') + '/' + (d.anno || '') + ' – ' + d.tipo, vista);
      el('p', atto.titolo, vista); el('h4', 'Motivazione', vista); el('p', d.motivazione, vista); el('h4', 'Dispositivo', vista); el('p', d.dispositivo, vista);
      if (!d.articoli) return;
      var mappa = function (arr) { var o = {}; (arr || []).forEach(function (a) { if (a.tipo !== 'titolo') o[a.numero] = a; }); return o; };
      var p = mappa(atto.articoli), n = mappa(d.articoli);
      Object.keys(Object.assign({}, p, n)).forEach(function (k) {
        if (piatto(p[k]) === piatto(n[k])) return;
        el('h4', 'Art. ' + k, vista);
        var t = el('table', '', vista), h = el('tr', '', t), r = el('tr', '', t);
        el('th', 'Testo vigente', h); el('th', 'Testo modificato', h); el('td', piatto(p[k]) || '—', r); el('td', piatto(n[k]) || '—', r);
      });
    } catch (e) { el('p', e.message, vista); }
  }
  var attesa;
  testo.oninput = function () { clearTimeout(attesa); attesa = setTimeout(anteprima, 400); };
  cerca.oninput = riempi;
  scelta.onchange = function () {
    var id = scelta.value;
    if (!id || !lascia()) return;
    chiama('?atto=' + encodeURIComponent(id)).then(function (r) {
      atto = r.atto;
      var oggi = new Date(), mesi = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
      testo.value = pulito = ['---', 'tipo: modifica', 'numero:', 'anno: ' + oggi.getFullYear(), 'data: ' + oggi.getDate() + ' ' + mesi[oggi.getMonth()] + ' ' + oggi.getFullYear(),
        'oggetto:', 'effetto:', 'collegio:', '---', '', '## Motivazione', '', '', '## Dispositivo', '', '', '## Testo', '',
        R.attoToMd(atto).replace(/^---[\s\S]*?\n---\n/, '').trim(), ''].join('\n');
      dici('Tipo: modifica, annullamento o abrogazione. «## Testo» conta solo per la modifica.'); anteprima();
    }).catch(errore);
  };
  pubblica.onclick = function () {
    if (!atto) return dici('Scegli prima un atto.');
    var d;
    try { d = leggi(); } catch (e) { return dici(e.message); }
    pubblica.disabled = true; dici('Controllo…');
    chiama('?atto=' + encodeURIComponent(atto.id)).then(function (r) {
      if (JSON.stringify(r.atto) !== JSON.stringify(atto)) throw new Error('L’atto è cambiato dopo l’apertura. Copia il tuo testo e riaprilo.');
      if (!confirm('Pubblicare la sentenza ' + d.numero + '/' + d.anno + ' (' + d.tipo + ') su «' + atto.titolo + '»? Non si può annullare da qui.')) return dici('Pubblicazione annullata.');
      d.azione = 'pubblica'; d.attoId = atto.id;
      return chiama('', d).then(function () { atto = null; testo.value = pulito = ''; anteprima(); dici('Sentenza pubblicata.'); return carica(); });
    }).catch(errore).then(function () { pubblica.disabled = false; });
  };
  esci.onclick = function () {
    if (!lascia()) return;
    atto = null; atti = []; testo.value = pulito = ''; editor.hidden = true; anteprima(); dici(''); entra();
  };
  function carica() {
    editor.hidden = false; accesso.textContent = '';
    return chiama('?atti=1').then(function (r) { atti = r.atti; riempi(); }).catch(errore);
  }
  function entra() {
    token = null; ssDel('red_token_cc'); accesso.textContent = '';
    el('div', '', accesso).id = 'red-login-' + (window.__rl = (window.__rl || 0) + 1);
    var monta = function () {
      window.EstjiLogin.mount('#' + box.querySelector('[id^=red-login-]').id, { clientId: 'corte', scopes: ['profile.basic', 'corte.edit'], onLogin: function (res) {
        chiama('', { azione: 'login-estji', id_token: res.id_token }).then(function (r) { token = r.token; ssSet('red_token_cc', token); dici(''); return carica(); }).catch(errore);
      } });
    };
    if (window.EstjiLogin) return monta();
    var q = window.__estjiLoginQ;
    if (q) { q.push([monta, function () { dici('estji-login.js non trovato sul sito.'); }]); return; }
    q = window.__estjiLoginQ = [[monta, function () { dici('estji-login.js non trovato sul sito.'); }]];
    var sc = el('script', '', document.head); sc.src = '/estji-login.js';
    sc.onload = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[0](); }); };
    sc.onerror = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[1](); }); };
  }
  if (token) carica(); else entra();
};

const creaRedazioneCTSU = function (box) {
  'use strict';
  var R = window.RedMD, cfg = box.dataset, CCP = cfg.ist === 'CCP';
  var ssGet = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  var ssSet = function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} };
  var ssDel = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };
  var ALIAS_L = { UNIONE: 'ESTJI', 'TRD-TRN-HTR': 'TDR-TRN-HTR', 'EBHAN-KLN': 'EBHN-KLN' };
  var normL = function (v) { var s = String(v || '').trim().toUpperCase(); return s ? (ALIAS_L[s] || s) : ''; };
  var org = normL(cfg.organo || '');
  var kTok = 'red_token_ctsu' + (org ? '_' + org : ''), kLuo = 'red_luoghi_ctsu' + (org ? '_' + org : '');
  var token = ssGet(kTok), luoghi = null, lista = [], cur = null, pulito = '';
  try { luoghi = JSON.parse(ssGet(kLuo) || 'null'); } catch (e) { luoghi = null; }
  var glob = function () { return !Array.isArray(luoghi) || luoghi.indexOf('*') >= 0; };
  var COMUNI = ['id', 'titolo', 'categoria', 'stato', 'organo_responsabile', 'luogo'];
  var CAMPI = COMUNI.concat(CCP ? ['ambito', 'periodo_validita', 'data_approvazione', 'risorse_totali'] : ['responsabile', 'data_inizio', 'data_fine_prevista', 'data_completamento', 'budget_previsto', 'costo_effettivo'], ['sommario', 'copertina']);
  var eCCP = function (p) { return p.tipo_documento === 'piano_economico' || /piano economico/i.test(p.categoria || ''); };
  var mio = function (p) {
    var l = normL(p && p.luogo);
    if (eCCP(p) !== CCP) return false;
    if (!glob()) return !!l && luoghi.indexOf(l) >= 0 && (!org || l === org);
    return !org || l === org || (cfg.sotto !== 'no' && l.indexOf(org + '-') === 0);
  };
  var giu = function (t) { return String(t == null ? '' : t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n'); };
  var su = function (t) { return t.replace(/\\(\\|n)/g, function (m, c) { return c === 'n' ? '\n' : '\\'; }); };

  function inTesto(p) {
    var out = ['---'].concat(CAMPI.map(function (k) { return k + ': ' + giu(p[k]); }), ['---', '']);
    (p.sezioni || []).forEach(function (s) {
      if (s.tipo === 'titolo') return out.push('## ' + (s.numero ? s.numero + ' | ' : '') + giu(s.titolo), '');
      out.push('### ' + giu(s.titolo));
      if (s.testo) out.push('> ' + giu(s.testo));
      (s.commi || []).forEach(function (c) {
        out.push('', giu(c.testo) || '(vuoto)');
        (c.sottocommi || []).forEach(function (x) { out.push('- ' + giu(x.testo)); });
      });
      out.push('');
    });
    return out.join('\n');
  }
  function daTesto(md, base) {
    var m = md.replace(/\r/g, '').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) throw new Error('Manca la scheda tra le due righe ---.');
    var p = base ? JSON.parse(JSON.stringify(base)) : {}, sez = [], s = null, c = null;
    m[1].split('\n').forEach(function (r) {
      var i = r.indexOf(':'), k = r.slice(0, i).trim(), v = su(r.slice(i + 1).replace(/^ /, ''));
      if (CAMPI.indexOf(k) >= 0 && (v !== '' || k in p) && !(base && v === String(base[k] == null ? '' : base[k]))) p[k] = v;
    });
    m[2].split('\n').forEach(function (r) {
      var x;
      if ((x = r.match(/^## (?:(.*?) \| )?(.*)$/))) { sez.push({ tipo: 'titolo', numero: x[1] || '', titolo: su(x[2]) }); s = null; }
      else if ((x = r.match(/^### (.*)$/))) { s = { tipo: 'sezione', titolo: su(x[1]), testo: '', commi: [] }; sez.push(s); c = null; }
      else if (!r.trim()) return;
      else if (!s) throw new Error('Testo fuori da una sezione «### Nome»: ' + r.slice(0, 40));
      else if ((x = r.match(/^> (.*)$/)) && !c) s.testo = su(x[1]);
      else if ((x = r.match(/^- (.*)$/)) && c) c.sottocommi.push({ testo: su(x[1]) });
      else { c = { testo: r === '(vuoto)' ? '' : su(r), sottocommi: [] }; s.commi.push(c); }
    });
    // le sezioni rimaste uguali conservano la loro forma originale
    var forma = function (z) { return JSON.stringify([z.tipo === 'titolo', z.numero || '', z.titolo || '', z.testo || '', (z.commi || []).map(function (k) { return [k.testo || '', (k.sottocommi || []).map(function (y) { return y.testo || ''; })]; })]); };
    var vecchie = (base && base.sezioni) || [];
    p.sezioni = sez.map(function (z, i) { return vecchie[i] && forma(vecchie[i]) === forma(z) ? vecchie[i] : z; });
    if (CCP && !base) p.tipo_documento = 'piano_economico';
    return p;
  }
  if (!box.appendChild) return;
  var el = function (tag, t, pa) { var e = document.createElement(tag); if (t) e.textContent = t; if (pa) pa.appendChild(e); return e; };
  el('style', '.ews-redazione{padding:12px 16px}.ews-redazione select,.ews-redazione input,.ews-redazione button{font:inherit;padding:.4rem;margin:0 6px 8px 0;max-width:100%}.ews-redazione textarea{box-sizing:border-box;width:100%;height:65vh;font:14px/1.5 monospace;padding:10px}.ews-redazione .area{display:flex;flex-wrap:wrap;gap:12px}.ews-redazione .area>*{flex:1 1 320px;min-width:0}.ews-redazione .vista{height:65vh;overflow:auto;white-space:pre-wrap}.ews-redazione table{width:100%;border-collapse:collapse;table-layout:fixed}.ews-redazione th,.ews-redazione td{border:1px solid #bbb;padding:.4rem;vertical-align:top;word-break:break-word;overflow-wrap:break-word;overflow-wrap:anywhere}[id^=red-login-]{display:flex;flex-direction:column;align-items:center;justify-content:center;max-width:340px;margin:24px auto;text-align:center}[id^=red-login-]>*{margin-left:auto;margin-right:auto;max-width:100%}[id^=red-login-] canvas,[id^=red-login-] img,[id^=red-login-] svg{display:block;margin:0 auto}.ews-redazione .msg{font-weight:700;text-align:center;white-space:pre-wrap}@media(max-width:380px){.ews-redazione .area{display:block}.ews-redazione textarea{display:block;width:100vw;max-width:none;margin-left:calc(50% - 50vw);margin-right:calc(50% - 50vw);border-left:0;border-right:0;border-radius:0}.ews-redazione .vista{margin-top:12px}}', box);
  var accesso = el('div', '', box), editor = el('div', '', box), msg = el('p', '', box); msg.className = 'msg'; editor.hidden = true;
  el('h3', (CCP ? 'Redazione CCP – piani economici' : 'Redazione CTSU – progetti') + (org ? ' (' + (cfg.nome || org) + ')' : ''), editor);
  var scelta = el('select', '', editor), nuovo = el('button', 'Nuovo', editor), pubblica = el('button', 'Pubblica', editor), esci = el('button', 'Esci', editor);
  var area = el('div', '', editor); area.className = 'area';
  var testo = el('textarea', '', area), vista = el('div', '', area); vista.className = 'vista';

  // ---- Esporta PDF: stessa finestra «Colonna intera / Due colonne» dell'atto pubblicato, applicata all'anteprima
  var pdfB = el('button', '\u2b07 Esporta PDF', editor); editor.insertBefore(pdfB, esci);
  pdfB.title = 'Scarica l\u2019anteprima in PDF, a una o a due colonne';
  pdfB.onclick = function () {
    if (!vista.textContent.trim()) return dici('Apri o crea prima un elemento: il PDF si fa dall\u2019anteprima.');
    try { if (!window.PVW) throw new Error('motore PDF non caricato in questa pagina'); if (!PVW.pdfAsk) PVW(PVW.A || '/'); PVW.pdfAsk(vista, pdfB); }
    catch (e) { dici('Impossibile preparare il PDF: ' + e.message); }
  };
  el('p', 'Sintassi: ## titolo di parte, ### sezione, > introduzione, un paragrafo per comma, - sottocomma.', editor);
  var dici = function (t) { msg.textContent = t || ''; };
  var lascia = function () { return testo.value === pulito || confirm('Ci sono modifiche non pubblicate. Scartarle?'); };
  addEventListener('beforeunload', function (e) { if (testo.value !== pulito) { e.preventDefault(); e.returnValue = ''; } });
  function chiama(corpo) {
    var opz = corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(corpo) } : { cache: 'no-store' };
    return fetch('/api/ctsu', opz).then(function (r) { return r.json().then(function (d) { if (!r.ok) { var e = new Error(d.error || d.message || 'Errore ' + r.status); e.stato = r.status; throw e; } return d; }); });
  }
  function errore(e) { if (e.stato === 401) entra(); dici(e.message); }
  function anteprima() {
    vista.textContent = '';
    if (!cur) return;
    try {
      var p = daTesto(testo.value, null);
      el('h2', p.titolo || '(senza titolo)', vista); el('p', p.sommario, vista);
      var t = el('table', '', vista);
      CAMPI.slice(2, -2).forEach(function (k) { if (p[k]) { var r = el('tr', '', t); el('th', k.replace(/_/g, ' '), r); el('td', p[k], r); } });
      p.sezioni.forEach(function (s) {
        el(s.tipo === 'titolo' ? 'h3' : 'h4', s.titolo, vista);
        if (s.testo) el('p', s.testo, vista);
        (s.commi || []).forEach(function (c) { el('p', c.testo, vista); if (c.sottocommi.length) { var u = el('ul', '', vista); c.sottocommi.forEach(function (x) { el('li', x.testo, u); }); } });
      });
    } catch (e) { el('p', e.message, vista); }
  }
  function apri(c, md) { cur = c; testo.value = pulito = md; dici(''); anteprima(); }
  function modello() {
    var oggi = String(new Date().getFullYear()), defOrg = org || (!glob() && luoghi && luoghi.length === 1 ? luoghi[0] : '');
    apri({}, inTesto({ categoria: CCP ? 'Piano economico statale' : (cfg.categoria || ''), stato: CCP ? 'In elaborazione' : 'In progettazione', organo_responsabile: cfg.promulga || (CCP ? '' : 'CTSU'), luogo: defOrg, periodo_validita: CCP ? 'Annuale ' + oggi : '',
      sezioni: [{ tipo: 'sezione', titolo: CCP ? 'Obiettivi del piano' : 'Descrizione', commi: [{ testo: 'Scrivi qui il primo comma.', sottocommi: [] }] }] }));
  }
  function riempi() { scelta.textContent = ''; el('option', 'Scegli da modificare…', scelta).value = ''; lista.filter(mio).forEach(function (p) { el('option', p.titolo || p.id, scelta).value = p.id; }); }
  var attesa;
  testo.oninput = function () { clearTimeout(attesa); attesa = setTimeout(anteprima, 400); };
  scelta.onchange = function () {
    var p = lista.filter(function (x) { return x.id === scelta.value && mio(x); })[0];
    if (p && lascia()) apri({ id: p.id, base: p, foto: JSON.stringify(p) }, inTesto(p));
  };
  nuovo.onclick = function () { if (lascia()) modello(); };
  pubblica.onclick = function () {
    var p, md = testo.value;
    try {
      p = daTesto(md, cur.base);
      if (cur.id) p.id = cur.id; else if (!p.id) p.id = R.idDaTitolo(p.titolo || '', lista.map(function (x) { return x.id; }));
      if (!p.titolo || !p.categoria || !p.organo_responsabile) throw new Error('Titolo, categoria e organo_responsabile sono obbligatori.');
      if (!mio(p)) throw new Error('Controlla «categoria» e «luogo»: l’elemento uscirebbe da questa redazione.');
    } catch (e) { return dici(e.message); }
    if (!confirm('Pubblicare subito sul database?')) return;
    pubblica.disabled = true;
    var c = cur;
    // /api/ctsu riscrive tutto l'elenco: lo rilegge, controlla i conflitti e cambia solo questo elemento
    chiama().then(function (r) {
      var fresca = r.progetti || [], i = -1;
      fresca.forEach(function (x, n) { if (c.id && x.id === c.id) i = n; });
      if (c.id && (i < 0 || JSON.stringify(fresca[i]) !== c.foto)) throw new Error('Conflitto: cambiato da altri dopo l’apertura. Copia il testo e riaprilo.');
      if (!c.id && fresca.some(function (x) { return x.id === p.id; })) throw new Error('Esiste già un elemento con questo id.');
      if (i < 0) fresca.push(p); else fresca[i] = p;
      return chiama({ azione: 'salva', progetti: fresca }).then(function () {
        lista = fresca; cur = { id: p.id, base: p, foto: JSON.stringify(p) }; pulito = md; riempi(); dici('Pubblicato.');
      });
    }).catch(errore).then(function () { pubblica.disabled = false; });
  };
  esci.onclick = function () { if (!lascia()) return; cur = null; lista = []; testo.value = pulito = ''; editor.hidden = true; anteprima(); dici(''); entra(); };
  function carica() {
    editor.hidden = false; accesso.textContent = '';
    if (lista.length) return;
    chiama().then(function (r) { lista = r.progetti || []; riempi(); if (!testo.value) modello(); }).catch(errore);
  }
  function entra() {
    token = null; luoghi = null; ssDel(kTok); ssDel(kLuo); accesso.textContent = '';
    el('div', '', accesso).id = 'red-login-' + (window.__rl = (window.__rl || 0) + 1);
    var monta = function () {
      window.EstjiLogin.mount('#' + box.querySelector('[id^=red-login-]').id, { clientId: 'ctsu', scopes: ['profile.basic', 'ctsu.edit'], onLogin: function (res) {
        chiama({ azione: 'estji', id_token: res.id_token, organo: org }).then(function (r) {
          token = r.token; luoghi = Array.isArray(r.luoghi) ? r.luoghi : ['*'];
          ssSet(kTok, token); ssSet(kLuo, JSON.stringify(luoghi)); dici(''); carica();
        }).catch(function (e) { errore(e); var rb = el('button', 'Riprova con un’altra identità', accesso); rb.onclick = function () { dici(''); entra(); }; });
      } });
    };
    if (window.EstjiLogin) return monta();
    var q = window.__estjiLoginQ;
    if (q) { q.push([monta, function () { dici('estji-login.js non trovato sul sito.'); }]); return; }
    q = window.__estjiLoginQ = [[monta, function () { dici('estji-login.js non trovato sul sito.'); }]];
    var sc = el('script', '', document.head); sc.src = '/estji-login.js';
    sc.onload = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[0](); }); };
    sc.onerror = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[1](); }); };
  }
  if (token) carica(); else entra();
};

const creaRedazioneNotizie = function (box) {
  'use strict';
  var R = window.RedMD, cfg = box.dataset || {};
  var ssGet = function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  var ssSet = function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} };
  var ssDel = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };
  var org = String(cfg.organo || '').trim().toUpperCase();
  var testataFissa = String(cfg.testata || cfg.promulga || '').trim();
  var kTok = 'red_token_notizie' + (org ? '_' + org : '');
  var token = ssGet(kTok), lista = [], cur = null, pulito = '';
  var CAMPI = ['id', 'testata', 'occhiello', 'titolo', 'sommario', 'categoria', 'luogo', 'data', 'autore', 'immagine', 'in_evidenza', 'stato', 'tag', 'link_correlato'];

  var el = function (tag, t, p) { var e = document.createElement(tag); if (t) e.textContent = t; if (p) p.appendChild(e); return e; };
  el('style', '.ews-redazione{padding:12px 16px}.ews-redazione select,.ews-redazione input,.ews-redazione button{font:inherit;padding:.4rem;margin:0 6px 8px 0;max-width:100%}.ews-redazione textarea{box-sizing:border-box;width:100%;height:60vh;font:14px/1.5 monospace;padding:10px}.ews-redazione .area{display:flex;flex-wrap:wrap;gap:12px}.ews-redazione .area>*{flex:1 1 320px;min-width:0}.ews-redazione .vista{height:60vh;overflow:auto;white-space:pre-wrap;border:1px solid #d5e0ec;padding:12px;background:#fff}[id^=red-login-]{display:flex;flex-direction:column;align-items:center;justify-content:center;max-width:340px;margin:24px auto;text-align:center}.ews-redazione .msg{font-weight:700;text-align:center;white-space:pre-wrap}', box);
  var accesso = el('div', '', box), editor = el('div', '', box), msg = el('p', '', box); msg.className = 'msg'; editor.hidden = true;
  el('h3', 'Redazione SUPG / Notizie' + (testataFissa ? ' · ' + testataFissa : (org ? ' · ' + org : '')), editor);
  var scelta = el('select', '', editor), nuovo = el('button', 'Nuova notizia', editor), pubblica = el('button', 'Pubblica', editor), esci = el('button', 'Esci', editor);
  var area = el('div', '', editor); area.className = 'area';
  var testo = el('textarea', '', area), vista = el('div', '', area); vista.className = 'vista';
  el('p', 'Stato: «pubblicato» (visibile a tutti) oppure «stesura» (bozza nascosta). in_evidenza: si / no.', editor);

  var dici = function (t) { msg.textContent = t || ''; };
  var lascia = function () { return testo.value === pulito || confirm('Ci sono modifiche non pubblicate. Scartarle?'); };
  var mio = function (n) {
    if (testataFissa && String(n.testata || '').trim().toLowerCase() !== testataFissa.toLowerCase()) return false;
    if (org && String(n.luogo || '').trim().toUpperCase() !== org) return false;
    return true;
  };
  function toMd(n) {
    var out = ['---'];
    CAMPI.forEach(function (k) {
      var v = n[k];
      if (k === 'tag' && Array.isArray(v)) v = v.join(' ');
      if (k === 'in_evidenza') v = v ? 'si' : 'no';
      out.push(k + ': ' + (v == null ? '' : String(v)));
    });
    out.push('---', '', String(n.corpo || ''));
    return out.join('\n');
  }
  function fromMd(md, base) {
    var m = md.replace(/\r/g, '').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) throw new Error('Manca la scheda tra le due righe ---.');
    var o = base ? JSON.parse(JSON.stringify(base)) : {};
    m[1].split('\n').forEach(function (r) {
      var i = r.indexOf(':'); if (i < 1) return;
      var k = r.slice(0, i).trim(), v = r.slice(i + 1).trim();
      if (CAMPI.indexOf(k) < 0) return;
      if (k === 'in_evidenza') o[k] = /^(si|sì|true|1)$/i.test(v);
      else if (k === 'tag') o[k] = v ? v.split(/[\s,;]+/).filter(Boolean).map(function (t) { return t.charAt(0) === '#' ? t : '#' + t; }) : [];
      else o[k] = v;
    });
    o.corpo = (m[2] || '').trim();
    return o;
  }
  function chiama(corpo) {
    var opz = corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(corpo) } : { cache: 'no-store', headers: token ? { Authorization: 'Bearer ' + token } : {} };
    return fetch('/api/data?notizie=1', opz).then(function (r) { return r.json().then(function (d) { if (!r.ok) { var e = new Error(d.message || 'Errore ' + r.status); e.stato = r.status; throw e; } return d; }); });
  }
  function anteprima() {
    vista.textContent = '';
    if (!cur) return;
    try {
      var n = fromMd(testo.value, null);
      if (n.occhiello) el('small', '[' + n.occhiello + '] ', vista);
      el('h2', n.titolo || '(senza titolo)', vista);
      if (n.sommario) el('p', n.sommario, vista);
      el('p', [n.testata, n.categoria, n.luogo, n.data, n.autore].filter(Boolean).join(' · '), vista);
      el('div', n.corpo, vista);
    } catch (e) { el('p', e.message, vista); }
  }
  function apri(c, md) { cur = c; testo.value = pulito = md; dici(''); anteprima(); }
  function modello() {
    var d = new Date(), p2 = function (x) { return ('0' + x).slice(-2); };
    var iso = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes());
    apri({}, toMd({ id: '', testata: testataFissa || 'SUPG', occhiello: 'NEWS', titolo: '', sommario: '', categoria: cfg.categoria || 'Cronaca', luogo: org || 'ESTJI', data: iso, autore: '', immagine: '', in_evidenza: false, stato: 'pubblicato', tag: [], link_correlato: '', corpo: 'Scrivi qui il lancio o il comunicato stampa.' }));
  }
  function riempi() {
    scelta.textContent = '';
    el('option', 'Scegli notizia da modificare…', scelta).value = '';
    lista.filter(mio).forEach(function (n) { el('option', (n.titolo || n.id) + (n.stato === 'stesura' ? ' [bozza]' : ''), scelta).value = n.id; });
  }
  var att; testo.oninput = function () { clearTimeout(att); att = setTimeout(anteprima, 300); };
  scelta.onchange = function () {
    var n = lista.filter(function (x) { return x.id === scelta.value; })[0];
    if (n && lascia()) apri({ id: n.id, base: n }, toMd(n));
  };
  nuovo.onclick = function () { if (lascia()) modello(); };
  pubblica.onclick = function () {
    var n, md = testo.value;
    try {
      n = fromMd(md, cur && cur.base);
      if (!n.titolo) throw new Error('Il titolo è obbligatorio.');
      if (cur && cur.id) n.id = cur.id;
      else if (!n.id) n.id = R.idDaTitolo(n.titolo, lista.map(function (x) { return x.id; }));
      if (testataFissa) n.testata = testataFissa;
      if (org) n.luogo = org;
    } catch (e) { return dici(e.message); }
    if (!confirm('Pubblicare la notizia «' + n.titolo + '»?')) return;
    pubblica.disabled = true; dici('Salvataggio…');
    chiama().then(function (r) {
      var arr = r.notizie || [], idx = arr.findIndex(function (x) { return x.id === n.id; });
      if (idx >= 0) arr[idx] = n; else arr.unshift(n);
      return chiama({ azione: 'salva', notizie: arr }).then(function () {
        lista = arr; cur = { id: n.id, base: n }; pulito = md; riempi(); dici('Notizia pubblicata ✓');
      });
    }).catch(function (e) { if (e.stato === 401) entra(); dici(e.message); }).then(function () { pubblica.disabled = false; });
  };
  esci.onclick = function () { if (!lascia()) return; cur = null; lista = []; testo.value = pulito = ''; editor.hidden = true; anteprima(); dici(''); entra(); };
  function carica() {
    editor.hidden = false; accesso.textContent = '';
    chiama().then(function (r) { lista = r.notizie || []; riempi(); if (!testo.value) modello(); }).catch(function (e) { dici(e.message); });
  }
  function entra() {
    token = null; ssDel(kTok); accesso.textContent = '';
    el('div', '', accesso).id = 'red-login-' + (window.__rl = (window.__rl || 0) + 1);
    var monta = function () {
      window.EstjiLogin.mount('#' + box.querySelector('[id^=red-login-]').id, { clientId: 'supg', scopes: ['profile.basic', 'supg.edit'], onLogin: function (res) {
        chiama({ azione: 'login-estji', id_token: res.id_token }).then(function (r) {
          token = r.token; ssSet(kTok, token); dici(''); carica();
        }).catch(function (e) { dici(e.message); var rb = el('button', 'Riprova', accesso); rb.onclick = function () { dici(''); entra(); }; });
      } });
    };
    if (window.EstjiLogin) return monta();
    var q = window.__estjiLoginQ;
    if (q) { q.push([monta, function () { dici('estji-login.js non trovato sul sito.'); }]); return; }
    q = window.__estjiLoginQ = [[monta, function () { dici('estji-login.js non trovato sul sito.'); }]];
    var s = el('script', '', document.head); s.src = '/estji-login.js';
    s.onload = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[0](); }); };
    s.onerror = function () { var l = window.__estjiLoginQ || []; window.__estjiLoginQ = null; l.forEach(function (x) { x[1](); }); };
  }
  if (token) carica(); else entra();
};

const libRedazione = () => 'window.RedMD=(' + creaRedMD + ')();\n' +
  '(function(){var C={CORTE:' + creaRedazioneCorte + ',CTSU:' + creaRedazioneCTSU + ',CCP:' + creaRedazioneCTSU + ',NOTIZIE:' + creaRedazioneNotizie + ',LEGGE:' + creaRedazione + '};' +
  'var L=document.querySelectorAll("[id=\\"ews-redazione\\"],.ews-redazione");' +
  'for(var k=0;k<L.length;k++){var b=L[k];if(b.getAttribute("data-on"))continue;b.setAttribute("data-on","1");b.removeAttribute("id");b.className=(b.className?b.className+" ":"")+"ews-redazione";b.textContent="";' +
  'try{(C[(b.dataset||{}).ist]||C.LEGGE)(b)}catch(e){b.textContent="Errore redazione: "+e.message}}})();\n';


// ---------------------------------------------------------------- NOTIZIE SUPG (accorpato in data.js -> 0 funzioni Vercel in piu')
const { createHmac } = require('crypto');

function firmaTokNotizie(payload) {
  const sec = process.env.AUTH_SECRET || process.env.GITHUB_TOKEN || 'ews-notizie-fallback';
  const b64 = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 12 * 3600 * 1000 })).toString('base64url');
  const sig = createHmac('sha256', sec).update(b64).digest('base64url');
  return b64 + '.' + sig;
}
function leggiTokNotizie(req) {
  const h = String((req.headers && req.headers.authorization) || '');
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 2) return null;
  const sec = process.env.AUTH_SECRET || process.env.GITHUB_TOKEN || 'ews-notizie-fallback';
  const att = createHmac('sha256', sec).update(parts[0]).digest('base64url');
  if (!uguali(parts[1], att)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!p || (p.exp && Date.now() > p.exp)) return null;
    return p;
  } catch (_) { return null; }
}
async function leggiNotizieGh() {
  const repo = dataRepo();
  const ref = process.env.DATA_BRANCH ? '?ref=' + encodeURIComponent(process.env.DATA_BRANCH) : '';
  const r = await fetch('https://api.github.com/repos/' + repo + '/contents/notizie.json' + ref, { headers: intestazioni(false) });
  if (r.status === 404) return { sha: undefined, notizie: [] };
  if (!r.ok) throw new Error('GitHub lettura notizie.json: HTTP ' + r.status);
  const j = await r.json();
  const raw = Buffer.from(String(j.content || '').replace(/\n/g, ''), 'base64').toString('utf8');
  const parsed = JSON.parse(raw || '{}');
  return { sha: j.sha, notizie: Array.isArray(parsed) ? parsed : (parsed.notizie || []) };
}
async function scriviNotizieGh(notizie, sha, msg) {
  const repo = dataRepo();
  const body = {
    message: msg || 'Aggiornamento notizie SUPG',
    content: Buffer.from(JSON.stringify({ notizie }, null, 2) + '\n', 'utf8').toString('base64'),
  };
  if (sha) body.sha = sha;
  if (process.env.DATA_BRANCH) body.branch = process.env.DATA_BRANCH;
  const r = await fetch('https://api.github.com/repos/' + repo + '/contents/notizie.json', {
    method: 'PUT',
    headers: { ...intestazioni(false), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const errTxt = await r.text().catch(() => '');
    throw new Error('GitHub salvataggio notizie.json: HTTP ' + r.status + ' ' + errTxt.slice(0, 140));
  }
}
async function gestisciNotizie(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  try {
    if (req.method === 'GET') {
      const ses = leggiTokNotizie(req);
      const { notizie } = await leggiNotizieGh();
      res.status(200).json({ notizie: ses ? notizie : notizie.filter((n) => !eBozza(n)) });
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      res.status(405).json({ message: 'Metodo non consentito' });
      return;
    }
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (corpo.azione === 'login-estji') {
      if (!corpo.id_token) { res.status(400).json({ message: 'Token Estji ID mancante.' }); return; }
      const { createPrivateKey, createPublicKey, verify } = require('crypto');
      const pem = (process.env.ID_PRIVATE_KEY || '').replace(/\\n/g, '\n');
      if (!pem) { res.status(500).json({ message: 'ID_PRIVATE_KEY non configurata.' }); return; }
      const parts = String(corpo.id_token || '').split('.');
      if (parts.length !== 3) { res.status(401).json({ message: 'Token Estji ID non valido.' }); return; }
      let claims = null;
      try {
        const h = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
        const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
        const ok = h && h.alg === 'RS256' && verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), createPublicKey(createPrivateKey(pem)), Buffer.from(parts[2], 'base64url'));
        const iss = process.env.ESTJI_ISS || SITO;
        const auds = [].concat((c && c.aud) || []);
        const scopes = String((c && c.scope) || '').split(' ');
        if (ok && c && c.iss === iss && (auds.includes('supg') || auds.includes('stampa')) && c.exp * 1000 > Date.now() && scopes.includes('supg.edit')) claims = c;
      } catch (_) { claims = null; }
      if (!claims) { res.status(401).json({ message: 'Accesso Estji ID non autorizzato per SUPG (serve permesso supg.edit).' }); return; }
      const nome = claims.nick || claims.name || claims.sub || 'Redattore';
      const token = firmaTokNotizie({ u: claims.sub || nome, nome });
      res.status(200).json({ token, nome });
      return;
    }
    if (corpo.azione === 'salva') {
      const ses = leggiTokNotizie(req);
      if (!ses) { res.status(401).json({ message: 'Sessione scaduta: effettua di nuovo l’accesso.' }); return; }
      if (!Array.isArray(corpo.notizie)) { res.status(400).json({ message: 'Elenco notizie non valido.' }); return; }
      const { sha } = await leggiNotizieGh();
      await scriviNotizieGh(corpo.notizie, sha, 'Aggiornamento notizie SUPG da ' + (ses.nome || ses.u));
      delete memoria['ds:notizie.json'];
      res.status(200).json({ ok: true, count: corpo.notizie.length });
      return;
    }
    res.status(400).json({ message: 'Azione non riconosciuta.' });
  } catch (e) {
    console.error('notizie:', e);
    res.status(500).json({ message: e.message || 'Errore interno' });
  }
}

module.exports = async (req, res) => {
  const q = (req && req.query) || {};
  sicura(res);
  if (q.notizie) return gestisciNotizie(req, res);
  if (q.lib === 'redazione') {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.status(200).send(libRedazione());
    return;
  }
  if (q.cerca) return cercaTutto(req, res);
  // CORS (sola lettura): permette al Site Builder e ai siti pubblicati su altri domini di leggere i JSON dei piani.
  // Per limitarlo imposta CORS_ORIGIN su Vercel (es. https://mio-sito.vercel.app); di base e' aperto.
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  try {
    if (q.elenco) {
      const tutti = await elencoFile(dataRepo());
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
      res.status(200).json({ files: tutti.filter(nomeConsentito).sort() });
      return;
    }
    const richiesti = String(q.file || '').split(',').map((x) => x.trim().replace(/^\/+/, '').toLowerCase()).filter(Boolean);
    if (!richiesti.length || richiesti.length > 8 || !richiesti.every(nomeConsentito)) {
      res.status(400).json({ error: 'file non consentito' });
      return;
    }
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    if (richiesti.length === 1) {
      const testo = await leggiJson(richiesti[0]);
      if (testo == null) { res.status(502).json({ error: 'impossibile leggere il file dal repo dati' }); return; }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(soloCampi(senzaBozzeTesto(testo), q.campi));
      return;
    }
    const out = {}, mancanti = [];
    await Promise.all(richiesti.map(async (n) => {
      try { const t = await leggiJson(n); if (t == null) mancanti.push(n); else out[n] = togliBozze(JSON.parse(t)); } catch (_) { mancanti.push(n); }
    }));
    if (mancanti.length) out._mancanti = mancanti;
    res.status(200).json(out);
  } catch (e) {
    console.error('data:', e);
    res.status(502).json({ error: 'impossibile leggere il repo dati' });
  }
};