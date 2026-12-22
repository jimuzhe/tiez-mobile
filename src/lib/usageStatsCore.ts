/**
 * Anonymous usage count: at most once a day, a random id with the platform and
 * app version. The id is made only for this; it is never the id used for
 * pairing or sync. The keyboard never reports.
 *
 * No platform imports here, so scripts/usage-stats.test.mts can run it in Node.
 */

const OFF_KEY = 'tiez:usage-stats-off';
const ID_KEY = 'tiez:usage-stats-id';
const LAST_DAY_KEY = 'tiez:usage-stats-last-day';
const RETRY_AFTER_MS = 30 * 60 * 1000;

export interface UsageReport {
  id: string;
  platform: string;
  version: string;
}

interface Deps {
  storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  };
  /** The first-launch guide, which tells people about this, has been passed. */
  informed(): Promise<boolean>;
  newId(): string;
  send(report: UsageReport): Promise<void>;
  platform: string;
  version: string;
  now?(): Date;
}

export function createUsageStats({ storage, informed, newId, send, platform, version, now = () => new Date() }: Deps) {
  let running = false;
  let lastAttempt = -Infinity;

  const isEnabled = async () => (await storage.getItem(OFF_KEY)) !== '1';

  const setEnabled = async (enabled: boolean) => {
    if (enabled) {
      await storage.removeItem(OFF_KEY);
      lastAttempt = -Infinity;
    } else {
      await storage.setItem(OFF_KEY, '1');
      await storage.removeItem(ID_KEY);
      await storage.removeItem(LAST_DAY_KEY);
    }
  };

  /** Never throws: a report that can't be sent is tried again later. */
  const reportDaily = async () => {
    const time = now();
    if (running || time.getTime() - lastAttempt < RETRY_AFTER_MS) return;
    running = true;
    try {
      const day = [time.getFullYear(), time.getMonth() + 1, time.getDate()].join('-');
      if (!(await isEnabled()) || !(await informed())) return;
      if ((await storage.getItem(LAST_DAY_KEY)) === day) return;

      let id = await storage.getItem(ID_KEY);
      if (!id) {
        id = newId();
        await storage.setItem(ID_KEY, id);
      }
      lastAttempt = time.getTime();
      await send({ id, platform, version });
      if (await isEnabled()) await storage.setItem(LAST_DAY_KEY, day);
    } catch {
      // Quiet on purpose: this must never get in the way of using the app.
    } finally {
      running = false;
      // Turned off while this was running: leave no id behind.
      if (!(await isEnabled().catch(() => true))) await storage.removeItem(ID_KEY).catch(() => {});
    }
  };

  return { isEnabled, setEnabled, reportDaily };
}
