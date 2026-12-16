/**
 * Builds the dependency container of `architecture/05-server-runtime.md` § Composition.
 *
 * Shared by the HTTP entry point, `npm run migrate`, the operator CLI and the test helpers, so
 * there is exactly one description of how the pieces fit together.
 */

import type Database from 'better-sqlite3';
import { createWithTransaction } from './db/connection.js';
import { systemClock } from './lib/clock.js';
import { ulidGenerator } from './lib/ids.js';
import { createLogger } from './lib/logger.js';
import { createMailer } from './mail/index.js';
import { createMediaService } from './media/index.js';
import { createPushTransport } from './push/index.js';
import { createRepositories } from './repositories/index.js';
import type {
  Clock,
  Config,
  Deps,
  IdGenerator,
  Logger,
  MediaService,
  Mailer,
  PushTransport,
} from './types.js';

export interface DepsOverrides {
  clock?: Clock;
  ids?: IdGenerator;
  logger?: Logger;
  mail?: Mailer;
  /** Used only when `config.vapid` is set, like the real one. */
  push?: PushTransport;
  /** Receives the partially built container, because the media service needs `config`. */
  media?: (deps: Deps) => MediaService;
}

export function createDeps(
  config: Config,
  db: Database.Database,
  overrides: DepsOverrides = {},
): Deps {
  const clock = overrides.clock ?? systemClock;
  const ids = overrides.ids ?? ulidGenerator;
  const logger = overrides.logger ?? createLogger(config);

  // `media` is constructed against the container it belongs to, so the object is filled in place.
  const deps = {
    config,
    db,
    clock,
    ids,
    logger,
    repos: createRepositories(db, ids, clock),
    media: undefined as unknown as MediaService,
    mail: overrides.mail ?? createMailer(config, logger),
    push: config.vapid && (overrides.push ?? createPushTransport(config.vapid)),
    withTransaction: createWithTransaction(db),
  } satisfies Deps;

  deps.media = (overrides.media ?? createMediaService)(deps);
  return deps;
}
