import type { DocumentHost, PandocFormat, PandocInfo, PandocOptions } from './host';
import { preparePandocSource } from './source';

export const defaultOptions: PandocOptions = {
  reference: false, template: false, tableOfContents: false, citations: false,
};

const optionsKey = (writer: string) => `lode.pandoc-export.options.v1:${writer}`;

export const acceptsReference = (writer: string) => ['docx', 'odt', 'pptx'].includes(writer);

export class PandocSession {
  private unsavedOptions = new Map<string, PandocOptions>();
  private preferredWriter = 'docx';
  info = $state.raw<PandocInfo | null>(null);
  checking = $state(false);
  busy = $state(false);
  error = $state('');
  writer = $state('docx');
  options = $state.raw(this.savedOptions(this.writer));

  selectWriter(writer: string) {
    this.writer = writer;
    this.options = this.savedOptions(writer);
  }

  setPreferredWriter(writer: string) {
    if (writer === this.preferredWriter) return;
    this.preferredWriter = writer;
    this.selectWriter(this.preferredFormat(this.info?.formats));
  }

  private preferredFormat(formats?: PandocFormat[]) {
    if (!formats?.length || formats.some(({ writer }) => writer === this.preferredWriter)) return this.preferredWriter;
    return formats[0].writer;
  }

  setOption(option: keyof PandocOptions, value: boolean) {
    const writer = this.writer;
    const options = { ...this.savedOptions(writer), [option]: value };
    this.options = options;
    try {
      localStorage.setItem(optionsKey(writer), JSON.stringify(options));
      this.unsavedOptions.delete(writer);
    } catch { this.unsavedOptions.set(writer, options); }
  }

  savedOptions(writer: string): PandocOptions {
    const remembered = this.unsavedOptions.get(writer);
    if (remembered) return remembered;
    try {
      const value = JSON.parse(localStorage.getItem(optionsKey(writer)) ?? 'null') as Partial<PandocOptions> | null;
      return {
        reference: value?.reference === true,
        template: value?.template === true,
        tableOfContents: value?.tableOfContents === true,
        citations: value?.citations === true,
      };
    } catch { return { ...defaultOptions }; }
  }

  constructor(private document: DocumentHost, private formatsChanged: (formats: PandocFormat[]) => void) {}

  getPandoc() {
    return this.document.openLink('https://pandoc.org/installing.html');
  }

  async check(locate = false) {
    if (this.checking || this.busy) return;
    this.checking = true;
    this.error = '';
    try {
      const found = await this.document.native({ type: locate ? 'locate' : 'status' }) as PandocInfo | null;
      if (locate && !found) return;
      this.info = found;
      if (found && !found.formats.some(({ writer }) => writer === this.writer)) {
        this.selectWriter(this.preferredFormat(found.formats));
      }
      this.formatsChanged(found?.formats ?? []);
    } catch (error) {
      if (!locate) {
        this.info = null;
        this.formatsChanged([]);
      }
      this.error = errorMessage(error);
    } finally {
      this.checking = false;
    }
  }

  async export(path: string, format: PandocFormat, options = defaultOptions) {
    if (this.busy || this.checking) return;
    this.busy = true;
    try {
      const document = await this.document.source(path);
      const citations = options.citations && format.writer !== 'pptx';
      const { source, metadata } = await preparePandocSource(document, format.writer, citations, this.document.textStyleRanges);
      const result = await this.document.native({
        type: 'export', writer: format.writer, source, metadata, name: document.name, label: format.label,
        extension: format.extension, reference: options.reference && acceptsReference(format.writer),
        template: options.template ? format.templateExtension : undefined,
        tableOfContents: !!format.tableOfContents && options.tableOfContents, citations,
      }) as { warning: string } | null;
      return result;
    } finally {
      this.busy = false;
    }
  }

  async convertEbook(format: PandocFormat) {
    const readers = this.info?.ebookReaders;
    if (this.busy || this.checking || !this.info?.ebookConversion || !readers?.length) return;
    this.busy = true;
    try {
      return await this.document.native({
        type: 'ebook', writer: format.writer, label: format.label, extension: format.extension, readers,
      }) as { warning: string } | null;
    } finally {
      this.busy = false;
    }
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
