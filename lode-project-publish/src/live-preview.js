(() => {
  const scriptElement = document.currentScript;
  const script = new URL(scriptElement.src);
  const revision = script.search.slice(1);
  const endpoint = new URL('preview-revision', script);
  let failures = 0;

  async function check() {
    try {
      const response = await fetch(endpoint, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      failures = 0;
      if (await response.text() !== revision) {
        location.reload();
        return;
      }
    } catch {
      if (++failures === 3) {
        document.title = scriptElement.dataset.stopped;
        const status = document.createElement('h1');
        status.textContent = scriptElement.dataset.stopped;
        document.body.replaceChildren(status);
      }
    }
    setTimeout(check, 800);
  }

  setTimeout(check, 800);
})();
