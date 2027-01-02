import { createTranslator } from '../../shared/translate.js';
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };

export const t = createTranslator({ en, es });
