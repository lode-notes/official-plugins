const fenceLine = /^ {0,3}(`{3,}|~{3,})(.*)$/u;
const opaqueInline = /!?\[\[[^\]\n]*(?:\]\]|$)|\]\([^)]*(?:\)|$)|\b(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>]+|(?<![\\\p{L}\p{N}])\$(?![\s$\d])[^$\n]+\$(?![\d$])|[@#^][\p{L}\p{M}\p{N}_/-]+/giu;
const spaces = (text) => ' '.repeat(text.length);

function maskInline(line) {
  // Pair delimiters of equal width. An unfinished span is opaque through the end of the line.
  const parts = [];
  let start = 0;
  let opener;
  for (const delimiter of line.matchAll(/\\.|(`+)/gu)) {
    if (!delimiter[1]) continue;
    if (!opener) opener = delimiter;
    else if (delimiter[0] === opener[0]) {
      const end = delimiter.index + delimiter[0].length;
      parts.push(line.slice(start, opener.index).replace(opaqueInline, spaces), spaces(line.slice(opener.index, end)));
      start = end;
      opener = undefined;
    }
  }
  if (opener) {
    parts.push(line.slice(start, opener.index).replace(opaqueInline, spaces), spaces(line.slice(opener.index)));
  } else parts.push(line.slice(start).replace(opaqueInline, spaces));
  return parts.join('');
}

// Keep UTF-16 offsets so matches can be applied directly to the editor snapshot.
export function prose(markdown, inline = maskInline) {
  let fence;
  let math = false;
  let metadata = /^(?:\uFEFF)?---[ \t]*\r?\n/u.test(markdown);
  return markdown.split('\n').map((line, index) => {
    if (metadata) {
      if (index && /^(?:---|\.\.\.)\s*$/u.test(line)) metadata = false;
      return spaces(line);
    }
    const text = line.replace(/^(?: {0,3}>[ \t]?)+|\r$/gu, '');
    const marker = fenceLine.exec(text);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      return spaces(line);
    }
    if (/^ {0,3}\$\$\s*$/u.test(text)) {
      math = !math;
      return spaces(line);
    }
    if (math) return spaces(line);
    if (marker && (marker[1][0] === '~' || !marker[2].includes('`'))) {
      fence = marker[1];
      return spaces(line);
    }
    return inline(line);
  }).join('\n');
}
