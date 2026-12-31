export function splitWorkflow(markdown: string) {
  const preamble: string[] = [];
  const items: string[][] = [];
  let lines = preamble;
  let fence: string | undefined;
  for (const line of markdown.trim().split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
    } else if (marker) {
      fence = marker[1];
    } else {
      const step = /^\d{1,9}[.)][ \t]+(\S.*)$/.exec(line);
      if (step) {
        lines = [step[1]];
        items.push(lines);
        continue;
      }
    }
    lines.push(line);
  }
  // A single instruction keeps its original Markdown, including any numbering.
  if (items.length < 2) return { preamble: '', steps: [markdown.trim()] };
  return { preamble: preamble.join('\n').trim(), steps: items.map((item) => item.join('\n').trim()) };
}
