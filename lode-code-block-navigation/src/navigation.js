import { Language, Parser } from 'web-tree-sitter';

const aliases = new Map([
  ['js', 'javascript'], ['javascript', 'javascript'], ['jsx', 'javascript'],
  ['ts', 'typescript'], ['typescript', 'typescript'], ['tsx', 'tsx'],
]);
const functionTypes = [
  'function_declaration', 'generator_function_declaration', 'function_expression',
  'generator_function', 'arrow_function', 'method_definition',
];

function aroundFunction(node) {
  const declarator = node.parent;
  const declaration = declarator?.parent;
  if (declarator?.type === 'variable_declarator' && declarator.childForFieldName('value')?.id === node.id &&
      (declaration?.type === 'lexical_declaration' || declaration?.type === 'variable_declaration') &&
      declaration.namedChildren.filter((child) => child.type === 'variable_declarator').length === 1) {
    node = declaration;
  }
  if (node.parent?.type === 'export_statement') node = node.parent;
  return { from: node.startIndex, to: node.endIndex };
}

function findFunctions(parser, source) {
  const tree = parser.parse(source);
  if (!tree) return [];
  try {
    return tree.rootNode.descendantsOfType(functionTypes).flatMap((node) => {
      const body = node.childForFieldName('body');
      if (!body || node.hasError) return [];
      const block = body.type === 'statement_block';
      return [{
        outer: aroundFunction(node),
        inner: { from: body.startIndex + Number(block), to: body.endIndex - Number(block) },
      }];
    });
  } finally {
    tree.delete();
  }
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

  let cached;
  return {
    resolve({ language, source, cursor, kind, count }) {
      const parser = parsers.get(aliases.get(language));
      if (!parser) return;
      if (cached?.parser !== parser || cached.source !== source) {
        cached = { parser, source, functions: findFunctions(parser, source) };
      }
      const { functions } = cached;
      if (kind === 'next-function' || kind === 'previous-function') {
        const forward = kind === 'next-function';
        const starts = [...new Set(functions.map(({ outer }) => outer.from))];
        return starts.filter((start) => forward ? start > cursor : start < cursor)
          .sort((a, b) => forward ? a - b : b - a)[count - 1];
      }
      const containing = functions.filter(({ outer }) => cursor >= outer.from && cursor < outer.to)
        .sort((a, b) => (a.outer.to - a.outer.from) - (b.outer.to - b.outer.from));
      const item = containing[count - 1];
      return kind === 'inner-function' ? item?.inner : item?.outer;
    },
    dispose() {
      for (const parser of parsers.values()) parser.delete();
      parsers.clear();
      cached = undefined;
    },
  };
}
