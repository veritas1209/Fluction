// admin 계정 생성 스크립트
// 사용법:
//   npx tsx scripts/create-admin.ts
//   또는 환경변수로:
//   ADMIN_USERNAME=admin ADMIN_PASSWORD=YourSecurePass! npx tsx scripts/create-admin.ts

import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import readline from 'readline';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(process.cwd(), '.env.local') });

const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, index: true },
  password: { type: String, required: true },
  email:    { type: String, required: false, default: null },
  role: { type: String, enum: ['user', 'pro', 'admin'], default: 'user' },
  dailyCount:   { type: Number, default: 0 },
  dailyResetAt: { type: Date,   default: null },
  totalCount:   { type: Number, default: 0 },
  inFlight:      { type: Boolean, default: false },
  inFlightSince: { type: Date,    default: null },
  createdAt: { type: Date, default: Date.now },
});

const User = mongoose.models.User || mongoose.model('User', UserSchema);

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans);
    });
  });
}

// 비밀번호 입력 — 입력값을 화면에 표시 안 함
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let password = '';
    const onData = (char: string) => {
      if (char === '\n' || char === '\r' || char === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(password);
      } else if (char === '\u0003') {
        process.exit();
      } else if (char === '\u007f' || char === '\b') {
        if (password.length > 0) {
          password = password.slice(0, -1);
        }
      } else {
        password += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    console.error('❌ MONGODB_URI not set in .env.local');
    process.exit(1);
  }

  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB');

  const username = process.env.ADMIN_USERNAME
    || (await ask('admin username (default: admin): ')).trim()
    || 'admin';

  const password = process.env.ADMIN_PASSWORD || await askHidden('admin password: ');

  if (!password || password.length < 8) {
    console.error('❌ Password must be at least 8 characters');
    process.exit(1);
  }

  const existing = await User.findOne({ username });
  if (existing) {
    console.log(`⚠️  User "${username}" already exists.`);
    const overwrite = await ask('Overwrite with admin role? (yes/no): ');
    if (overwrite.toLowerCase() !== 'yes') {
      console.log('Cancelled');
      process.exit(0);
    }
    const hashed = await bcrypt.hash(password, 12);
    existing.password = hashed;
    existing.role = 'admin';
    await existing.save();
    console.log(`✅ Updated "${username}" to admin role`);
  } else {
    const hashed = await bcrypt.hash(password, 12);
    await User.create({
      username,
      password: hashed,
      role: 'admin',
    });
    console.log(`✅ Created admin user "${username}"`);
  }

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ Error:', e);
  process.exit(1);
});
