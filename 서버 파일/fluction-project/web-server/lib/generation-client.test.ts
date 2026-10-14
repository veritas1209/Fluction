import assert from 'node:assert/strict';
import test from 'node:test';
import { GenerationRequestScope, readApiResponse, retryAfterMilliseconds } from './generation-client';
test('two tabs retain independent scopes; stale requests and account switches are fenced', () => {
  const a = new GenerationRequestScope(), b = new GenerationRequestScope();
  const first = a.select('a','user'), second = b.select('b','user');
  assert.ok(a.isCurrent(first)); assert.ok(b.isCurrent(second)); assert.equal(a.isCurrent(second),false);
  a.select('new-a','user'); assert.equal(a.isCurrent(first),false);
  a.invalidate(); assert.ok(b.isCurrent(second));
});
test('HTML, empty and malformed responses never escape as JSON exceptions', async () => {
  for (const status of [429,502,503]) {
    const data = await readApiResponse(new Response('<html>proxy failure</html>',{status}));
    assert.equal(data.code,'HTTP_ERROR'); assert.equal(data.noSubmission,status===429); assert.ok(!data.error.includes('<html>'));
  }
  for (const body of ['', '{','[]','null']) assert.equal((await readApiResponse(new Response(body))).code,'INVALID_RESPONSE');
  assert.deepEqual(await readApiResponse(Response.json({pending:true,requestId:'owned'})),{pending:true,requestId:'owned'});
});
test('retry-after accepts seconds or dates and bounds the delay', () => {
  assert.equal(retryAfterMilliseconds(new Response('',{status:429,headers:{'Retry-After':'12'}})),12000);
  assert.equal(retryAfterMilliseconds(new Response('',{status:429})),30000);
  assert.equal(retryAfterMilliseconds(new Response('',{status:429,headers:{'Retry-After':new Date(30000).toUTCString()}}),10000),20000);
});
