import { LitElement, html, css, nothing } from "https://unpkg.com/lit@3.3.3/index.js?module";
import { keyed } from "https://unpkg.com/lit@3.3.3/directives/keyed.js?module";

const CARD_TAG = "is-app-card";
const CARD_TYPE = `custom:${CARD_TAG}`;
const CARD_VERSION = "1.0.10";

const EMPTY_GRID_OPTIONS = {
  rows: 0,
  columns: 0,
  min_rows: 0,
  min_columns: 0,
};

const HELPERS_PROMISE =
  typeof window !== "undefined" && window.loadCardHelpers
    ? window.loadCardHelpers()
    : null;

const BRANCHES = [
  { key: "app_card", label: "Companion app", panel: "app_card" },
  { key: "nonapp_card", label: "Browser", panel: "nonapp_card" },
];

function detectIsApp() {
  return (
    /HomeAssistant/.test(navigator.userAgent) ||
    !!(
      window.externalApp?.externalBus ||
      window.webkit?.messageHandlers?.externalBus
    )
  );
}

function hasBranchConfig(config, branch) {
  const b = config?.[branch];
  return b && typeof b === "object" && b.type !== undefined;
}

function countConfiguredBranches(config) {
  return BRANCHES.filter((b) => hasBranchConfig(config, b.key)).length;
}

function cardTagForType(type) {
  if (type.startsWith("custom:")) {
    return type.slice("custom:".length);
  }
  return `hui-${type}-card`;
}

function probeNestedCard(branchConfig, method) {
  if (!branchConfig?.type || !customElements.get(cardTagForType(branchConfig.type))) {
    return null;
  }

  const tag = cardTagForType(branchConfig.type);
  const probe = document.createElement(tag);

  try {
    probe.setConfig(branchConfig);
  } catch (_err) {
    return null;
  }

  if (typeof probe[method] !== "function") {
    return null;
  }

  try {
    return probe[method]();
  } catch (_err) {
    return null;
  }
}

let cardPickerLoadPromise = null;

function ensureCardPickerLoaded() {
  if (customElements.get("hui-card-picker")) {
    return Promise.resolve();
  }
  if (!cardPickerLoadPromise) {
    const stackCard = customElements.get("hui-vertical-stack-card");
    cardPickerLoadPromise = stackCard?.getConfigElement
      ? Promise.resolve(stackCard.getConfigElement())
      : Promise.resolve();
  }
  return cardPickerLoadPromise;
}

class IsAppCardEditor extends LitElement {
  static get properties() {
    return {
      _config: { state: true },
      _selectedTab: { state: true },
      _pickerReady: { state: true },
      _pickerEpoch: { state: true },
    };
  }

  constructor() {
    super();
    this._config = {};
    this._selectedTab = "app_card";
    this._hass = undefined;
    this._lovelace = undefined;
    this._pickerReady = !!customElements.get("hui-card-picker");
    this._pickerEpoch = { app_card: 0, nonapp_card: 0 };
  }

  createRenderRoot() {
    return this;
  }

  setConfig(config) {
    this._config = config || {};
    this.requestUpdate();
  }

  set hass(hass) {
    const changed = this._hass !== hass;
    this._hass = hass;
    if (changed) {
      this.requestUpdate();
    }
  }

  get hass() {
    return this._hass;
  }

  set lovelace(lovelace) {
    const changed = this._lovelace !== lovelace;
    this._lovelace = lovelace;
    if (changed) {
      this.requestUpdate();
    }
  }

  get lovelace() {
    return this._lovelace;
  }

  connectedCallback() {
    super.connectedCallback();
    this._loadCardPicker();
  }

  _loadCardPicker() {
    if (this._pickerReady) {
      return;
    }
    void ensureCardPickerLoaded().then(() => {
      this._pickerReady = true;
      this.requestUpdate();
    });
  }

  _normalizeConfig(config) {
    const next = { ...config, type: config.type || CARD_TYPE };
    for (const { key } of BRANCHES) {
      if (!hasBranchConfig(next, key)) {
        delete next[key];
      }
    }
    return next;
  }

  _fireConfigChanged(config) {
    const next = this._normalizeConfig(config);
    this._config = next;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: next },
        bubbles: true,
        composed: true,
      })
    );
  }

  _branchChanged(branch, ev) {
    ev.stopPropagation();
    this._fireConfigChanged({
      ...this._config,
      [branch]: ev.detail.config,
    });
  }

  _cardPicked(branch, ev) {
    ev.stopPropagation();
    this._fireConfigChanged({
      ...this._config,
      [branch]: ev.detail.config,
    });
  }

  _clearBranch(branch) {
    const next = { ...this._config };
    delete next[branch];
    this._pickerEpoch = {
      ...this._pickerEpoch,
      [branch]: (this._pickerEpoch[branch] || 0) + 1,
    };
    this._loadCardPicker();
    this._fireConfigChanged(next);
  }

  _canRemoveBranch(branch) {
    if (!hasBranchConfig(this._config, branch)) {
      return false;
    }
    return countConfiguredBranches(this._config) > 1;
  }

  _selectTab(ev) {
    this._selectedTab = ev.detail.name;
  }

  _renderCardPicker(branchKey) {
    if (!this.hass || !this.lovelace) {
      return html`<p class="hint">Pick a card for this branch.</p>`;
    }
    if (!this._pickerReady) {
      this._loadCardPicker();
      return html`
        <p class="hint">Pick a card for this branch.</p>
        <p class="hint loading">Loading card picker…</p>
      `;
    }

    return html`
      <p class="hint">Pick a card for this branch.</p>
      ${keyed(
        `${branchKey}-picker-${this._pickerEpoch[branchKey] || 0}`,
        html`
          <hui-card-picker
            .hass=${this.hass}
            .lovelace=${this.lovelace}
            @config-changed=${(ev) => this._cardPicked(branchKey, ev)}
          ></hui-card-picker>
        `
      )}
    `;
  }

  _renderBranchPanel(branchKey) {
    const branchConfig = this._config[branchKey];
    const hasCard = hasBranchConfig(this._config, branchKey);
    const canRemove = this._canRemoveBranch(branchKey);

    return html`
      <section class="branch-panel">
        ${hasCard
          ? html`
              <div class="branch-actions">
                <button
                  type="button"
                  class="link"
                  @click=${() => this._clearBranch(branchKey)}
                >
                  Change card type
                </button>
                ${canRemove
                  ? html`
                      <button
                        type="button"
                        class="link danger"
                        @click=${() => this._clearBranch(branchKey)}
                      >
                        Remove card
                      </button>
                    `
                  : nothing}
              </div>
              ${keyed(
                `${branchKey}-${branchConfig.type}`,
                html`
                  <hui-card-element-editor
                    .hass=${this.hass}
                    .lovelace=${this.lovelace}
                    .value=${branchConfig}
                    @config-changed=${(ev) => this._branchChanged(branchKey, ev)}
                  ></hui-card-element-editor>
                `
              )}
            `
          : this._renderCardPicker(branchKey)}
      </section>
    `;
  }

  render() {
    const activeBranch = BRANCHES.find((b) => b.key === this._selectedTab);

    return html`
      <div class="editor-root">
        <ha-tab-group @wa-tab-show=${this._selectTab}>
          ${BRANCHES.map(
            (b) => html`
              <ha-tab-group-tab
                slot="nav"
                panel=${b.panel}
                .active=${this._selectedTab === b.key}
              >
                ${b.label}
              </ha-tab-group-tab>
            `
          )}
        </ha-tab-group>

        <p class="yaml-hint">
          Configure each branch with the tabs above. For the full
          <code>custom:is-app-card</code> YAML, use this dialog's top-level
          <strong>Show code editor</strong>.
        </p>

        ${activeBranch ? this._renderBranchPanel(activeBranch.key) : nothing}
      </div>
    `;
  }

  static get styles() {
    return css`
      is-app-card-editor {
        display: block;
      }
      .editor-root {
        display: block;
      }
      ha-tab-group {
        display: block;
        margin-bottom: 12px;
      }
      ha-tab-group-tab {
        flex: 1;
      }
      ha-tab-group-tab::part(base) {
        width: 100%;
        justify-content: center;
      }
      .yaml-hint {
        color: var(--secondary-text-color);
        font-size: 0.9em;
        margin: 0 0 12px;
        line-height: 1.4;
      }
      .branch-panel {
        border: 1px solid var(--divider-color);
        border-radius: var(--ha-border-radius-sm, 4px);
        padding: 12px;
      }
      .branch-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 12px;
        margin-bottom: 12px;
      }
      .hint {
        color: var(--secondary-text-color);
        margin: 0 0 12px;
      }
      .hint.loading {
        font-style: italic;
      }
      .link {
        background: none;
        border: none;
        color: var(--primary-color);
        cursor: pointer;
        padding: 0;
        font-size: 0.9em;
      }
      .link.danger {
        color: var(--error-color, #db4437);
      }
      button.link:hover {
        text-decoration: underline;
      }
      button.link:disabled {
        opacity: 0.4;
        cursor: not-allowed;
        text-decoration: none;
      }
      hui-card-picker {
        display: block;
        min-height: 200px;
      }
    `;
  }
}

customElements.define("is-app-card-editor", IsAppCardEditor);

class IsAppCard extends HTMLElement {
  static async getConfigElement() {
    await ensureCardPickerLoaded();
    return document.createElement("is-app-card-editor");
  }

  static getStubConfig() {
    return {};
  }

  constructor() {
    super();
    this._config = null;
    this._hass = null;
    this._helpers = null;
    this._child = null;
    this._layout = undefined;
    this._cachedGridOptions = null;
    this._branchVisible = true;
    this._preview = false;
    this._isApp = detectIsApp();
    this._onVisibilityChange = () => {
      const next = detectIsApp();
      if (next !== this._isApp) {
        this._isApp = next;
        this._renderActiveBranch();
      }
    };
  }

  connectedCallback() {
    this.style.display = "block";
    this.style.height = "100%";
    document.addEventListener("visibilitychange", this._onVisibilityChange);
    if (this._config && !this._child) {
      void this._initBranch();
    }
  }

  disconnectedCallback() {
    document.removeEventListener("visibilitychange", this._onVisibilityChange);
    this._child = null;
  }

  set layout(layout) {
    this._layout = layout;
    if (this._child) {
      this._child.layout = layout;
    }
  }

  get layout() {
    return this._layout;
  }

  set preview(preview) {
    this._preview = preview;
    if (this._child) {
      this._child.preview = preview;
    }
    if (this._config && this._helpers) {
      this._renderActiveBranch();
    }
  }

  get preview() {
    return this._preview;
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("Invalid configuration");
    }

    this._config = config;
    this._activeBranchKey = undefined;
    this._activeBranchConfig = undefined;
    this._cachedGridOptions = null;
    void this._initBranch();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._child) {
      this._child.hass = hass;
    }
  }

  getCardSize() {
    const branchConfig = this._pickBranchConfig();
    if (!branchConfig) {
      return this._preview ? 1 : 0;
    }

    if (this._child && typeof this._child.getCardSize === "function") {
      try {
        const size = this._child.getCardSize();
        if (size && typeof size.then === "function") {
          return size;
        }
        return size;
      } catch (_err) {
        return 1;
      }
    }

    const probed = probeNestedCard(branchConfig, "getCardSize");
    if (typeof probed === "number") {
      return probed;
    }
    if (probed && typeof probed.then === "function") {
      return probed;
    }
    return 1;
  }

  getGridOptions() {
    const branchConfig = this._pickBranchConfig();
    if (!branchConfig) {
      if (this._preview) {
        return { rows: 1, columns: 3, min_rows: 1, min_columns: 2 };
      }
      return { ...EMPTY_GRID_OPTIONS };
    }

    if (this._child?.getGridOptions) {
      return this._child.getGridOptions() || {};
    }
    if (this._cachedGridOptions) {
      return this._cachedGridOptions;
    }

    if (branchConfig.grid_options) {
      return branchConfig.grid_options;
    }

    const probed = probeNestedCard(branchConfig, "getGridOptions");
    if (probed) {
      return probed;
    }

    if (this._config?.grid_options) {
      return this._config.grid_options;
    }
    return {};
  }

  _pickBranchConfig() {
    const branch = this._isApp ? "app_card" : "nonapp_card";
    if (!hasBranchConfig(this._config, branch)) {
      return undefined;
    }
    return this._config[branch];
  }

  async _loadHelpers() {
    if (!this._helpers) {
      this._helpers = HELPERS_PROMISE
        ? await HELPERS_PROMISE
        : await window.loadCardHelpers();
    }
  }

  async _initBranch() {
    await this._loadHelpers();
    this._renderActiveBranch();
  }

  _setBranchVisible(visible) {
    if (this._branchVisible === visible) {
      return;
    }
    this._branchVisible = visible;

    if (visible) {
      this.hidden = false;
      this.style.display = "block";
    } else {
      this.hidden = true;
      this.style.display = "none";
      this._child = null;
      this._cachedGridOptions = null;
    }

    this.dispatchEvent(
      new CustomEvent("card-visibility-changed", {
        detail: { value: visible },
        bubbles: true,
        composed: true,
      })
    );
    this._notifyGridUpdated();
  }

  _renderEmptyBranch(branchKey) {
    this.replaceChildren();
    this._child = null;
    this._cachedGridOptions = null;
    this._activeBranchKey = branchKey;
    this._activeBranchConfig = undefined;

    if (this._preview) {
      this._setBranchVisible(true);
      const placeholder = document.createElement("div");
      placeholder.className = "is-app-card-placeholder";
      placeholder.textContent = "No card for this branch";
      placeholder.style.cssText =
        "padding: 16px; text-align: center; color: var(--secondary-text-color); font-size: 0.9em;";
      this.appendChild(placeholder);
      return;
    }

    this._setBranchVisible(false);
  }

  _renderActiveBranch() {
    if (!this._config || !this._helpers) return;

    const branchConfig = this._pickBranchConfig();
    const branchKey = this._isApp ? "app_card" : "nonapp_card";

    if (
      this._child &&
      this._activeBranchKey === branchKey &&
      this._activeBranchConfig === branchConfig
    ) {
      if (this._hass) {
        this._child.hass = this._hass;
      }
      return;
    }

    if (!branchConfig) {
      this._renderEmptyBranch(branchKey);
      return;
    }

    this.replaceChildren();
    this._setBranchVisible(true);

    const child = this._helpers.createCardElement(branchConfig);

    if (this._hass) {
      child.hass = this._hass;
    }
    if (this._layout !== undefined) {
      child.layout = this._layout;
    }
    if (this._preview) {
      child.preview = this._preview;
    }

    this._child = child;
    this._activeBranchKey = branchKey;
    this._activeBranchConfig = branchConfig;
    this._cachedGridOptions = child.getGridOptions?.() || null;
    child.style.height = "100%";
    this.appendChild(child);
    this._notifyGridUpdated();
  }

  _notifyGridUpdated() {
    requestAnimationFrame(() => {
      const huiCard = this.closest("hui-card");
      if (!huiCard) {
        return;
      }
      huiCard.dispatchEvent(
        new CustomEvent("card-updated", { bubbles: true, composed: true })
      );
    });
  }
}

customElements.define(CARD_TAG, IsAppCard);

console.info(
  `%c IS-APP-CARD %c ${CARD_VERSION} `,
  "color: white; background: #03a9f4; font-weight: bold;",
  "color: #03a9f4; background: white; font-weight: bold;"
);

window.customCards = window.customCards || [];
window.customCards.push({
  type: CARD_TAG,
  name: "Is App Card",
  description: "Show different cards in the companion app vs browser",
  preview: true,
  documentationURL: "https://github.com/mr-light-show/is-app-card#readme",
});
