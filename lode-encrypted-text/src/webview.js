import { generateKey, target, seal, reveal, remove } from './seal.js';
import { recipientPanel } from './recipients.js';
import { createTranslator } from '../../shared/translate.js';
import ar from './locales/ar.json' with { type: 'json' };
import bn from './locales/bn.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };
import hi from './locales/hi.json' with { type: 'json' };
import id from './locales/id.json' with { type: 'json' };
import it from './locales/it.json' with { type: 'json' };
import ja from './locales/ja.json' with { type: 'json' };
import ko from './locales/ko.json' with { type: 'json' };
import nl from './locales/nl.json' with { type: 'json' };
import pl from './locales/pl.json' with { type: 'json' };
import pt from './locales/pt.json' with { type: 'json' };
import ru from './locales/ru.json' with { type: 'json' };
import th from './locales/th.json' with { type: 'json' };
import uk from './locales/uk.json' with { type: 'json' };
import vi from './locales/vi.json' with { type: 'json' };
import zhCN from './locales/zh-CN.json' with { type: 'json' };
import zhTW from './locales/zh-TW.json' with { type: 'json' };

const t = createTranslator({
  ar, bn, de, es, fr, hi, id, it, ja, ko, nl, pl, pt, ru, th, uk, vi,
  'zh-CN': zhCN, 'zh-TW': zhTW,
});

function fitDialog(root) {
  const style = root.ownerDocument.createElement('style');
  style.textContent = `
    .lode-encrypted-dialog {
      grid-template-columns:minmax(0,1fr); overflow-wrap:anywhere;
      max-height:75dvh; overflow:auto; box-sizing:border-box;
    }
    .lode-encrypted-dialog :is(select,textarea,input,button) {
      min-width:0; max-width:100%; box-sizing:border-box;
    }
    @media (pointer:coarse), (max-width:600px) {
      .lode-encrypted-dialog :is(button,select,summary,input:not([type=checkbox])) {
        min-height:44px; white-space:normal;
      }
      .lode-encrypted-dialog :is(input,textarea,select) { font-size:16px; }
      .lode-encrypted-dialog input[type=checkbox] { width:22px; height:22px; vertical-align:middle; }
    }`;
  root.append(style);
  root.classList.add('lode-encrypted-dialog');
  root.setAttribute('autocorrect', 'off');
  root.setAttribute('autocapitalize', 'off');
}

export function activate(api) {
  const title = t('Encrypt or reveal selected text');
  const setupTitle = t('Manage encryption keys and recipients');
  const setup = api.commands.register('manage-recipients', {
    title: setupTitle,
    async run() {
      await api.dialogs.open({title: setupTitle, mount(root) {
        const panel = root.ownerDocument.createElement('div');
        root.append(panel);
        recipientPanel(panel, api.project, t, true);
        fitDialog(panel);
        return () => {
          for (const input of panel.querySelectorAll('input')) input.value = '';
          panel.remove();
        };
      }});
    },
  });
  async function run({pane}) {
    let snapshot, item;
    try {
      snapshot = api.editor.capture(pane);
      if (snapshot) item = target(snapshot);
    } catch { /* Missing grant or unsupported host. */ }
    await api.dialogs.open({title, mount(root, {signal, close}) {
      const doc = root.ownerDocument;
      const form = doc.createElement('form');
      form.autocomplete = 'off';
      form.style.cssText = 'display:grid;gap:12px;padding:12px;min-width:0';
      root.append(form);
      fitDialog(form);
      function add(tag, text = '', parent = form) {
        const node = doc.createElement(tag);
        node.textContent = text;
        parent.append(node);
        return node;
      }
      function field(label, type = 'password') {
        const wrapper = add('label', label);
        const input = add('input', '', wrapper);
        input.type = type;
        input.autocomplete = 'new-password';
        input.spellcheck = false;
        input.style.cssText = 'display:block;width:100%;box-sizing:border-box';
        return input;
      }
      if (!item) {
        add('p', snapshot ? t('Select plain text or place the cursor on one intact encrypted marker. Check for missing or duplicate references.')
          : t('Open an editable Markdown note and grant editor access in a compatible Lode version.'));
        return;
      }
      const profiles = {
        standard: t('Standard · Argon2id, 64 MiB'),
        high: t('High · Argon2id, 128 MiB'),
        key: t('Post-quantum symmetric · random 256-bit key'),
        age: t('Recipients · age public keys'),
      };
      const select = add('select');
      select.setAttribute('aria-label', t('Protection level'));
      for (const [value, label] of Object.entries(profiles)) add('option', label, select).value = value;
      select.value = item.mode ?? 'standard';
      select.disabled = !!item.id;
      const secret = field(item.mode === 'age' ? t('Your private key (AGE-SECRET-KEY-…)') : t('Passphrase or secret key'));
      const recipients = add('div');
      let keys;
      const repeat = field(t('Confirm passphrase'));
      const generated = field(t('Save this key in a password manager. It cannot be recovered.'), 'text');
      generated.readOnly = true;
      generated.onclick = () => generated.select();
      const confirm = field(t('I saved the key separately.'), 'checkbox');
      confirm.style.cssText = 'margin-left:8px';
      select.onchange = () => {
        const creatingKey = !item.id && select.value === 'key';
        const sharing = !item.id && select.value === 'age';
        recipients.hidden = !sharing;
        if (sharing && !keys) keys = recipientPanel(add('div','',recipients), api.project, t, false);
        generated.parentElement.hidden = confirm.parentElement.hidden = !creatingKey;
        secret.parentElement.hidden = creatingKey || sharing;
        repeat.parentElement.hidden = !!item.id || creatingKey || sharing;
        generated.value = creatingKey ? generateKey() : '';
        confirm.checked = false;
      };
      select.onchange();
      if (!item.id) add('small', t('Use a unique passphrase of at least 12 characters. Lost secrets cannot be recovered. Undo, backups and earlier saves may retain plaintext.'));
      const status = add('div');
      status.setAttribute('role', 'alert');
      const submit = add('button', item.id ? t('Reveal') : t('Encrypt'));
      let timer, expires, edit, restore, unlocked = false;
      function checkExpiry() {
        if (Date.now() < expires) return false;
        finish();
        return true;
      }
      function cleanup() {
        clearTimeout(timer);
        doc.removeEventListener('visibilitychange', checkExpiry);
        doc.defaultView.removeEventListener('pageshow', checkExpiry);
        secret.value = repeat.value = generated.value = '';
        for (const input of form.querySelectorAll('input,textarea')) input.value = '';
        form.remove();
      }
      const finish = () => { cleanup(); close(); };
      const cancel = add('button', t('Close'));
      cancel.type = 'button';
      cancel.onclick = finish;
      function show(text) {
        unlocked = true;
        form.replaceChildren(form.querySelector('style'));
        form.scrollTop = 0;
        edit = add('textarea');
        edit.rows = 9;
        edit.spellcheck = false;
        edit.setAttribute('aria-label', t('Decrypted text'));
        edit.value = text;
        restore = field(t('Remove encryption and write plaintext into the note'), 'checkbox');
        restore.style.cssText = 'margin-left:8px';
        add('small', t('Closes after five minutes of inactivity. Unsaved changes will be lost.'));
        submit.textContent = t('Save encrypted');
        if (item.mode === 'age') {
          secret.value = '';
          edit.readOnly = true;
          submit.hidden = true;
          add('small', t('Recipient messages open read-only. To change recipients, restore the plaintext and encrypt it again.'));
          restore.onchange = () => { submit.hidden = !restore.checked; submit.textContent = t('Save as plaintext'); };
        } else {
        restore.onchange = () => submit.textContent = restore.checked ? t('Save as plaintext') : t('Save encrypted');
        }
        form.append(status, submit, cancel);
        function resetTimer() {
          clearTimeout(timer);
          expires = Date.now() + 300000;
          timer = setTimeout(finish, 300000);
        }
        resetTimer();
        doc.addEventListener('visibilitychange', checkExpiry);
        doc.defaultView.addEventListener('pageshow', checkExpiry);
        form.oninput = () => { if (!checkExpiry()) resetTimer(); };
      }
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled || submit.hidden || (unlocked && checkExpiry())) return;
        const mode = select.value;
        const password = generated.value || secret.value;
        if (!item.id && mode !== 'age' && (generated.value ? !confirm.checked : [...password.trim()].length < 12 || password !== repeat.value)) {
          status.textContent = t('Confirm your saved key or enter matching passphrases of at least 12 characters.');
          return;
        }
        status.textContent = '';
        submit.disabled = true;
        const controls = [...form.querySelectorAll('input,select,textarea,button')].filter(el => !el.disabled && el !== cancel);
        controls.forEach(el => el.disabled = true);
        try {
          if (item.id && !unlocked) {
            if (!password.trim()) throw Error('Missing secret');
            const text = await reveal(item, password);
            if (!signal.aborted && form.isConnected) show(text);
            return;
          }
          let changes;
          if (restore?.checked) changes = remove(item, edit.value);
          else if (keys) {
            try {
              const addresses = keys(mode === 'age');
              if (mode === 'age') {
                if (!addresses) return;
                changes = await seal(item, mode, addresses, t('Encrypted text'));
              }
            }
            catch {
              status.textContent = t('Finish key setup and select valid public keys. Classic and hybrid keys cannot be mixed.');
              return;
            }
          }
          if (!changes) changes = await seal(item, mode, password, t('Encrypted text'), edit?.value);
          if (signal.aborted || !form.isConnected) return;
          if (!snapshot.apply(changes)) throw Error('Stale');
          finish();
        } catch {
          status.textContent = item.id && !unlocked
            ? t('Cannot unlock. Check the passphrase, key and encrypted data.')
            : t('Could not save. Check editor permissions and reopen the command if the note changed.');
        } finally {
          controls.forEach(el => el.disabled = false);
          submit.disabled = false;
        }
      };
      return cleanup;
    }});
  }
  const command = api.commands.register('encrypt-or-reveal', { title, run });
  const menu = api.menus.register('encrypted-text', 'editor', () => [{ label: title, run }]);
  return () => { setup(); menu(); command(); };
}
