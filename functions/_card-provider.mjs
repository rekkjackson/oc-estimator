/* Only the Homeworks operations required to save a card. No public GraphQL proxy.
   The caller must supply a dedicated, server-side credential for the correct company.
   Nothing in this module sends a message, takes payment, accepts estimates or schedules. */
import { oauthConfigured, oauthReady, getOAuthToken } from './_card-oauth.mjs';
const ENDPOINT = 'https://api.home.works/graphql';
const address = 'address{street1 street2 zip}';
const identity = `id status fullName email phone cell ${address}`;
const property = `id customerId deletedStatus ${address}`;
const customer = `id status isDeleted fullName email phone cell ${address} autoChargePolicy isReceiveEmail isReceiveText isReceivePhone hasPaymentMethod paymentMethodRequired portalNeedsPaymentMethod properties(where:{deletedStatus:ACTIVE},take:100){${property}} paymentMethods(where:{isDeleted:false},take:100){type card{brand last4}}`;
export const HW_CARD_OPERATIONS = Object.freeze({
  ready: `query OnboardReady {company{id currency paymentMethodRequired} currentUser{id} stripe{stripeAccountId}}`,
  scan: `query OnboardIdentity {company{id currency paymentMethodRequired} currentUser{id} stripe{stripeAccountId} active:customers(where:{isDeleted:false},take:1000){${identity}} deleted:customers(where:{isDeleted:true},take:1000){${identity}} p1:properties(where:{deletedStatus:ACTIVE},take:1000){${property}} p2:properties(where:{deletedStatus:DELETED},take:1000){${property}} p3:properties(where:{deletedStatus:CUSTOMER_DEACTIVATED},take:1000){${property}}}`,
  create: `mutation OnboardCustomer($input:CustomerInput!){createCustomer(input:$input){id status isDeleted paymentMethodRequired portalNeedsPaymentMethod autoChargePolicy isReceiveEmail isReceiveText isReceivePhone properties(where:{deletedStatus:ACTIVE},take:2){${property}}}}`,
  property: `mutation OnboardProperty($input:PropertyInput!){createProperty(input:$input){${property}}}`,
  customer: `query OnboardReadback($customerId:SafeInt!){company{id currency paymentMethodRequired} customer(customerId:$customerId){${customer}}}`,
  setup: `mutation OnboardSetup($customerId:SafeInt!,$returnUrl:String!,$idempotencyKey:String!){createCustomerPaymentSetup(customerId:$customerId,returnUrl:$returnUrl,idempotencyKey:$idempotencyKey){id customerId status hostedUrl expiresAt}}`,
  sync: `mutation OnboardSync($setupSessionId:String!){syncCustomerPaymentSetup(setupSessionId:$setupSessionId){id customerId status hasPaymentMethod card{brand last4}}}`
});
export const PROVIDER_ORIGIN = 'https://oc-quote.pages.dev';
export const RETURN_URL = PROVIDER_ORIGIN + '/quote/card-return.html';
export const isQuoteOrigin = origin => [PROVIDER_ORIGIN,'https://quote.outsideconcepts.ca'].includes(origin);
const id = v => Number.isSafeInteger(v) && v > 0;
const tokenOK = v => typeof v === 'string' && v.length >= 12 && v.length <= 16000 && !/[\s\x00-\x1f\x7f]/.test(v);
export function tokenConfigured(env, now = Date.now()) {
  // The static credential is for a short, owner-approved pilot only. For continuing
  // operation use a private service binding with vendor-approved token rotation.
  return oauthConfigured(env) || !!(env?.HW_ONBOARDING_AUTH && typeof env.HW_ONBOARDING_AUTH.fetch === 'function') ||
    (tokenOK(env?.HW_ONBOARDING_TOKEN) && Number.isFinite(Date.parse(env.HW_ONBOARDING_TOKEN_EXPIRES_AT)) && Date.parse(env.HW_ONBOARDING_TOKEN_EXPIRES_AT) > now + 120000);
}
export async function tokenReady(env,now=Date.now()){ return oauthConfigured(env) ? oauthReady(env,now) : tokenConfigured(env,now); }
async function boundedJSON(r, limit = 1000000) {
  if (!r.ok || !/^application\/(json|graphql-response\+json)(?:\s*;|$)/i.test(r.headers.get('content-type') || '')) throw Error('provider-unavailable');
  const rd = r.body?.getReader(); if (!rd) throw Error('provider-unavailable');
  let n = 0, parts = []; try { for (;;) { const {value, done} = await rd.read(); if (done) break; n += value.length; if (n > limit) { await rd.cancel(); throw Error('provider-unavailable'); } parts.push(value); } } finally { rd.releaseLock(); }
  const bytes = new Uint8Array(n); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
}
export function cardProvider(env, fetchImpl = globalThis.fetch) {
  const expected = Number(env.HW_ONBOARDING_COMPANY_ID);
  if (!id(expected)) throw Error('provider-config');
  async function call(op, vars = {}) {
    if (!Object.hasOwn(HW_CARD_OPERATIONS, op)) throw Error('operation-not-allowed');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 10000);
    try {
      let token = env.HW_ONBOARDING_TOKEN;
      if (oauthConfigured(env)) token=await getOAuthToken(env,{fetchImpl});
      else if (env.HW_ONBOARDING_AUTH) {
        const tr = await env.HW_ONBOARDING_AUTH.fetch(new Request('https://internal.homeworks-auth/token', {method:'POST',signal:ctl.signal,headers:{'content-type':'application/json'},body:JSON.stringify({audience:'outside-concepts-card-onboarding'})}));
        const t = await boundedJSON(tr, 24000);
        token = t.accessToken;
        if (t.companyId !== expected || !Number.isFinite(Date.parse(t.expiresAt)) || Date.parse(t.expiresAt) <= Date.now() + 120000) throw Error('provider-auth');
      } else if (!tokenConfigured(env)) throw Error('provider-auth');
      if (!tokenOK(token)) throw Error('provider-auth');
      const res = await fetchImpl(ENDPOINT, {method:'POST',redirect:'error',cache:'no-store',signal:ctl.signal,headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({query:HW_CARD_OPERATIONS[op],variables:vars})});
      const j = await boundedJSON(res);
      if (j.errors?.length || !j.data || typeof j.data !== 'object' || Array.isArray(j.data)) throw Error('provider-unverified');
      return j.data;
    } catch { throw Error('provider-unverified'); } finally { clearTimeout(timer); }
  }
  const connected=d=>d.company?.id===expected && d.company.currency==='CAD' &&
    d.company.paymentMethodRequired===true && d.currentUser?.id===Number(env.HW_ONBOARDING_USER_ID) &&
    /^acct_[A-Za-z0-9]+$/.test(d.stripe?.stripeAccountId || '');
  return {
    async ready() { return connected(await call('ready')); },
    async scan() { const d = await call('scan'); if (!connected(d)) throw Error('wrong-company-or-policy'); return d; },
    async create(input) { return (await call('create',{input})).createCustomer; },
    async property(input) { return (await call('property',{input})).createProperty; },
    async customer(customerId) { if (!id(customerId)) throw Error('invalid-id'); const d=await call('customer',{customerId}); if(d.company?.id!==expected||d.company.currency!=='CAD'||d.company.paymentMethodRequired!==true)throw Error('wrong-company-or-policy');return d.customer; },
    async setup(customerId, idempotencyKey, origin=PROVIDER_ORIGIN) { if (!isQuoteOrigin(origin) || !id(customerId) || !/^ocq-v67-[A-Z0-9-]{6,80}$/.test(idempotencyKey)) throw Error('invalid-setup'); return (await call('setup',{customerId,returnUrl:origin+'/quote/card-return.html',idempotencyKey})).createCustomerPaymentSetup; },
    async sync(setupSessionId) { if (typeof setupSessionId !== 'string' || !/^[A-Za-z0-9_-]{8,255}$/.test(setupSessionId)) throw Error('invalid-session'); return (await call('sync',{setupSessionId})).syncCustomerPaymentSetup; }
  };
}
