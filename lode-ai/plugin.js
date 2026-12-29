globalThis.LodePlugin = {
  default: {
    commands: {
      ask: ({ ai }) => ai.open('auto'),
      'ask-selection': ({ ai }) => ai.open('selection'),
      'ask-note': ({ ai }) => ai.open('note'),
      'ask-notes': ({ ai }) => ai.open('selected-notes'),
      'ask-project': ({ ai }) => ai.open('project-search'),
    },
  },
};
