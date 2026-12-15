const assert = require("node:assert/strict");
const { test } = require("node:test");

const { wrapCaptionText } = require("../controllers/export");

test("keeps caption lines within the defined width and wraps long words", () => {
  assert.equal(wrapCaptionText("Short caption", 1280), "Short caption");
  assert.equal(wrapCaptionText("WWWW", 168), "WWW\nW");
});

test("wraps long captions at word boundaries when possible", () => {
  assert.equal(wrapCaptionText("hello there", 168), "hello\nthere");
});
