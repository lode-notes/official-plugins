import { Language, Parser } from 'web-tree-sitter';
import { t } from './translate.js';

const aliases = new Map([
  ['js', 'javascript'], ['javascript', 'javascript'], ['jsx', 'javascript'],
  ['ts', 'typescript'], ['typescript', 'typescript'], ['tsx', 'tsx'],
  ['py', 'python'], ['python', 'python'], ['rs', 'rust'], ['rust', 'rust'],
]);
const functionTypes = [
  'function_declaration', 'generator_function_declaration', 'function_expression',
  'generator_function', 'arrow_function', 'method_definition', 'function_definition',
  'lambda', 'function_item',
];
const classTypes = [
  'class', 'class_declaration', 'abstract_class_declaration', 'class_definition',
  'struct_item', 'enum_item', 'trait_item', 'impl_item',
];
const blockTypes = [
  'statement_block', 'class_body', 'block', 'declaration_list', 'field_declaration_list', 'enum_variant_list',
];
const argumentLists = new Set(['arguments', 'argument_list', 'formal_parameters', 'parameters', 'lambda_parameters']);
const commentTypes = new Set(['comment', 'line_comment', 'block_comment']);

const range = (node) => ({ from: node.startIndex, to: node.endIndex });
const bySize = (a, b) => (a.to - a.from) - (b.to - b.from);

function surrounds(node, from, to = from) {
  return node.startIndex <= from && to <= node.endIndex;
}

function enclosingDeclaration(node) {
  const declarator = node.parent;
  const declaration = declarator?.parent;
  if (declarator?.type === 'variable_declarator' && declarator.childForFieldName('value')?.id === node.id &&
      ['lexical_declaration', 'variable_declaration'].includes(declaration?.type) &&
      declaration.namedChildren.filter((child) => child.type === 'variable_declarator').length === 1) {
    node = declaration;
  }
  if (['export_statement', 'decorated_definition'].includes(node.parent?.type)) node = node.parent;
  return node;
}

function innerBlock(node) {
  const braced = node.firstChild?.type === '{' && node.lastChild?.type === '}';
  return { from: node.startIndex + Number(braced), to: node.endIndex - Number(braced) };
}

function symbol(node, kind) {
  if (!node?.isNamed || node.hasError) return;
  const body = node.childForFieldName('body');
  // Rust's unit structs and tuple structs have no foldable scope.
  if (kind === 'function' && !body) return;
  const outer = range(enclosingDeclaration(node));
  const name = node.childForFieldName('name') ??
    (node.parent?.type === 'variable_declarator' ? node.parent.childForFieldName('name') : null) ??
    (node.type === 'impl_item' ? node.childForFieldName('type') : null);
  return {
    kind, name: name?.text.slice(0, 100) || (node.type === 'lambda' ? t('(lambda)') : t('(anonymous)')),
    outer, inner: body ? innerBlock(body) : undefined,
  };
}

function argumentsAt(list, cursor, count) {
  if (list.hasError) return;
  const args = list.namedChildren.filter((node) => !commentTypes.has(node.type));
  const index = args.findIndex((node, i) =>
    cursor >= (args[i - 1]?.endIndex ?? list.startIndex) && cursor <= node.endIndex);
  const first = args[index];
  const last = args[index + count - 1];
  if (!first || !last) return;
  const next = args[index + count];
  const previous = args[index - 1];
  const comma = last.nextSibling?.type === ',' ? last.nextSibling : undefined;
  const inner = { from: first.startIndex, to: last.endIndex };
  // Prefer the following separator. Keep intervening comments attached to their own arguments.
  if (comma) {
    const following = comma.nextSibling;
    const end = following && following.id === next?.id ? next.startIndex : comma.endIndex;
    return { inner, outer: { from: first.startIndex, to: end } };
  }
  if (previous && first.previousSibling?.type === ',') {
    return { inner, outer: { from: first.previousSibling.startIndex, to: last.endIndex } };
  }
  return { inner, outer: inner };
}

function commentRange(node) {
  const text = node.text;
  const delimiters = /^(?:\/\*+[!]?|\/\/[\/!]?[ \t]*|#[ \t]*)/.exec(text)?.[0].length ?? 0;
  const end = text.startsWith('/*') && text.endsWith('*/') ? text.length - 2 : text.length;
  const content = text.slice(delimiters, end);
  const from = node.startIndex + delimiters + content.length - content.trimStart().length;
  const to = node.startIndex + delimiters + content.trimEnd().length;
  return { outer: range(node), inner: { from, to } };
}

function inspectTree(tree, source) {
  let symbols;
  let errors;
  const root = tree.rootNode;
  function syntaxErrors() {
    if (errors) return errors;
    errors = [];
    if (!root.hasError) return errors;
    const stack = [root];
    while (stack.length && errors.length < 200) {
      const node = stack.pop();
      if (node.isMissing || node.isError) {
        errors.push({
          ...range(node),
          message: node.isMissing ? t('Expected {token}', { token: node.type }) : t('Syntax error'),
        });
      }
      for (let i = node.childCount - 1; i >= 0; i--) {
        const child = node.child(i);
        if (child?.isMissing || child?.hasError) stack.push(child);
      }
    }
    return errors;
  }

  return {
    symbols() {
      return symbols ??= [
        ...root.descendantsOfType(functionTypes).flatMap((node) => symbol(node, 'function') ?? []),
        ...root.descendantsOfType(classTypes).flatMap((node) => symbol(node, 'class') ?? []),
      ].sort((a, b) => a.outer.from - b.outer.from || b.outer.to - a.outer.to);
    },
    errors: syntaxErrors,
    expand(from, to) {
      for (let node = root.namedDescendantForIndex(from, to); node; node = node.parent) {
        if (surrounds(node, from, to) && (node.startIndex < from || to < node.endIndex)) return range(node);
      }
    },
    textObject(type, cursor, count) {
      if (type === 'function' || type === 'class') {
        return this.symbols().filter(({ kind, outer }) => kind === type && outer.from <= cursor && cursor < outer.to)
          .sort((a, b) => bySize(a.outer, b.outer))[count - 1];
      }
      for (let node = root.descendantForIndex(cursor, cursor); node; node = node.parent) {
        if (!surrounds(node, cursor) || node.endIndex === cursor) continue;
        if (type === 'argument' && argumentLists.has(node.type)) {
          return argumentsAt(node, cursor, count);
        }
        if (type === 'argument' && node.type === 'arrow_function') {
          const parameter = node.childForFieldName('parameter');
          if (count === 1 && parameter && surrounds(parameter, cursor) && cursor < parameter.endIndex) {
            return { inner: range(parameter), outer: range(parameter) };
          }
        }
        if (type === 'comment' && commentTypes.has(node.type) && --count === 0) return commentRange(node);
        if (type === 'block' && blockTypes.includes(node.type) && !node.hasError && --count === 0) {
          return { outer: range(node), inner: innerBlock(node) };
        }
      }
    },
    functionJump(cursor, count, forward, end) {
      const positions = new Set(this.symbols().filter(({ kind }) => kind === 'function').map(({ outer }) =>
        end ? outer.to - (source.codePointAt(outer.to - 2) > 0xffff ? 2 : 1) : outer.from));
      return [...positions].filter((position) => forward ? position > cursor : position < cursor)
        .sort((a, b) => forward ? a - b : b - a)[count - 1];
    },
  };
}

function pointAt(source, offset) {
  let row = 0;
  let lineStart = 0;
  for (let newline = source.indexOf('\n'); newline >= 0 && newline < offset; newline = source.indexOf('\n', lineStart)) {
    row++;
    lineStart = newline + 1;
  }
  return { row, column: offset - lineStart };
}

function editedTree(previous, source) {
  const oldSource = previous.source;
  const sharedLength = Math.min(oldSource.length, source.length);
  let prefix = 0;
  while (prefix < sharedLength && oldSource[prefix] === source[prefix]) prefix++;
  if (/[\uD800-\uDBFF]/.test(oldSource[prefix - 1] ?? '')) prefix--;
  let suffix = 0;
  while (prefix + suffix < sharedLength && oldSource.at(-1 - suffix) === source.at(-1 - suffix)) suffix++;
  if (/[\uDC00-\uDFFF]/.test(oldSource[oldSource.length - suffix] ?? '')) suffix--;
  if (prefix + suffix < sharedLength / 2) return;
  const oldEnd = oldSource.length - suffix;
  const newEnd = source.length - suffix;
  const tree = previous.tree.copy();
  tree.edit({ startIndex: prefix, oldEndIndex: oldEnd, newEndIndex: newEnd,
    startPosition: pointAt(oldSource, prefix), oldEndPosition: pointAt(oldSource, oldEnd), newEndPosition: pointAt(source, newEnd) });
  return tree;
}

export async function createCodeNavigation(runtime, grammars) {
  await Parser.init({ wasmBinary: runtime, locateFile: (name) => name });
  const parsers = new Map();
  try {
    for (const [name, wasm] of Object.entries(grammars)) {
      const language = await Language.load(wasm);
      parsers.set(name, new Parser().setLanguage(language));
    }
  } catch (error) {
    for (const parser of parsers.values()) parser.delete();
    throw error;
  }

  const cache = new Map();
  const recentByLanguage = new Map();
  let cachedLength = 0;
  function inspect(language, source) {
    const name = aliases.get(language);
    const parser = parsers.get(name);
    if (!parser) return;
    const key = name + '\0' + source;
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      recentByLanguage.set(name, key);
      return cached.result;
    }
    const previous = cache.get(recentByLanguage.get(name));
    const edited = previous && editedTree(previous, source);
    let tree;
    try {
      tree = parser.parse(source, edited);
    } finally {
      edited?.delete();
    }
    if (!tree) return;
    const result = inspectTree(tree, source);
    cache.set(key, { tree, result, source });
    recentByLanguage.set(name, key);
    cachedLength += source.length;
    while (cache.size > 32 || (cache.size > 1 && cachedLength > 1024 * 1024)) {
      const oldest = cache.keys().next().value;
      const entry = cache.get(oldest);
      entry.tree.delete();
      cachedLength -= entry.source.length;
      cache.delete(oldest);
    }
    return result;
  }

  return {
    inspect,
    resolve({ language, source, cursor, kind, count }) {
      const analysis = inspect(language, source);
      if (!analysis) return;
      const [side, type] = kind.split('-', 2);
      if (side === 'next' || side === 'previous') {
        return analysis.functionJump(cursor, count, side === 'next', kind.endsWith('-end'));
      }
      return analysis.textObject(type, cursor, count)?.[side === 'around' ? 'outer' : 'inner'];
    },
    dispose() {
      for (const { tree } of cache.values()) tree.delete();
      cache.clear();
      recentByLanguage.clear();
      for (const parser of parsers.values()) parser.delete();
      parsers.clear();
    },
  };
}
