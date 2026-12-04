const express = require('express');
const compression = require('compression');
const path = require('path');
const fs = require('fs');

const app = express();
const port = process.env.PORT || 3000;

const GOOGLE_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxMAkBgfhD47rOBERGpEYhVeqY3Q4byo401V_8KTyK_tMNqgTv7br5Ov5rCS_noIeM7KA/exec';
const SEED_COUNTS_FILE = path.join(__dirname, 'counts.json');
const COUNTS_FILE = path.join(__dirname, 'counts-runtime.json');
const PARTICIPATIONS_FILE = path.join(__dirname, 'participations-runtime.json');
const PARTICIPATIONS_UPLOADS_DIR = path.join(__dirname, 'participations-uploads');

const ALLOWED_CAMPAIGN_SITES = new Set([
  'Chintamani Residency Bibavewadi',
  'Gaganvihar H.S.',
  'Kohinoor jeeva Housing Society',
  'Kumar Park H.S.',
  'Gangadham phase 2',
  'Laxmi Township phase I',
  'Laxmi Township phase II',
  'Laxmi Township phase III',
  'Madhuban housing society',
  'Elite Garden house society',
  'Mahesh Paradise Society',
  'Kumar Prerna housing society',
  'Mont Vert Pristine society',
  'Gold Coast housing society',
  'Irene Tower society',
  'Sigma Aventino Housing society',
  'Majestic Euriska',
  'Alkasa housings Society',
  'Margosa Housing society',
  'Purple castle',
  'Kai. Dashrath Bhangire UPHC Hadapsar',
  'Yugpurush raja Shivchtrapati UPHC Bibwewadi',
  'Shri Sadguru Shankar Mahraj UPHC Indiranagar',
  'Kai. Sadashiv Kawade UPHC',
  'Kai. Bapusaheb Kawade UPHC koregaon park',
  'Genba Tukaram mhaske UPHC Kalas',
  'Kai. Baburao Genba Shewale UPHC aundh road',
  'Umbraj Primary Health Center',
  'Vahagaon Sub Center',
  'Charegaon Sub Center',
  'Primary health centre Sakharwadi, Phaltan Block',
  'Primary health centre Indoli, Karad block',
  'Limb PHC',
  'Maalgaon Sub Centre',
  'Kshetrmahuli PHC',
  'Khed Subcentre',
  'Manyachiwadi',
  'Shirwal PHC',
  'Other'
]);

// Tracks whether the deployed Google Apps Script Web App returns `video_views`, `visitor_count`,
// and `unique_visitors`. Prevents forwarding custom actions to older Apps Script versions where
// unknown actions fall through to the default `pledge` increment.
let appsScriptSupportsVideoViews = false;
let appsScriptSupportsVisitors = false;
let appsScriptSupportsUniqueVisitors = false;

// GZIP compression for fast text, script, CSS and JSON delivery
app.use(compression({
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));

// Body parsers for API endpoints (allow compressed optional photo payloads up to 5mb)
app.use(express.json({ limit: '5mb' }));
app.use(express.text({ type: '*/*', limit: '5mb' }));

function getCounts() {
  try {
    const sourceFile = fs.existsSync(COUNTS_FILE) ? COUNTS_FILE : SEED_COUNTS_FILE;
    if (fs.existsSync(sourceFile)) {
      const data = JSON.parse(fs.readFileSync(sourceFile, 'utf8'));
      return {
        pledge_count: Number(data.pledge_count) || 0,
        quiz_count: Number(data.quiz_count) || 0,
        video_views: Number(data.video_views) || 0,
        visitor_count: Number(data.visitor_count) || 0,
        unique_visitors: Number(data.unique_visitors) || 0
      };
    }
  } catch (err) {
    console.error('Error reading counts file:', err);
  }
  return { pledge_count: 0, quiz_count: 0, video_views: 0, visitor_count: 0, unique_visitors: 0 };
}

function saveCounts(counts) {
  try {
    const payload = {
      pledge_count: Number(counts.pledge_count) || 0,
      quiz_count: Number(counts.quiz_count) || 0,
      video_views: Number(counts.video_views) || 0,
      visitor_count: Number(counts.visitor_count) || 0,
      unique_visitors: Number(counts.unique_visitors) || 0,
      last_updated: new Date().toISOString()
    };
    fs.writeFileSync(COUNTS_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    console.error('Error writing counts.json:', err);
  }
}

// ── Real-Time Counter API (Synchronized with Google Apps Script) ──────────────

// GET: Current counts from Google Apps Script
app.get('/api/pledge', async (req, res) => {
  const existing = getCounts();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const gRes = await fetch(GOOGLE_APPS_SCRIPT_URL, { signal: controller.signal });
    clearTimeout(timeout);
    if (gRes.ok) {
      const data = await gRes.json();
      if (data && Number.isFinite(Number(data.count))) {
        const hasRemoteVideoViews = Object.prototype.hasOwnProperty.call(data, 'video_views') && Number.isFinite(Number(data.video_views));
        const hasRemoteVisitors = Object.prototype.hasOwnProperty.call(data, 'visitor_count') && Number.isFinite(Number(data.visitor_count));
        const hasRemoteUnique = Object.prototype.hasOwnProperty.call(data, 'unique_visitors') && Number.isFinite(Number(data.unique_visitors));
        if (hasRemoteVideoViews) appsScriptSupportsVideoViews = true;
        if (hasRemoteVisitors) appsScriptSupportsVisitors = true;
        if (hasRemoteUnique) appsScriptSupportsUniqueVisitors = true;
        const merged = {
          pledge_count: Number(data.count),
          quiz_count: Number(data.quiz_count) || 0,
          video_views: hasRemoteVideoViews ? Number(data.video_views) : existing.video_views,
          visitor_count: hasRemoteVisitors ? Number(data.visitor_count) : existing.visitor_count,
          unique_visitors: hasRemoteUnique ? Number(data.unique_visitors) : existing.unique_visitors
        };
        saveCounts(merged);
        return res.json({
          count: merged.pledge_count,
          quiz_count: merged.quiz_count,
          video_views: merged.video_views,
          visitor_count: merged.visitor_count,
          unique_visitors: merged.unique_visitors
        });
      }
    }
  } catch (err) {
    console.warn('Apps Script GET fallback to local cache:', err.message);
  }

  // Fallback to local counts if Apps Script is slow
  return res.json({
    count: existing.pledge_count,
    quiz_count: existing.quiz_count,
    video_views: existing.video_views,
    visitor_count: existing.visitor_count,
    unique_visitors: existing.unique_visitors
  });
});

// POST: Increment pledge, quiz, video view, or site visit / distinct visitor count
app.post('/api/pledge', async (req, res) => {
  let action = 'pledge';
  let isUnique = false;
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim().length > 0) {
      body = JSON.parse(body);
    }
    if (body && body.action) {
      action = String(body.action).trim().toLowerCase();
    }
    if (body && body.is_unique === true) {
      isUnique = true;
    }
  } catch (e) {
    // Malformed body: safely default to pledge
  }

  const shouldForwardToAppsScript =
    (action !== 'video_view' || appsScriptSupportsVideoViews) &&
    (action !== 'site_visit' || (appsScriptSupportsVisitors && appsScriptSupportsUniqueVisitors));

  if (shouldForwardToAppsScript) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const forwardPayload = action === 'site_visit' ? { action, is_unique: isUnique } : { action };
      const gRes = await fetch(GOOGLE_APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forwardPayload),
        redirect: 'follow',
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (gRes.ok) {
        const data = await gRes.json();
        if (action === 'quiz_complete' && data && Number.isFinite(Number(data.quiz_count))) {
          const counts = getCounts();
          counts.quiz_count = Number(data.quiz_count);
          saveCounts(counts);
          return res.json({ quiz_count: counts.quiz_count });
        } else if (action === 'video_view' && data && Number.isFinite(Number(data.video_views))) {
          const counts = getCounts();
          counts.video_views = Number(data.video_views);
          saveCounts(counts);
          return res.json({ video_views: counts.video_views });
        } else if (action === 'site_visit' && data && Number.isFinite(Number(data.visitor_count))) {
          const counts = getCounts();
          counts.visitor_count = Number(data.visitor_count);
          if (Number.isFinite(Number(data.unique_visitors))) {
            counts.unique_visitors = Number(data.unique_visitors);
          }
          saveCounts(counts);
          return res.json({
            visitor_count: counts.visitor_count,
            unique_visitors: counts.unique_visitors
          });
        } else if (action === 'pledge' && data && Number.isFinite(Number(data.count))) {
          const counts = getCounts();
          counts.pledge_count = Number(data.count);
          saveCounts(counts);
          return res.json({ count: counts.pledge_count });
        }
      }
    } catch (err) {
      console.warn('Apps Script POST fallback to local increment:', err.message);
    }
  }

  // Fallback if Apps Script is unreachable or doesn't support custom action yet
  const counts = getCounts();
  if (action === 'quiz_complete') {
    counts.quiz_count = (counts.quiz_count || 0) + 1;
    saveCounts(counts);
    return res.json({ quiz_count: counts.quiz_count });
  }

  if (action === 'video_view') {
    counts.video_views = (counts.video_views || 0) + 1;
    saveCounts(counts);
    return res.json({ video_views: counts.video_views });
  }

  if (action === 'site_visit') {
    counts.visitor_count = (counts.visitor_count || 0) + 1;
    if (isUnique) {
      counts.unique_visitors = (counts.unique_visitors || 0) + 1;
    }
    saveCounts(counts);
    return res.json({
      visitor_count: counts.visitor_count,
      unique_visitors: counts.unique_visitors
    });
  }

  counts.pledge_count = (counts.pledge_count || 0) + 1;
  saveCounts(counts);
  return res.json({ count: counts.pledge_count });
});

// POST: Save campaign participation entry (name, site_name, flat_number, optional photo, consent)
app.post('/api/participate', (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim().length > 0) {
      body = JSON.parse(body);
    }
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ ok: false, error: 'Invalid request body' });
    }

    const name = String(body.name || '').trim().slice(0, 120);
    const siteName = String(body.site_name || '').trim();
    const otherSiteName = String(body.other_site_name || '').trim().slice(0, 160);
    const flatNumber = String(body.flat_number || '').trim().slice(0, 60);
    const disposalDate = String(body.disposal_date || '').trim();
    const consent = body.consent === true;

    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(disposalDate) && !Number.isNaN(Date.parse(disposalDate));
    const validOther = siteName !== 'Other' || otherSiteName.length > 0;

    if (!name || !flatNumber || !ALLOWED_CAMPAIGN_SITES.has(siteName) || !validOther || !validDate || !consent) {
      return res.status(400).json({
        ok: false,
        error: 'Please provide your name, site name, flat number, date of disposal, and consent.'
      });
    }

    const entryId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let photoFile = null;

    if (typeof body.photo === 'string' && body.photo.trim().length > 0) {
      const match = body.photo.trim().match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) {
        return res.status(400).json({ ok: false, error: 'Unsupported photo format. Use JPG, PNG or WebP.' });
      }
      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length > 3 * 1024 * 1024) {
        return res.status(400).json({ ok: false, error: 'Photo must be smaller than 3 MB.' });
      }
      if (!fs.existsSync(PARTICIPATIONS_UPLOADS_DIR)) {
        fs.mkdirSync(PARTICIPATIONS_UPLOADS_DIR, { recursive: true });
      }
      photoFile = `${entryId}.${ext}`;
      fs.writeFileSync(path.join(PARTICIPATIONS_UPLOADS_DIR, photoFile), buffer);
    }

    let entries = [];
    if (fs.existsSync(PARTICIPATIONS_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(PARTICIPATIONS_FILE, 'utf8'));
        if (Array.isArray(parsed)) entries = parsed;
      } catch (err) {
        console.warn('Could not parse existing participations-runtime.json:', err.message);
      }
    }

    entries.push({
      id: entryId,
      name,
      site_name: siteName === 'Other' ? `Other: ${otherSiteName}` : siteName,
      other_site_name: siteName === 'Other' ? otherSiteName : null,
      flat_number: flatNumber,
      disposal_date: disposalDate,
      photo_file: photoFile,
      consent: true,
      submitted_at: new Date().toISOString()
    });

    fs.writeFileSync(PARTICIPATIONS_FILE, JSON.stringify(entries, null, 2), 'utf8');
    return res.status(201).json({ ok: true, id: entryId });
  } catch (err) {
    console.error('Error saving participation entry:', err);
    return res.status(500).json({ ok: false, error: 'Unable to save submission right now.' });
  }
});

// Health check endpoint for GoDaddy monitor
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// Protect runtime PII files, uploaded photos, and server internals from static HTTP exposure
app.use((req, res, next) => {
  const reqPath = (req.path || '').toLowerCase();
  if (
    reqPath === '/participations-runtime.json' ||
    reqPath.startsWith('/participations-uploads') ||
    reqPath === '/counts-runtime.json' ||
    reqPath === '/counts.json' ||
    reqPath === '/server.js' ||
    reqPath.startsWith('/.git')
  ) {
    return res.status(404).end();
  }
  return next();
});

// ── Static Asset Serving with High-Performance Caching ────────────────────────
app.use(express.static(__dirname, {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    // HTML pages: revalidate immediately so updates show up
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
    // Static media, fonts, images: aggressive caching for speed
    else if (/\.(webp|png|jpg|jpeg|svg|css|js|woff2|woff|mp4|pdf)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    }
  }
}));

// Route fallback: any unknown route serves index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
