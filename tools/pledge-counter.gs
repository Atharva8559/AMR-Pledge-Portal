/**
 * DISPOSEFORHEALTH — counter backend (Google Apps Script)
 *
 * Tracks SIX independent numbers:
 *   • Pledge completions   → stored under PLEDGE_KEY,         returned as { count: N }
 *   • Quiz completions     → stored under QUIZ_KEY,           returned as { quiz_count: N }
 *   • Animated video views → stored under VIDEO_KEY,          returned as { video_views: N }
 *   • Total site visits    → stored under VISITOR_KEY,        returned as { visitor_count: N }
 *   • Distinct visitors    → stored under UNIQUE_VISITOR_KEY, returned as { unique_visitors: N }
 *   • Campaign entries     → stored under PARTICIPATE_KEY,    returned as { participation_count: N }
 *
 * Nothing else is stored — no names, no contact details, no IP addresses.
 *
 * ─── DEPLOY / REDEPLOY ───────────────────────────────────────────────────────
 *
 *  First-time deploy:
 *   1. Go to https://script.google.com → New project.
 *   2. Replace Code.gs with this file.
 *   3. Deploy ▸ New deployment ▸ Type = Web app.
 *      Execute as: Me   |   Who has access: Anyone
 *   4. Copy the Web app URL and paste it into PLEDGE_COUNTER_URL in app.js.
 *
 *  Updating an existing deployment (what you need to do now):
 *   1. Open your existing project at https://script.google.com.
 *   2. Replace the script with this file and click Save.
 *   3. Deploy ▸ Manage deployments ▸ Edit (pencil) the live deployment.
 *   4. Change "Version" to "New version" and click Deploy.
 *      *** The URL stays exactly the same — no changes needed in app.js. ***
 *
 * ─── GET request ─────────────────────────────────────────────────────────────
 * Returns all totals without incrementing any:
 *   { "count": 42, "quiz_count": 17, "video_views": 128, "visitor_count": 540, "unique_visitors": 310 }
 *
 * ─── POST request ─────────────────────────────────────────────────────────────
 * Body must be JSON with an "action" field:
 *   { "action": "pledge" }                        → increments pledge counter, returns { "count": N }
 *   { "action": "quiz_complete" }                 → increments quiz counter,   returns { "quiz_count": N }
 *   { "action": "video_view" }                    → increments video views,    returns { "video_views": N }
 *   { "action": "site_visit", "is_unique": true } → increments visits (and unique_visitors if is_unique),
 *                                                   returns { "visitor_count": N, "unique_visitors": M }
 *
 * ─── STARTING COUNTS ─────────────────────────────────────────────────────────
 * If the campaign already has genuine pledge totals from before this script,
 * set STARTING_PLEDGE_COUNT to that real number. Never invent a number.
 */

var STARTING_PLEDGE_COUNT        = 0;   // only ever a real, defensible figure
var STARTING_QUIZ_COUNT          = 0;
var STARTING_VIDEO_VIEWS         = 0;
var STARTING_VISITOR_COUNT       = 0;
var STARTING_UNIQUE_VISITORS     = 0;
var STARTING_PARTICIPATION_COUNT = 0;

var PLEDGE_KEY         = 'dfh_pledge_count';
var QUIZ_KEY           = 'dfh_quiz_count';
var VIDEO_KEY          = 'dfh_video_views';
var VISITOR_KEY        = 'dfh_visitor_count';
var UNIQUE_VISITOR_KEY = 'dfh_unique_visitors';
var PARTICIPATE_KEY    = 'dfh_participation_count';

// ─── GET: report all counters, never increment ──────────────────────────────
function doGet() {
  return jsonResponse({
    count:               readCount(PLEDGE_KEY,         STARTING_PLEDGE_COUNT),
    quiz_count:          readCount(QUIZ_KEY,           STARTING_QUIZ_COUNT),
    video_views:         readCount(VIDEO_KEY,          STARTING_VIDEO_VIEWS),
    visitor_count:       readCount(VISITOR_KEY,        STARTING_VISITOR_COUNT),
    unique_visitors:     readCount(UNIQUE_VISITOR_KEY, STARTING_UNIQUE_VISITORS),
    participation_count: readCount(PARTICIPATE_KEY,    STARTING_PARTICIPATION_COUNT)
  });
}

// ─── POST: route by action field ─────────────────────────────────────────────
function doPost(e) {
  var body   = {};
  var action = 'pledge';   // safe default: legacy callers that omit action still increment pledges

  try {
    body   = JSON.parse(e.postData.contents);
    action = (body.action || 'pledge').toString().trim().toLowerCase();
  } catch (err) { /* malformed body: treat as pledge */ }

  if (action === 'quiz_complete') {
    var quizTotal = incrementCounter(QUIZ_KEY, STARTING_QUIZ_COUNT);
    return jsonResponse({ quiz_count: quizTotal });
  }

  if (action === 'video_view') {
    var videoTotal = incrementCounter(VIDEO_KEY, STARTING_VIDEO_VIEWS);
    return jsonResponse({ video_views: videoTotal });
  }

  if (action === 'site_visit') {
    var visitorTotal = incrementCounter(VISITOR_KEY, STARTING_VISITOR_COUNT);
    var uniqueTotal  = body.is_unique === true
      ? incrementCounter(UNIQUE_VISITOR_KEY, STARTING_UNIQUE_VISITORS)
      : readCount(UNIQUE_VISITOR_KEY, STARTING_UNIQUE_VISITORS);
    return jsonResponse({
      visitor_count:   visitorTotal,
      unique_visitors: uniqueTotal
    });
  }

  if (action === 'participate') {
    var participationTotal = incrementCounter(PARTICIPATE_KEY, STARTING_PARTICIPATION_COUNT);
    return jsonResponse({ participation_count: participationTotal });
  }

  // Default: 'pledge'
  var pledgeTotal = incrementCounter(PLEDGE_KEY, STARTING_PLEDGE_COUNT);
  return jsonResponse({ count: pledgeTotal });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function readCount(key, startingValue) {
  var props = PropertiesService.getScriptProperties();
  var raw   = props.getProperty(key);
  if (raw === null) return startingValue;
  var n = parseInt(raw, 10);
  return isNaN(n) ? startingValue : n;
}

/**
 * Increment under a lock. Without it two requests arriving simultaneously both
 * read the same value and one increment is silently lost.
 */
function incrementCounter(key, startingValue) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (err) {
    return readCount(key, startingValue);   // busy — report current, don't guess
  }
  try {
    var props = PropertiesService.getScriptProperties();
    var next  = readCount(key, startingValue) + 1;
    props.setProperty(key, String(next));
    return next;
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
