export function browserPanel({ settings }, t) {
  return {
    blocks: [
      { type: 'text', text: t('Run the Browser Editor server on the computer that holds your project.') },
      { type: 'text', text: t('Open the server address in your browser. Use the browser menu to install the app.') },
      { type: 'input', id: 'address', label: t('Server address'), value: settings.server || '' },
    ],
  };
}
