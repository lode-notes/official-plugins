import { stringify } from 'yaml';

export function contactFields() {
  return { name: '', company: '', role: '', email: '', phone: '', website: '', address: '' };
}

export type Contact = ReturnType<typeof contactFields>;

export function readCard(text: string): Contact {
  const fields = contactFields();
  fields.email = text.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/iu)?.[0] ?? '';
  const withoutEmail = fields.email ? text.replace(fields.email, '') : text;
  fields.website = withoutEmail.match(/\b(?:https?:\/\/|www\.)[^\s<>]+|\b[\w-]+\.(?:com|org|net|io|co)(?:\/[^\s<>]*)?\b/iu)?.[0].replace(/[.,;)]+$/u, '') ?? '';
  const phoneLines = text.split(/\r?\n/u).filter((line) => !/@|https?:|www\.|\bfax\b/iu.test(line));
  const numbers = phoneLines.flatMap((line) => line.match(/(?:\+?\d|\(\d)[\d ().-]{5,}\d/gu) ?? [])
    .filter((value) => value.replace(/\D/gu, '').length >= 7 && value.replace(/\D/gu, '').length <= 15);
  fields.phone = numbers[0] ?? '';

  const headings = text.split(/\r?\n/u).map((line) => line.trim())
    .filter((line) => line.length && line.length < 80 && !/[@\d]/u.test(line)
      && !(fields.website && line.includes(fields.website)));
  fields.name = headings.shift() ?? '';
  const role = headings.findIndex((line) => /\b(?:manager|director|engineer|designer|officer|founder|ceo|president|consultant|sales|partner|developer)\b/iu.test(line));
  if (role >= 0) fields.role = headings.splice(role, 1)[0];
  fields.company = headings[0] ?? '';
  return fields;
}

export function fileLink(path: string, label: string) {
  const name = path.split('/').at(-1)!;
  return `[${label}](${encodeURIComponent(name).replace(/[()]/gu, (char) => char === '(' ? '%28' : '%29')})`;
}

export function contactFile(fields: Contact, photoPath: string) {
  const properties = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
  const frontmatter = stringify({ type: 'contact', ...properties }, { lineWidth: 0 });
  const fileName = fields.name.replace(/[\p{Cc}<>:"/\\|?*]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 80).replace(/[ .]+$/u, '');
  return new File([`---\n${frontmatter}---\n\n!${fileLink(photoPath, 'Business card')}\n`], fileName ? `Contact - ${fileName}.md` : 'Contact.md',
    { type: 'text/markdown' });
}
