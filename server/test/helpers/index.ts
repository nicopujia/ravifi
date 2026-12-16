/**
 * The server test fixture contract of `architecture/13-testing-strategy.md` § Layer 2.
 * Tests import from here only.
 */

export { createTestApp, type TestApp, type TestAppOverrides } from './app.js';
export { FixedClock, DEFAULT_TEST_NOW } from './clock.js';
export { MemoryMailer } from './mail.js';
export { MemoryPush, fixtureDevice, generateVapid } from './push.js';
export { fixtureJpeg, fixtureZip, type ZipEntry } from './fixtures.js';
export {
  seedAccount,
  seedSnapshot,
  signedInHeaders,
  type SeedAccountOptions,
  type SeedSnapshotOptions,
  type SeededAccount,
} from './seed.js';
