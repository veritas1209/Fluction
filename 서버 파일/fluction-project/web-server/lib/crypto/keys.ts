import { generateKeyPair, importPKCS8, importSPKI } from 'jose';
import fs from 'node:fs/promises';
import path from 'path';

let cachedKeys: ReturnType<typeof loadKeys> | undefined;

export async function getKeys() {
  cachedKeys ??= loadKeys();
  return cachedKeys;
}

async function loadKeys() {
  // Explicit, in-memory-only fixtures. Never copy production keys into tests or builds.
  if (process.env.NODE_ENV === 'test' && process.env.FLUCTION_EPHEMERAL_TEST_KEYS === '1') {
    return generateKeyPair('ES256', { extractable: true });
  }
  const privatePath = process.env.JWT_PRIVATE_KEY_FILE;
  const publicPath = process.env.JWT_PUBLIC_KEY_FILE;
  if (!privatePath || !publicPath || !path.isAbsolute(privatePath) || !path.isAbsolute(publicPath)) {
    throw new Error('External JWT key files are required');
  }
  const sourceRoot = await fs.realpath(process.cwd());
  for (const keyPath of [privatePath, publicPath]) {
    const relative = path.relative(sourceRoot, await fs.realpath(keyPath));
    if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
      throw new Error('JWT keys must be outside the application directory');
    }
  }
  const permissions = await fs.stat(privatePath);
  if (process.platform !== 'win32' && (permissions.mode & 0o027)) {
    throw new Error('Unsafe JWT private key permissions');
  }
  const [privatePem, publicPem] = await Promise.all([fs.readFile(privatePath, 'utf8'), fs.readFile(publicPath, 'utf8')]);
  return { privateKey: await importPKCS8(privatePem, 'ES256'), publicKey: await importSPKI(publicPem, 'ES256') };
}
