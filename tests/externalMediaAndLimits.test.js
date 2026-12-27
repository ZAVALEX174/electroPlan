"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const EPExternalMedia = require("../js/externalMedia.js");
const EPCatalog = require("../js/catalog.js");
const EPProjectFile = require("../js/projectFile.js");
const EPPriceCheckUi = require("../js/priceCheckUi.js");

test("SEC-007: внешние http(s)-фото блокируются по умолчанию и разрешаются только после setAllowed(true)", () => {
  EPExternalMedia.reset();
  assert.equal(EPExternalMedia.isAllowed(), false);
  assert.equal(EPExternalMedia.isExternalUrl("https://example.invalid/a.jpg"), true);
  assert.equal(EPExternalMedia.isExternalUrl("http://example.invalid/a.jpg"), true);
  assert.equal(EPExternalMedia.isExternalUrl("//example.invalid/a.jpg"), true);
  assert.equal(EPExternalMedia.isExternalUrl("img/catalog/30004.jpg"), false);
  assert.equal(EPExternalMedia.isExternalUrl("./img/catalog/30004.jpg"), false);
  assert.equal(EPExternalMedia.isExternalUrl("data:image/png;base64,AAA"), false);

  const extOnly = { previewImageUrl: "https://example.invalid/p.jpg", imageUrl: "https://example.invalid/d.jpg" };
  const mixed = { previewImageUrl: "img/catalog/local.jpg", imageUrl: "https://example.invalid/d.jpg" };

  assert.equal(EPCatalog.productImage(extOnly, { allowExternal: false }), "");
  assert.equal(EPCatalog.productImage(extOnly, { detail: true, allowExternal: false }), "");
  assert.equal(EPCatalog.productImage(mixed, { detail: true, allowExternal: false }), "img/catalog/local.jpg");
  assert.equal(EPExternalMedia.countExternalInProducts([extOnly, mixed]), 1);

  EPExternalMedia.setAllowed(true);
  assert.equal(EPCatalog.productImage(extOnly, { allowExternal: false }), "https://example.invalid/p.jpg");
  assert.equal(EPCatalog.productImage(extOnly, { detail: true, allowExternal: false }), "https://example.invalid/d.jpg");
  EPExternalMedia.reset();
});

test("SEC-014: sanitizeSvgText и sanitizeSvgDataUrl вырезают script, foreignObject, on*-обработчики, внешние href и ENTITY", () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
    <script>alert(2)</script>
    <foreignObject><body>bad</body></foreignObject>
    <image href="https://example.invalid/track.png" xlink:href="http://example.invalid/track2.png"/>
    <rect width="10" height="10" style="fill:url(https://example.invalid/bg.png)" onclick="x()"/>
    <use href="#localShape"/>
  </svg>`;
  const clean = EPExternalMedia.sanitizeSvgText(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /<foreignObject/i);
  assert.doesNotMatch(clean, /\bonload=/i);
  assert.doesNotMatch(clean, /\bonclick=/i);
  assert.doesNotMatch(clean, /example\.invalid/i);
  assert.match(clean, /href="#localShape"/, "локальная ссылка внутри SVG сохранена");

  const dataUrl = "data:image/svg+xml;base64," + Buffer.from(dirty, "utf8").toString("base64");
  const cleanUrl = EPExternalMedia.sanitizeSvgDataUrl(dataUrl);
  assert.match(cleanUrl, /^data:image\/svg\+xml;base64,/);
  const decoded = Buffer.from(cleanUrl.split(",")[1], "base64").toString("utf8");
  assert.doesNotMatch(decoded, /example\.invalid|<script/i);

  assert.throws(
    () => EPExternalMedia.sanitizeSvgText('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>'),
    /ENTITY/
  );
});

test("SEC-015: лимиты размера проекта и прайса заданы и разумны", () => {
  assert.equal(EPProjectFile.MAX_PROJECT_BYTES, 50 * 1024 * 1024);
  assert.equal(EPPriceCheckUi.MAX_PRICE_BYTES, 30 * 1024 * 1024);
  assert.equal(EPPriceCheckUi.MAX_PRICE_ROWS, 100000);
});

test("SEC-007/014 (край): импорт .electroplan.json отклоняет внешние URL в plan/floors[].plan и очищает SVG в plan и prefs", () => {
  const wrap = (project, prefs = {}) => JSON.stringify(EPProjectFile.build(project, prefs, []));
  assert.equal(EPProjectFile.parse(wrap({ plan: "https://example.invalid/track.png" })).ok, false);
  assert.equal(EPProjectFile.parse(wrap({ floors: [{ id: "f1", plan: "https://example.invalid/f.png" }] })).ok, false);

  const dirtySvg = "data:image/svg+xml;base64," + Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><image href="https://example.invalid/t.png"/><rect width="5" height="5"/></svg>',
    "utf8"
  ).toString("base64");
  const parsed = EPProjectFile.parse(wrap(
    { plan: dirtySvg, floors: [{ id: "f1", plan: dirtySvg }] },
    { companyLogo: dirtySvg, companySignature: "https://example.invalid/sig.png" }
  ));
  assert.equal(parsed.ok, true);
  for (const b64Url of [parsed.project.plan, parsed.project.floors[0].plan, parsed.prefs.companyLogo]) {
    const xml = Buffer.from(b64Url.split(",")[1], "base64").toString("utf8");
    assert.doesNotMatch(xml, /<script|example\.invalid/i);
    assert.match(xml, /<rect/);
  }
  assert.equal(parsed.prefs.companySignature, undefined, "внешний URL подписи отброшен при импорте");
});
