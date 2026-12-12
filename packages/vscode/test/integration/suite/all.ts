import { commandTests } from './commands.test';
import { editorTests } from './editor.test';
import { languageTests } from './language.test';
import { packTests } from './packs.test';
import { previewTests } from './preview.test';

export const tests = [languageTests, commandTests, editorTests, previewTests, packTests];
