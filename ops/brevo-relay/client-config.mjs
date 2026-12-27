import { readFileSync, statSync } from 'node:fs';

// The root-owned directory is mounted read-only. Replacing the file atomically
// becomes visible without restarting the service or copying any secret into Git.
export function clientFileReader(file, { now = Date.now } = {}) {
  let checked = -Infinity, fingerprint, clients = [];
  return () => {
    if (!file) return clients;
    const time = now();
    if (time - checked < 1000) return clients;
    let stat;
    try { stat = statSync(file); }
    catch (error) { if (error.code === 'ENOENT') { checked = time; fingerprint = undefined; clients = []; return clients; } throw new Error('Relay client configuration unavailable'); }
    if (!stat.isFile() || stat.size > 65536) throw new Error('Relay client configuration invalid');
    const version = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    if (version !== fingerprint) {
      let value;
      try { value = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error('Relay client configuration invalid'); }
      if (!Array.isArray(value)) throw new Error('Relay client configuration invalid');
      clients = value; fingerprint = version;
    }
    checked = time;
    return clients;
  };
}
