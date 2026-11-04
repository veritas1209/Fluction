// Explicit, idempotent removal of the retired account counter; no values are exported.
import mongoose from 'mongoose';

async function main() {
  if (!process.argv.includes('--apply')) throw new Error('Explicit --apply is required');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const users = mongoose.connection.collection('users');
    const result = await users.updateMany({ totalCount: { $exists: true } }, { $unset: { totalCount: '' } });
    const remaining = await users.countDocuments({ totalCount: { $exists: true } });
    if (remaining !== 0) throw new Error('Retired counter remains on an account');
    console.log(JSON.stringify({ modifiedAccounts: result.modifiedCount, remainingAccountsWithCounter: remaining }));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(() => { console.error('Counter removal failed'); process.exitCode = 1; });
