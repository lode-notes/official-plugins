import type { DocumentHost, PandocFormat, PandocInfo, PandocOptions } from './host';
import { preparePandocSource } from './source';

export const defaultOptions: PandocOptions = {
  reference: false, template: false, tableOfContents: false, citations: false,
};

export const acceptsReference = (writer: string) => ['docx', 'odt', 'pptx'].includes(writer);

export class PandocSession {
  info = $state.raw<PandocInfo | null>(null);
  checking = $state(false);
  busy = $state(false);
  error = $state('');
  writer = $state('docx');
  options = $state({ ...defaultOptions });

  selectWriter(writer: string) {
    this.writer = writer;
    this.options = { ...defaultOptions };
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
        this.selectWriter(found.formats[0]?.writer ?? '');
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
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
