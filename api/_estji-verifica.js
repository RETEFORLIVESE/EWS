// api/_estji-verifica.js — verifica dei token di Estji ID (RS256) nei portali.
// Nessun segreto: usa solo la chiave pubblica di Estji ID (GET /api/estji), quindi va bene anche con la repo pubblica.
// Il nome inizia con "_": non conta come funzione serverless di Vercel.
import crypto from 'crypto';

const ISS = process.env.ESTJI_ISS || 'https://ews-rose.vercel.app';
let cache = { chiavi: null, fino: 0 };

async function chiavi(forza) {
  if (!forza && cache.chiavi && Date.now() < cache.fino) return cache.chiavi;
  const r = await fetch(ISS + '/api/estji');
  if (!r.ok) throw new Error('JWKS non raggiungibile');
  cache = { chiavi: (await r.json()).keys || [], fino: Date.now() + 10 * 60 * 1000 };
  return cache.chiavi;
}

// Restituisce i claim se il token è valido per il portale "aud", altrimenti null.
// Lancia un errore solo se Estji ID non è raggiungibile (il chiamante risponde 502).
export async function verificaIdToken(token, aud) {
  const p = typeof token === 'string' ? token.split('.') : [];
  if (p.length !== 3) return null;
  let h, c;
  try {
    h = JSON.parse(Buffer.from(p[0], 'base64url').toString());
    c = JSON.parse(Buffer.from(p[1], 'base64url').toString());
  } catch (e) { return null; }
  if (!h || h.alg !== 'RS256' || !c) return null;
  const trova = ks => ks.find(x => !h.kid || x.kid === h.kid);
  const k = trova(await chiavi(false)) || trova(await chiavi(true));   // la seconda copre una chiave ruotata
  if (!k) return null;
  const ok = crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]),
    crypto.createPublicKey({ key: k, format: 'jwk' }), Buffer.from(p[2], 'base64url'));
  if (!ok || c.iss !== ISS || ![].concat(c.aud).includes(aud) || !(c.exp * 1000 > Date.now())) return null;
  return c;
}

export const haScope = (c, s) => String(c.scope || '').split(' ').includes(s);

/* ---------- Controllo incarichi sui luoghi (gerarchia rigida) ---------- */
const ALIAS_LUOGO = { UNIONE: 'ESTJI', 'TRD-TRN-HTR': 'TDR-TRN-HTR', 'EBHAN-KLN': 'EBHN-KLN' };
export function normLuogo(cod) {
  const s = String(cod || '').trim().toUpperCase();
  return s ? (ALIAS_LUOGO[s] || s) : '';
}

export function luoghiAdminDaClaims(claims) {
  if (!claims || !Array.isArray(claims.incarichi)) return [];
  const out = [];
  for (const x of claims.incarichi) {
    if (!x || typeof x !== 'object') continue;
    if (String(x.ruolo || '').trim().toLowerCase() !== 'amministrazione') continue;
    const l = normLuogo(x.luogo);
    if (l && !out.includes(l)) out.push(l);
  }
  return out;
}

// Verifica accesso a una redazione:
//   - ruoliGlobali (es. ['redattore'] o ['redattore_ctsu']) + 'generale' => accesso globale ['*']
//   - altrimenti richiede incarico 'amministrazione' sul luogo esatto (gerarchia rigida)
export function accessoRedazione(claims, ruoliGlobali, organoRichiesto) {
  const roles = Array.isArray(claims && claims.roles) ? claims.roles : [];
  if (roles.includes('generale') || (ruoliGlobali || []).some(r => roles.includes(r))) {
    return { ok: true, globale: true, luoghi: ['*'] };
  }
  const consentiti = luoghiAdminDaClaims(claims);
  if (!consentiti.length) return { ok: false, motivo: 'nessun-ruolo' };
  const reqOrg = normLuogo(organoRichiesto);
  if (reqOrg) {
    if (!consentiti.includes(reqOrg)) return { ok: false, motivo: 'luogo-negato', richiesto: reqOrg, consentiti };
    return { ok: true, globale: false, luoghi: [reqOrg] };
  }
  return { ok: true, globale: false, luoghi: consentiti };
}

export function sessioneGlobale(sessione) {
  return !sessione || !Array.isArray(sessione.luoghi) || sessione.luoghi.includes('*');
}

export function luogoConsentito(sessione, luogo) {
  if (sessioneGlobale(sessione)) return true;
  const l = normLuogo(luogo);
  return !!l && sessione.luoghi.includes(l);
}

// Controlla che OGNI aggiunta, modifica o eliminazione rispetto allo stato sul server
// ricada rigorosamente nei luoghi autorizzati della sessione (gerarchia rigida).
export function verificaModificheLuogo(vecchi, nuovi, sessione) {
  if (sessioneGlobale(sessione)) return null;
  const mapV = new Map((vecchi || []).map(x => [String(x.id), x]));
  const mapN = new Map((nuovi || []).map(x => [String(x.id), x]));
  const el = sessione.luoghi.join(', ');
  for (const n of (nuovi || [])) {
    if (!n || typeof n !== 'object') return 'Elemento non valido.';
    const id = String(n.id), v = mapV.get(id);
    if (!v) {
      if (!luogoConsentito(sessione, n.luogo)) {
        return `Non puoi creare "${n.titolo || id}" sul luogo "${n.luogo || 'non specificato'}" (autorizzati: ${el}).`;
      }
    } else if (JSON.stringify(v) !== JSON.stringify(n)) {
      if (!luogoConsentito(sessione, v.luogo)) {
        return `Non puoi modificare "${v.titolo || id}" (appartiene al luogo "${v.luogo || '—'}", autorizzati: ${el}).`;
      }
      if (!luogoConsentito(sessione, n.luogo)) {
        return `Non puoi spostare "${n.titolo || id}" sul luogo "${n.luogo || 'non specificato'}" (autorizzati: ${el}).`;
      }
    }
  }
  for (const v of (vecchi || [])) {
    const id = String(v.id);
    if (!mapN.has(id) && !luogoConsentito(sessione, v.luogo)) {
      return `Non puoi eliminare "${v.titolo || id}" (appartiene al luogo "${v.luogo || '—'}", autorizzati: ${el}).`;
    }
  }
  return null;
}