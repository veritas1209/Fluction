// Windows-local, disposable MongoDB. Never reads production database credentials.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from 'mongoose';

const web = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(path.join(tmpdir(), 'fluction-reliability-db-'));
const dbpath = path.join(temp, 'db'); await mkdir(dbpath);
const mongoExe = process.env.FLUCTION_TEST_MONGOD;
if (!mongoExe) throw new Error('FLUCTION_TEST_MONGOD must identify an existing local mongod executable');
const uri = 'mongodb://127.0.0.1:27210/fluction_credits_test_20260908';
const mongo = spawn(mongoExe, ['--bind_ip','127.0.0.1','--port','27210','--dbpath',dbpath,'--logpath',path.join(temp,'mongo.log')], { windowsHide: true, stdio: 'ignore' });
let mongoError; mongo.on('error', e => { mongoError=e; });
try {
  let ready=false;
  for(let i=0;i<30;i++) {
    if(mongoError || mongo.exitCode !== null) throw mongoError || new Error('Disposable mongod exited');
    try { const conn=await mongoose.createConnection(uri,{serverSelectionTimeoutMS:500}).asPromise();await conn.close();ready=true;break; }
    catch { await new Promise(resolve=>setTimeout(resolve,500)); }
  }
  if(!ready) throw new Error('Disposable MongoDB did not start');
  const tests=['lib/generate-route.integration.test.ts','lib/credits-recovery.integration.test.ts','lib/account-recovery.integration.test.ts','lib/session-security.integration.test.ts','lib/credits-api-integration.test.ts','lib/credits-standalone-mongo-20260908.test.ts'];
  for (const test of tests) {
    const originalDir = path.join(temp, path.basename(test)+'-originals');
    const child=spawn(process.execPath,['--import',pathToFileURL(path.join(web,'node_modules/tsx/dist/loader.mjs')).href,'--test',path.join(web,test)],{
      cwd:temp,windowsHide:true,stdio:'inherit',env:{...process.env,
        TSX_TSCONFIG_PATH:path.join(web,'tsconfig.json'),
        NODE_ENV:'test',FLUCTION_EPHEMERAL_TEST_KEYS:'1',RECOVERY_MAIL_TRANSPORT:'test',ACCOUNT_RECOVERY_PEPPER:'integration-test-recovery-pepper-20260922',
        CREDITS_TEST_MONGODB_URI:uri,MONGODB_URI:uri,LB_URL:'http://127.0.0.1:1',MODERATION_URL:'http://127.0.0.1:1',
        ORIGINAL_STORAGE_DIR:test.includes('generate-route') ? originalDir : '',
        ORIGINAL_STORAGE_MAX_BYTES:String(64*1024*1024),ORIGINAL_STORAGE_RESERVE_BYTES:'1',
      },
    });
    const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
    if(code!==0) throw new Error('Integration test failed: '+test);
  }
  console.log('Disposable MongoDB integration tests passed. Artifact directory:',temp);
} finally {
  if(mongo.exitCode===null) { mongo.kill();await new Promise(resolve=>mongo.once('exit',resolve)); }
}
