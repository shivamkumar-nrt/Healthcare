import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const supportDir = import.meta.dirname;
const frontendSrc = path.resolve(supportDir, "../../../..");

test("tenant support pages call live ticket and knowledge base services", () => {
  const ticketsSource = fs.readFileSync(
    path.join(supportDir, "TenantTicketsPage.tsx"),
    "utf8",
  );
  const createSource = fs.readFileSync(
    path.join(supportDir, "TenantCreateTicketPage.tsx"),
    "utf8",
  );
  const viewSource = fs.readFileSync(
    path.join(supportDir, "TenantViewTicketPage.tsx"),
    "utf8",
  );
  const kbSource = fs.readFileSync(
    path.join(supportDir, "TenantKnowledgeBasePage.tsx"),
    "utf8",
  );
  const articleSource = fs.readFileSync(
    path.join(supportDir, "TenantViewArticlePage.tsx"),
    "utf8",
  );

  assert.match(ticketsSource, /supportTicketsService\s*\.\s*getTickets\(/);
  assert.match(ticketsSource, /supportTicketsService\s*\.\s*exportTickets\(/);
  assert.match(createSource, /zodResolver\(ticketSchema\)/);
  assert.match(createSource, /supportTicketsService\s*\.\s*createTicket\(/);
  assert.match(viewSource, /supportTicketsService\s*\.\s*getTicketById\(/);
  assert.match(viewSource, /supportTicketsService\s*\.\s*createMessage\(/);
  assert.match(viewSource, /createSupportTicketSocket\(/);
  assert.match(viewSource, /type:\s*"subscribe",\s*ticketId:\s*id/);
  assert.match(viewSource, /ticket\.message\.created/);
  assert.match(viewSource, /window\.setInterval/);
  assert.match(viewSource, /isTenantAuthoredMessage/);
  assert.doesNotMatch(
    viewSource,
    /msg\.authorUserId === ticket\.requesterUserId \|\| !msg\.authorEmail/,
  );
  assert.doesNotMatch(viewSource, /Internal note/);
  assert.match(kbSource, /knowledgeBaseService\s*\.\s*getArticles\(/);
  assert.match(articleSource, /knowledgeBaseService\s*\.\s*getArticleById\(/);
  assert.match(articleSource, /knowledgeBaseService\s*\.\s*submitFeedback\(/);

  for (const source of [
    ticketsSource,
    createSource,
    viewSource,
    kbSource,
    articleSource,
  ]) {
    assert.doesNotMatch(
      source,
      /mockTickets|mockArticles|const articles: Article\[\]/,
    );
    assert.doesNotMatch(
      source,
      /Tickets exported!|Message sent!|Ticket TKT-1009 created/,
    );
  }
});

test("support and knowledge base services use relative proxy endpoints", () => {
  const supportService = fs.readFileSync(
    path.join(frontendSrc, "services", "support-tickets.service.ts"),
    "utf8",
  );
  const knowledgeService = fs.readFileSync(
    path.join(frontendSrc, "services", "knowledge-base.service.ts"),
    "utf8",
  );

  assert.match(supportService, /ApiEndpoints\.SupportTickets\.Export/);
  assert.match(
    supportService,
    /ApiEndpoints\.SupportTickets\.Messages\(ticketId\)/,
  );
  assert.match(supportService, /\/ws\/support-tickets/);
  assert.match(knowledgeService, /ApiEndpoints\.KnowledgeBase\.Feedback\(id\)/);
  assert.doesNotMatch(`${supportService}\n${knowledgeService}`, /https?:\/\//);
});

test("admin support ticket view uses realtime chat messages", () => {
  const adminViewSource = fs.readFileSync(
    path.join(
      frontendSrc,
      "components",
      "admin",
      "pages",
      "support",
      "ViewTicket.tsx",
    ),
    "utf8",
  );

  assert.match(adminViewSource, /createSupportTicketSocket\(/);
  assert.match(adminViewSource, /type:\s*"subscribe",\s*ticketId:\s*id/);
  assert.match(adminViewSource, /ticket\.message\.created/);
  assert.match(adminViewSource, /window\.setInterval/);
  assert.match(adminViewSource, /isAdminAuthoredMessage/);
  assert.match(adminViewSource, /messagesEndRef/);
  assert.match(adminViewSource, /Shift\+Enter for new line/);
  assert.match(adminViewSource, /Internal/);
});
