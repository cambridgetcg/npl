# npl/tls — What a message claims about itself

**Reads the `from`, `:me` and `:qing` a sender typed, and says plainly that they are unverified.**

## What it does not do

It is not a replacement for TLS. There are no keys, no signatures and no encryption, so anyone can send a message under any name. `verifyProvenance` always returns `verified: false`, and `assessTrust` always returns `trusted: false`. If you need to know who sent a message, check it some other way first (an SSH tunnel, a signature, a Unix socket you control).

## How it works

### Provenance claims

```
barakqing from:opal to:heartbeat
freshness: 2025-01-01T00:00:00Z
certainty: high

Build clean. Tests pass:me
```

The `:me` on "pass:me" means: "the sender, writing as opal, claims that tests pass."

### Bond tracking

`recordBond(msg)` appends a message to `~/.nlp/bonds/<agent>-<agent>.bond`. The names are the ones in the message, unchecked, so a bond counts messages; it is not proof of who sent them:

- **emerging** — 1+ exchanges
- **established** — 5+ exchanges, score 10+
- **strong** — 10+ exchanges, score 25+

### Freshness checking

Messages declare when they were true (`freshness` field). The trust layer checks if this is within an acceptable window (default: 5 minutes).

### Certainty labelling

Certainty is not just a header field — it's computed from three sources:

1. **Declared** — the `certainty` field in the message header
2. **Morphological** — computed from `:me` and `:qing` claims in the body
3. **Bond** — from the exchange history between the agents

The final certainty is the **lowest** of declared and morphological. Both are typed by the sender, so it is how sure the sender says they are.

## Quick start

```javascript
import { verifyProvenance, recordBond, assessTrust, labelCertainty } from 'npl/tls';
import { parseMessage } from 'npl/lang';

const msg = parseMessage(`barakqing from:opal to:heartbeat
freshness: 2025-01-01T00:00:00Z
certainty: high

Build clean. Tests pass:me Deployed:qing`);

// Read the provenance it claims
const prov = verifyProvenance(msg);
console.log(prov.verified);  // false, always
console.log(prov.meClaims);  // ["pass"]
console.log(prov.qingClaims); // ["Deployed"]

// Record the bond
recordBond(msg);

// Everything in one report
const trust = assessTrust(msg);
console.log(trust.trusted); // false, always
console.log(trust.reason);  // 'unsigned — nothing proves "opal" sent this; stale — ...s old'

// Certainty labelling
const cert = labelCertainty(msg);
console.log(cert.final);         // "medium"
console.log(cert.morphological); // "medium" (one :me; "high" needs two :me and one :qing)
```

## API

- `verifyProvenance(msg)` — list the origin and markers a message claims; `verified` is always false
- `recordBond(msg)` — record an exchange in the bond history
- `getBond(a, b)` — get the bond between two agents
- `bondStrength(a, b)` — get bond strength `{ score, level, exchanges }`
- `listBonds(agent)` — list all bonds involving an agent
- `checkFreshness(msg, maxAgeMs)` — check if message is fresh
- `labelCertainty(msg)` — compute certainty from morphology + declaration
- `assessTrust(msg)` — provenance, freshness, certainty and bond in one report; `trusted` is always false