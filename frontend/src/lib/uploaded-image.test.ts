import test from "node:test";
import assert from "node:assert/strict";
import { isSameOriginUpload } from "./uploaded-image";

test("same-origin upload paths skip the optimizer", () => {
  assert.equal(isSameOriginUpload("/public/uploads/a.webp"), true);
  assert.equal(isSameOriginUpload("/api/v1/assets/uploads/a.png"), true);
});

test("remote, protocol-relative, data and empty sources keep the optimizer", () => {
  assert.equal(isSameOriginUpload("https://images.unsplash.com/x.jpg"), false);
  assert.equal(isSameOriginUpload("//cdn.example.com/x.jpg"), false);
  assert.equal(isSameOriginUpload("data:image/svg+xml;base64,AAA"), false);
  assert.equal(isSameOriginUpload(""), false);
  assert.equal(isSameOriginUpload(undefined), false);
});
