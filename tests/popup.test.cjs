const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const popupCode = fs.readFileSync(
  path.join(__dirname, "..", "popup.js"),
  "utf8",
);
const popupHtml = fs.readFileSync(
  path.join(__dirname, "..", "popup.html"),
  "utf8",
);
const popupCss = fs.readFileSync(
  path.join(__dirname, "..", "popup.css"),
  "utf8",
);

function createElement() {
  const listeners = new Map();
  const attributes = new Map();
  const classes = new Set();
  return {
    checked: false,
    classList: {
      contains(name) {
        return classes.has(name);
      },
      toggle(name, force) {
        const enabled = force === undefined ? !classes.has(name) : force;
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    },
    dataset: {},
    disabled: false,
    hidden: false,
    textContent: "",
    value: "",
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    emit(type, event = {}) {
      listeners.get(type)?.(event);
    },
    getAttribute(name) {
      return attributes.get(name);
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
    },
  };
}

function createHarness({
  currentUrl,
  converted = false,
  enabled = true,
  excludedUrls = [],
  popupPlacement = "openingOrder",
  newTabNextToCurrent = true,
  grantPermission = true,
  failSettingsWrite = false,
}) {
  const elements = new Map([
    ["#restore-panel", { ...createElement(), hidden: true }],
    ["#restore-popup", createElement()],
    ["#restore-status", createElement()],
    ["#enabled", createElement()],
    ["#popup-placement", createElement()],
    ["#new-tab-next-to-current", createElement()],
    ["#include-extension-settings", createElement()],
    ["#options-permission-row", createElement()],
    ["#allow-options", createElement()],
    ["#excluded-urls", createElement()],
    ["#add-current-page", createElement()],
    ["#add-current-label", createElement()],
    ["#rule-count", createElement()],
  ]);
  const storageSets = [];
  const messages = [];
  const timers = new Map();
  let nextTimerId = 1;
  const windowListeners = new Map();
  const popupWindow = {
    close() { this.closed = true; },
    addEventListener(type, listener) {
      windowListeners.set(type, listener);
    },
    emit(type) {
      windowListeners.get(type)?.();
    },
  };

  function flushTimers() {
    const callbacks = [...timers.values()];
    timers.clear();
    for (const callback of callbacks) callback();
  }

  const chrome = {
    permissions: {
      contains(_permission, callback) { callback(false); },
      request(_permission, callback) { callback(grantPermission); },
    },
    runtime: {
      lastError: undefined,
      sendMessage(message, respond) {
        messages.push({ ...message });
        respond(true);
      },
    },
    storage: {
      session: {
        get(defaults, callback) {
          callback({ ...defaults, "popupOrigin:7": converted ? { incognito: false } : null });
        },
      },
      local: {
        get(defaults, callback) {
          callback({
            ...defaults,
            enabled,
            excludedUrls,
            popupPlacement,
            newTabNextToCurrent,
          });
        },
        set(items, callback) {
          storageSets.push(items);
          if (failSettingsWrite) chrome.runtime.lastError = { message: "Write failed" };
          callback?.();
          chrome.runtime.lastError = undefined;
        },
      },
    },
    tabs: {
      query(_queryInfo, callback) {
        callback(currentUrl ? [{ id: 7, url: currentUrl }] : []);
      },
    },
  };

  vm.runInNewContext(popupCode, {
    URL,
    chrome,
    clearTimeout(timerId) {
      timers.delete(timerId);
    },
    setTimeout(callback) {
      const timerId = nextTimerId;
      nextTimerId += 1;
      timers.set(timerId, callback);
      return timerId;
    },
    window: popupWindow,
    document: {
      body: { classList: { toggle() {} } },
      querySelector(selector) {
        return elements.get(selector);
      },
    },
  });

  return { elements, flushTimers, messages, popupWindow, storageSets, timers };
}

test("the restore button appears only on a converted tab and restores that tab", () => {
  const currentUrl = "https://example.test/";
  assert.equal(createHarness({ currentUrl }).elements.get("#restore-panel").hidden, true);
  const menu = createHarness({ currentUrl, converted: true });
  assert.equal(menu.elements.get("#restore-panel").hidden, false);
  menu.elements.get("#restore-popup").emit("click");
  assert.deepEqual(menu.messages, [{ action: "restore-popup", tabId: 7 }]);
  assert.equal(menu.popupWindow.closed, true);
});

test("Exclude saves a protocol-independent path without query parameters or fragments", () => {
  const harness = createHarness({
    currentUrl: "https://example.com/login/callback?token=secret#result",
  });

  harness.elements.get("#add-current-page").emit("click");
  harness.popupWindow.emit("pagehide");
  assert.deepEqual(JSON.parse(JSON.stringify(harness.storageSets)), [{
    excludedUrls: ["example.com/login/callback"],
  }]);
  assert.equal(harness.elements.get("#add-current-label").textContent, "Excluded");
});

test("Exclude does not duplicate an existing rule", () => {
  const harness = createHarness({
    currentUrl: "https://example.com/login?step=2",
    excludedUrls: ["example.com/login"],
  });

  harness.elements.get("#add-current-page").emit("click");
  assert.equal(harness.storageSets.length, 0);
});

test("Exclude reports browser-extension pages as protected", () => {
  const harness = createHarness({
    currentUrl: "chrome-extension://example/popup/index.html",
  });

  harness.elements.get("#add-current-page").emit("click");
  assert.equal(harness.storageSets.length, 0);
});

test("editing URL rules batches writes and remains saved when the popup closes", () => {
  const harness = createHarness({
    currentUrl: "https://current.example/",
    excludedUrls: ["one.example"],
  });
  const input = harness.elements.get("#excluded-urls");

  assert.equal(harness.elements.get("#rule-count").textContent, "1");
  input.value = "one.example\ntwo.example";
  input.emit("input");

  assert.equal(harness.elements.get("#rule-count").textContent, "2");
  input.value = "one.example\ntwo.example\nthree.example";
  input.emit("input");
  assert.equal(harness.elements.get("#rule-count").textContent, "3");
  assert.equal(harness.storageSets.length, 0);

  harness.flushTimers();

  assert.deepEqual(
    JSON.parse(JSON.stringify(harness.storageSets)),
    [{ excludedUrls: ["one.example", "two.example", "three.example"] }],
  );

  harness.popupWindow.emit("pagehide");

  assert.deepEqual(
    JSON.parse(JSON.stringify(harness.storageSets)),
    [{ excludedUrls: ["one.example", "two.example", "three.example"] }],
  );
});

test("closing the popup flushes a pending URL rule edit once", () => {
  const harness = createHarness({
    currentUrl: "https://current.example/",
    excludedUrls: ["one.example"],
  });
  const input = harness.elements.get("#excluded-urls");
  input.value = "one.example\ntwo.example";
  input.emit("input");

  harness.popupWindow.emit("pagehide");
  harness.flushTimers();

  assert.deepEqual(
    JSON.parse(JSON.stringify(harness.storageSets)),
    [{ excludedUrls: ["one.example", "two.example"] }],
  );
});

test("the extension switch persists without changing visible text", () => {
  const harness = createHarness({ currentUrl: "https://example.com/" });
  const enabledInput = harness.elements.get("#enabled");
  enabledInput.checked = false;

  enabledInput.emit("change");

  assert.deepEqual(JSON.parse(JSON.stringify(harness.storageSets)), [{ enabled: false }]);
});

test("the Popup tab position select loads and persists the selected behavior", () => {
  const harness = createHarness({
    currentUrl: "https://example.com/",
    popupPlacement: "openingOrder",
  });
  const placementSelect = harness.elements.get("#popup-placement");

  assert.equal(placementSelect.value, "opening-order");
  assert.equal(placementSelect.disabled, false);

  placementSelect.value = "beside-current";
  placementSelect.emit("change");

  assert.deepEqual(
    JSON.parse(JSON.stringify(harness.storageSets)),
    [{ popupPlacement: "besideCurrent" }],
  );
  assert.equal(placementSelect.value, "beside-current");
  assert.equal(placementSelect.disabled, false);
});

test("the New Tab position select loads and persists the selected behavior", () => {
  const harness = createHarness({
    currentUrl: "https://example.com/",
    newTabNextToCurrent: false,
  });
  const placementSelect = harness.elements.get("#new-tab-next-to-current");

  assert.equal(placementSelect.value, "default");
  assert.equal(placementSelect.disabled, false);

  placementSelect.value = "beside";
  placementSelect.emit("change");

  assert.deepEqual(
    JSON.parse(JSON.stringify(harness.storageSets)),
    [{ newTabNextToCurrent: true }],
  );
  assert.equal(placementSelect.value, "beside");
  assert.equal(placementSelect.disabled, false);
});

test("extension settings tabs are included by default and can be turned off", () => {
  const harness = createHarness({ currentUrl: "chrome://extensions/" });
  const input = harness.elements.get("#include-extension-settings");
  assert.equal(input.checked, true);
  input.checked = false;
  input.emit("change");
  assert.deepEqual(JSON.parse(JSON.stringify(harness.storageSets)), [{ includeExtensionSettings: false }]);
});

test("the popup offers the optional permission until it is granted", () => {
  const h = createHarness({ currentUrl: "chrome://extensions/" });
  const row = h.elements.get("#options-permission-row");
  assert.equal(row.hidden, false);
  h.elements.get("#allow-options").emit("click");
  assert.equal(row.hidden, true);
});

test("the permission button follows the selected new tab position", () => {
  const h = createHarness({ currentUrl: "chrome://extensions/", newTabNextToCurrent: false });
  const row = h.elements.get("#options-permission-row");
  const placement = h.elements.get("#new-tab-next-to-current");
  assert.equal(row.hidden, true);
  placement.value = "beside";
  placement.emit("change");
  assert.equal(row.hidden, false);
  placement.value = "default";
  placement.emit("change");
  assert.equal(row.hidden, true);
});

test("denying optional access keeps the retry button and the placement preference", () => {
  const h = createHarness({ currentUrl: "chrome://extensions/", grantPermission: false });
  h.elements.get("#allow-options").emit("click");
  assert.equal(h.elements.get("#options-permission-row").hidden, false);
  assert.equal(h.elements.get("#include-extension-settings").checked, true);
  assert.equal(h.storageSets.length, 0);
});

test("a failed extension settings write restores the switch and permission button", () => {
  const h = createHarness({ currentUrl: "chrome://extensions/", failSettingsWrite: true });
  const input = h.elements.get("#include-extension-settings");
  input.checked = false;
  input.emit("change");
  assert.equal(input.checked, true);
  assert.equal(input.disabled, false);
  assert.equal(h.elements.get("#options-permission-row").hidden, false);
});

test("the position selects are unavailable while the extension is off", () => {
  const harness = createHarness({
    currentUrl: "https://example.com/",
    enabled: false,
    newTabNextToCurrent: true,
  });
  const placementSelect = harness.elements.get("#new-tab-next-to-current");
  const popupPlacementSelect = harness.elements.get("#popup-placement");

  assert.equal(placementSelect.value, "beside");
  assert.equal(placementSelect.disabled, true);
  assert.equal(popupPlacementSelect.value, "opening-order");
  assert.equal(popupPlacementSelect.disabled, true);

  const enabledInput = harness.elements.get("#enabled");
  enabledInput.checked = true;
  enabledInput.emit("change");

  assert.equal(placementSelect.disabled, false);
  assert.equal(popupPlacementSelect.disabled, false);
});

test("the popup paints every root surface and keeps setting rows on one line", () => {
  assert.match(popupCss, /html,\s*body,\s*\.popup-shell\s*{[^}]*background-color:/s);
  assert.doesNotMatch(popupCss, /html\s*{[^}]*overflow:\s*hidden/s);
  assert.match(popupCss, /\.setting-row\s*{[^}]*min-height:\s*40px/s);
  assert.match(popupCss, /\.setting-row\s*{[^}]*padding:\s*5px 12px/s);
  assert.match(popupCss, /\.select-control\s*{[^}]*height:\s*28px/s);
  assert.doesNotMatch(popupHtml, /class="setting-hint"/);
});

test("the popup uses a compact position choice and no feedback notice", () => {
  assert.match(popupHtml, /<title>Popup as Tab<\/title>/);
  assert.match(popupHtml, /<h1>Popup as Tab<\/h1>/);
  assert.doesNotMatch(popupHtml, /Popup to Tab/);
  assert.match(popupHtml, />Popup tab position</);
  assert.match(popupHtml, /<option value="opening-order">Opening order<\/option>/);
  assert.match(popupHtml, /<option value="beside-current">Beside current<\/option>/);
  assert.match(popupHtml, />New tab position</);
  assert.match(popupHtml, /<option value="beside">Beside current<\/option>/);
  assert.match(popupHtml, /<option value="default">Browser default<\/option>/);
  assert.doesNotMatch(
    popupHtml,
    /id="(?:state-label|new-tab-placement-state|save-exclusions|save-status)"/,
  );
  assert.doesNotMatch(popupCode, /Site excluded|setFeedback/);
});
