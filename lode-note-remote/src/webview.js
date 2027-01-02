function binding(project, path) {
  const key = 'lode.note-remote.v1:' + JSON.stringify([project, path]);
  return {
    read: () => JSON.parse(localStorage.getItem(key) ?? 'null'),
    write: value => value ? localStorage.setItem(key, JSON.stringify(value)) : localStorage.removeItem(key),
  };
}
function activate(api) {
  const title = t('Note Remote');
  const available = ({ kind, path }) => kind === 'note' && !!path ? true : null;
  async function open({ path }) {
    if (!path) return;
    await api.dialogs.open({
      title,
      mount(root, { signal }) { return mount(root, api, path, signal); },
    });
  }
  api.commands.register('note-remote', { title, available, run: open });
  api.menus.register('note-remote', 'note', context => available(context) ? [{ label: title, run: open }] : []);
}

function mount(root, api, path, signal) {
  const doc = root.ownerDocument;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const wrapper = make('section');
  wrapper.style.cssText = 'display:grid;gap:.65rem;min-width:0';
  const status = make('p');
  status.setAttribute('role', 'status');
  status.style.overflowWrap = 'anywhere';
  wrapper.append(make('strong', path));
  root.append(wrapper);
  if (!api.notes?.read || !api.notes?.update || !api.secrets) {
    wrapper.append(make('p', t('Allow note access and device credentials in plugin settings.')));
    return;
  }

  const store = binding(api.project, path);
  let saved = store.read(), review = null, busy = false;
  const current = () => target(repository.value, branch.value, file.value);
  const controls = [];
  const input = (label, value, type = 'text') => {
    const field = make('label', label);
    field.style.cssText = 'display:grid;gap:.25rem';
    const node = make('input');
    node.type = type; node.value = value ?? ''; node.autocomplete = 'off';
    field.append(node); wrapper.append(field); controls.push(node);
    return node;
  };
  const repository = input(t('Repository (owner/name)'), saved?.repository);
  const branch = input(t('Branch'), saved?.branch ?? 'main');
  const file = input(t('Markdown file path'), saved?.path ?? path);
  const token = input(t('GitHub personal access token'), '', 'password');
  wrapper.append(make('p', t('The token is stored on this device. Only the selected note is sent to GitHub.')));
  const actions = make('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:.4rem';
  wrapper.append(actions, status);
  const preview = make('div');
  preview.style.cssText = 'display:grid;gap:.5rem';
  wrapper.append(preview);
  const syncActions = make('div');
  syncActions.style.cssText = actions.style.cssText;
  wrapper.append(syncActions);

  function invalidate() {
    review = null; preview.replaceChildren(); status.textContent = '';
    updateButtons();
  }
  function button(parent, label, run) {
    const node = make('button', label); node.type = 'button';
    node.addEventListener('click', () => void perform(run));
    parent.append(node); controls.push(node); return node;
  }
  function updateButtons() {
    for (const node of controls) node.disabled = busy;
    if (busy) return;
    check.disabled = !saved;
    unlink.disabled = !saved;
    push.disabled = !review || review.mode === 'equal';
    pull.disabled = push.disabled;
    sync.disabled = !review || !['push', 'pull', 'equal'].includes(review.mode);
  }
  async function perform(run) {
    if (busy || signal.aborted) return;
    busy = true; updateButtons();
    try { await run(); }
    catch (error) {
      if (!signal.aborted) {
        invalidate();
        status.textContent = error instanceof Error && error.message ? error.message : t('Operation failed.');
      }
    } finally { busy = false; if (!signal.aborted) updateButtons(); }
  }
  function sameTarget(a, b) {
    return a && b && a.repository === b.repository && a.branch === b.branch && a.path === b.path;
  }
  const save = button(actions, t('Save'), async () => {
    const destination = current();
    if (token.value.trim()) {
      await api.secrets.set('github-token', token.value.trim());
      token.value = '';
    }
    const next = { repository: destination.repository, branch: destination.branch, path: destination.path,
      base: sameTarget(saved, destination) ? saved.base : null };
    store.write(next); saved = next; invalidate(); status.textContent = t('Saved');
  });
  const unlink = button(actions, t('Unlink'), async () => {
    store.write(null); saved = null; invalidate(); status.textContent = t('Unlinked');
  });
  const forget = button(actions, t('Forget token'), async () => {
    await api.secrets.remove('github-token'); token.value = ''; invalidate(); status.textContent = t('Token removed.');
  });
  async function credentials() {
    if (!sameTarget(saved, current()) || token.value.trim()) throw new Error(t('Save the destination and token first.'));
    const value = await api.secrets.get('github-token');
    if (!value) throw new Error(t('Save a GitHub personal access token first.'));
    return value;
  }
  function showText(label, text) {
    const field = make('label', label);
    field.style.cssText = 'display:grid;gap:.25rem';
    const area = make('textarea'); area.readOnly = true; area.rows = 6; area.value = text;
    field.append(area); preview.append(field);
  }
  const check = button(actions, t('Check revisions'), async () => {
    invalidate();
    const secret = await credentials(), destination = current();
    // Refresh the stored binding in case another window changed it.
    const latest = store.read();
    if (!sameTarget(saved, latest)) throw new Error(t('The destination changed. Reopen this dialog.'));
    saved = latest;
    const local = await api.notes.read(path);
    encode(local);
    const remote = await request(destination, secret, signal);
    const localHash = await digest(local), remoteHash = await digest(remote.markdown);
    if (signal.aborted) return;
    if (await api.notes.read(path) !== local) throw new Error(t('The note changed. Check revisions again.'));
    const mode = direction(localHash, remoteHash, saved.base);
    review = { destination, local, localHash, remote, remoteHash, mode, base: saved.base };
    if (mode === 'equal') {
      saved = { ...saved, base: localHash }; store.write(saved);
      review.base = localHash;
      status.textContent = t('Local and remote revisions match.');
    } else {
      status.textContent = mode === 'conflict' ? t('Both revisions differ or have no common baseline. Review before choosing a direction.')
        : mode === 'push' ? t('Only the local note changed.') : t('Only the remote note changed.');
      showText(t('Local note'), local);
      showText(t('Remote note'), remote.markdown);
      preview.append(make('p', t('Push replaces the remote file. Pull replaces the local note.')));
    }
  });
  async function apply(mode) {
    const snapshot = review;
    if (!snapshot) return;
    const secret = await credentials();
    const latest = store.read();
    if (!sameTarget(latest, snapshot.destination) || latest.base !== snapshot.base) throw new Error(t('The destination changed. Reopen this dialog.'));
    if (await api.notes.read(path) !== snapshot.local) throw new Error(t('The note changed. Check revisions again.'));
    const remote = await request(snapshot.destination, secret, signal);
    if (remote.sha !== snapshot.remote.sha) throw new Error(t('The remote changed. Check revisions again.'));
    if (signal.aborted) return;
    if (await api.notes.read(path) !== snapshot.local) throw new Error(t('The note changed. Check revisions again.'));
    if (signal.aborted) return;
    if (mode === 'push') await request(snapshot.destination, secret, signal, { markdown: snapshot.local, sha: remote.sha });
    if (mode === 'pull') await api.notes.update(path, snapshot.local, remote.markdown);
    if (signal.aborted) return;
    // Do not recreate a binding removed in another window during the network request.
    const after = store.read();
    if (sameTarget(after, snapshot.destination) && after.base === snapshot.base) {
      saved = { ...after, base: mode === 'pull' ? snapshot.remoteHash : snapshot.localHash };
      store.write(saved);
    }
    invalidate(); status.textContent = await api.notes.read(path) === (mode === 'pull' ? remote.markdown : snapshot.local)
      ? t('Local and remote revisions synchronized.') : t('The note changed. Check revisions again.');
  }
  const push = button(syncActions, t('Push local revision'), () => apply('push'));
  const pull = button(syncActions, t('Pull remote revision'), () => apply('pull'));
  const sync = button(syncActions, t('Sync'), () => apply(review.mode));
  for (const field of [repository, branch, file, token]) field.addEventListener('input', invalidate);
  updateButtons();
  return () => wrapper.remove();
}
