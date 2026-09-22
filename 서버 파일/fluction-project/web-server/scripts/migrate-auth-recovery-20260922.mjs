import mongoose from 'mongoose';

const execute = process.argv.includes('--execute');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required');

await mongoose.connect(uri);
try {
  const users = mongoose.connection.collection('users');
  const rows = await users.find(
    { email: { $type: 'string', $ne: '' } },
    { projection: { _id: 1, email: 1, emailNormalized: 1 } },
  ).toArray();
  const grouped = new Map();
  let changes = 0;
  for (const row of rows) {
    const normalized = row.email.trim().toLowerCase();
    if (!normalized) continue;
    grouped.set(normalized, [...(grouped.get(normalized) || []), String(row._id)]);
    if (row.emailNormalized !== normalized) changes += 1;
  }
  const duplicates = [...grouped.entries()].filter(([, ids]) => ids.length > 1);
  if (duplicates.length) throw new Error(`Duplicate normalized emails detected: ${duplicates.length}`);
  console.log(JSON.stringify({ mode: execute ? 'execute' : 'dry-run', usersWithEmail: rows.length, changes, duplicates: 0 }));
  if (execute) {
    for (const row of rows) {
      const normalized = row.email.trim().toLowerCase();
      if (normalized && row.emailNormalized !== normalized) {
        await users.updateOne({ _id: row._id }, { $set: { emailNormalized: normalized } });
      }
    }
    await users.createIndex(
      { emailNormalized: 1 },
      { name: 'emailNormalized_1', unique: true, partialFilterExpression: { emailNormalized: { $type: 'string' } } },
    );
    await mongoose.connection.collection('authrecoveryrequests').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await mongoose.connection.collection('authrecoverythrottles').createIndex({ key: 1 }, { unique: true });
    await mongoose.connection.collection('authrecoverythrottles').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    console.log(JSON.stringify({ applied: true, normalized: changes, uniqueIndex: 'emailNormalized_1' }));
  }
} finally {
  await mongoose.disconnect();
}
