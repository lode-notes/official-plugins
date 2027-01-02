import { generateHybridIdentity, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { ageWriter } from './seal.js';

// Only public addresses are persisted. Keep a separate address book per project.
export function recipientPanel(root, project, t, setup) {
  const storageKey = `lode-tools.encrypted-text.contacts.v1:${project}`;
  let contacts = [];
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) contacts = saved.filter(c => typeof c?.key === 'string'
      && c.key.startsWith('age1') && typeof c.name === 'string');
  } catch { /* Manual entry still works without storage. */ }
  function node(tag, text = '', parent = root) {
    const el = root.ownerDocument.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(text, action, parent) {
    const el = node('button', text, parent);
    el.type = 'button';
    el.onclick = action;
    return el;
  }
  function input(label, type = 'text', parent) {
    const el = node('input', '', node('label', label, parent));
    el.type = type;
    el.autocomplete = 'off';
    el.spellcheck = false;
    if (type !== 'checkbox') el.style.cssText = 'display:block;width:100%;box-sizing:border-box';
    return el;
  }
  root.style.cssText = 'display:grid;gap:8px;min-width:0;overflow-wrap:anywhere';
  node('small', t('Share only your public key. Verify each address with its owner before sending.'));
  const list = node('div');
  const selected = new Set(contacts.filter(c => c.mine === true).map(c => c.key));
  const exclude = input(t('Send without my own key. I may lose access.'), 'checkbox');
  function updateWarning() {
    exclude.checked = false;
    exclude.parentElement.hidden = setup || contacts.some(c => c.mine && selected.has(c.key));
  }
  const error = node('div');
  error.setAttribute('role','alert');
  function save(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      contacts = next;
      draw();
      return true;
    } catch {
      error.textContent = t('Cannot save contacts on this device. Paste public keys directly instead.');
      return false;
    }
  }
  function draw() {
    updateWarning();
    list.replaceChildren();
    for (const contact of contacts) {
      const row = node('div','',list);
      const label = contact.mine ? t('Myself') : contact.name;
      const check = input(`${label} · ${contact.key.slice(0,9)}…${contact.key.slice(-8)}`, 'checkbox', row);
      check.checked = selected.has(contact.key);
      check.onchange = () => {
        if (check.checked) selected.add(contact.key);
        else selected.delete(contact.key);
        updateWarning();
      };
      const details = node('details','',row);
      node('summary', t('Public key'), details);
      const key = input(t('Copy public key'), 'text', details);
      key.value = contact.key;
      key.readOnly = true;
      key.onclick = () => key.select();
      button(t('Forget address'), () => {
        if (save(contacts.filter(c => c !== contact))) selected.delete(contact.key);
      }, details);
    }
  }
  draw();
  const address = input(t('Recipient public key (age1…)'));
  address.oninput = updateWarning;
  const name = input(t('Contact name (optional)'));
  const mine = input(t('This is my public key'), 'checkbox');
  function remember(key, label, self) {
    if (!label || /AGE-SECRET-KEY-/i.test(label)) {
      error.textContent = t('Enter a contact name or mark the address as yours.');
      return false;
    }
    const next = contacts.filter(c => c.key !== key);
    if (!save([...next,{key, name:label, mine:self}])) return false;
    selected.add(key);
    draw();
    error.textContent = '';
    return true;
  }
  let saving = false, generating = false;
  button(t('Save and select address'), async event => {
    const key = address.value.trim(), self = mine.checked, label = name.value.trim();
    const btn = event.currentTarget;
    saving = btn.disabled = true;
    try {
      await ageWriter([key]).encrypt('');
      if (address.value.trim() !== key || name.value.trim() !== label || mine.checked !== self) return;
      if (root.isConnected && remember(key, self ? t('Myself') : label, self)) {
        address.value = name.value = '';
        mine.checked = false;
      }
    } catch { error.textContent = t('Paste a valid age public key, never a private key.'); }
    finally { saving = btn.disabled = false; }
  });
  const create = node('details');
  create.open = setup && !contacts.some(c => c.mine);
  node('summary', t('Create my key pair'), create);
  const hybrid = input(t('Post-quantum hybrid (requires compatible recipients)'), 'checkbox', create);
  const generated = node('div','',create);
  const generate = button(t('Generate keys'), async () => {
    generating = generate.disabled = true;
    try {
      const identity = await (hybrid.checked ? generateHybridIdentity() : generateX25519Identity());
      const key = await identityToRecipient(identity);
      if (!root.isConnected) return;
      const secret = input(t('Private key — save in your password manager. Never share it.'), 'text', generated);
      secret.value = identity;
      secret.readOnly = true;
      secret.onclick = () => secret.select();
      button(t('I saved my private key. Show my public key.'), () => {
        if (!remember(key, t('Myself'), true)) return;
        secret.value = '';
        generated.replaceChildren();
        create.open = false;
        generate.disabled = false;
        list.lastElementChild.querySelector('details').open = true;
      }, generated);
    } catch {
      generate.disabled = false;
      error.textContent = t('Key generation failed on this device.');
    } finally { generating = false; }
  }, create);
  if (!setup) node('small', t('Only checked addresses and the pasted public key can decrypt. Include yourself to keep access. Use all classic or all hybrid keys.'));
  return (sharing = true) => {
    if (saving || generating || generated.childElementCount) throw Error(t('Finish key setup first'));
    if (!sharing) return null;
    if (!exclude.parentElement.hidden && !exclude.checked) {
      error.textContent = t('Include your own address or confirm sending without it.');
      return null;
    }
    error.textContent = '';
    const keys = [...selected];
    if (address.value.trim()) keys.push(address.value.trim());
    return keys;
  };
}
