/* Offline fixture harness: validates artifact scripts, never calls a live API. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const collection = read('tests/postman/hqh-care.flows.postman_collection.json');
const environment = read('tests/postman/hqh-care.local.postman_environment.json');
const requests = collection.item.flatMap(folder => folder.item);
assert.equal(requests.length, 32);
assert.equal(new Set(requests.map(item => item.id)).size, requests.length);
assert.match(collection.info.schema, /collection\/v2\.1\.0/);
for (const field of ['patientPhone','patientPassword','cashierPhone','cashierPassword']) {
  assert.equal(environment.values.find(v => v.key === field).value, '');
}
let scripts = 0;
const specs = ['identity','billing','notification'].map(name => read(`contracts/http/${name}.openapi.json`));
for (const item of requests) {
  for (const event of item.event) {
    new vm.Script(event.script.exec.join('\n'), { filename: item.name + ':' + event.listen });
    scripts++;
  }
  const route = item.request.url.replace('{{baseUrl}}', '').split('?')[0];
  const segments = route.split('/');
  assert(specs.some(spec => Object.entries(spec.paths).some(([p, verbs]) => {
    const candidate = p.split('/');
    return verbs[item.request.method.toLowerCase()] && candidate.length === segments.length &&
      candidate.every((part, n) => part.startsWith('{') || part === segments[n]);
  })), 'No contract operation for ' + item.name);
}

const ids = {user:randomUUID(), charge:randomUUID(), payment:randomUUID(), receipt:randomUUID(), notification:randomUUID(), refund:randomUUID(), saga:randomUUID()};
const token = 'header.payload.fixture-signature';
function expect(value) {
  let negate = false, deep = false;
  const check = (passed, message) => { assert(negate ? !passed : passed, message); negate = false; };
  let chain;
  chain = new Proxy({}, {get(_, key) {
    if (['to','be','have','and'].includes(key)) return chain;
    if (key === 'not') { negate = !negate; return chain; }
    if (key === 'deep') { deep = true; return chain; }
    if (key === 'empty') { check(value != null && (typeof value === 'object' ? Object.keys(value).length : value.length) === 0, 'empty assertion'); return chain; }
    if (key === 'a' || key === 'an') return kind => { check(kind === 'array' ? Array.isArray(value) : typeof value === kind, 'type assertion: ' + kind); return chain; };
    if (key === 'property') return property => { check(value != null && Object.hasOwn(value, property), 'missing property ' + property); return chain; };
    if (key === 'lengthOf') return length => { check(value.length === length, 'length assertion'); return chain; };
    if (key === 'oneOf') return options => { check(options.includes(value), 'oneOf assertion'); return chain; };
    if (key === 'eql') return other => {
      let passed;
      if (deep) { try { assert.deepEqual(JSON.parse(JSON.stringify(value)), JSON.parse(JSON.stringify(other))); passed = true; } catch { passed = false; } }
      else passed = value === other;
      check(passed, 'equality assertion'); return chain;
    };
    throw new Error('Unsupported fixture assertion: ' + String(key));
  }});
  return chain;
}

function run(overrides = {}, fault = '', skipDiscardsNext = false) {
  const env = new Map(environment.values.map(v => [v.key, v.value]));
  Object.entries({patientPhone:'0900000001', patientPassword:'fixture"\\{{literal}}', cashierPhone:'0900000002', cashierPassword:'fixture-only',
    chargeId:ids.charge, refundId:ids.refund, ...overrides}).forEach(([k,v]) => env.set(k,v));
  if (fault === 'noEnvironment') env.clear();
  const defaults = new Map(collection.variable.map(v => [v.key, v.value]));
  const local = new Map(), failures = [], count = {sent:0, skipped:0, assertions:0};
  const variables = {get:key => local.has(key) ? local.get(key) : env.has(key) ? env.get(key) : defaults.get(key), set:(key,value) => local.set(key,value),
    unset:key => local.delete(key), replaceIn:value => value.replaceAll('{{$guid}}', randomUUID())};
  const render = value => value.replace(/\{\{([^{}]+)}}/g, (_, key) => String(variables.get(key) ?? ''));
  let paymentPoll = 0, notificationPoll = 0, refund = {id:ids.refund, state:'REQUESTED', version:1, attempts:[]};
  let firstPaymentBody, paymentKey;
  function fixture(item) {
    const number = Number(item.name.slice(0,2));
    let status = 200, data = {};
    const body = item.request.body ? JSON.parse(render(item.request.body.raw)) : null;
    if ([1,22].includes(number)) {
      const role = number === 1 ? 'patient' : 'cashier';
      assert.equal(body.password, env.get(role + 'Password'), 'password JSON escaping');
      assert.equal(body.phone, env.get(role + 'Phone'));
      data = {actorType:number === 1 ? 'PATIENT' : 'STAFF',accessToken:token, refreshToken:role + '-refresh'};
    } else if (number === 2) data = {actorType:'PATIENT', userId:ids.user};
    else if (number === 3) { assert.equal(body.refreshToken, 'patient-refresh'); data = {accessToken:token, refreshToken:'rotated-refresh'}; }
    else if (number === 4) { assert.equal(body.refreshToken, 'patient-refresh'); status = 401; }
    else if ([5,6].includes(number)) status = 401;
    else if ([7,8,9].includes(number)) status = 403;
    else if (number === 10) status = 400;
    else if (number === 11) { data = {items:[], total:0}; if (fault === 'projection') status = 503; }
    else if (number === 12) data = {charge:{id:ids.charge, state:'OPEN', amountVnd:1000}};
    else if ([13,26,29].includes(number)) data = {authorizationLease:token};
    else if ([14,15,16].includes(number)) {
      const key = render(item.request.header.find(h => h.key === 'Idempotency-Key').value);
      assert.equal(body.chargeId, ids.charge);
      if (number === 14) { firstPaymentBody = body; paymentKey = key; }
      else { assert.equal(key, paymentKey); if (number === 15) assert.deepEqual(body, firstPaymentBody); else assert.notEqual(body.transactionId, firstPaymentBody.transactionId); }
      status = number === 16 ? 409 : 202;
      data = {paymentId:ids.payment, state:'PENDING', statusUrl:'/api/v1/charges/' + ids.charge};
    } else if (number === 17) {
      paymentPoll++;
      const state = fault === 'paymentFailed' ? 'FAILED' : paymentPoll === 1 || fault === 'timeout' ? 'PENDING' : 'SUCCEEDED';
      data = {latestPayment:{id:ids.payment,state,receiptId:state === 'SUCCEEDED' ? ids.receipt : null}, saga:{state}, charge:{state:state === 'SUCCEEDED' ? 'PAID' : 'OPEN'}};
    } else if (number === 18) data = {receipt:{paymentId:ids.payment, chargeId:ids.charge, amountVnd:fault === 'wrongReceipt' ? 999 : 1000}};
    else if (number === 19) {
      notificationPoll++;
      const notification = {id:ids.notification, kind:'BILLING', payload:{chargeId:ids.charge}};
      data = {items:notificationPoll === 1 ? [] : fault === 'duplicateNotification' ? [notification, notification] : [notification]};
    } else if ([20,21].includes(number)) data = {readAt:'2026-12-01T00:00:00Z'};
    else if ([23,24].includes(number)) data = {items:[], total:0};
    else if ([25,32].includes(number)) data = {refund:structuredClone(refund)};
    else if ([27,28,30,31].includes(number)) {
      if ([27,30].includes(number)) {
        assert.equal(body.expectedVersion, refund.version);
        refund.version++; refund.state = body.scenario === 'FAIL' ? 'FAILED' : 'SUCCEEDED';
        refund.attempts.push({transactionId:body.transactionId, result:refund.state});
      } else {
        assert.equal(body.transactionId, refund.attempts.at(-1).transactionId);
        assert.equal(body.expectedVersion, refund.version - 1);
      }
      data = {refund:structuredClone(refund)};
    } else throw new Error('Unmodelled request ' + item.name);
    return {status, body:status >= 400 ? {error:{code:number === 9 ? 'AUTHZ_LEASE_REQUIRED' : 'EXPECTED_ERROR'}} : {data,meta:{correlationId:'fixture'}}};
  }
  let position = 0, steps = 0;
  while (position < requests.length) {
    assert(++steps < 200, 'Unbounded workflow');
    const item = requests[position];
    let skipped = false, next;
    const test = (name, fn) => { count.assertions++; try { fn(); } catch (error) { failures.push(item.name + ': ' + name + ': ' + error.message); } };
    test.skip = () => {};
    const pm = {variables, expect, test, info:{requestId:item.id}, execution:{skipRequest:() => {skipped = true;}, setNextRequest:value => {next = value;}}};
    // Postman skipRequest ends remaining pre-request scripts. Model that control
    // transfer, rather than continuing the script after a skipped request.
    const evaluate = event => {
      let code = event.script.exec.join('\n');
      if (event.listen === 'prerequest') code = code.replaceAll('pm.execution.skipRequest();', 'pm.execution.skipRequest(); return;');
      return vm.runInNewContext('(function(){\n' + code + '\n})()', {pm,setTimeout:callback => callback()}, {timeout:1000,filename:item.name});
    };
    try {
      for (const event of item.event.filter(e => e.listen === 'prerequest')) evaluate(event);
      if (skipped) count.skipped++;
      else {
        count.sent++;
        const reply = fixture(item);
        pm.response = fault === 'network' ? undefined : {code:reply.status, json:() => structuredClone(reply.body),headers:{get:() => '/api/v1/charges/' + ids.charge}};
        for (const event of item.event.filter(e => e.listen === 'test')) evaluate(event);
      }
    } catch (error) { failures.push(item.name + ': script: ' + error.message); }
    if (skipped && skipDiscardsNext) next = undefined;
    if (next === null) break;
    if (next !== undefined) { position = requests.findIndex(r => r.id === next); assert(position >= 0); }
    else position++;
  }
  return {...count, failures};
}

const smoke = run();
assert.deepEqual(smoke.failures, []);
assert.equal(smoke.sent, 11);
assert.equal(smoke.skipped, 21);
const fullFlags = {runCashier:'true',runPayment:'true',runMarkRead:'true',runRefund:'true'};
const full = run(fullFlags);
assert.deepEqual(full.failures, []);
assert.equal(full.sent, 34); // 32 requests plus one extra poll for payment and notification.
assert.equal(full.skipped, 0);
assert.deepEqual(run({runCashier:'true'}).failures, []);
assert.deepEqual(run({runCashier:'true',runRefund:'true'}).failures, []);
for (const fault of ['projection','paymentFailed','timeout','wrongReceipt','duplicateNotification']) {
  const result = run({...fullFlags, ...(fault === 'timeout' ? {maxPollAttempts:'1'} : {})}, fault);
  assert(result.failures.length > 0, 'Fault should fail the collection: ' + fault);
}
const missing = run({patientPassword:''});
assert.equal(missing.sent, 0, 'Missing credentials must not send a request');
assert(missing.failures.length > 0);
const dependency = run({runRefund:'true',runCashier:'false'});
assert.equal(dependency.sent, 0);
assert(dependency.failures.length > 0);
// Even if Runner advances after a skipped login, no session/payment may be sent.
for (const result of [run({}, 'noEnvironment', true), run({patientPassword:''}, '', true)]) {
  assert.equal(result.sent, 0);
  assert.equal(result.skipped, 32);
  assert.equal(result.failures.length, 1);
}
const network = run({}, 'network');
assert.equal(network.sent, 1);
assert(network.failures.length > 0);
console.log(JSON.stringify({mode:'offline fixtures; no HTTP sent',requests:requests.length,scripts,
  smoke:{responses:smoke.sent,skipped:smoke.skipped,assertions:smoke.assertions},
  full:{responses:full.sent,assertions:full.assertions},negativeScenarios:10},null,2));
