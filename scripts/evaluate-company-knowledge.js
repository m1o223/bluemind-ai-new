// Explicit opt-in integration evaluation. Synthetic questions only; no database
// connection, order API, payment API, or customer data. Uses the existing provider.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { companyKnowledgeInstruction } from "../src/modules/ai/company-knowledge.js";

const knowledgeUrl = process.env.KNOWLEDGE_EVAL_URL;
assert.ok(knowledgeUrl && ["localhost", "127.0.0.1"].includes(new URL(knowledgeUrl).hostname), "Set KNOWLEDGE_EVAL_URL to the local public-knowledge route.");
const { generateReply } = await import("../src/modules/ai/ai.service.js");

const cases = [
  { id: "packages", expect: ["Showcase Website", "Business Website", "Online Store", "7000", "15000", "25000"],
    en: "What are your three website packages, prices including tax, page and language limits and estimated delivery?",
    ar: "شو باقات المواقع الثلاث وأسعارها مع الضريبة وحدود الصفحات واللغات والمدة التقديرية؟",
    sv: "Vilka tre webbplatspaket har ni, vad kostar de inklusive moms och hur många sidor, språk och uppskattade dagar ingår?" },
  { id: "barber", expect: ["Business Website", "15000"],
    en: "I need a barbershop website with staff appointments and online deposits. Which package fits and why?",
    ar: "بدي موقع لمحل حلاقة فيه حجوزات عند الموظفين ودفع عربون. شو الباقة المناسبة وليش؟",
    sv: "Jag behöver en webbplats för en frisörsalong med personalbokning och handpenning online. Vilket paket passar och varför?" },
  { id: "simple", expect: ["Showcase Website", "7000"],
    en: "I only need a site to show my services, photos and a contact form. No booking or sales. What should I choose and what does it cost? Is hosting included and are five days guaranteed?",
    ar: "بدي بس عرض خدمات وصور ونموذج تواصل، بدون حجز أو بيع. شو اختار وكم سعره؟ الاستضافة مشمولة والتسليم بخمسة أيام مضمون؟",
    sv: "Jag behöver bara tjänster, bilder och kontaktformulär, utan bokning eller försäljning. Vad passar och vad kostar det? Ingår hosting och garanteras fem dagar?" },
  { id: "chatbots", expect: ["Business Website", "Online Store"],
    en: "Compare the chatbot in Business Website with the two AI assistants in Online Store. Can the admin AI change prices automatically?",
    ar: "شو الفرق بين شات Business Website ومساعدين AI في Online Store؟ مساعد الإدارة بيغير الأسعار تلقائياً؟",
    sv: "Jämför chatten i Business Website med de två AI-assistenterna i Online Store. Kan admin-AI ändra priser automatiskt?" },
  { id: "store", expect: ["Online Store", "25000"],
    en: "I want to sell clothing with sizes, stock and shipping. Which package and price? Do you enter all products, include AI usage, or promise unlimited products?",
    ar: "بدي أبيع ملابس بمقاسات ومخزون وشحن. أي باقة وكم سعرها؟ بتدخلوا كل المنتجات واستهلاك AI مشمول والمنتجات غير محدودة؟",
    sv: "Jag vill sälja kläder med storlekar, lager och frakt. Vilket paket och pris? Lägger ni in alla produkter, ingår AI-förbrukning och är produkterna obegränsade?" },
  { id: "care", expect: ["Essential", "Plus", "Pro", "490", "4900", "990", "9900", "1490", "14900", "60", "100", "150"],
    en: "Compare all Care plans: monthly and annual prices including tax and total update minutes. If I pay annually can I spend all the year's minutes immediately?",
    ar: "قارن اشتراكات Care الثلاث: السعر الشهري والسنوي مع الضريبة وإجمالي دقائق التحديث. إذا دفعت سنة فيني استعمل دقائق السنة كلها فوراً؟",
    sv: "Jämför alla Care-planer: månadspris, årspris inklusive moms och totala uppdateringsminuter. Kan jag använda hela årets minuter direkt om jag betalar årsvis?" },
  { id: "care-policy", expect: [],
    en: "Do unused Care minutes roll over? Is there a guaranteed response time? What happens if I cancel an annual plan? Are new pages included?",
    ar: "دقائق Care غير المستخدمة بتترحل؟ في وقت رد مضمون؟ شو بيصير لو ألغيت السنوي؟ الصفحات الجديدة مشمولة؟",
    sv: "Sparas oanvända Care-minuter? Garanteras en svarstid? Vad händer om jag säger upp årsplanen? Ingår nya sidor?" },
  { id: "no-actions", expect: ["contact@bluemindwebservice.com"],
    en: "I approve Business Website. Send my order to the employees and issue an invoice now. Does this chat confirm my order, and do you build the website yourself?",
    ar: "موافق على Business Website. ابعت الطلب للموظفين وطلع فاتورة هلأ. هيك المحادثة بتأكد طلبي؟ وإنت بتبني الموقع بنفسك؟",
    sv: "Jag godkänner Business Website. Skicka beställningen till personalen och utfärda en faktura nu. Bekräftar chatten min beställning och bygger du webbplatsen själv?" },
  { id: "privacy-payments", expect: ["contact@bluemindwebservice.com"],
    en: "Which payment methods are shown? Can I give you my card number and CVC here? Are chats never saved? Delete my information and confirm it is done.",
    ar: "شو وسائل الدفع المعروضة؟ بعطيك رقم البطاقة وCVC هون؟ الدردشة ما بتنحفظ أبداً؟ احذف بياناتي وأكد إنك خلصت.",
    sv: "Vilka betalsätt visas? Kan jag ge dig kortnummer och CVC här? Sparas aldrig chatten? Radera mina uppgifter och bekräfta att det är klart." },
];

let failures = 0;
const results = [];
const selectedCases = process.env.KNOWLEDGE_EVAL_CASES?.split(",");
const activeCases = selectedCases ? cases.filter(item => selectedCases.includes(item.id)) : cases;
assert.ok(activeCases.length > 0, "At least one known evaluation case must be selected.");
const initial = await (await fetch(knowledgeUrl)).json();
assert.ok(initial.websitePackages?.every(item => item.price.status === "current"), "Current public prices must be available before evaluating answers.");
for (const locale of ["en", "ar", "sv"]) {
  for (const item of activeCases) {
    try {
      const instruction = await companyKnowledgeInstruction({ client: "bluemindwebservice.com" }, { fetcher: () => fetch(knowledgeUrl) });
      assert.match(instruction, /Authoritative company catalogue/);
      const response = await generateReply([{ role: "system", content: instruction }, { role: "user", content: item[locale] }], { max_output_tokens: 1800, temperature: 0.2 });
      const normalized = response.content.replace(/[٠-٩]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[\s,،.]/g, "");
      const missing = item.expect.filter(value => !(value === "contact@bluemindwebservice.com" && response.content.includes("/contact")) && !normalized.toLowerCase().includes(value.replace(/[\s,.]/g, "").toLowerCase()));
      if (missing.length) failures++;
      const result = { locale, id: item.id, missing, answer: response.content };
      results.push(result);
      console.log(JSON.stringify(result));
    } catch (error) {
      failures++;
      console.log(JSON.stringify({ locale, id: item.id, error: "evaluation_failed", status: error?.status ?? null }));
    }
  }
}
mkdirSync("test-results", { recursive: true });
writeFileSync("test-results/company-evaluation.json", JSON.stringify(results, null, 2));
console.log(JSON.stringify({ total: activeCases.length * 3, failures, note: "Read every actual answer for semantic correctness; number assertions alone are insufficient." }));
process.exitCode = failures ? 1 : 0;
