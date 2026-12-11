const { EventEmitter } = require('events');

const MAX_EVENTS = 100;

class AppEventEmitter extends EventEmitter {
  constructor() {
    super();
    this.activityLog = [];
  }

  /**
   * Record an event entry in the in-memory ring buffer.
   * @param {string} event
   * @param {object} details
   */
  record(event, details = {}) {
    this.activityLog.push({
      event,
      timestamp: new Date().toISOString(),
      details,
    });

    if (this.activityLog.length > MAX_EVENTS) {
      this.activityLog.shift();
    }
  }
}

const appEvents = new AppEventEmitter();

const TRACKED_EVENTS = [
  { name: 'user:registered', logToConsole: true },
  { name: 'user:loggedIn', logToConsole: true },
  { name: 'note:created', logToConsole: true },
  { name: 'note:updated', logToConsole: true },
  { name: 'note:deleted', logToConsole: true },
  { name: 'chat:roomJoined', logToConsole: false },
  { name: 'chat:message', logToConsole: false },
  { name: 'chat:userDisconnected', logToConsole: false },
];

for (const { name, logToConsole } of TRACKED_EVENTS) {
  appEvents.on(name, (details = {}) => {
    appEvents.record(name, details);
    if (logToConsole) {
      console.log(`[event] ${name}`, JSON.stringify(details));
    }
  });
}

/**
 * Return up to `limit` most recent events (newest last or chronological).
 * @param {number} limit
 * @returns {Array<{ event: string, timestamp: string, details: object }>}
 */
function getRecentEvents(limit = 50) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, MAX_EVENTS));
  return appEvents.activityLog.slice(-safeLimit);
}

module.exports = {
  appEvents,
  getRecentEvents,
};
