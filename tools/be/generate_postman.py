"""Generate a Desktop-importable v2.1 collection; never embed live credentials."""
import json
from pathlib import Path
import uuid

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "tests" / "postman"

HELPERS = r"""
function stop(message) {
    pm.variables.set('_flowAborted', message);
    pm.execution.setNextRequest(null);
    throw new Error(message);
}
function requireHttpResponse() {
    if (!pm.response || typeof pm.response.code !== 'number') {
        pm.test('HTTP response received', () => pm.expect(false).to.eql(true));
        stop('No HTTP response: check Docker/Gateway and the selected environment');
    }
}
function response(status) {
    requireHttpResponse();
    pm.test('HTTP ' + status, () => pm.expect(pm.response.code).to.eql(status));
    if (pm.response.code !== status) stop('Unexpected HTTP status: ' + pm.response.code);
    let body;
    try { body = pm.response.json(); } catch (_) { stop('Expected JSON response'); }
    pm.test('Canonical data/meta envelope', () => {
        pm.expect(body).to.have.property('data');
        pm.expect(body.meta.correlationId).to.be.a('string').and.not.empty;
    });
    if (!body.data || !body.meta) stop('Missing response envelope');
    return body.data;
}
function statusOnly(status) {
    requireHttpResponse();
    pm.test('HTTP ' + status, () => pm.expect(pm.response.code).to.eql(status));
    if (pm.response.code !== status) stop('Unexpected HTTP status: ' + pm.response.code);
}
function id(value) { return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value); }
""".strip()


def script(code, helpers=False, guard_errors=False):
    code = code.strip()
    if guard_errors:
        code = ("try {\n" + code + "\n} catch (error) {\n"
                "pm.variables.set('_flowAborted', error.message);\n"
                "pm.test('Request prerequisites configured', () => { throw new Error(error.message); });\n"
                "pm.execution.setNextRequest(null);\n"
                "pm.execution.skipRequest();\n}")
    return {"type": "text/javascript", "exec": ((HELPERS + "\n" if helpers else "") + code).splitlines()}


def guard(flag=None, required=(), runtime=()):
    # Absent optional configuration is visible as SKIPPED in Runner, never a fake pass.
    lines = []
    if flag:
        lines.append(f"if (pm.variables.get({json.dumps(flag)}) !== 'true') {{")
        lines.append(f"    pm.test.skip({json.dumps('SKIPPED: enable ' + flag + ' to run this flow')}, () => {{}});")
        lines.append("    pm.execution.skipRequest();")
        lines.append("} else {")
    for key in required:
        lines.append(f"if (!String(pm.variables.get({json.dumps(key)}) || '').trim()) {{ pm.execution.setNextRequest(null); throw new Error('Configure {key} in the selected environment'); }}")
    for key in runtime:
        lines.append(f"if (!pm.variables.get({json.dumps(key)})) {{ pm.execution.setNextRequest(null); throw new Error('Missing {key}: run the whole collection from the beginning'); }}")
    if flag:
        lines.append("}")
    return "\n".join(lines)


def request(name, method, path, *, auth=None, body=None, headers=None, pre="", test="", description=""):
    target = {"method": method, "url": "{{baseUrl}}" + path, "description": description,
              "auth": {"type": "noauth"}, "header": [{"key": "Accept", "value": "application/json"}]}
    if auth:
        target["auth"] = {"type": "bearer", "bearer": [{"key": "token", "value": "{{" + auth + "}}", "type": "string"}]}
    for key, value in (headers or {}).items():
        target["header"].append({"key": key, "value": value})
    if body is not None:
        target["header"].append({"key": "Content-Type", "value": "application/json"})
        target["body"] = {"mode": "raw", "raw": json.dumps(body, ensure_ascii=False, indent=2),
                          "options": {"raw": {"language": "json"}}}
    events = []
    if name != "01 Login PATIENT":
        pre = "if (pm.variables.get('_flowAborted')) { pm.execution.setNextRequest(null); pm.execution.skipRequest(); }\n" + pre
    if auth and name.startswith(("02 ", "07 ", "08 ", "09 ", "10 ", "11 ")):
        pre += "\n" + guard(runtime=(auth,))
    if pre:
        events.append({"listen": "prerequest", "script": script(pre, guard_errors=True)})
    if test:
        events.append({"listen": "test", "script": script(test, helpers=True)})
    return {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, "hqh-care-postman:" + name)),
            "name": name, "request": target, "event": events}


def login(name, role, flag=None):
    return request(name, "POST", "/api/v1/auth/login", body={"phone": "{{" + role + "Phone}}", "password": "{{" + role + "Password}}"},
        pre=guard(flag, (role + "Phone", role + "Password")) + "\n" + r"""
// JSON.stringify safely escapes passwords containing quotes or backslashes.
pm.variables.set('_loginBody', JSON.stringify({phone: pm.variables.get('ROLEPhone'), password: pm.variables.get('ROLEPassword')}));
""".replace("ROLE", role),
        test=f"""
const d = response(200);
pm.test('Expected actor', () => pm.expect(d.actorType).to.eql('{"PATIENT" if role == "patient" else "STAFF"}'));
pm.test('JWT and refresh token returned', () => {{ pm.expect(d.accessToken.split('.')).to.have.lengthOf(3); pm.expect(d.refreshToken).to.be.a('string').and.not.empty; }});
pm.variables.set('_{role}AccessToken', d.accessToken);
pm.variables.set('_{role}RefreshToken', d.refreshToken);
""").copy()


def lease(name, action, role="patient", flag="runPayment"):
    return request(name, "GET", "/api/v1/auth/session?action=" + action, auth="_" + role + "AccessToken",
        pre=guard(flag, runtime=("_" + role + "AccessToken",)), test="""
const d = response(200);
pm.test('Signed action lease returned', () => pm.expect(d.authorizationLease.split('.')).to.have.lengthOf(3));
pm.variables.set('_lease', d.authorizationLease);
""")


def build():
    initial = r"""
pm.variables.unset('_flowAborted');
let url = String(pm.variables.get('baseUrl') || '').trim();
while (url.endsWith('/')) url = url.slice(0, -1);
if (!(url.startsWith('http://') || url.startsWith('https://')) || url.includes(' ')) throw new Error('Configure baseUrl, e.g. http://localhost:8080');
pm.variables.set('baseUrl', url);
for (const flag of ['runCashier','runPayment','runMarkRead','runRefund']) {
    if (!['true','false'].includes(String(pm.variables.get(flag)))) throw new Error(flag + ' must be true or false');
}
const attempts = Number(pm.variables.get('maxPollAttempts'));
const interval = Number(pm.variables.get('pollIntervalMs'));
if (!Number.isInteger(attempts) || attempts < 1 || attempts > 120) throw new Error('maxPollAttempts must be 1..120');
if (!Number.isInteger(interval) || interval < 250 || interval > 5000) throw new Error('pollIntervalMs must be 250..5000');
if (pm.variables.get('runRefund') === 'true' && pm.variables.get('runCashier') !== 'true') throw new Error('runRefund requires runCashier=true');
['_patientAccessToken','_patientRefreshToken','_cashierAccessToken','_cashierRefreshToken','_oldRefreshToken',
 '_lease','_paymentId','_receiptId','_notificationId','_readAt','_paymentPolls','_notificationPolls',
 '_refundVersion','_refundFailVersion','_refundSuccessVersion','_refundFailResult'].forEach(k => pm.variables.unset(k));
pm.variables.set('_paymentKey', pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_paymentTransaction', 'PM-' + pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_refundFailKey', pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_refundSuccessKey', pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_refundCreateKey', pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_readKey', pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_refundFailTx', 'PM-RF-' + pm.variables.replaceIn('{{$guid}}'));
pm.variables.set('_refundSuccessTx', 'PM-RS-' + pm.variables.replaceIn('{{$guid}}'));
"""
    patient_login = login("01 Login PATIENT", "patient")
    # Raw variable holds a JSON object; this avoids unsafe interpolation of secrets.
    patient_login["request"]["body"]["raw"] = "{{_loginBody}}"
    patient_login["event"][0]["script"] = script(initial + "\n" + "\n".join(patient_login["event"][0]["script"]["exec"]), guard_errors=True)
    identity = [patient_login,
        request("02 Session PATIENT", "GET", "/api/v1/auth/session", auth="_patientAccessToken", test="""
const d = response(200);
pm.test('Session belongs to PATIENT', () => { pm.expect(d.actorType).to.eql('PATIENT'); pm.expect(id(d.userId)).to.eql(true); });
pm.variables.set('_patientUserId', d.userId);
"""),
        request("03 Rotate refresh token", "POST", "/api/v1/auth/refresh", body={}, pre="""
pm.variables.set('_oldRefreshToken', pm.variables.get('_patientRefreshToken'));
pm.variables.set('_refreshBody', JSON.stringify({refreshToken: pm.variables.get('_oldRefreshToken')}));
""", test="""
const d = response(200);
pm.test('Refresh token rotated', () => pm.expect(d.refreshToken).not.to.eql(pm.variables.get('_oldRefreshToken')));
pm.variables.set('_patientAccessToken', d.accessToken);
pm.variables.set('_patientRefreshToken', d.refreshToken);
"""),
        request("04 Reused refresh rejected", "POST", "/api/v1/auth/refresh", body={}, pre="pm.variables.set('_refreshBody', JSON.stringify({refreshToken: pm.variables.get('_oldRefreshToken')}));", test="statusOnly(401);"),
    ]
    for item in identity[2:]:
        item["request"]["body"]["raw"] = "{{_refreshBody}}"

    guards = [
        request("05 Billing without token", "GET", "/api/v1/charges", test="statusOnly(401);"),
        request("06 Notification without token", "GET", "/api/v1/notifications", test="statusOnly(401);"),
        request("07 PATIENT cannot list cashier queue", "GET", "/api/v1/charges", auth="_patientAccessToken", test="statusOnly(403);"),
        request("08 PATIENT cannot administer staff", "GET", "/api/v1/admin/staff", auth="_patientAccessToken", test="statusOnly(403);"),
        request("09 Payment requires lease", "POST", "/api/v1/payments/simulate", auth="_patientAccessToken", body={}, test="""
statusOnly(403);
pm.test('Fresh lease required', () => pm.expect(pm.response.json().error.code).to.eql('AUTHZ_LEASE_REQUIRED'));
"""),
        request("10 Reject invalid notification pagination", "GET", "/api/v1/notifications?page=0&limit=20", auth="_patientAccessToken", test="statusOnly(400);"),
    ]
    notifications = [request("11 List own notifications", "GET", "/api/v1/notifications?page=1&limit=100&unreadOnly=false", auth="_patientAccessToken", test="""
const d = response(200);
pm.test('Notification list shape', () => { pm.expect(d.items).to.be.an('array'); pm.expect(d.total).to.be.a('number'); });
if (d.items.length) pm.variables.set('_notificationId', d.items[0].id);
""")]
    payment_pre = guard("runPayment", ("chargeId",), ("_patientAccessToken",))
    payment = [request("12 Check designated charge is OPEN", "GET", "/api/v1/charges/{{chargeId}}", auth="_patientAccessToken", pre=payment_pre, test="""
const d = response(200);
pm.test('Only the designated OPEN charge may be paid', () => {
    pm.expect(d.charge.id).to.eql(pm.variables.get('chargeId'));
    pm.expect(d.charge.state).to.eql('OPEN');
    pm.expect(d.charge.amountVnd).to.be.a('number');
});
if (d.charge.state !== 'OPEN') stop('Supply a fresh OPEN chargeId; this flow never chooses an arbitrary charge');
pm.variables.set('_chargeAmount', d.charge.amountVnd);
"""), lease("13 Get BI-004 lease", "BI-004")]
    pay_headers = {"Idempotency-Key": "{{_paymentKey}}", "X-Authorization-Lease": "{{_lease}}"}
    pay_body = {"chargeId": "{{chargeId}}", "transactionId": "{{_paymentTransaction}}"}
    payment.append(request("14 Create payment", "POST", "/api/v1/payments/simulate", auth="_patientAccessToken", body=pay_body,
        headers=pay_headers, pre=payment_pre, test="""
const d = response(202);
pm.test('202 is accepted, not a successful receipt', () => { pm.expect(d.state).to.eql('PENDING'); pm.expect(id(d.paymentId)).to.eql(true); });
pm.test('Poll location belongs to designated charge', () => {
    pm.expect(d.statusUrl).to.eql('/api/v1/charges/' + pm.variables.get('chargeId'));
    pm.expect(pm.response.headers.get('Location')).to.eql(d.statusUrl);
});
pm.variables.set('_paymentId', d.paymentId);
"""))
    payment.append(request("15 Retry same payment intent", "POST", "/api/v1/payments/simulate", auth="_patientAccessToken", body=pay_body,
        headers=pay_headers, pre=payment_pre, test="""
const d = response(202);
pm.test('Replay returns the same payment', () => pm.expect(d.paymentId).to.eql(pm.variables.get('_paymentId')));
"""))
    payment.append(request("16 Changed intent with same key rejected", "POST", "/api/v1/payments/simulate", auth="_patientAccessToken",
        body={**pay_body, "transactionId": "CHANGED-{{_paymentTransaction}}"}, headers=pay_headers, pre=payment_pre, test="statusOnly(409);"))
    payment.append(request("17 Poll payment to terminal state", "GET", "/api/v1/charges/{{chargeId}}", auth="_patientAccessToken", pre=payment_pre, test="""
const d = response(200);
if (!d.latestPayment || d.latestPayment.id !== pm.variables.get('_paymentId')) stop('Poll returned a different payment');
const state = d.latestPayment.state;
if (state === 'PENDING' || state === 'IN_DOUBT') {
    const n = Number(pm.variables.get('_paymentPolls') || 0) + 1;
    pm.variables.set('_paymentPolls', n);
    const max = Number(pm.variables.get('maxPollAttempts')) || 60;
    if (n >= max) {
        pm.test('Payment reached SUCCEEDED before deadline; current=' + state, () => pm.expect(state).to.eql('SUCCEEDED'));
        stop('Payment still ' + state + '; inspect source-owner and Billing workers');
    }
    pm.execution.setNextRequest(pm.info.requestId);
    setTimeout(() => {}, Number(pm.variables.get('pollIntervalMs')) || 1000);
} else {
    pm.test('Payment, saga and charge committed together', () => {
        pm.expect(state).to.eql('SUCCEEDED'); pm.expect(d.saga.state).to.eql('SUCCEEDED');
        pm.expect(d.charge.state).to.eql('PAID'); pm.expect(id(d.latestPayment.receiptId)).to.eql(true);
    });
    if (state !== 'SUCCEEDED' || !d.latestPayment.receiptId) stop('Payment failed or receipt missing');
    pm.variables.set('_receiptId', d.latestPayment.receiptId);
}
"""))
    payment.append(request("18 Verify receipt", "GET", "/api/v1/receipts/{{_receiptId}}", auth="_patientAccessToken", pre=guard("runPayment", ("chargeId",), ("_patientAccessToken", "_receiptId")), test="""
const d = response(200).receipt;
pm.test('Receipt matches payment, charge and amount', () => {
    pm.expect(d.paymentId).to.eql(pm.variables.get('_paymentId'));
    pm.expect(d.chargeId).to.eql(pm.variables.get('chargeId'));
    pm.expect(d.amountVnd).to.eql(Number(pm.variables.get('_chargeAmount')));
});
"""))
    payment.append(request("19 Poll payment notification", "GET", "/api/v1/notifications?page=1&limit=100&unreadOnly=false", auth="_patientAccessToken", pre=payment_pre, test="""
const d = response(200);
const matches = d.items.filter(n => n.kind === 'BILLING' && n.payload && n.payload.chargeId === pm.variables.get('chargeId'));
if (!matches.length) {
    const n = Number(pm.variables.get('_notificationPolls') || 0) + 1;
    pm.variables.set('_notificationPolls', n);
    if (n >= (Number(pm.variables.get('maxPollAttempts')) || 60)) {
        pm.test('Payment notification delivered', () => pm.expect(matches.length).to.eql(1));
        stop('No payment notification; inspect Identity projection and Notification worker');
    }
    pm.execution.setNextRequest(pm.info.requestId);
    setTimeout(() => {}, Number(pm.variables.get('pollIntervalMs')) || 1000);
} else {
    pm.test('One payment notification visible for fresh charge', () => pm.expect(matches).to.have.lengthOf(1));
    pm.variables.set('_notificationId', matches[0].id);
}
"""))

    mark_pre = guard("runMarkRead", runtime=("_notificationId",))
    mark_headers = {"Idempotency-Key": "{{_readKey}}"}
    read = [request("20 Mark selected notification read", "PATCH", "/api/v1/notifications/{{_notificationId}}/read", auth="_patientAccessToken",
        pre=mark_pre, headers=mark_headers, test="""
const d = response(200);
pm.test('Read state has a timestamp', () => pm.expect(d.readAt).to.be.a('string').and.not.empty);
pm.variables.set('_readAt', d.readAt);
"""), request("21 Replay read preserves timestamp", "PATCH", "/api/v1/notifications/{{_notificationId}}/read", auth="_patientAccessToken",
        pre=mark_pre, headers=mark_headers, test="""
const d = response(200);
pm.test('Replay does not replace readAt', () => pm.expect(d.readAt).to.eql(pm.variables.get('_readAt')));
""")]
    cashier_login = login("22 Login CASHIER", "cashier", "runCashier")
    cashier_login["request"]["body"]["raw"] = "{{_loginBody}}"
    cashier = [cashier_login, request("23 CASHIER charge queue", "GET", "/api/v1/charges?page=1&limit=20", auth="_cashierAccessToken",
        pre=guard("runCashier", runtime=("_cashierAccessToken",)), test="""
const d = response(200);
pm.test('Cashier queue shape', () => { pm.expect(d.items).to.be.an('array'); pm.expect(d.total).to.be.a('number'); });
"""), request("24 CASHIER refund queue", "GET", "/api/v1/refunds?page=1&limit=20", auth="_cashierAccessToken",
        pre=guard("runCashier", runtime=("_cashierAccessToken",)), test="""
const d = response(200);
pm.test('Refund queue shape', () => pm.expect(d.items).to.be.an('array'));
""")]
    refund_pre = guard("runRefund", ("refundId",), ("_cashierAccessToken",))
    refund = [request("25 Read designated refund", "GET", "/api/v1/refunds/{{refundId}}", auth="_cashierAccessToken", pre=refund_pre, test="""
const d = response(200).refund;
pm.test('Designated refund can be executed', () => { pm.expect(d.id).to.eql(pm.variables.get('refundId')); pm.expect(d.state).to.be.oneOf(['REQUESTED','FAILED']); });
if (!['REQUESTED','FAILED'].includes(d.state)) stop('Use a fresh REQUESTED/FAILED refundId');
pm.variables.set('_refundVersion', d.version);
pm.variables.set('_refundFailVersion', d.version);
"""), lease("26 Get BI-008 lease for failure", "BI-008", "cashier", "runRefund")]
    for number, scenario, replay in ((27, "FAIL", False), (28, "FAIL", True), (30, "SUCCESS", False), (31, "SUCCESS", True)):
        if number == 30:
            refund.append(lease("29 Get fresh BI-008 lease for success", "BI-008", "cashier", "runRefund"))
        phase = "Fail" if scenario == "FAIL" else "Success"
        code = refund_pre + "\n" + f"""
pm.variables.set('_executeBody', JSON.stringify({{transactionId: pm.variables.get('_refund{phase}Tx'), scenario: '{scenario}', expectedVersion: Number(pm.variables.get('_refund{phase}Version'))}}));
"""
        test = f"""
const d = response(200).refund;
pm.test('Refund state is {"FAILED" if scenario == "FAIL" else "SUCCEEDED"}', () => pm.expect(d.state).to.eql('{"FAILED" if scenario == "FAIL" else "SUCCEEDED"}'));
pm.test('Only one attempt for this transaction', () => pm.expect(d.attempts.filter(a => a.transactionId === pm.variables.get('_refund{phase}Tx'))).to.have.lengthOf(1));
"""
        if scenario == "FAIL":
            test += "\npm.variables.set('_refundSuccessVersion', d.version);"
        if not replay:
            test += f"\npm.variables.set('_refund{phase}Result', JSON.stringify(d));"
        else:
            test += f"\npm.test('Replay preserves refund result', () => pm.expect(d).to.deep.eql(JSON.parse(pm.variables.get('_refund{phase}Result'))));"
        item = request(f"{number:02d} {'Replay' if replay else 'Execute'} refund {scenario}", "POST", "/api/v1/refunds/{{refundId}}/execute",
            auth="_cashierAccessToken", body={}, pre=code, test=test,
            headers={"Idempotency-Key": "{{_refund" + phase + "Key}}", "X-Authorization-Lease": "{{_lease}}"})
        item["request"]["body"]["raw"] = "{{_executeBody}}"
        refund.append(item)
    refund.append(request("32 Verify final refund", "GET", "/api/v1/refunds/{{refundId}}", auth="_cashierAccessToken", pre=refund_pre, test="""
const d = response(200).refund;
pm.test('Final refund matches successful execution', () => pm.expect(d).to.deep.eql(JSON.parse(pm.variables.get('_refundSuccessResult'))));
"""))
    return {
        "info": {"_postman_id": str(uuid.uuid5(uuid.NAMESPACE_URL, "hqh-care-postman-flows")),
                 "name": "HQH Care - Automated Identity Billing Notification",
                 "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
                 "description": "Run the whole collection with HQH Care Local environment. Default: login/refresh, negative authorization and notification reads. Payment/refund/mark-read require explicit flags and designated TEST IDs. Tokens and leases stay in run-local variables; no signup/reset/role changes or arbitrary charge selection."},
        "variable": [{"key": key, "value": value} for key, value in {
            "baseUrl": "http://localhost:8080", "runCashier": "false", "runPayment": "false",
            "runMarkRead": "false", "runRefund": "false", "maxPollAttempts": "60", "pollIntervalMs": "1000",
        }.items()],
        "item": [{"name": name, "item": items} for name, items in (
            ("01 Identity login and refresh", identity), ("02 Authorization guards", guards),
            ("03 Notification reads", notifications), ("04 Payment saga - opt in", payment),
            ("05 Mark notification read - opt in", read), ("06 Cashier reads - opt in", cashier),
            ("07 Refund FAIL then SUCCESS - opt in", refund))],
    }


def main():
    DEST.mkdir(parents=True, exist_ok=True)
    collection = build()
    settings = {"baseUrl": "http://localhost:8080", "patientPhone": "", "patientPassword": "",
                "runCashier": "false", "cashierPhone": "", "cashierPassword": "",
                "runPayment": "false", "chargeId": "", "runMarkRead": "false",
                "runRefund": "false", "refundId": "", "maxPollAttempts": "60", "pollIntervalMs": "1000"}
    environment = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, "hqh-care-postman-local-env")), "name": "HQH Care Local - Automated flows",
        "values": [{"key": k, "value": v, "enabled": True, "type": "secret" if k.endswith(("Password", "Phone")) else "default"} for k, v in settings.items()],
        "_postman_variable_scope": "environment"}
    for name, data in (("hqh-care.flows.postman_collection.json", collection), ("hqh-care.local.postman_environment.json", environment)):
        (DEST / name).write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Generated Postman Desktop collection (32 requests) and blank-credential environment.")


if __name__ == "__main__":
    main()
