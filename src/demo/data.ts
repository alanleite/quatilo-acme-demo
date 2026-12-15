// Acme's fictitious hypotheses for the demo: every state of the playbook
// (src/domain/playbook.ts), from an idea being registered to a learning read,
// plus two quick fixes, with what AI wrote in each step. People, numbers and
// products are made up.
import { type Brief, brief, contentFor } from "./briefs.ts";
import { builders, day, artifactId as id } from "./build.ts";
import type { DemoArtifact, Writer } from "./world.ts";

export const artifactIds = {
  /** Defining: bet·evidence open, waiting for leo's verdict. */
  deliveryTracking: id(1),
  /** Defining: idea·frame v2 open, after a revision. */
  backInStock: id(2),
  /** Defining: idea·register open, leo has not written yet. */
  sizeGuide: id(3),
  /** Building: change·spec open, waiting for leo's approval. */
  guestCheckout: id(4),
  /** Building: AI writing change·plan. */
  addressAutocomplete: id(5),
  /** Building: execution running, validating again after a failure. */
  typoSearch: id(6),
  /** Learned, confirmed. */
  freeShippingBar: id(7),
  /** Learned, inconclusive. */
  reorderReminder: id(8),
  /** Building: execution stopped at its limit. */
  invoices: id(9),
  /** Quick fix in progress: its plan round failed. */
  doubledCart: id(10),
  /** Live: rollout in production at 50%, signal coming in. */
  onePageCheckout: id(11),
  /** Stopped at the decision. */
  videoShopping: id(12),
  /** Defining: AI writing idea·frame. */
  giftWrap: id(13),
  /** Defining: AI writing bet·evidence. */
  offerTiming: id(14),
  /** Decided: bet finished, nobody started building. */
  installments: id(15),
  /** Building: execution waiting for a decision. */
  editOrder: id(16),
  /** Quick fix finished and merged. */
  passkeySignIn: id(17),
  /** Building: plan approved, the execution starts a few seconds later. */
  pointsBalance: id(18),
  /** Building: the merge stopped with one of two pull requests merged. */
  orderExport: id(19),
} as const;

export const briefs: Readonly<Record<string, Brief>> = {
  [artifactIds.deliveryTracking]: brief({
    title: "Live delivery tracking page",
    seen: "Every day shoppers email support to ask where their order is. Support looks it up in the carrier's site and answers by hand.",
    problem:
      'Last month, 186 of 775 support tickets were "where is my order" questions.',
    who: "Shoppers with an order shipped in the last 7 days.",
    belief:
      'a tracking page with the live delivery estimate cuts "where is my order" tickets.',
    signal: '"where is my order" tickets drop by half.',
    risk: "that shoppers understand the delivery estimate on their own, without support explaining it.",
    test: "Comprehension test: a clickable prototype with 8 shoppers; confirms if 6 of 8 read the delivery estimate without help. It does not measure whether tickets drop: that is measured after launch.",
  }),
  [artifactIds.backInStock]: brief({
    title: "Back-in-stock alerts",
    seen: 'When a product sells out, the page only says "Out of stock". Shoppers leave and rarely come back for it.',
    problem:
      "Sold-out pages get 9,000 visits a week, and fewer than 3% of those visitors buy the product later.",
    who: "Shoppers who visit a sold-out product; about 1,200 a day.",
    evidence:
      "Support gets 3 to 5 emails a week asking to be told when a product returns. Strength: customer conversations.",
    belief:
      "letting shoppers ask for an alert, and telling them the day the product returns, brings them back to buy it.",
    result: "more sales of restocked products and fewer emails to support.",
    signal: "a quarter of the alerts sent end in an order within 3 days.",
    risk: "that shoppers who asked for an alert still want the product when it returns.",
    nonGoals: "Reserving stock for alerts. Suggesting similar products.",
  }),
  [artifactIds.sizeGuide]: brief({
    title: "Size guide on product pages",
    seen: "Shoppers buy two sizes of the same item and return one. The size chart is a PDF nobody finds.",
    risk: "that a size guide on the page lowers returns instead of slowing down the purchase.",
  }),
  [artifactIds.guestCheckout]: brief({
    title: "Guest checkout",
    seen: "Checkout asks first-time shoppers to create an account before they can pay. Many leave on that screen.",
    problem:
      "First-time shoppers abandon checkout 40% more often than signed-in shoppers.",
    who: "First-time shoppers who reach checkout.",
    signal: "more first-time shoppers finish checkout.",
    test: "Guest checkout prototype shown to 6 first-time shoppers; confirms if 4 of 6 pay without creating an account first.",
    evidenceRead: "The test confirmed it: 5 of 6 shoppers paid as guests.",
    whatChanges:
      "Shoppers pay with an email address only, and can create an account on the confirmation page.",
    metric:
      "Checkouts finished by first-time shoppers: from 22% to 30% in 3 weeks.",
    guardrails: "Chargebacks on guest orders: at most 5 a week.",
    rollback: "Roll back if finished checkouts drop below 20%.",
    acceptance:
      "MUST send the order confirmation to the email given. MUST let a guest look up the order with email and order number. MUST NOT create an account without the shopper asking.",
    irreversible:
      "None; guest orders are regular orders. Product decides to turn the flag off.",
    experiment:
      "Flag for half of the first-time shoppers, assigned by session, for 30 days.",
    nonGoals: "Merging guest orders into an account later. Social sign-in.",
  }),
  [artifactIds.addressAutocomplete]: brief({
    title: "Address autocomplete at checkout",
    seen: "Shoppers type the delivery address by hand, and the carrier returns parcels with a wrong street or number.",
    problem:
      "58% of shoppers on mobile take more than a minute on the address form.",
    who: "Shoppers who enter a new delivery address.",
    signal: "most shoppers finish the address in under 30 seconds.",
    test: "Autocomplete prototype tested with 20 shoppers; confirms if 14 of 20 finish the address in under 30 seconds.",
    evidenceRead:
      "The test confirmed it: 17 of 20 shoppers finished in under 30 seconds.",
    whatChanges:
      "One address field that suggests full addresses as the shopper types, with the form still available.",
    metric: "Addresses finished in under 30 seconds: from 42% to 80%.",
    guardrails: "Parcels returned for a wrong address: below 1%.",
    rollback: "Roll back if returned parcels go above 1%.",
    approach:
      "Call the address lookup provider from the api, never from the browser; keep the old form behind a flag for 30 days.",
  }),
  [artifactIds.typoSearch]: brief({
    title: "Typo-tolerant search",
    seen: 'A search with a small typo, such as "snaekers", returns nothing, and the shopper leaves.',
    problem: "18% of searches return no results; most of them have a typo.",
    who: "Shoppers who use the search box.",
    signal: "searches with a typo show the products the shopper meant.",
    test: "Look at 640 zero-result searches from last week; confirms if more than 200 are a typo of a product we sell.",
    evidenceRead:
      "640 zero-result searches: 256 were a typo of a product we sell.",
    whatChanges:
      "Search corrects small typos and says which word it searched for, with a link to the original search.",
    metric: "Searches with no results: from 18% to 9%.",
    guardrails: "Corrected searches that the shopper undoes: at most 5%.",
    rollback: "Roll back if more than 5% of corrections are undone.",
    acceptance:
      "MUST correct one or two wrong letters. MUST show the word it searched for. MUST NOT correct brand names in the brand list.",
    approach:
      "Fuzzy matching in the api's search endpoint, with the brand list as an exception, before the query reaches the index.",
    services: "api",
  }),
  [artifactIds.freeShippingBar]: brief({
    title: "Free shipping progress bar",
    seen: "Shoppers do not know how far their cart is from free shipping, so they pay for shipping on small orders.",
    problem: "7 of 10 shoppers did not know the free shipping threshold.",
    who: "Shoppers with a cart below the free shipping threshold.",
    signal: "more orders reach the free shipping threshold.",
    test: "Interviews with 10 shoppers; confirms if 5 of 10 do not know the free shipping threshold.",
    evidenceRead: "Interviews with 10 shoppers: 7 did not know the threshold.",
    whatChanges:
      "A bar in the cart that shows how much is left for free shipping.",
    metric: "Orders above the free shipping threshold: from 18% to 25%.",
    guardrails: "Complaints about the shipping amount: at most 3 a week.",
    measured:
      "29% of orders reached the threshold, against 18% before. Complaints about the amount: 1 a week.",
    ownReading: "Passed the 25% goal and held.",
    outcome: "confirmed",
    reading:
      "Seeing the free shipping bar made more shoppers add one more item than the banner at the top of the store did. The effect showed in the second week and held.",
    learned: "The bar stays in the cart for every shopper.",
    nextBets:
      "Show the same bar for loyalty points. Remove the free shipping banner.",
  }),
  [artifactIds.reorderReminder]: brief({
    title: "Reorder reminders for everyday items",
    seen: "Shoppers who buy coffee or pet food every month forget to reorder and buy it somewhere else.",
    problem:
      "Repeat orders of everyday items fall 30% in months without an email from us.",
    who: "Shoppers who bought the same everyday item at least twice.",
    signal: "more shoppers reorder their everyday items every month.",
    evidenceRead:
      "Order history: repeat orders fall 30% in months without an email.",
    whatChanges:
      "A push on the day the item usually runs out, with a one-tap reorder.",
    metric: "Shoppers who reorder every month: from 41% to 48%.",
    guardrails: "Push unsubscribes: at most 1%.",
    services: "api",
    measured:
      "Shoppers who reorder every month: from 41% to 44%. The push-opened event did not arrive for 12 days.",
    ownReading: "Cannot conclude: the signal was missing.",
    outcome: "inconclusive",
    reading:
      "The signal was missing for 12 days and the effect, if there is one, is small. We cannot say the reminder works.",
    learned: "The reminder stays, but does not become the default.",
    nextBets: "Check the event before launching (a new guardrail).",
  }),
  [artifactIds.invoices]: brief({
    title: "Downloadable invoices",
    seen: "Business customers email support every month for an invoice of each order, to file their expenses.",
    problem: "1,200 invoice requests by email last year.",
    who: "Business customers, every month.",
    signal: "invoice requests to support almost disappear.",
    evidenceRead:
      "Support: 1,200 requests last year, 70% from business customers.",
    whatChanges:
      "An invoice PDF on every order page, with the company's tax details.",
    metric: "Invoice requests to support: −90% in a month.",
    guardrails: "Invoices that differ from the order total: zero.",
    rollback: "Take the PDF down if one invoice differs from its order.",
    acceptance:
      "MUST cover orders with several shipments. MUST show partial refunds as a separate line.",
    risks: "Shows billing data: engineering review required.",
  }),
  [artifactIds.doubledCart]: brief({
    title: "Cart quantities double after sign-in",
    seen: "After signing in, some shoppers find every item in their cart twice.",
  }),
  [artifactIds.onePageCheckout]: brief({
    title: "One-page checkout",
    seen: "Checkout takes four pages; half the shoppers who reach the second page do not finish.",
    problem: "Half the shoppers who start checkout leave before paying.",
    who: "Shoppers who start checkout.",
    belief:
      "putting address, shipping and payment on one page helps more shoppers finish checkout.",
    signal: "more shoppers finish checkout in the same session.",
    risk: "that a single page is easier to complete on mobile, even with all the fields visible.",
    test: "One-page prototype tested with 20 shoppers; confirms if 12 of 20 finish on their own.",
    evidenceRead: "Test with 20 shoppers: 16 finished checkout on their own.",
    divergence:
      "Both reviewers favor building. Engineering wants to keep the existing payment integration.",
    rationale:
      "The prototype passed. Keep the existing checkout available until the completion signal holds in production.",
    whatChanges:
      "Address, shipping and payment on one page, with the cart summary always visible.",
    metric: "Checkouts finished in the same session: from 38% to 55%.",
    guardrails: "Failed payments: at most 2%.",
    rollback: "Roll back if failed payments go above 2%.",
    acceptance:
      "MUST accept cards and wallets. MUST let the shopper change the cart on the same page. MUST NOT store card numbers.",
    experiment:
      "Use the checkout flag to expose the new page to 10%, 50% then 100% of new checkout sessions if the signal holds.",
    approach:
      "Reuse the api's shipping and payment endpoints. Render one page in web and keep the old flow behind the checkout flag.",
    services: "api, web",
    risks: "Touches payments: engineering review required.",
  }),
  [artifactIds.videoShopping]: brief({
    title: "Video calls with a store expert",
    seen: "Shoppers buying expensive items ask long questions by email and wait a day for an answer.",
    problem:
      "60% of questions about items over $500 take more than a day to answer.",
    who: "Shoppers looking at items over $500.",
    belief:
      "offering a short video call with a store expert makes shoppers buy expensive items sooner.",
    signal: "more expensive items bought on the day of the first question.",
    test: "A call offer shown to 12 shoppers who asked a question; confirms if 6 of 12 book a call.",
    verdictLine: "stop",
    evidenceRead:
      "The test did not confirm the assumption: 2 of 12 shoppers booked a call. We expected 6.",
    divergence:
      "Product and engineering agree to stop. Most said they would rather read answers than talk.",
    decision: "stop",
    rationale:
      "Shoppers want answers they can read at their own pace, not a call. It would change if the call could start from a product page in one tap.",
  }),
  [artifactIds.giftWrap]: brief({
    title: "Gift wrapping at checkout",
    seen: "Shoppers email support to ask for gift wrapping and a note; there is no option for it.",
  }),
  [artifactIds.offerTiming]: brief({
    title: "Send offers when shoppers usually browse",
    seen: "Offer notifications go out at 6 a.m. and almost nobody opens them.",
    problem: "Only 8% of offer notifications are opened.",
    signal: "the open rate of offer notifications doubles.",
    risk: "that each shopper's browsing time is stable enough to predict.",
  }),
  [artifactIds.installments]: brief({
    title: "Pay in installments at checkout",
    seen: "Shoppers leave expensive carts when the full price is due at once.",
    problem: "35% of carts over $300 are abandoned on the payment step.",
    who: "Shoppers with a cart over $300.",
    signal: "more carts over $300 end in an order the same day.",
    test: "Prototype with installments for 10 shoppers; confirms if 6 of 10 finish the purchase.",
    evidenceRead:
      "The test confirmed it: 8 of 10 shoppers finished the purchase in the prototype. We expected 6.",
    rationale:
      "8 of 10 shoppers finished the purchase in the prototype; we expected 6. It would change if the payment provider charged a fee per installment order.",
  }),
  [artifactIds.editOrder]: brief({
    title: "Edit an order before it ships",
    seen: "Shoppers cannot change the address or an item after paying, so they ask support to cancel and order again.",
    whatChanges:
      "Shoppers change the address or items of an order until it is packed.",
    risks: "Touches payments and addresses: engineering review required.",
  }),
  [artifactIds.pointsBalance]: brief({
    title: "Loyalty points on the home page",
    seen: "Members do not follow their points; they only see them at checkout.",
    problem: "Only 22% of members opened the points page last quarter.",
    who: "Members of the loyalty program.",
    belief:
      "a points balance on the home page makes members order again sooner.",
    signal: "more members place a second order within 30 days.",
    test: "Prototype with the balance shown to 10 members; confirms if 6 of 10 can say their balance without help.",
    evidenceRead:
      "The test confirmed it: 8 of 10 said their balance without help.",
    whatChanges:
      "A card on the home page with the points balance and what it is worth.",
    metric: "Members with a second order within 30 days: from 26% to 32%.",
    approach:
      "Reuse the points calculation from checkout in the api; a new card on the web home page.",
  }),
  [artifactIds.orderExport]: brief({
    title: "Export order history as CSV",
    seen: "Business customers copy their orders into a spreadsheet by hand.",
    whatChanges: "A button exports the filtered orders to CSV.",
    services: "api, web",
  }),
  [artifactIds.passkeySignIn]: brief({
    title: "Passkey sign-in falls back to the password",
    seen: "On Safari, passkey sign-in falls back to the password in 1 of every 20 attempts.",
    fixPlan: {
      cause:
        "The sign-in page sends a new passkey challenge when the tab regains focus, which cancels the one Safari is showing.",
      fix: "Keep one challenge per sign-in attempt and reuse it when the tab regains focus.",
      metric: "Passkey sign-in errors; below 0.5% in 3 days.",
      rollback: "Revert the web deploy.",
      services: "web",
      "risk-flags": "Touches sign-in: engineering review required.",
    },
  }),
};

export const briefOf = (artifact: string): Brief =>
  briefs[artifact] ?? brief({ title: "New idea", seen: "" });

/** What the demo's AI writes in a round: the brief's content, or one built from the idea's own inputs. */
export const writer =
  (known: (artifact: string) => Brief | undefined): Writer =>
  ({ artifact, run, step, number }) => {
    const found = known(artifact.id);
    if (found !== undefined) {
      const values = contentFor(run.flow.id, step.id, found);
      return {
        values:
          number > 1 && "appetite" in values
            ? { ...values, appetite: "1 week, signed-in shoppers only" }
            : values,
      };
    }
    const register = artifact.runs
      .find((r) => r.flow.id === "idea")
      ?.steps.find((s) => s.id === "register")
      ?.versions.at(-1);
    const input = (field: string) =>
      String(register?.inputs.find((i) => i.field === field)?.value ?? "");
    const title = input("title") || "New idea";
    const seen = input("seen") || title;
    return {
      values: contentFor(
        run.flow.id,
        step.id,
        brief({
          title,
          seen,
          problem: seen,
          who: input("who") || "To be defined with the team.",
          evidence: `${input("evidence") || "No evidence yet."} Strength: ${input("evidence-strength") || "opinion"}.`,
        }),
      ),
    };
  };

export const write: Writer = writer((a) => briefs[a]);

/** Builds the demo's world from a base time; every date is minutes before it. */
export function demoArtifacts(baseMs: number): DemoArtifact[] {
  const b = builders(baseMs, briefOf);
  const { at, version, step, round, run } = b;

  const artifacts: DemoArtifact[] = [
    // Defining: leo is the one missing on the register form; the others' inputs stay hidden.
    {
      id: id(3),
      createdBy: "maya",
      createdAt: at(day),
      runs: [
        run(3, 1, "idea", "maya", day, null, [
          step("register", "open", [
            version(id(3), "idea", "register", 1, {
              ai: false,
              inputs: [
                {
                  person: "maya",
                  field: "title",
                  value: "Size guide on product pages",
                },
                {
                  person: "maya",
                  field: "seen",
                  value: briefOf(id(3)).seen,
                },
                {
                  person: "maya",
                  field: "who",
                  value:
                    "Shoppers buying clothes and shoes for the first time.",
                },
                {
                  person: "sam",
                  field: "title",
                  value: "Which size fits me",
                },
                {
                  person: "sam",
                  field: "seen",
                  value:
                    'Half of the returns in apparel say "wrong size" as the reason.',
                },
                {
                  person: "sam",
                  field: "who",
                  value: "Apparel shoppers, about 40% of all orders.",
                },
              ],
            }),
          ]),
        ]),
      ],
    },
    // Defining: a bet card on its second version, with a question AI added.
    {
      id: id(2),
      createdBy: "maya",
      createdAt: at(2 * day),
      runs: [
        run(2, 1, "idea", "maya", 2 * day, null, [
          b.registerDone(2, "maya", 2 * day),
          step("frame", "open", [
            version(id(2), "idea", "frame", 1, {
              values: {
                ...contentFor("idea", "frame", briefOf(id(2))),
                appetite: "6 weeks",
              },
              comments: [
                {
                  person: "maya",
                  field: "appetite",
                  text: "Six weeks is a lot to test an alert. Does it fit in two?",
                  minutes: 1500,
                },
              ],
              reactions: [
                { person: "maya", reaction: "request-revision", minutes: 1490 },
              ],
            }),
            version(id(2), "idea", "frame", 2, {
              values: {
                ...contentFor("idea", "frame", briefOf(id(2))),
                appetite: "2 weeks, only the 100 best-selling products",
              },
              added: [
                {
                  name: "preferred-channel",
                  component: "text",
                  props: {
                    label:
                      "Which channel do shoppers prefer for alerts: email, push or SMS?",
                  },
                  readOnly: false,
                  required: false,
                },
              ],
              comments: [
                {
                  person: "sam",
                  field: "riskiest-assumption",
                  text: "Do we have push consent from most of these shoppers? If not, the test gets smaller.",
                  minutes: 60,
                },
              ],
            }),
          ]),
        ]),
      ],
    },
    // Defining: Maya gave a verdict; Leo has not.
    {
      id: id(1),
      createdBy: "leo",
      createdAt: at(12 * day),
      runs: [
        b.ideaDone(1, "leo", 12 * day),
        run(1, 2, "bet", "leo", 5 * day, null, [
          step("evidence", "open", [
            version(id(1), "bet", "evidence", 1, {
              inputs: [
                {
                  person: "maya",
                  field: "observed",
                  value:
                    "7 of 8 read the delivery estimate without help. One mixed up the shipping date with the delivery date.",
                },
                { person: "maya", field: "verdict", value: "build" },
              ],
              reactions: [
                {
                  person: "maya",
                  minutes: 4 * day,
                  snapshot: { verdict: "build" },
                },
              ],
            }),
          ]),
        ]),
      ],
    },
    // Defining: AI preparing the cheapest test.
    {
      id: id(14),
      createdBy: "maya",
      createdAt: at(3 * day),
      runs: [
        b.ideaDone(14, "maya", 3 * day),
        run(14, 2, "bet", "maya", 10, null, [
          step("evidence", "writing", [], round(2, { runner: "runner-2" })),
        ]),
      ],
    },
    // Defining: AI writing the first bet card.
    {
      id: id(13),
      createdBy: "maya",
      createdAt: at(30),
      runs: [
        run(13, 1, "idea", "maya", 30, null, [
          b.registerDone(13, "maya", 30),
          step("frame", "writing", [], round(1, { runner: "runner-2" })),
        ]),
      ],
    },
    // Decided: the bet said build; nobody started the change yet.
    {
      id: id(15),
      createdBy: "leo",
      createdAt: at(15 * day),
      runs: [
        b.ideaDone(15, "leo", 15 * day),
        b.betDone(15, 4 * day, {
          end: day,
          verdicts: [
            {
              person: "leo",
              observed: "8 of 10 finished the purchase in the prototype.",
            },
            {
              person: "sam",
              observed:
                "The payment provider already supports installments; only the screen is missing.",
            },
          ],
        }),
      ],
    },
    // Building: a spec waiting for leo.
    {
      id: id(4),
      createdBy: "maya",
      createdAt: at(27 * day),
      runs: [
        b.ideaDone(4, "maya", 27 * day),
        b.betDone(4, 20 * day, { end: 7 * day }),
        run(4, 3, "change", "maya", 6 * day, null, [
          step("spec", "open", [
            version(id(4), "change", "spec", 1, {
              reactions: [{ person: "sam", minutes: 300 }],
              comments: [
                {
                  person: "sam",
                  field: "guardrails",
                  text: "Do guest orders go through the same fraud check? If not, chargebacks will go past five a week fast.",
                  minutes: 320,
                },
              ],
            }),
          ]),
        ]),
      ],
    },
    // Building: AI writing the plan, second attempt.
    {
      id: id(5),
      createdBy: "sam",
      createdAt: at(36 * day),
      runs: [
        b.ideaDone(5, "sam", 36 * day),
        b.betDone(5, 33 * day, {
          end: 25 * day,
          verdicts: [
            {
              person: "sam",
              observed:
                "Autocomplete with 20 shoppers: 17 finished in under 30 seconds.",
            },
            {
              person: "maya",
              observed:
                "The 3 who did not had addresses the provider does not know.",
            },
          ],
        }),
        run(5, 3, "change", "sam", 4 * day, null, [
          step("spec", "finished", [
            version(id(5), "change", "spec", 1, {
              reactions: [
                { person: "maya", minutes: day + 30 },
                { person: "sam", minutes: day + 20 },
              ],
            }),
          ]),
          step("plan", "writing", [], round(3, { attempt: 2 })),
        ]),
      ],
    },
    // Building: the execution is validating again (executions.ts).
    {
      id: id(6),
      createdBy: "sam",
      createdAt: at(20 * day),
      runs: [
        b.ideaDone(6, "sam", 20 * day),
        b.betDone(6, 18 * day, {
          end: 16 * day,
          verdicts: [
            {
              person: "leo",
              observed: "256 of 640 zero-result searches were a typo.",
            },
            {
              person: "sam",
              observed: "The search index already supports fuzzy matching.",
            },
          ],
        }),
        b.changeDone(6, 900, { end: 500, owner: "leo" }),
      ],
    },
    // Building: the execution stopped at its limit.
    {
      id: id(9),
      createdBy: "maya",
      createdAt: at(35 * day),
      runs: [
        b.ideaDone(9, "maya", 35 * day),
        b.betDone(9, 30 * day, { end: 27 * day }),
        b.changeDone(9, 5 * day, { end: 4 * day }),
      ],
    },
    // Building: the execution needs a decision.
    {
      id: id(16),
      createdBy: "sam",
      createdAt: at(25 * day),
      runs: [
        b.ideaDone(16, "sam", 25 * day),
        b.betDone(16, 22 * day, { end: 19 * day }),
        b.changeDone(16, 4 * day, { end: 3 * day }),
      ],
    },
    // Building: the merge stopped halfway (executions.ts).
    {
      id: artifactIds.orderExport,
      createdBy: "leo",
      createdAt: at(12 * day),
      runs: [
        b.ideaDone(19, "leo", 12 * day),
        b.betDone(19, 10 * day, { end: 8 * day }),
        b.changeDone(19, 4 * day, { end: 2 * day }),
      ],
    },
    // Live: merged, rolling out in production (extras).
    {
      id: id(11),
      createdBy: "leo",
      createdAt: at(60 * day),
      runs: [
        b.ideaDone(11, "leo", 60 * day),
        b.betDone(11, 57 * day, {
          end: 54 * day,
          verdicts: [
            {
              person: "leo",
              observed: "16 of 20 finished checkout on their own.",
            },
            {
              person: "sam",
              observed:
                "Payments already go through the same provider; the risk is the page.",
            },
          ],
        }),
        b.changeDone(11, 50 * day, { end: 45 * day, owner: "leo" }),
      ],
    },
    // Learned, confirmed.
    {
      id: id(7),
      createdBy: "maya",
      createdAt: at(65 * day),
      runs: [
        b.ideaDone(7, "maya", 65 * day),
        b.betDone(7, 62 * day, {
          end: 58 * day,
          verdicts: [
            {
              person: "maya",
              observed: "7 of 10 did not know the free shipping threshold.",
            },
            {
              person: "sam",
              observed: "The cart already knows the threshold.",
            },
          ],
        }),
        b.changeDone(7, 56 * day, { end: 52 * day, owner: "maya" }),
        b.learningDone(7, "maya", 20 * day, 14 * day),
      ],
    },
    // Learned, inconclusive.
    {
      id: id(8),
      createdBy: "maya",
      createdAt: at(70 * day),
      runs: [
        b.ideaDone(8, "maya", 70 * day),
        b.betDone(8, 68 * day, { end: 64 * day }),
        b.changeDone(8, 63 * day, { end: 60 * day }),
        b.learningDone(8, "maya", 45 * day, 42 * day),
      ],
    },
    // Stopped at the decision.
    {
      id: id(12),
      createdBy: "maya",
      createdAt: at(29 * day),
      runs: [
        b.ideaDone(12, "maya", 29 * day),
        b.betDone(12, 25 * day, {
          end: 20 * day,
          verdict: "stop",
          verdicts: [
            {
              person: "maya",
              observed: "2 of 12 booked a call; we expected 6.",
            },
            {
              person: "leo",
              observed: "Most said they would rather read answers than talk.",
            },
          ],
        }),
      ],
    },
    // Building: the plan was just approved; the execution starts soon (executions.ts).
    {
      id: id(18),
      createdBy: "maya",
      createdAt: at(18 * day),
      runs: [
        b.ideaDone(18, "maya", 18 * day),
        b.betDone(18, 15 * day, {
          end: 11 * day,
          verdicts: [
            {
              person: "maya",
              observed: "8 of 10 said their balance without help.",
            },
            {
              person: "sam",
              observed: "The points calculation already exists for checkout.",
            },
          ],
        }),
        b.changeDone(18, 2 * day, { end: 2, owner: "maya" }),
      ],
    },
    // Quick fix in progress: its plan round failed.
    {
      id: id(10),
      createdBy: "sam",
      createdAt: at(200),
      runs: [
        run(10, 1, "fix", "sam", 200, null, [
          step("describe", "finished", [
            version(id(10), "fix", "describe", 1, {
              ai: false,
              inputs: [
                {
                  person: "sam",
                  field: "title",
                  value: "Cart quantities double after sign-in",
                },
                {
                  person: "sam",
                  field: "what-happens",
                  value:
                    "Items added as a guest show twice the quantity after signing in. The cart should keep the quantities the shopper chose.",
                },
                {
                  person: "sam",
                  field: "where",
                  value:
                    "api, cart merge on sign-in. Reproduces with the test account 0042.",
                },
                {
                  person: "sam",
                  field: "metric",
                  value: "Carts with doubled quantities: 37 today.",
                },
              ],
              reactions: [
                {
                  person: "sam",
                  minutes: 190,
                  snapshot: { title: "Cart quantities double after sign-in" },
                },
              ],
            }),
          ]),
          step(
            "plan",
            "failed",
            [],
            round(185, {
              attempt: 3,
              fails: true,
              problems: [
                'fields.json: the required field "cause" came back empty',
              ],
            }),
          ),
        ]),
      ],
    },
    // Quick fix finished; its execution merged (executions.ts).
    {
      id: id(17),
      createdBy: "maya",
      createdAt: at(8 * day),
      runs: [
        run(17, 1, "fix", "maya", 8 * day, 6 * day, [
          step("describe", "finished", [
            version(id(17), "fix", "describe", 1, {
              ai: false,
              inputs: [
                {
                  person: "maya",
                  field: "title",
                  value: "Passkey sign-in falls back to the password",
                },
                {
                  person: "maya",
                  field: "what-happens",
                  value:
                    "On Safari, passkey sign-in falls back to the password in 1 of every 20 attempts.",
                },
                {
                  person: "maya",
                  field: "metric",
                  value: "Passkey sign-in errors: 4.8% today.",
                },
              ],
              reactions: [{ person: "maya", minutes: 8 * day - 30 }],
            }),
          ]),
          step("plan", "finished", [
            version(id(17), "fix", "plan", 1, {
              reactions: [{ person: "sam", minutes: 6 * day }],
            }),
          ]),
        ]),
      ],
    },
  ];
  return artifacts.toSorted((x, y) => y.createdAt.localeCompare(x.createdAt));
}
