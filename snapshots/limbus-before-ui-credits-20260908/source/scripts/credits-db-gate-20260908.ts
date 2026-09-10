import mongoose from 'mongoose';
import CreditOperation from '../models/CreditOperation';
import CreditWallet from '../models/CreditWallet';
import GeneratedImageAccess from '../models/GeneratedImageAccess';
import GenerationRequest from '../models/GenerationRequest';

type GateMode = 'inspect' | 'init-indexes' | 'migration-plan' | 'migration-apply';
type IndexDescription = {
  name?: string;
  key?: Record<string, number>;
  unique?: boolean;
  expireAfterSeconds?: number;
  partialFilterExpression?: unknown;
};

const uri = process.env.MONGODB_URI?.trim() ?? '';
const expectedDatabase = process.env.CREDITS_EXPECT_DB_NAME?.trim() ?? '';
const mode = process.argv[2] as GateMode | undefined;

function databaseFromUri(value: string): string {
  const schemeEnd = value.indexOf('://');
  if (schemeEnd < 0 || !['mongodb', 'mongodb+srv'].includes(value.slice(0, schemeEnd))) return '';
  const pathStart = value.indexOf('/', schemeEnd + 3);
  if (pathStart < 0) return '';
  const encoded = value.slice(pathStart + 1).split('?', 1)[0];
  if (!encoded || encoded.includes('/')) return '';
  try {
    return decodeURIComponent(encoded);
  } catch {
    return '';
  }
}

if (!['inspect', 'init-indexes', 'migration-plan', 'migration-apply'].includes(mode ?? '')) {
  throw new Error('usage: credits-db-gate-20260908.ts {inspect|init-indexes|migration-plan|migration-apply}');
}
if (!uri) throw new Error('MONGODB_URI is required (its value is never logged)');
if (!/^[A-Za-z0-9_-]{1,63}$/.test(expectedDatabase)
    || ['admin', 'config', 'local'].includes(expectedDatabase)) {
  throw new Error('CREDITS_EXPECT_DB_NAME must be an exact non-system database name');
}
if (databaseFromUri(uri) !== expectedDatabase) {
  throw new Error('MONGODB_URI database path must exactly match CREDITS_EXPECT_DB_NAME');
}
if (mode === 'init-indexes'
    && process.env.CREDITS_DB_GATE_CONFIRM !== 'INIT_CREDIT_INDEXES_20260908') {
  throw new Error('index creation requires CREDITS_DB_GATE_CONFIRM=INIT_CREDIT_INDEXES_20260908');
}
if (mode === 'migration-apply'
    && process.env.CREDITS_DB_GATE_CONFIRM !== 'APPLY_LEGACY_PRO_MIGRATION_20260908') {
  throw new Error('migration apply requires the exact credit DB gate confirmation');
}

function sameKey(actual: Record<string, number> | undefined, expected: Record<string, number>): boolean {
  return JSON.stringify(actual ?? {}) === JSON.stringify(expected);
}

function hasPartialStringJob(index: IndexDescription): boolean {
  return JSON.stringify(index.partialFilterExpression) === JSON.stringify({ jobId: { $type: 'string' } });
}

async function indexesFor(model: typeof CreditWallet): Promise<IndexDescription[]> {
  return model.collection.listIndexes().toArray() as Promise<IndexDescription[]>;
}

function requireIndex(
  modelName: string,
  indexes: IndexDescription[],
  key: Record<string, number>,
  options: { unique?: boolean; partialStringJob?: boolean; ttl?: number } = {},
): void {
  const found = indexes.find((index) => sameKey(index.key, key));
  if (!found) throw new Error(`${modelName} required index is missing: ${JSON.stringify(key)}`);
  if (options.unique === true && found.unique !== true) {
    throw new Error(`${modelName}.${found.name ?? 'unnamed'} must be unique`);
  }
  if (options.partialStringJob === true && !hasPartialStringJob(found)) {
    throw new Error(`${modelName}.${found.name ?? 'unnamed'} must use the exact string partial filter`);
  }
  if (options.ttl !== undefined && found.expireAfterSeconds !== options.ttl) {
    throw new Error(`${modelName}.${found.name ?? 'unnamed'} has the wrong TTL`);
  }
}

async function verifyIndexes(): Promise<void> {
  const [wallet, operation, request, access] = await Promise.all([
    indexesFor(CreditWallet),
    indexesFor(CreditOperation),
    indexesFor(GenerationRequest),
    indexesFor(GeneratedImageAccess),
  ]);
  requireIndex('CreditWallet', wallet, { userId: 1 }, { unique: true });
  requireIndex('CreditOperation', operation, { operationId: 1 }, { unique: true });
  requireIndex('CreditOperation', operation, { jobId: 1 }, { unique: true, partialStringJob: true });
  requireIndex('GenerationRequest', request, { operationId: 1 }, { unique: true });
  requireIndex('GenerationRequest', request, { jobId: 1 }, { unique: true, partialStringJob: true });
  requireIndex('GeneratedImageAccess', access, { jobId: 1 }, { unique: true });
  requireIndex('GeneratedImageAccess', access, { expiresAt: 1 }, { ttl: 0 });
  console.log('CREDIT_DB_INDEXES_VERIFIED models=4 unique=6 partial=2 ttl=1');
}

async function main(): Promise<void> {
  const writesIndexes = mode === 'init-indexes';
  mongoose.set('autoCreate', writesIndexes);
  mongoose.set('autoIndex', writesIndexes);
  await mongoose.connect(uri, {
    dbName: expectedDatabase,
    serverSelectionTimeoutMS: 10_000,
  });
  if (mongoose.connection.db?.databaseName !== expectedDatabase) {
    throw new Error('connected database name does not match CREDITS_EXPECT_DB_NAME');
  }
  const hello = await mongoose.connection.db.admin().command({ hello: 1 }) as { setName?: string };
  console.log(`CREDIT_DB_CONNECTED database=${expectedDatabase} topology=${hello.setName ? 'replica-set' : 'standalone'}`);

  if (mode === 'init-indexes') {
    await Promise.all([
      CreditWallet.init(),
      CreditOperation.init(),
      GenerationRequest.init(),
      GeneratedImageAccess.init(),
    ]);
    console.log('CREDIT_DB_MODELS_INITIALIZED models=4');
  }

  await verifyIndexes();

  if (mode === 'migration-plan' || mode === 'migration-apply') {
    const migration = await import('../lib/credits-migration-20260908');
    if (mode === 'migration-plan') {
      console.log(JSON.stringify(await migration.planLegacyProMigration20260908()));
    } else {
      console.log(JSON.stringify(await migration.applyLegacyProMigration20260908()));
    }
  }
}

main()
  .then(async () => mongoose.disconnect())
  .catch(async (error: unknown) => {
    console.error(`CREDIT_DB_GATE_FAILED ${error instanceof Error ? error.message : 'unknown error'}`);
    await mongoose.disconnect().catch(() => undefined);
    process.exitCode = 1;
  });
