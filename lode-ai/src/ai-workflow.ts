export function splitWorkflow(markdown: string) {
  const preamble: string[] = [];
  const items: string[][] = [];
  let lines = preamble;
  let fence: string | undefined;
  for (const line of markdown.trim().split(/\r\n?|\n/)) {
    const step = !fence && /^\d{1,9}[.)][ \t]+(\S.*)$/.exec(line);
    const content = step ? step[1] : line;
    if (step) {
      lines = [];
      items.push(lines);
    }
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(content);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
    } else if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = marker[1];
    }
    lines.push(content);
  }
  // A single instruction keeps its original Markdown, including any numbering.
  if (items.length < 2) return { preamble: '', steps: [markdown.trim()] };
  return { preamble: preamble.join('\n').trim(), steps: items.map((item) => item.join('\n').trim()) };
}
