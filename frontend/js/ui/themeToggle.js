class ThemeToggle extends HTMLElement {
  static observedAttributes = ['size'];

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    this.render();
    this.button = this.shadowRoot.querySelector('.switch');
    this.button.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      this.dispatchEvent(new CustomEvent('theme-change', { detail: { theme: dark ? 'dark' : 'light' }, bubbles: true }));
    });
    this.sync();
    this.themeObserver = new MutationObserver(() => this.sync());
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  disconnectedCallback() { this.themeObserver?.disconnect(); }

  attributeChangedCallback() { if (this.isConnected) this.render(); }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: inline-block; --w: 52px; --h: 28px; --pad: 3px; --knob: 22px; --tx: 24px; }
        :host([size="sm"]) { --w: 42px; --h: 23px; --pad: 2px; --knob: 19px; --tx: 19px; }
        :host([size="lg"]) { --w: 64px; --h: 34px; --pad: 4px; --knob: 26px; --tx: 30px; }
        .switch { position: relative; width: var(--w); height: var(--h); padding: 0; border: 0; border-radius: 999px; cursor: pointer; background: var(--surface-soft); transition: background .2s; }
        .switch:hover { background: var(--surface); }
        .switch:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
        .knob { position: absolute; top: 50%; left: var(--pad); width: var(--knob); height: var(--knob); border-radius: 50%; background: var(--accent); transform: translateY(-50%); transition: transform .2s; }
        .switch.dark .knob { transform: translate(var(--tx), -50%); }
      </style>
      <button class="switch" type="button" role="switch" aria-label="Cambiar entre modo claro y oscuro" aria-checked="false">
        <span class="knob"></span>
      </button>`;
    if (this.button) this.button = this.shadowRoot.querySelector('.switch');
  }

  sync() {
    if (!this.button) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    this.button.classList.toggle('dark', dark);
    this.button.setAttribute('aria-checked', String(dark));
    this.button.setAttribute('aria-label', dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
  }
}

customElements.define('theme-toggle', ThemeToggle);
