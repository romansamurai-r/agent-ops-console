import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Pure Node.js RFC 8292 (VAPID) + RFC 8291 (aes128gcm) Web Push implementation.
// Zero external dependencies; compatible with Apple Push Service (iOS 16.4+ PWA),
// Chrome (FCM), Edge, and Firefox.

export function b64urlEncode(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function b64urlDecode(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64');
}

export function generateVapidKeys(subject = 'mailto:ops@example.com') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const pubJwk = publicKey.export({ format: 'jwk' });
  const rawPub = Buffer.concat([
    Buffer.from([0x04]),
    b64urlDecode(pubJwk.x),
    b64urlDecode(pubJwk.y),
  ]);
  if (rawPub.length !== 65) {
    throw new Error(`Unexpected VAPID public key length: ${rawPub.length}`);
  }
  return {
    publicKey: b64urlEncode(rawPub),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    subject,
    createdAt: new Date().toISOString(),
  };
}

export function loadOrCreateVapidKeys(filePath, subject = 'mailto:ops@example.com') {
  try {
    if (fs.existsSync(filePath)) {
      const existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (existing?.publicKey && existing?.privateKeyPem) {
        return existing;
      }
    }
  } catch {
    // Regenerate below if corrupted
  }
  const keys = generateVapidKeys(subject);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(keys, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore chmod failures on non-POSIX mounts
  }
  return keys;
}

export function buildVapidAuthHeader(endpoint, vapidKeys, ttlSec = 12 * 3600) {
  const origin = new URL(endpoint).origin;
  const header = b64urlEncode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(60, ttlSec), 24 * 3600 - 60);
  const payload = b64urlEncode(
    Buffer.from(
      JSON.stringify({
        aud: origin,
        exp,
        sub: vapidKeys.subject || 'mailto:ops@example.com',
      })
    )
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput, 'ascii'), {
    key: vapidKeys.privateKeyPem,
    dsaEncoding: 'ieee-p1363',
  });
  const jwt = `${signingInput}.${b64urlEncode(sig)}`;
  return `vapid t=${jwt}, k=${vapidKeys.publicKey}`;
}

// RFC 8291 + RFC 8188 (aes128gcm) encryption.
// Optional `opts` ({ asPrivateKey, salt }) allows deterministic RFC 8291 Appendix A testing.
export function encryptWebPushPayload(plaintextInput, uaPublicB64, authSecretB64, opts = {}) {
  const plaintext = Buffer.isBuffer(plaintextInput)
    ? plaintextInput
    : Buffer.from(String(plaintextInput), 'utf8');
  const uaPublic = b64urlDecode(uaPublicB64);
  const authSecret = b64urlDecode(authSecretB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh public key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid subscriber auth secret');
  }

  const ecdh = crypto.createECDH('prime256v1');
  if (opts.asPrivateKey) {
    ecdh.setPrivateKey(Buffer.isBuffer(opts.asPrivateKey) ? opts.asPrivateKey : b64urlDecode(opts.asPrivateKey));
  } else {
    ecdh.generateKeys();
  }
  const asPublic = ecdh.getPublicKey(); // 65-byte uncompressed 0x04 || X || Y
  const ecdhSecret = ecdh.computeSecret(uaPublic); // 32 bytes

  const salt = opts.salt
    ? (Buffer.isBuffer(opts.salt) ? opts.salt : b64urlDecode(opts.salt))
    : crypto.randomBytes(16);

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, L=32)
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\x00', 'ascii'),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));

  // RFC 8188 Section 2.2-2.3: CEK (16 bytes) and NONCE (12 bytes)
  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\x00', 'ascii'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\x00', 'ascii'), 12)
  );

  // Final record delimiter 0x02 (RFC 8188 Section 2)
  const padded = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

  // RFC 8188 header: salt (16) || rs (4, BE) || idlen (1 = 65) || asPublic (65)
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic]);

  return Buffer.concat([header, ciphertext]);
}

// Companion RFC 8291 decryptor used by self-tests to prove wire compatibility.
export function decryptWebPushPayload(bodyBuf, uaPrivateKey, authSecretB64) {
  const buf = Buffer.from(bodyBuf);
  const salt = buf.subarray(0, 16);
  const idlen = buf[20];
  const asPublic = buf.subarray(21, 21 + idlen);
  const ciphertextAndTag = buf.subarray(21 + idlen);
  const ciphertext = ciphertextAndTag.subarray(0, ciphertextAndTag.length - 16);
  const tag = ciphertextAndTag.subarray(ciphertextAndTag.length - 16);

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.isBuffer(uaPrivateKey) ? uaPrivateKey : b64urlDecode(uaPrivateKey));
  const uaPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(asPublic);
  const authSecret = b64urlDecode(authSecretB64);

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\x00', 'ascii'),
    uaPublic,
    asPublic,
  ]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\x00', 'ascii'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\x00', 'ascii'), 12)
  );

  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const padded = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0x00) end--;
  if (end < 0 || padded[end] !== 0x02) {
    throw new Error('Missing RFC 8188 final record delimiter 0x02');
  }
  return padded.subarray(0, end).toString('utf8');
}

export async function sendWebPush(subscription, payloadObj, vapidKeys, options = {}) {
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    throw new Error('Incomplete push subscription');
  }
  const ttl = Number.isFinite(options.ttl) ? options.ttl : 86400;
  const urgency = options.urgency || 'high';
  const body = encryptWebPushPayload(
    JSON.stringify(payloadObj),
    subscription.keys.p256dh,
    subscription.keys.auth
  );
  const authHeader = buildVapidAuthHeader(subscription.endpoint, vapidKeys);
  const headers = {
    Authorization: authHeader,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(body.length),
    TTL: String(ttl),
    Urgency: urgency,
  };
  if (options.topic) {
    headers.Topic = String(options.topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      gone: res.status === 404 || res.status === 410,
      body: text.slice(0, 300),
    };
  } finally {
    clearTimeout(timer);
  }
}
