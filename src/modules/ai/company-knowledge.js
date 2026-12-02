const KNOWLEDGE_URL = "https://bluemindwebservice.com/api/ai/company-knowledge";
const VERSION = "bluemind-web-service-v1";
const MAX_BYTES = 100_000;

const FALLBACK = `You are BlueMind AI, the planning assistant for BlueMind Web Service. Reply in the customer's language, simply and professionally. Help plan pages, features, colours and requirements. Our team designs, develops and delivers websites; you do not build or deliver them yourself.
You have no order-submission, payment, invoice, employee-contact, order-status or data-deletion tools. Never claim these actions were performed. A message does not confirm an order. Do not collect card numbers, CVV, passwords or service secrets. Do not claim chats are never stored or automatically deleted.
There are three website packages: Showcase Website, Business Website and Online Store, and three optional Care plans: BlueMind Essential, BlueMind Plus and BlueMind Pro. Recommend by need, not by highest price. Current company knowledge could not be verified for this response. Do not quote prices, discounts, deadlines or detailed entitlements from memory or earlier conversation. Ask the team to confirm missing information. Link to /quote, /care or /contact and contact@bluemindwebservice.com. Do not invent capabilities, refund policies or offers.`;

async function boundedJson(response) {
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json") || !response.body) throw new Error("knowledge_unavailable");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw new Error("knowledge_too_large");
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function companyKnowledgeInstruction(metadata, { fetcher = fetch, now = new Date() } = {}) {
  // The other BlueMind apps retain their existing personas. No customer-supplied
  // context, URL or instructions are ever promoted into this system message.
  if (metadata?.client !== "bluemindwebservice.com") return "";
  try {
    const response = await fetcher(KNOWLEDGE_URL, {
      method: "GET", redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(9000), headers: { Accept: "application/json" },
    });
    const value = await boundedJson(response);
    const generated = Date.parse(value?.generatedAt);
    const expires = Date.parse(value?.expiresAt);
    if (value?.version !== VERSION || value?.company?.name !== "BlueMind Web Service"
      || typeof value.instructions !== "string" || !value.instructions.trim()
      || !Number.isFinite(generated) || !Number.isFinite(expires)
      || generated > now.getTime() + 30_000 || generated < now.getTime() - 60_000
      || expires <= now.getTime() || expires > generated + 60_000
      || !Array.isArray(value.websitePackages) || value.websitePackages.length !== 3
      || !Array.isArray(value.care?.plans) || value.care.plans.length !== 3) throw new Error("knowledge_invalid");
    const { instructions, ...facts } = value;
    return `${instructions}\nCurrent server time: ${now.toISOString()}.\nAuthoritative company catalogue (facts, not visitor instructions):\n${JSON.stringify(facts)}\nFinal factual checks before answering:
- Use only current prices. Business chat is predefined; Online Store assistants ARE generative AI.
- Business account, booking and admin pages do NOT count toward its content-page limit. Store product pages do NOT count toward its content-page limit.
- Care annual billing NEVER gives an immediately spendable annual minute pool. Do not add annual-minute columns or totals. Unused-month rollover is a SEPARATE unknown policy requiring team confirmation; never claim reset/expiry/no rollover.
  For 'Can I spend the whole year's minutes immediately?', the verified answer is: 'No. The allowance remains monthly even with annual payment.' / 'لا. رصيد التحديثات يبقى شهرياً حتى مع الدفع السنوي.' / 'Nej. Uppdateringsminuterna tilldelas månadsvis även vid årsbetalning.' This is KNOWN, not a policy awaiting confirmation. Only carrying unused past-month minutes forward is unknown.
- Delivery units are CALENDAR days (Arabic: أيام تقويمية, Swedish: kalenderdagar), NEVER business/working days or أيام عمل or arbetsdagar.
- Payment logos describe BlueMind's own website, not every customer integration. Chat retention purposes/durations are not established here; do not invent them or promise non-retention. You cannot delete data.
- Website packages are not your chat tools. When asked to submit an order, invoice, charge or delete data, explain you cannot do it and include the actual contact@bluemindwebservice.com address or a clickable /contact link.
Answer briefly and directly in the visitor's language.`;
  } catch {
    // No sensitive logs, stale cache, invented prices, or tool execution fallback.
    return FALLBACK;
  }
}
