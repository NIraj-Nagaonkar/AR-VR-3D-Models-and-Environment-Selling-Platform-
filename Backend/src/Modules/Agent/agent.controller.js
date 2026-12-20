const fs = require('fs');
const AgentRun = require('./agentRun.model');
const AgentStep = require('./agentStep.model');
const Artifact = require('./artifact.model');
const { startRun, handleDecision, retryRun, cancelRun } = require('./agent.orchestrator');
const { providerCatalogue, defaultProvider } = require('./tools/aiPlanner');
const { checkUnitySetup, openEditor } = require('./unityBridge');

const notFound = (res, what = 'Agent run') =>
  res.status(404).json({ success: false, code: 'NOT_FOUND', message: `${what} not found.` });

/** Load a run that belongs to the logged-in user (admins only see their own runs). */
async function loadOwnRun(req) {
  const run = await AgentRun.findById(req.params.id).catch(() => null);
  if (!run || String(run.userId) !== String(req.user._id)) return null;
  return run;
}

async function runPayload(run) {
  const steps = await AgentStep.find({ runId: run._id }).sort({ index: 1 }).select('-execSpec');
  const artifacts = await Artifact.find({ runId: run._id });
  return { run, steps, artifacts, pendingStep: steps.find(s => s.status === 'PROPOSED') || null };
}

const createRun = async (req, res, next) => {
  try {
    const { prompt, title, provider, model } = req.body;
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', message: 'A text prompt is required.' });
    }
    if (prompt.length > 2000) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', message: 'Prompt is too long (max 2000 characters).' });
    }
    const run = await startRun({
      userId: req.user._id,
      prompt: prompt.trim(),
      title,
      provider: typeof provider === 'string' ? provider : undefined,
      model: typeof model === 'string' && model.trim() ? model.trim() : undefined
    });
    res.status(202).json({ success: true, data: { runId: run._id, ...(await runPayload(run)) } });
  } catch (err) {
    next(err);
  }
};

const listRuns = async (req, res, next) => {
  try {
    const runs = await AgentRun.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30)
      .select('title status stepCount jobId provider providerUsed modelOutput error createdAt updatedAt');
    res.json({ success: true, data: { runs } });
  } catch (err) {
    next(err);
  }
};

const getRunById = async (req, res, next) => {
  try {
    const run = await loadOwnRun(req);
    if (!run) return notFound(res);
    res.json({ success: true, data: await runPayload(run) });
  } catch (err) {
    next(err);
  }
};

const addMessage = async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', message: 'Message text required' });
    }
    const run = await loadOwnRun(req);
    if (!run) return notFound(res);
    run.messages.push({ role: 'user', text: message.trim().slice(0, 4000), createdAt: new Date() });
    await run.save();
    res.json({ success: true, data: { run } });
  } catch (err) {
    next(err);
  }
};

const submitDecision = async (req, res, next) => {
  try {
    const { decision } = req.body;
    const note = req.body.note || req.body.decisionNote; // frontend used to send decisionNote
    if (!['allow', 'deny'].includes(decision)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_FAILED', message: 'Decision must be "allow" or "deny".' });
    }
    const own = await loadOwnRun(req);
    if (!own) return notFound(res);

    const { run, step } = await handleDecision({ runId: own._id, stepId: req.params.stepId, decision, note });
    res.json({ success: true, data: { step, ...(await runPayload(run)) } });
  } catch (err) {
    next(err);
  }
};

const retryRunSession = async (req, res, next) => {
  try {
    const own = await loadOwnRun(req);
    if (!own) return notFound(res);
    const run = await retryRun(own._id);
    res.json({ success: true, data: await runPayload(run) });
  } catch (err) {
    next(err);
  }
};

const cancelRunSession = async (req, res, next) => {
  try {
    const own = await loadOwnRun(req);
    if (!own) return notFound(res);
    const run = await cancelRun(own._id);
    res.json({ success: true, data: { run } });
  } catch (err) {
    next(err);
  }
};

/** "Open in Unity" button: the click itself is the user's approval. */
const openRunInUnity = async (req, res, next) => {
  try {
    const run = await loadOwnRun(req);
    if (!run) return notFound(res);
    const result = openEditor({ scenePath: run.modelOutput?.scenePath || null });
    if (!result.ok) return res.status(400).json({ success: false, code: 'UNITY_NOT_FOUND', message: result.outputTail });
    res.json({ success: true, message: result.outputTail });
  } catch (err) {
    next(err);
  }
};

const streamArtifact = async (req, res, next) => {
  try {
    const artifact = await Artifact.findById(req.params.artifactId).catch(() => null);
    if (!artifact || !fs.existsSync(artifact.filePath)) return notFound(res, 'Artifact file');
    const run = await AgentRun.findById(artifact.runId).select('userId');
    if (!run || String(run.userId) !== String(req.user._id)) return notFound(res, 'Artifact file');

    res.setHeader('Content-Type', artifact.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${artifact.fileName.replace(/[^\w.-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(artifact.filePath).on('error', next).pipe(res);
  } catch (err) {
    next(err);
  }
};

const getProviders = (req, res) => {
  res.json({ success: true, data: { providers: providerCatalogue(), defaultProvider: defaultProvider() } });
};

const getAgentHealth = (req, res) => {
  const unity = checkUnitySetup();
  res.json({
    success: true,
    data: {
      unity: {
        ok: unity.ok,
        problems: unity.problems,
        editorPath: unity.editorPath,
        editorFound: unity.editorFound,
        projectPath: unity.projectPath,
        editorOpen: unity.editorOpen,
        scriptsInstalled: unity.scriptsInstalled,
        mode: unity.mode
      },
      providers: providerCatalogue(),
      defaultProvider: defaultProvider(),
      autoApprove: process.env.NODE_ENV !== 'production' && process.env.AGENT_AUTO_APPROVE === 'true',
      maxSteps: parseInt(process.env.AGENT_MAX_STEPS, 10) || 12
    }
  });
};

module.exports = {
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
};
