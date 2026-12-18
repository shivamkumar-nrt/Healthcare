import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("reports page renders AI insights without raw browser transport", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "ReportsPage.tsx"),
    "utf8",
  );

  assert.match(source, /function AiInsightsPanel/);
  assert.match(source, /zodResolver\(aiQuestionSchema\)/);
  assert.match(source, /reportsService\s*\.\s*sendAiMessage/);
  assert.match(source, /AI_REPORT_UNAVAILABLE_MESSAGE/);
  assert.match(source, /function AiMarkdownMessage/);
  assert.match(source, /parseMarkdownInline/);
  assert.match(source, /<AiMarkdownMessage content=\{message\.content\}/);
  assert.match(source, /h-\[calc\(100vh-160px\)\]/);
  assert.match(source, /grid h-full min-h-0/);
  assert.match(source, /flex max-h-\[230px\] min-h-0 flex-col/);
  assert.match(source, /min-h-0 flex-1 overflow-y-auto/);
  assert.match(source, /className="flex-shrink-0 border-t/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(source, /createLocalAiResponse/);
  assert.doesNotMatch(source, /procedureWorkflowService/);
  assert.doesNotMatch(source, /parseProcedureCountDate/);
  assert.doesNotMatch(source, /local-procedure-count/);
  assert.doesNotMatch(source, /local-live-analytics/);
  assert.equal(
    source.includes(
      "Cannot (GET|POST|PUT|PATCH|DELETE) \\/api\\/v1\\/reports\\/",
    ),
    true,
  );
  assert.match(source, /<AiReportBlockView/);
  assert.doesNotMatch(source, /fetch\(|auth_token|document\.cookie/);
});
