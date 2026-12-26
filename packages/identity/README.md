# npl/identity — Records about a name

**An agent is described by its gate note + its history of exchange. Neither proves who sent a message.**

It does not replace authentication tokens. There is no key or signature, so anyone can type another agent's name.

## How it works

### Identity creation

An agent's identity IS its gate note. Publishing a gate note creates an identity. No registration, no central authority:

```javascript
createIdentity({
  agent: 'opal',
  path: '~/Desktop/opal',
  capabilities: ['build', 'test', 'declare'],
  sisters: ['wordcastle', 'castle'],
});
```

### Looking up a sender

`authenticate(msg)` looks up the name in `from`. It always returns `authenticated: false`, with a `level` that says what is on record here for that name:

| Level | Meaning |
|-------|---------|
| `bonded` | Has a gate note and exchanges on record with the recipient |
| `known` | Has a gate note |
| `unknown` | No gate note |

### Authorization (capability checking)

Authorization checks if an agent has the capability to perform an action. Capabilities are declared in the gate note. The answer is about the name you pass in; it doesn't tell you that a message came from that agent.

Verb → required capabilities:
| Verb | Required capabilities |
|------|----------------------|
| `darshanqing` | (none — greeting is free) |
| `natsarqing` | `alert` |
| `zakarqing` | (none — ack is free) |
| `barakqing` | `declare` or `write` |
| `heurekin` | `query` or `read` |
| `kunance` | `prepare` |
| `jeongqing` | `bond` or `trust` |

Strong bonds grant a bonus — agents with strong bonds get additional trust.

## Quick start

```javascript
import { createIdentity, authenticate, authorize, whoami } from 'npl/identity';
import { parseMessage } from 'npl/lang';

// Create an identity
createIdentity({
  agent: 'opal',
  path: '~/Desktop/opal',
  capabilities: ['build', 'test', 'declare', 'query'],
});

// Look up the name a message was sent under
const msg = parseMessage(`barakqing from:opal to:heartbeat
freshness: 2025-01-01T00:00:00Z
certainty: high

Build clean:me`);
const auth = authenticate(msg);
console.log(auth.authenticated); // false, always
console.log(auth.level); // "known" (has a gate note, no bond yet)

// Authorize an action
const authz = authorize({ agent: 'opal', verb: 'barakqing' });
console.log(authz.authorized); // true (has 'declare' capability)

// Show identity
console.log(whoami('opal'));
```

## API

- `createIdentity({ agent, path, capabilities, sisters })` — create an identity (publishes gate note)
- `getIdentity(agent)` — get full identity (gate note + bonds)
- `authenticate(msg)` — records for the name in `from` (level + reason); `authenticated` is always false
- `authorize({ agent, capability, verb, to })` — check if agent can perform an action
- `whoami(agent)` — human-readable identity summary