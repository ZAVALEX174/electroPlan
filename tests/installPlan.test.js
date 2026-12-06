const test = require("node:test");
const assert = require("node:assert/strict");
const labels = require("../js/planLabels.js");
const installPlan = require("../js/installPlan.js");

const spec = {
  imageUrl: "data:image/png;base64,",
  natW: 1000, natH: 500, canvasX: 80, canvasY: 40, canvasW: 1000, canvasH: 500,
  posts: [{ number: 12, x: 220, y: 170 }, { number: 35, x: 580, y: 290 },
    { number: 48, x: 940, y: 405 }],
  rooms: [{ name: "Контур", polygon: [{ x: 100, y: 60 }, { x: 580, y: 290 }, { x: 100, y: 480 }] }]
};
const approximate = (found, expected) => assert.ok(Math.abs(found - expected) < 1e-8, `${found} ≠ ${expected}`);

test("A4: шов двух частей повторяет пост с тем же номером и сохраняет положение всех слоёв", () => {
  const overview = labels.layout({ ...spec, maxWidthMm: 182, maxHeightMm: 200 });
  const a = installPlan.crop(overview, 0, 0, 59, 100);
  const b = installPlan.crop(overview, 41, 0, 100, 100);
  assert.deepEqual(a.badges.map(mark => Number(mark.number)), [12, 35]);
  assert.deepEqual(b.badges.map(mark => Number(mark.number)), [35, 48]);
  for (const tile of [a, b]) {
    const post = tile.badges.find(mark => mark.number === "35");
    const vertex = tile.rooms[0].polygon[1];
    approximate((post.left - tile.image.left) / tile.image.width, 0.5);
    approximate((post.top - tile.image.top) / tile.image.height, 0.5);
    approximate(vertex.left, post.left);
    approximate(vertex.top, post.top);
    assert.ok(tile.widthMm * tile.image.width > overview.widthMm * overview.image.width);
  }
  assert.equal(installPlan.fragmentFrames({ aspectPct: 250 }, 2)[1][0], "Снизу");
});

test("A4: четыре части покрывают весь план даже без подложки и при повороте холста", () => {
  const overview = labels.layout({ ...spec, imageUrl: null, worldAngle: 90 });
  const numbers = installPlan.fragmentFrames(overview, 4)
    .flatMap(([, ...box]) => installPlan.crop(overview, ...box).badges.map(mark => Number(mark.number)));
  assert.deepEqual([...new Set(numbers)].sort((a, b) => a - b), [12, 35, 48]);
  const html = installPlan.buildHtml({ ...spec, imageUrl: null }, 4, labels);
  assert.equal((html.match(/<section/g) || []).length, 5);
  assert.doesNotMatch(html, /<img/);
  const old = installPlan.buildHtml(spec, undefined, labels);
  assert.doesNotMatch(old, /break-after:page/);
});
