import { t } from '../../shared/translate.js';
import { starter } from './inline-board.js';

export default {
  commands: {
    async 'insert-board'({ editor, notice }) {
      const draft = await editor.snapshot();
      if (!draft) {
        await notice(t('Open a Markdown note in Source mode or Live Preview.'));
        return;
      }
      const from = draft.markdown.length;
      const trailingBreaks = /\n*$/u.exec(draft.markdown)[0].length;
      const prefix = from ? '\n'.repeat(Math.max(0, 2 - trailingBreaks)) : '';
      const insert = prefix + starter + '\n\n';
      const cursor = from + insert.length;
      await editor.applyTransaction([{ from, to: from, insert }], {
        ranges: [{ anchor: cursor, head: cursor }],
        mainIndex: 0,
      });
    },
  },
};
