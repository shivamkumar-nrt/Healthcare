import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildUploadQueue,
  stageDocument,
  summariseStagedUploads,
  unstageDocument,
  updateStagedDocument,
  uploadStagedDocuments,
  type StagedFile,
  type StagedStaffDocument,
} from "./staff-staged-documents.helpers";

const pdf = (name: string, size = 1024): StagedFile => ({
  name,
  type: "application/pdf",
  size,
});

describe("staging a new member's documents", () => {
  test("refuses a file the edit form would refuse, keeping the list", () => {
    const result = stageDocument<StagedFile>([], {
      id: "a",
      kind: "profile_photograph",
      title: "Photograph",
      file: pdf("cv.pdf"),
    });
    assert.equal(result.error, "Upload a JPG, PNG or WebP image.");
    assert.deepEqual(result.list, []);

    const tooBig = stageDocument<StagedFile>([], {
      id: "b",
      kind: "council_certificate",
      title: "Council",
      file: pdf("big.pdf", 11 * 1024 * 1024),
    });
    assert.equal(tooBig.error, "The file is too large. The limit is 10 MB.");
  });

  test("a single-file kind keeps only the newest choice", () => {
    let list: StagedStaffDocument<StagedFile>[] = [];
    list = stageDocument(list, {
      id: "1",
      kind: "council_certificate",
      title: "Council",
      file: pdf("old.pdf"),
    }).list;
    list = stageDocument(list, {
      id: "2",
      kind: "council_certificate",
      title: "Council",
      file: pdf("new.pdf"),
    }).list;
    assert.deepEqual(
      list.map((item) => [item.id, item.file.name, item.status]),
      [["2", "new.pdf", "pending"]],
    );
  });

  test("a multiple kind keeps every choice, and one can be removed", () => {
    let list: StagedStaffDocument<StagedFile>[] = [];
    for (const id of ["1", "2"]) {
      list = stageDocument(list, {
        id,
        kind: "degree_certificate",
        title: "Degree",
        file: pdf(`${id}.pdf`),
      }).list;
    }
    assert.equal(list.length, 2);
    assert.deepEqual(
      unstageDocument(list, "1").map((item) => item.id),
      ["2"],
    );
  });

  test("the queue skips files already uploaded", () => {
    let list: StagedStaffDocument<StagedFile>[] = [];
    for (const id of ["1", "2"]) {
      list = stageDocument(list, {
        id,
        kind: "training_certificate",
        title: "Training",
        file: pdf(`${id}.pdf`),
      }).list;
    }
    list = updateStagedDocument(list, "1", { status: "uploaded" });
    assert.deepEqual(
      buildUploadQueue(list).map((item) => item.id),
      ["2"],
    );
  });
});

describe("sending staged documents after the member is created", () => {
  const queue: StagedStaffDocument<StagedFile>[] = [
    {
      id: "1",
      kind: "council_certificate",
      title: "Council certificate",
      file: pdf("council.pdf"),
      status: "pending",
    },
    {
      id: "2",
      kind: "degree_certificate",
      title: "Degree certificate",
      file: pdf("degree.pdf"),
      status: "pending",
    },
    {
      id: "3",
      kind: "indemnity_policy",
      title: "Indemnity policy",
      file: pdf("policy.pdf"),
      status: "pending",
    },
  ];

  test("a failure is recorded and the rest still go, without throwing", async () => {
    const sent: string[] = [];
    const statuses: string[] = [];
    const results = await uploadStagedDocuments(
      queue,
      async (kind, file) => {
        sent.push(`${kind}:${file.name}`);
        if (kind === "degree_certificate") throw new Error("Server said no");
        return {};
      },
      (id, patch) => statuses.push(`${id}:${patch.status}`),
    );

    assert.deepEqual(sent, [
      "council_certificate:council.pdf",
      "degree_certificate:degree.pdf",
      "indemnity_policy:policy.pdf",
    ]);
    assert.deepEqual(statuses, [
      "1:uploading",
      "1:uploaded",
      "2:uploading",
      "2:failed",
      "3:uploading",
      "3:uploaded",
    ]);
    assert.deepEqual(
      results.map((result) => [result.id, result.ok, result.error]),
      [
        ["1", true, undefined],
        ["2", false, "Server said no"],
        ["3", true, undefined],
      ],
    );
  });

  test("the summary names each failed document and where to fix it", () => {
    assert.equal(summariseStagedUploads([]), null);
    assert.deepEqual(
      summariseStagedUploads([
        { id: "1", title: "Council", fileName: "c.pdf", ok: true },
        { id: "2", title: "Degree", fileName: "d.pdf", ok: true },
      ]),
      { tone: "success", message: "2 documents uploaded" },
    );

    const failed = summariseStagedUploads([
      { id: "1", title: "Council", fileName: "c.pdf", ok: true },
      {
        id: "2",
        title: "Degree",
        fileName: "d.pdf",
        ok: false,
        error: "Server said no",
      },
    ]);
    assert.equal(failed?.tone, "error");
    assert.equal(
      failed?.message,
      "The staff member was saved, but 1 document did not upload",
    );
    assert.equal(
      failed?.description,
      "Degree (d.pdf): Server said no. Upload it again from the staff member's profile.",
    );
  });
});
