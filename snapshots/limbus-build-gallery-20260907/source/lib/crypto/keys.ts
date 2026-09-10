import { generateKeyPair, exportPKCS8, exportSPKI } from 'jose';
import fs from 'fs';
import path from 'path';

const PRIVATE_KEY_PATH = path.join(process.cwd(), 'keys', 'private.pem');
const PUBLIC_KEY_PATH = path.join(process.cwd(), 'keys', 'public.pem');

export async function getKeys() {
  // 키가 이미 있으면 로드
  if (fs.existsSync(PRIVATE_KEY_PATH) && fs.existsSync(PUBLIC_KEY_PATH)) {
    const privatePem = fs.readFileSync(PRIVATE_KEY_PATH, 'utf-8');
    const publicPem = fs.readFileSync(PUBLIC_KEY_PATH, 'utf-8');
    
    const { importPKCS8, importSPKI } = await import('jose');
    const privateKey = await importPKCS8(privatePem, 'ES256');
    const publicKey = await importSPKI(publicPem, 'ES256');
    
    return { privateKey, publicKey };
  }

  // 없으면 새로 생성
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  
  const privatePem = await exportPKCS8(privateKey);
  const publicPem = await exportSPKI(publicKey);
  
  fs.mkdirSync(path.join(process.cwd(), 'keys'), { recursive: true });
  fs.writeFileSync(PRIVATE_KEY_PATH, privatePem);
  fs.writeFileSync(PUBLIC_KEY_PATH, publicPem);
  
  return { privateKey, publicKey };
}
