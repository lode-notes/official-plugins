import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/index-native.js';

const xhtml = (content) => `<html xmlns="http://www.w3.org/1999/xhtml"><body>${content}</body></html>`;
export async function fixture(extra = {}) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 0 });
  const files = {
    'META-INF/container.xml': `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>
      <rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    'OPS/book.opf': `<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="id" version="3.0">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">fixture</dc:identifier>
      <dc:title>Fixture</dc:title></metadata><manifest>
      <item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>
      <item id="one" href="one.xhtml" media-type="application/xhtml+xml"/>
      <item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest>
      <spine><itemref idref="one"/><itemref idref="two"/></spine></package>`,
    'OPS/nav.xhtml': xhtml(`<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>
      <li><a href="one.xhtml">First chapter</a><ol><li><a href="two.xhtml#topic">Second chapter</a></li></ol></li></ol></nav>`),
    'OPS/one.xhtml': xhtml('<p>Start here.</p>'),
    'OPS/two.xhtml': xhtml(`<h1 id="topic">Second chapter</h1>
      <p>A <em>searchable</em> passage.</p><p>A searchable passage.</p>
      <script>DO_NOT_INDEX</script><iframe src="https://outside.invalid/"/><svg/>
      <p style="background:url(https://outside.invalid)" onclick="alert(1)"><a href="https://outside.invalid">External</a>
      <a href="one.xhtml">Back</a><img src="https://outside.invalid/a.jpg" alt="Remote"/></p>`),
    ...extra,
  };
  for (const [path, text] of Object.entries(files)) {
    if (text !== null) await zip.add(path, new TextReader(text));
  }
  return zip.close();
}
