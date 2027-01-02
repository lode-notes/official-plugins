import { t } from './translate.js';
import { createCodeNavigation } from './navigation.js';
import { registerCodeTools } from './code-tools.js';

async function unpack(archive) {
  const bytes = Uint8Array.from(atob(archive), (value) => value.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function activate(api) {
  if (!api.codeMirror.registerCodeNavigation) {
    throw new Error(t('Code Block Navigation requires a Lode build with Vim code navigation support.'));
  }
  const [runtime, ...entries] = await Promise.all([
    unpack(TREE_SITTER_RUNTIME),
    ...Object.entries(TREE_SITTER_GRAMMARS).map(async ([name, archive]) => [name, await unpack(archive)]),
  ]);
  if (api.signal.aborted) return;
  const navigation = await createCodeNavigation(runtime, Object.fromEntries(entries));
  api.onDispose(navigation.dispose);
  if (api.signal.aborted) return;
  api.codeMirror.registerCodeNavigation(navigation.resolve, { extendedMotions: true, markdownMotions: true });
  if (api.codeMirror.codeFences) registerCodeTools(api, navigation);
}
