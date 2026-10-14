import assert from 'node:assert/strict';
import test, { before,after } from 'node:test';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { signToken,verifyToken } from './crypto/jwt';
import User from '@/models/User';
import WebSession from '@/models/WebSession';
import * as logout from '@/app/api/auth/logout/route';
import * as login from '@/app/api/auth/login/route';
const uri=process.env.CREDITS_TEST_MONGODB_URI;
if(!uri || uri!==process.env.MONGODB_URI || !uri.endsWith('/fluction_credits_test_20260908')) throw new Error('Disposable MongoDB only');
let userId:string;
before(async()=>{await mongoose.connect(uri); await WebSession.init(); const user=await User.create({username:'session-'+randomUUID(),password:'fixture-only',role:'user'}); userId=String(user._id);});
after(async()=>{if(userId){await WebSession.deleteMany({userId});await User.deleteOne({_id:userId});} await mongoose.disconnect();});
test('logout revokes that token immediately while preserving another device',async()=>{
  const first=await signToken({userId,username:'fixture',sessionVersion:0}), other=await signToken({userId,username:'fixture',sessionVersion:0});
  await verifyToken(first);
  const result=await logout.POST(new NextRequest('http://localhost/api/auth/logout',{method:'POST',headers:{Cookie:'session='+first}}));
  assert.equal(result.status,200); await assert.rejects(verifyToken(first)); await verifyToken(other);
  await User.updateOne({_id:userId},{$inc:{sessionVersion:1}}); await assert.rejects(verifyToken(other));
});
test('malformed login fields return 400 before querying a user or invoking bcrypt',async()=>{
  for(const body of [{username:{$ne:null},password:{}},{username:'fixture',password:[]},null,[]]){
    const response=await login.POST(new NextRequest('http://localhost/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
    assert.equal(response.status,400);
  }
});
