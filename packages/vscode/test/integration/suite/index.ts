// Mocha entry point loaded by VS Code (`extensionTestsPath`). The test files are bundled into this file.
import Mocha from 'mocha';
import { tests } from './all';

export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'bdd', timeout: 60_000, color: false });
  // Defines describe/it/before... as globals, as mocha does when it loads a test file.
  mocha.suite.emit('pre-require', globalThis, 'bundle', mocha);
  for (const register of tests) register();
  return new Promise((resolve, reject) => {
    mocha.run((failures) => (failures ? reject(new Error(`${failures} test(s) failed`)) : resolve()));
  });
}
