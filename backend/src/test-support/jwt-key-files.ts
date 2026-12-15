import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * AuthService reads the JWT key files in its constructor, and `keys/private.pem` is git-ignored: a CI runner has none.
 * A spec that builds the real container calls `writeJwtKeyFiles()` in a `beforeAll` and `removeJwtKeyFiles()` in an
 * `afterAll`; the pair is throw-away and lives in the temp directory, never in the checkout.
 */
let written: string[] = [];

export function writeJwtKeyFiles(): void {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const stamp = `${process.pid}-${Date.now()}`;
  const privatePath = path.join(os.tmpdir(), `pc02-spec-priv-${stamp}.pem`);
  const publicPath = path.join(os.tmpdir(), `pc02-spec-pub-${stamp}.pem`);
  fs.writeFileSync(privatePath, privateKey);
  fs.writeFileSync(publicPath, publicKey);
  process.env.JWT_PRIVATE_KEY_PATH = privatePath;
  process.env.JWT_PUBLIC_KEY_PATH = publicPath;
  written = [privatePath, publicPath];
}

export function removeJwtKeyFiles(): void {
  for (const file of written) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
  }
  written = [];
}
