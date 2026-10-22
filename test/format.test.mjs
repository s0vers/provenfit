import assert from "node:assert/strict"
import { test } from "node:test"

import { contentDisposition, fileSlug } from "@/lib/format"

test("ASCII names become hyphenated words", () => {
  assert.equal(fileSlug("Acme Corp, Inc."), "Acme-Corp-Inc")
  assert.equal(fileSlug("  Cover   Letter "), "Cover-Letter")
})

test("accented letters are kept", () => {
  assert.equal(fileSlug("José Núñez"), "José-Núñez")
})

test("CJK names are kept", () => {
  assert.equal(fileSlug("山田 太郎"), "山田-太郎")
})

test("the download header carries an ASCII fallback and the real name", () => {
  assert.equal(
    contentDisposition("attachment", "José-Resume.pdf"),
    `attachment; filename="Jos_-Resume.pdf"; filename*=UTF-8''Jos%C3%A9-Resume.pdf`
  )
})
