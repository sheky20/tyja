/* Web Push sending in pure Worker/Node JS — no dependencies.
   - VAPID (RFC 8292): ES256 JWT signed with WebCrypto.
   - Payload encryption (RFC 8291): aes128gcm content encoding
     (RFC 8188 record format) with ECDH P-256 + HKDF-SHA256.
   Keys are base64url. VAPID private key = raw 32-byte P-256 scalar;
   public key = 65-byte uncompressed point (0x04 || x || y), which is
   also the format PushManager.subscribe applicationServerKey expects. */

const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();

export function base64UrlEncode(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(str)) {
    throw new Error('invalid base64url');
  }
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(Math.ceil(str.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

/* Import the VAPID keypair for signing. WebCrypto cannot import a raw
   EC private scalar directly, so build a JWK from scalar + public point. */
async function importVapidPrivateKey(privateKeyB64, publicKeyB64) {
  const pub = base64UrlDecode(publicKeyB64);
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error('bad VAPID public key');
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: base64UrlEncode(pub.slice(1, 33)),
    y: base64UrlEncode(pub.slice(33, 65)),
    d: base64UrlEncode(base64UrlDecode(privateKeyB64))
  };
  return subtle.importKey('jwk', jwk,
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export async function vapidJwt(endpoint, env, nowSeconds) {
  const aud = new URL(endpoint).origin;
  const header = { typ: 'JWT', alg: 'ES256' };
  const claims = {
    aud,
    exp: (nowSeconds || Math.floor(Date.now() / 1000)) + 12 * 3600,
    sub: env.VAPID_SUBJECT
  };
  const signingInput =
    base64UrlEncode(encoder.encode(JSON.stringify(header))) + '.' +
    base64UrlEncode(encoder.encode(JSON.stringify(claims)));
  const key = await importVapidPrivateKey(env.VAPID_PRIVATE_KEY, env.VAPID_PUBLIC_KEY);
  const signature = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(signingInput));
  return signingInput + '.' + base64UrlEncode(new Uint8Array(signature));
}

/* HKDF-Expand(PRK, info, L) per RFC 5869 §2.3: T(1)=HMAC(PRK, info||0x01),
   T(n)=HMAC(PRK, T(n-1)||info||n). MUST be done manually: WebCrypto HKDF
   deriveBits always runs Extract+Expand, so feeding it a PRK with an empty
   salt re-extracts and derives different keys — Chrome then cannot decrypt
   the push and silently drops it (the Dec 2026 "nothing arrives" bug). */
async function hkdfExpand(prkBytes, infoBytes, length) {
  const key = await subtle.importKey('raw', prkBytes,
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const out = new Uint8Array(length);
  let t = new Uint8Array(0);
  let offset = 0;
  for (let counter = 1; offset < length; counter++) {
    t = new Uint8Array(await subtle.sign('HMAC', key,
      concatBytes(t, infoBytes, new Uint8Array([counter]))));
    const take = Math.min(t.length, length - offset);
    out.set(t.slice(0, take), offset);
    offset += take;
  }
  return out;
}
/* HKDF-Extract(salt, IKM) = HMAC-SHA256(salt, IKM). */
async function hkdfExtract(saltBytes, ikmBytes) {
  const key = await subtle.importKey('raw', saltBytes,
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', key, ikmBytes));
}

/* Encrypt one push payload for a subscription {p256dh, auth} (base64url).
   Returns the aes128gcm body: salt(16) || rs(4 BE) || idlen(1) ||
   sender public key(65) || AES-128-GCM(plaintext || 0x02). */
export async function encryptPushPayload(subscription, plaintextBytes) {
  const uaPublic = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('bad subscription p256dh');
  }
  if (authSecret.length < 16) throw new Error('bad subscription auth');

  const senderKeys = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const senderPublic = new Uint8Array(
    await subtle.exportKey('raw', senderKeys.publicKey));
  const uaKey = await subtle.importKey('raw', uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await subtle.deriveBits(
    { name: 'ECDH', public: uaKey }, senderKeys.privateKey, 256));

  // RFC 8291 §3.3 key derivation.
  const prkKey = await hkdfExtract(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    encoder.encode('WebPush: info'), new Uint8Array([0]), uaPublic, senderPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk,
    concatBytes(encoder.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16);
  const nonce = await hkdfExpand(prk,
    concatBytes(encoder.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12);

  const aesKey = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // Single record: plaintext + 0x02 last-record delimiter (RFC 8188).
  const record = concatBytes(plaintextBytes, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(await subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, record));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  return concatBytes(salt, rs, new Uint8Array([senderPublic.length]),
    senderPublic, ciphertext);
}

/* Send one push. Returns {status, ok, gone} — gone=true on 404/410,
   meaning the subscription is dead and must be deleted. fetchImpl is
   injectable for tests. */
export async function sendPush(subscription, payloadObject, env, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const body = await encryptPushPayload(subscription,
    encoder.encode(JSON.stringify(payloadObject)));
  const jwt = await vapidJwt(subscription.endpoint, env);
  const res = await doFetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      'TTL': '3600',
      'Urgency': 'high' // time-sensitive: wake the phone at the chosen hour, do not batch
    },
    body
  });
  return { status: res.status, ok: res.status >= 200 && res.status < 300,
           gone: res.status === 404 || res.status === 410 };
}

export function vapidConfigured(env) {
  return Boolean(env && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY &&
    env.VAPID_SUBJECT && !String(env.VAPID_SUBJECT).includes('REPLACE'));
}
