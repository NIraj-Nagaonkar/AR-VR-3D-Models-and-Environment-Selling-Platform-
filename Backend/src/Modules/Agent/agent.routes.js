const express = require('express');
const { logger } = require('../../config/logger');
const router = express.Router();
const { authenticate, requireRole } = require('../../middleware/authenticate');
const {
  createRun,
  listRuns,
  getRunById,
  addMessage,
  submitDecision,
  retryRunSession,
  cancelRunSession,
  openRunInUnity,
  streamArtifact,
  getProviders,
  getAgentHealth
} = require('./agent.controller');
const { recoverInterruptedRuns } = require('./agent.orchestrator');

// Steps that were RUNNING when the server stopped can never finish – mark them failed.
recoverInterruptedRuns().catch(err => logger.warn({ err }, 'Agent recovery skipped'));

// All agent routes are restricted to authenticated administrators
router.use(authenticate, requireRole('admin'));

router.get('/health', getAgentHealth);
router.get('/providers', getProviders);
router.post('/runs', createRun);
router.get('/runs', listRuns);
router.get('/runs/:id', getRunById);
router.post('/runs/:id/messages', addMessage);
router.post('/runs/:id/steps/:stepId/decision', submitDecision);
router.post('/runs/:id/retry', retryRunSession);
router.post('/runs/:id/cancel', cancelRunSession);
router.post('/runs/:id/open-unity', openRunInUnity);
router.get('/artifacts/:artifactId', streamArtifact);

module.exports = router;
