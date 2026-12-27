"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const EPProjectFile = require("../js/projectFile.js");
const EPDocRequisites = require("../js/docRequisites.js");
const EPClientBook = require("../js/clientBook.js");

test("SEC-025: buildTransfer оставляет видимые реквизиты и адрес, но убирает скрытые поля, подпись, печать и шаблоны", () => {
  const snapshot = {
    name: "Проект",
    posts: [{ id: "p1", number: 1, x: 10, y: 20, frameId: 1, mechanismIds: [2] }],
    rooms: [{ id: "r1", name: "Кухня" }],
    docHeader: {
      project: "Коттедж Юг",
      addrStreet: "Светлая",
      addrHouse: "10",
      addrFlat: "5",
      addrFloor: "2",
      developer: "Скрытый разработчик",
      developerShow: false,
      number: "EPG-2026-0042",
      date: "2026-12-27",
      customer: {
        values: {
          fio: "Иванов И.И.",
          phone: "+7 999 000-00-00",
          email: "iv@example.test",
          legal: "ООО Вектор",
          address: "Секретный адрес заказчика"
        },
        show: { legal: true, address: false }
      }
    }
  };
  const prefs = {
    myRequisites: {
      values: {
        fio: "Петров П.П.",
        phone: "+7 888 111-22-33",
        email: "me@example.test",
        legal: "ООО ЦентрСвет",
        inn: "7700123456",
        address: "Скрытый адрес исполнителя"
      },
      show: { legal: true, inn: false, address: false }
    },
    companyLogo: "data:image/png;base64,LOGO",
    companySignature: "data:image/png;base64,SIGN_SECRET",
    companyStamp: "data:image/png;base64,STAMP_SECRET",
    companyTerms: "Срок поставки 14 дней",
    offerPresets: [{ name: "Мой набор", options: {} }],
    installSheetPresets: [{ name: "Мой лист", options: {} }]
  };
  const templates = [{ id: "tpl-secret", name: "Чужой шаблон" }];

  // Полная копия сохраняет всё как раньше
  const full = EPProjectFile.build(snapshot, prefs, templates);
  assert.equal(full.prefs.companySignature, "data:image/png;base64,SIGN_SECRET");
  assert.equal(full.prefs.companyStamp, "data:image/png;base64,STAMP_SECRET");
  assert.equal(full.postTemplates.length, 1);

  // Копия «Для передачи» вычищает скрытые поля, подпись, печать, пресеты и шаблоны
  const transfer = EPProjectFile.buildTransfer(snapshot, prefs, EPDocRequisites);
  const rawJson = JSON.stringify(transfer);
  assert.equal(EPProjectFile.parse(rawJson).ok, true, "файл для передачи штатно открывается обратно");

  assert.equal(transfer.project.docHeader.project, "Коттедж Юг");
  assert.equal(transfer.project.docHeader.addrStreet, "Светлая");
  assert.equal(transfer.project.docHeader.addrHouse, "10");
  assert.equal(transfer.project.docHeader.developer, "");
  assert.equal(transfer.project.docHeader.customer.values.fio, "Иванов И.И.");
  assert.equal(transfer.project.docHeader.customer.values.legal, "ООО Вектор");
  assert.equal(transfer.project.docHeader.customer.values.address, undefined);

  assert.equal(transfer.prefs.myRequisites.values.fio, "Петров П.П.");
  assert.equal(transfer.prefs.myRequisites.values.legal, "ООО ЦентрСвет");
  assert.equal(transfer.prefs.myRequisites.values.inn, undefined);
  assert.equal(transfer.prefs.myRequisites.values.address, undefined);
  assert.equal(transfer.prefs.companyLogo, "data:image/png;base64,LOGO");
  assert.equal(transfer.prefs.companyTerms, "Срок поставки 14 дней");
  assert.equal(transfer.prefs.companySignature, undefined);
  assert.equal(transfer.prefs.companyStamp, undefined);
  assert.equal(transfer.prefs.offerPresets, undefined);
  assert.equal(transfer.prefs.installSheetPresets, undefined);
  assert.deepEqual(transfer.postTemplates, []);

  assert.doesNotMatch(rawJson, /SIGN_SECRET|STAMP_SECRET|7700123456|Секретный адрес|Скрытый адрес|Скрытый разработчик|Чужой шаблон/);
  // Исходный snapshot в памяти не мутирован
  assert.equal(snapshot.docHeader.customer.values.address, "Секретный адрес заказчика");
  assert.equal(snapshot.docHeader.developer, "Скрытый разработчик");

  assert.equal(
    EPProjectFile.fileName("Коттедж Юг", "", "2026-12-27", { transfer: true }),
    "Коттедж Юг 2026-12-27 (для передачи).electroplan.json"
  );
});

test("SEC-023: EPClientBook.remove и clear удаляют одного клиента или весь список", () => {
  let list = [];
  list = EPClientBook.remember(list, { values: { fio: "Иванов И.И.", phone: "111" }, show: {}, discountPercent: 10 }, 500);
  list = EPClientBook.remember(list, { values: { fio: "Петров П.П.", phone: "222" }, show: {}, discountPercent: 5 }, 500);
  assert.equal(list.length, 2);

  const afterRemove = EPClientBook.remove(list, "  иванов   и.и. ");
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].values.fio, "Петров П.П.");

  assert.deepEqual(EPClientBook.clear(), []);
});
