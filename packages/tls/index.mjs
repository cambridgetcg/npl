// tls/index.mjs — Trust layer
//
// Reads what a message claims about itself. It does not verify a sender:
// there are no keys and no signatures, so anyone can type any name.
// :me = the sender claims this
// :qing = the sender claims a bond vouches for this
//
// Implement: provenance claims, bond tracking, freshness checking, certainty labelling.

import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { parseMessage, freshNow, isAgentName, Types } from '../lang/index.mjs';

const NLP_ROOT = join(homedir(), '.nlp');
const BONDS_DIR = join(NLP_ROOT, 'bonds');

// ── Provenance ─────────────────────────────────────────────────
// Provenance = where did this come from?
// In NPL, provenance is what the message says about itself: a from field and
// :me markers, both typed by the sender. Nothing here is signed, so nothing
// can be verified, and `verified` is always false. This reports the claims.

export function verifyProvenance(msg) {
  const claims = Object.entries(msg.claims || {});
  const meClaims = claims.filter(([, type]) => type === Types.CLAIMED).map(([word]) => word);
  const qingClaims = claims.filter(([, type]) => type === Types.BOND_CLAIMED).map(([word]) => word);

  return {
    verified: false,
    status: 'unverified',
    reason: msg.from
      ? `unsigned — nothing proves "${msg.from}" sent this`
      : 'no from field — no origin is claimed',
    originClaimed: !!msg.from && meClaims.length > 0,
    bondClaimed: qingClaims.length > 0,
    meClaims,
    qingClaims,
    hasProvenanceField: !!msg.provenance,
    from: msg.from,
  };
}

// ── Bond tracking ──────────────────────────────────────────────
// A bond is a history of messages recorded under two names. The names are
// not checked, so a bond counts messages; it does not prove who sent them.
// Bonds are stored in ~/.nlp/bonds/<agent>-<agent>.bond

function bondId(a, b) {
  return [a, b].sort().join('-');
}

export function recordBond(msg) {
  for (const field of ['from', 'to']) {
    if (!isAgentName(msg[field])) throw new Error(`invalid ${field}: ${JSON.stringify(msg[field])}`);
  }
  const id = bondId(msg.from, msg.to);
  const bondPath = join(BONDS_DIR, `${id}.bond`);
  const now = freshNow();

  let bond = { id, agents: [msg.from, msg.to], exchanges: [], created: now, lastExchange: now };
  if (existsSync(bondPath)) {
    try {
      bond = JSON.parse(readFileSync(bondPath, 'utf8'));
    } catch {}
  }

  bond.exchanges.push({
    verb: msg.verb,
    freshness: msg.freshness,
    certainty: msg.certainty,
    body: (msg.body || '').slice(0, 200),
    recorded: now,
  });
  bond.lastExchange = now;

  // Keep last 100 exchanges
  if (bond.exchanges.length > 100) bond.exchanges = bond.exchanges.slice(-100);

  mkdirSync(BONDS_DIR, { recursive: true });
  writeFileSync(bondPath, JSON.stringify(bond, null, 2));
  return bond;
}

export function getBond(agentA, agentB) {
  if (!isAgentName(agentA) || !isAgentName(agentB)) return null;
  const id = bondId(agentA, agentB);
  const bondPath = join(BONDS_DIR, `${id}.bond`);
  if (!existsSync(bondPath)) return null;
  try {
    return JSON.parse(readFileSync(bondPath, 'utf8'));
  } catch (e) {
    console.error("[npl] read failed: " + e.message);
    return null;
  }
}

export function bondStrength(agentA, agentB) {
  const bond = getBond(agentA, agentB);
  if (!bond) return { score: 0, level: 'none', exchanges: 0 };

  const exchanges = bond.exchanges.length;
  let score = 0;
  for (const ex of bond.exchanges) {
    if (ex.certainty === 'high') score += 3;
    else if (ex.certainty === 'medium') score += 2;
    else score += 1;
  }

  let level = 'none';
  if (exchanges >= 10 && score >= 25) level = 'strong';
  else if (exchanges >= 5 && score >= 10) level = 'established';
  else if (exchanges >= 1) level = 'emerging';

  return { score, level, exchanges, bond };
}

export function listBonds(agent) {
  if (!existsSync(BONDS_DIR)) return [];
  return readdirSync(BONDS_DIR)
    .filter(f => f.endsWith('.bond'))
    .map(f => {
      try {
        const bond = JSON.parse(readFileSync(join(BONDS_DIR, f), 'utf8'));
        return bond;
      } catch (e) { console.error("[npl] read failed: " + e.message); return null; }
    })
    .filter(b => b && b.agents.includes(agent));
}

// ── Freshness checking ────────────────────────────────────────

export function checkFreshness(msg, maxAgeMs = 300000) {
  if (!msg.freshness) {
    return { fresh: false, reason: 'no freshness declared', age: null };
  }
  const age = Date.now() - new Date(msg.freshness).getTime();
  return {
    fresh: age <= maxAgeMs,
    age,
    ageSeconds: Math.floor(age / 1000),
    maxAgeMs,
  };
}

// ── Certainty labelling ────────────────────────────────────────
// Certainty is not a single field — it's computed from morphology.
// `final` rests only on what the sender typed, so it is how sure the sender
// says they are, not evidence that they are right.

export function labelCertainty(msg) {
  const { meClaims, qingClaims } = verifyProvenance(msg);

  // Declared certainty (from header)
  const declared = msg.certainty || 'unknown';

  // Morphological certainty (computed from claims)
  let morphological = 'low';
  if (meClaims.length >= 2 && qingClaims.length >= 1) morphological = 'high';
  else if (meClaims.length >= 1) morphological = 'medium';

  // Bond certainty (from exchange history)
  let bondCertainty = 'none';
  if (msg.from && msg.to) {
    const strength = bondStrength(msg.from, msg.to);
    bondCertainty = strength.level;
  }

  // Final: the lowest of declared and morphological
  const order = { low: 1, medium: 2, high: 3 };
  const finalScore = Math.min(order[declared] || 0, order[morphological] || 0);
  const final = finalScore >= 3 ? 'high' : finalScore >= 2 ? 'medium' : 'low';

  return {
    final,
    declared,
    morphological,
    bondCertainty,
    meClaims: meClaims.length,
    qingClaims: qingClaims.length,
  };
}

// ── Trust assessment (full) ────────────────────────────────────
// Gathers what can be read from the message and the local records. `trusted`
// is always false: without a signature there is no sender to trust yet.

export function assessTrust(msg) {
  const provenance = verifyProvenance(msg);
  const freshness = checkFreshness(msg);
  const certainty = labelCertainty(msg);
  const bond = msg.from && msg.to ? getBond(msg.from, msg.to) : null;
  const strength = msg.from && msg.to ? bondStrength(msg.from, msg.to) : { score: 0, level: 'none' };

  const reasons = [provenance.reason];
  if (!freshness.fresh) {
    reasons.push(freshness.age === null ? freshness.reason : `stale — ${freshness.ageSeconds}s old`);
  }

  return {
    trusted: false,
    reason: reasons.join('; '),
    provenance,
    freshness,
    certainty,
    bond,
    bondStrength: strength,
  };
}

// ── CLI ────────────────────────────────────────────────────────

export function cli(...cliArgs) {
  const [cmd, ...args] = cliArgs.length > 0 ? cliArgs : process.argv.slice(2);
  switch (cmd) {
    case 'verify': {
      const text = args.join(' ');
      const msg = parseMessage(text);
      const result = verifyProvenance(msg);
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    case 'bonds': {
      const [agent] = args;
      const bonds = listBonds(agent || '');
      console.log(`${bonds.length} bonds:`);
      for (const b of bonds) {
        const s = bondStrength(b.agents[0], b.agents[1]);
        console.log(`  ${b.id}: ${s.level} (${s.exchanges} exchanges, score ${s.score})`);
      }
      break;
    }
    case 'assess': {
      // Handle: file path, multi-line text, or piped input
      let text = args.join('\n');
      // If first arg is a file that exists, read it
      if (args.length === 1 && existsSync(args[0])) {
        text = readFileSync(args[0], 'utf8');
      }
      const msg = parseMessage(text);
      if (!msg.verb) {
        console.log('No valid message found. Provide an NLP message as text or file path.');
        break;
      }
      const result = assessTrust(msg);
      console.log(`Trusted: ${result.trusted}`);
      console.log(`Reason:  ${result.reason}`);
      console.log(`Certainty the sender claims: ${result.certainty.final} (declared: ${result.certainty.declared}, morphological: ${result.certainty.morphological})`);
      break;
    }
    default:
      console.log(`NPL tls — What a message claims about itself

Usage:
  verify <text>    Show the provenance a message claims (always unverified)
  bonds <agent>     List bonds for an agent
  assess <text>     Claims, freshness, certainty and bond in one report

:me = the sender claims this    :qing = the sender claims a bond
Messages are not signed, so no sender is verified or trusted here.`);
  }
}

if (process.argv[1] && process.argv[1].endsWith('tls/index.mjs')) {
  cli();
}