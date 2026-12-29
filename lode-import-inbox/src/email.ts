import PostalMime, { type Address } from 'postal-mime';
import { stringify } from 'yaml';
import { attachmentName, fileName, portableFolder } from '../../shared/project-workflows.ts';

export const defaultEmailFolder = 'Imported/Email';
const emailLimit = 16 * 1024 * 1024;
const bodyLimit = 512 * 1024;
const cleanHeader = (value: string) => value.replace(/\s+/gu, ' ').trim();
const subjectKey = (value: string) => cleanHeader(value).normalize('NFC').toLowerCase();
const escapeMarkdown = (value: string) => value.replace(/[\\`*_{}\[\]()<>#+\-.!|~$&]/gu, '\\$&');

export function emailDestination(subject: string, routes: string, fallback = defaultEmailFolder) {
  const key = subjectKey(subject);
  const rules = routes.split(';').map((rule) => rule.trim()).filter(Boolean).map((rule) => {
    const [prefix, folder, ...extra] = rule.split('=>');
    if (!prefix.trim() || folder === undefined || extra.length) throw new Error('Enter email subject routes as Subject prefix => Folder.');
    return { prefix: subjectKey(prefix), folder: portableFolder(folder, false) };
  });
  return rules.find(({ prefix }) => key.startsWith(prefix))?.folder ?? portableFolder(fallback);
}

function addressText(entry: Address): string {
  if (entry.group) return `${entry.name}: ${entry.group.map(addressText).join(', ')};`;
  return entry.name ? `${entry.name} <${entry.address}>` : entry.address;
}

function emailHtmlText(html: string) {
  // Template contents are inert; never mount the email or load its remote resources.
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('head, title, script, style, noscript, template').forEach((element) => element.remove());
  template.content.querySelectorAll('br, p, div, li, tr, blockquote, h1, h2, h3, h4, h5, h6')
    .forEach((element) => element.after('\n'));
  return template.content.textContent ?? '';
}

export async function readEmail(file: File) {
  if (!/\.eml$/iu.test(file.name) || !file.size || file.size > emailLimit) {
    throw new Error('Choose a non-empty .eml file no larger than 16 MiB.');
  }
  const mail = await PostalMime.parse(file, {
    maxNestingDepth: 24, maxPartCount: 256, maxHeadersSize: 128 * 1024, forceRfc822Attachments: true,
  });
  if (!mail.headers.some(({ key }) => /^(?:from|to|date|subject|message-id|mime-version|content-type)$/u.test(key))) {
    throw new Error('This file does not contain recognizable email headers.');
  }
  const subject = cleanHeader(mail.subject ?? '');
  const body = (mail.text?.trim() || (mail.html ? emailHtmlText(mail.html) : '')).replace(/\r\n?/gu, '\n').trim();
  if (new TextEncoder().encode(body).byteLength > bodyLimit) throw new Error('The email body exceeds the 512 KiB preview limit.');
  const fields = {
    subject, from: mail.from && addressText(mail.from), to: mail.to?.map(addressText).join(', '),
    cc: mail.cc?.map(addressText).join(', '), date: mail.date, message_id: mail.messageId, source_file: file.name,
  };
  const properties = Object.fromEntries(Object.entries(fields).filter(([, value]) => value)
    .map(([key, value]) => [key, cleanHeader(value!)]));
  const attachments = mail.attachments.map(({ filename, content, mimeType }, index) => {
    const name = filename || `Attachment ${index + 1}${mimeType === 'message/rfc822' ? '.eml' : ''}`;
    return new File([ArrayBuffer.isView(content) ? Uint8Array.from(content) : content], attachmentName(name), { type: mimeType });
  });
  const title = attachmentName(subject.replace(/[/\\]/gu, '_') || file.name.slice(0, -4) || 'Imported email');
  return { subject, title, body, properties, attachments };
}

export function emailNote(email: Awaited<ReturnType<typeof readEmail>>, title: string, paths: readonly string[]) {
  const links = paths.map((path) => {
    const name = fileName(path);
    const href = encodeURIComponent(name).replace(/[()]/gu, (char) => char === '(' ? '%28' : '%29');
    return `- [${escapeMarkdown(name)}](${href})`;
  });
  const frontmatter = stringify({ type: 'email', ...email.properties }, { lineWidth: 0 });
  return [`---\n${frontmatter}---`, `# ${escapeMarkdown(title)}`, escapeMarkdown(email.body),
    links.length ? `## Attachments\n\n${links.join('\n')}` : ''].filter(Boolean).join('\n\n') + '\n';
}
