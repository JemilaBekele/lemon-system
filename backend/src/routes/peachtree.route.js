const express = require('express');
const integrationAuth = require('../middlewares/integrationAuth');
const catchAsync = require('../utils/catchAsync');
const peachtree = require('../services/peachtree.service');

const router = express.Router();

// Endpoints for the Peachtree Sync desktop app. Like the e-commerce
// endpoints they use the shared integration key (X-Integration-Key), not a
// user login.

// What is waiting for Peachtree: ?since=YYYY-MM-DD&limit=500
router.get(
  '/api/integration/peachtree/pending',
  integrationAuth,
  catchAsync(async (req, res) => {
    const data = await peachtree.getPending({
      since: req.query.since,
      limit: req.query.limit,
    });
    res.send({ success: true, data });
  }),
);

// What the app did: { results: [{ entityType, localId, status, ... }] }
router.post(
  '/api/integration/peachtree/results',
  integrationAuth,
  catchAsync(async (req, res) => {
    const data = await peachtree.saveResults(req.body?.results);
    res.send({ success: true, data });
  }),
);

// Offer records again: { records: [{ entityType, localId }] }
router.post(
  '/api/integration/peachtree/reset',
  integrationAuth,
  catchAsync(async (req, res) => {
    const data = await peachtree.resetRecords(req.body?.records);
    res.send({ success: true, data });
  }),
);

// Records already handled: ?entityType=&status=&search=&page=&limit=
router.get(
  '/api/integration/peachtree/history',
  integrationAuth,
  catchAsync(async (req, res) => {
    const data = await peachtree.getHistory(req.query);
    res.send({ success: true, data });
  }),
);

module.exports = router;
