#!/usr/bin/env node
/* Generate a VAPID keypair for TYJA. Run ONCE, locally:
     node backend/scripts/generate-vapid.mjs
   Put the PUBLIC key in wrangler.toml [vars] (safe to commit) and the
   PRIVATE key in a Worker secret — never commit it:
     npx wrangler secret put VAPID_PRIVATE_KEY
   Rotating keys later invalidates existing subscriptions (phones must
   re-subscribe), so keep the private key somewhere safe. */
const pair = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
const b64url = bytes => Buffer.from(bytes).toString('base64url');
console.log('VAPID_PUBLIC_KEY  (wrangler.toml [vars], safe to commit):');
console.log(b64url(pubRaw));
console.log('\nVAPID_PRIVATE_KEY (Worker SECRET only — do not commit):');
console.log(jwk.d);
