const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function openDelimited(bytes: Uint8Array, separator: ',' | '\t') {
  const source = utf8.decode(bytes);
  const bom = source.startsWith('\ufeff') ? '\ufeff' : '';
  const text = source.slice(bom.length);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  let newline = '';
  let ended = false;
  const pushField = () => { row.push(field); field = ''; closed = false; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    ended = false;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += char; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === separator) pushField();
    else if (char === '\r' || char === '\n') {
      const line = char === '\r' && text[i + 1] === '\n' ? char + text[++i] : char;
      newline ||= line;
      pushRow();
      ended = true;
    } else if (closed || (char === '"' && field)) throw new Error('This file has an invalid quoted field.');
    else if (char === '"') quoted = true;
    else field += char;
  }
  if (quoted) throw new Error('This file has an unclosed quoted field.');
  if (text && !ended) pushRow();
  const lineEnding = newline || '\n';

  return {
    get(row: number, column: number) { return rows[row - 1]?.[column - 1] ?? ''; },
    rowWidth(row: number) { return rows[row - 1]?.length ?? 0; },
    set(row: number, column: number, value: string) {
      while (rows.length < row) rows.push([]);
      const fields = rows[row - 1];
      while (fields.length < column) fields.push('');
      fields[column - 1] = value;
    },
    serialize() {
      const quote = (value: string) => value.includes(separator) || /["\r\n]/.test(value)
        ? `"${value.replaceAll('"', '""')}"` : value;
      const lines = rows.map((fields) => fields.map(quote).join(separator));
      if (ended) lines.push('');
      return new TextEncoder().encode(bom + lines.join(lineEnding));
    },
  };
}
