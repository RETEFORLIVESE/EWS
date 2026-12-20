// api/notizie.js — endpoint per l'Agenzia di Stampa e le testate create con EWS Site Builder:
//   GET                                          -> lettura pubblica di notizie.json (con token: include anche bozze "stesura")
//   POST { azione: "login", username, password } -> login redazione (variabile NOTIZIE_USERS)
//   POST { azione: "login-estji", id_token }     -> login redazione con Estji ID (portale "stampa" / permesso "stampa.edit" o admin)
//   POST { azione: "salva", notizie: [...] }     -> salvataggio su RETEFORLIVESE/DATA/notizie.json + notifica Discord opzionale
//
// Variabili d'ambiente già presenti: AUTH_SECRET, GITHUB_TOKEN, GITHUB_DATA_REPO, GITHUB_DATA_BRANCH.
// Facoltativa: NOTIZIE_USERS="utente1:pass1:Nome,utente2:pass2:Altro"

import { leggiFileJson, scriviFileJson } from './_github.js';
import { creaToken, sessioneDaRichiesta } from './_sessione.js';

const FILE = 'notizie.json';
const eBozza = (n) => !!n && String(n.stato || '').trim().toLowerCase() === 'stesura';

function utentiEnv() {
  return String(process.env.NOTIZIE_USERS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const [u, p, nome] = s.split(':');
      return { u: (u || '').trim(), p: (p || '').trim(), nome: (nome || u || '').trim() };
    })
    .filter(x => x.u && x.p);
}

async function verificaEstji(idToken) {
  const base = (process.env.SITO_URL || 'https://ews-rose.vercel.app').replace(/\/+$/, '');
  const r = await fetch(base + '/api/id?azione=userinfo', {
    headers: { Authorization: 'Bearer ' + idToken }
  });
  if (!r.ok) return null;
  const u = await r.json();
  return u && (u.sub || u.cup || u.username) ? u : null;
}

async function notificaNuove(vecchie, nuove) {
  try {
    const { notificaPubblicazione } = await import('./_notifica-gu.js');
    const oldIds = new Set((vecchie || []).filter(n => !eBozza(n)).map(n => n.id));
    const aggiunte = (nuove || []).filter(n => n && n.id && !eBozza(n) && !oldIds.has(n.id));
    for (const n of aggiunte.slice(0, 3)) {
      await notificaPubblicazione({
        fonte: 'NA',
        titolo: (n.occhiello ? '[' + n.occhiello + '] ' : '') + (n.titolo || n.id),
        descrizione: n.sommario || '',
        ente: n.testata || n.luogo || 'SUPG',
        data: n.data || '',
        protocollo: n.testata || 'SUPG',
        url: '/SUPG.html#' + encodeURIComponent(n.id)
      });
    }
  } catch (_) { /* _notifica-gu.js facoltativo */ }
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (req.method === 'GET') {
      const ses = sessioneDaRichiesta(req);
      let dati = { notizie: [] };
      try {
        const { contenuto } = await leggiFileJson(FILE);
        dati = contenuto && typeof contenuto === 'object' ? contenuto : { notizie: [] };
      } catch (_) {
        dati = { notizie: [] };
      }
      const lista = Array.isArray(dati) ? dati : (dati.notizie || []);
      const visibili = ses ? lista : lista.filter(n => !eBozza(n));
      return res.status(200).json({ notizie: visibili });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ message: 'Metodo non consentito' });
    }

    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    if (corpo.azione === 'login') {
      const u = utentiEnv().find(x => x.u === String(corpo.username || '').trim() && x.p === String(corpo.password || '').trim());
      if (!u) return res.status(401).json({ message: 'Credenziali non valide.' });
      const token = creaToken({ u: u.u, nome: u.nome, luoghi: ['*'], ruolo: 'redattore' });
      return res.status(200).json({ token, nome: u.nome, luoghi: ['*'] });
    }

    if (corpo.azione === 'login-estji') {
      if (!corpo.id_token) return res.status(400).json({ message: 'Token Estji ID mancante.' });
      const user = await verificaEstji(corpo.id_token);
      if (!user) return res.status(401).json({ message: 'Sessione Estji ID non valida o scaduta.' });
      const luoghi = Array.isArray(user.luoghi) && user.luoghi.length ? user.luoghi : ['*'];
      const nome = user.nome || user.username || user.cup || 'Redattore';
      const token = creaToken({ u: user.cup || user.sub || nome, nome, luoghi, ruolo: 'estji' });
      return res.status(200).json({ token, nome, luoghi });
    }

    if (corpo.azione === 'salva') {
      const ses = sessioneDaRichiesta(req);
      if (!ses) return res.status(401).json({ message: 'Sessione scaduta: effettua di nuovo l’accesso.' });
      if (!Array.isArray(corpo.notizie)) return res.status(400).json({ message: 'Formato non valido: atteso elenco «notizie».' });

      let vecchie = [], sha = undefined;
      try {
        const cur = await leggiFileJson(FILE);
        sha = cur.sha;
        vecchie = Array.isArray(cur.contenuto) ? cur.contenuto : ((cur.contenuto && cur.contenuto.notizie) || []);
      } catch (_) {}

      await scriviFileJson(FILE, { notizie: corpo.notizie }, sha, 'Aggiornamento notizie da ' + (ses.nome || ses.u || 'redazione'));
      await notificaNuove(vecchie, corpo.notizie);
      return res.status(200).json({ ok: true, count: corpo.notizie.length });
    }

    return res.status(400).json({ message: 'Azione non riconosciuta.' });
  } catch (e) {
    console.error('api/notizie:', e);
    return res.status(500).json({ message: e.message || 'Errore interno' });
  }
}
