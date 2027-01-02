import { t } from './translate.js';
import { findDefinition, glossaryTarget, isReference } from './glossary.js';
import { registerAutomaticLinks } from './automatic-links.js';

const referenceSelector = '[data-lode-glossary-reference]';

export function activate(api) {
  api.addStyle(`
    button.lode-glossary-toggle {
      margin-inline-start: .25em;
      padding: 0 .3em;
      border: 1px solid currentColor;
      border-radius: .35em;
      background: transparent;
      color: var(--accent, currentColor);
      font: inherit;
      font-size: .8em;
      line-height: 1.4;
      vertical-align: .1em;
      cursor: pointer;
    }
    @media (pointer: coarse) {
      button.lode-glossary-toggle {
        min-width: 32px;
        min-height: 32px;
        font-size: 1em;
        vertical-align: middle;
      }
    }
    .lode-glossary-definition:not([hidden]) {
      margin-inline-start: .35em;
      padding: .1em .45em;
      border-inline-start: 2px solid var(--accent, currentColor);
      overflow-wrap: anywhere;
      white-space: normal;
    }
  `);
  api.markdown.registerInlineSerializer('term', ({ html, text }) => isReference(text)
    ? `<span data-lode-glossary-reference>${html}</span>`
    : null);

  let nextId = 0;
  for (const surface of ['reading', 'live-preview']) {
    const setting = `${surface}-definitions`;
    const mount = (root, { path, signal }) => {
      const controls = [];
      for (const reference of root.querySelectorAll(referenceSelector)) {
        const link = reference.querySelector('a[data-kind="wiki"][data-target]');
        if (!link || reference.querySelector('.lode-glossary-toggle')) continue;
        const target = glossaryTarget(link.dataset.target, path);
        if (!target) continue;

        const document = root.ownerDocument;
        const toggle = document.createElement('button');
        const definition = document.createElement('span');
        const label = link.textContent.trim() || target.heading;
        definition.id = `lode-glossary-definition-${++nextId}`;
        definition.className = 'lode-glossary-definition';
        definition.hidden = true;
        definition.setAttribute('role', 'status');
        toggle.type = 'button';
        toggle.className = 'lode-glossary-toggle';
        toggle.textContent = 'ⓘ';
        toggle.title = t('Definition of {label}', { label });
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', definition.id);

        let activation = 0;
        toggle.addEventListener('click', async (event) => {
          event.stopPropagation();
          const request = ++activation;
          const open = definition.hidden;
          toggle.setAttribute('aria-expanded', String(open));
          definition.hidden = !open;
          definition.textContent = open ? t('Loading definition…') : '';
          if (!open) return;
          let result;
          try {
            result = findDefinition(await api.notes.read(target.path), target.heading);
            if (result?.includes('&')) {
              const text = document.createElement('textarea');
              text.innerHTML = result.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
              result = text.value;
            }
            result ||= t('No definition paragraph found under this heading.');
          } catch {
            result = t('Could not read the glossary note.');
          }
          if (!signal.aborted && request === activation) definition.textContent = result;
        }, { signal });
        definition.addEventListener('click', (event) => event.stopPropagation(), { signal });
        reference.append(toggle, definition);
        controls.push(toggle, definition);
      }
      return () => {
        for (const control of controls) control.remove();
      };
    };
    let removeHook;
    const update = (settings) => {
      if (settings?.[setting] === false) {
        removeHook?.();
        removeHook = undefined;
      } else if (!removeHook) {
        removeHook = api.markdown.registerRenderHook(surface, mount);
      }
    };
    update(api.settings);
    api.onSettingsChange?.(update);
  }
  registerAutomaticLinks(api);
}
