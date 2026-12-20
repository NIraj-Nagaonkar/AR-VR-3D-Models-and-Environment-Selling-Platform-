/**
 * agent.orchestrator.js
 * Drives one run through the pipeline:
 *
 *   1. plan_model         prompt -> AI (Gemini / OpenAI / Claude / Ollama / offline) -> manifest.json
 *   2. build_model_unity  manifest -> Unity (batch or live) -> prefab + materials + animation (+ preview .glb)
 *   3. open_in_unity      optional: open the Unity Editor on the generated scene (skipped in live mode)
 *
 * What changed vs. the old version:
 *   - Steps run in the background. The "Allow" request returns immediately instead of hanging
 *     for minutes while Unity builds (browsers/proxies were timing out).
 *   - Deny no longer re-proposes the same step forever: denying a required step stops the run,
 *     denying the optional "open Unity" step finishes it.
 *   - A failed step marks the run FAILED with the real reason (run.error) instead of retrying
 *     in a loop. Use POST /runs/:id/retry after fixing the cause.
 *   - A double-click on "Allow" can't run a step twice (atomic PROPOSED -> APPROVED).
 *   - Runs left RUNNING by a server restart are marked FAILED on startup.
 */
const path = require('path');
const { logger } = require('../../config/logger');
const fs = require('fs');
const AgentRun = require('./agentRun.model');
const AgentStep = require('./agentStep.model');
const { validateToolCall, hashSpec } = require('./agent.policy');
const { executeTool } = require('./agent.tools');
const { cancelRunProcess } = require('./agent.runner');
const { providerCatalogue, defaultProvider } = require('./tools/aiPlanner');

const PIPELINE = ['plan_model', 'build_model_unity', 'open_in_unity'];
const TERMINAL = ['COMPLETED', 'CANCELLED', 'FAILED'];

function getJobDir(jobId) {
  return path.join(__dirname, '..', '..', '..', 'uploads', 'jobs', jobId);
}

function contextFor(run) {
  return { runId: run._id, jobId: run.jobId, jobDir: getJobDir(run.jobId), initialPrompt: run.prompt || run.messages[0]?.text };
}

function say(run, text, role = 'assistant') {
  if (text && String(text).trim()) run.messages.push({ role, text: String(text).slice(0, 4000), createdAt: new Date() });
}

async function startRun({ userId, prompt, title, provider, model }) {
  const providers = providerCatalogue();
  const chosen = providers.find(p => p.id === provider) ? provider : defaultProvider();
  const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  fs.mkdirSync(getJobDir(jobId), { recursive: true });

  const run = await AgentRun.create({
    userId,
    jobId,
    prompt,
    provider: chosen,
    model: model || null,
    title: title || (prompt.length > 40 ? prompt.substring(0, 40) + '...' : prompt),
    status: 'RUNNING',
    stepCount: 0,
    messages: [{ role: 'user', text: prompt, createdAt: new Date() }]
  });

  await advanceRun(run._id);
  return AgentRun.findById(run._id);
}

async function advanceRun(runId) {
  const run = await AgentRun.findById(runId);
  if (!run || TERMINAL.includes(run.status)) return;

  const steps = await AgentStep.find({ runId }).sort({ index: 1 });
  const latestFor = (tool) => [...steps].reverse().find(s => s.tool === tool);

  let nextTool = null;
  for (const tool of PIPELINE) {
    const last = latestFor(tool);
    if (last && (last.status === 'SUCCEEDED' || (last.status === 'DENIED' && tool === 'open_in_unity'))) continue;
    if (tool === 'open_in_unity' && run.modelOutput?.unityMode === 'live') continue; // already in the open Editor
    if (tool === 'open_in_unity' && process.env.AGENT_SKIP_OPEN_UNITY === 'true') continue;
    nextTool = tool;
    break;
  }

  if (!nextTool) {
    run.status = 'COMPLETED';
    run.currentStepId = null;
    const where = run.modelOutput?.assetFolder || `Assets/Generated/${run.jobId}`;
    run.modelOutput = {
      ...(run.modelOutput?.toObject ? run.modelOutput.toObject() : run.modelOutput || {}),
      summary: `Model built in Unity: ${where}`
    };
    say(run, `Done. Your model is in the Unity project at ${where}` +
      (run.modelOutput.prefabPath ? ` (prefab: ${run.modelOutput.prefabPath})` : '') +
      '. The preview above is the same model.');
    await run.save();
    return;
  }

  const maxSteps = parseInt(process.env.AGENT_MAX_STEPS, 10) || 12;
  if (run.stepCount >= maxSteps) {
    run.status = 'FAILED';
    run.error = `Step limit (${maxSteps}) reached.`;
    say(run, run.error);
    await run.save();
    return;
  }

  const args = {};
  if (nextTool === 'plan_model') {
    const info = providerCatalogue().find(p => p.id === run.provider) || {};
    Object.assign(args, { prompt: run.prompt || run.messages[0].text, provider: run.provider, model: run.model || info.model, providerLabel: info.label });
  }
  if (nextTool === 'open_in_unity') args.scenePath = run.modelOutput?.scenePath || null;

  let validated;
  try {
    validated = validateToolCall(nextTool, args, contextFor(run));
  } catch (err) {
    run.status = 'FAILED';
    run.error = err.message;
    say(run, `Could not prepare the next step: ${err.message}`);
    await run.save();
    return;
  }

  const stepIndex = run.stepCount + 1;
  const step = await AgentStep.create({
    runId: run._id,
    index: stepIndex,
    tool: validated.tool,
    args: validated.args,
    reason: validated.reason,
    risk: validated.risk,
    command: validated.displayCommand,
    commandHash: validated.commandHash,
    execSpec: validated.execSpec,
    optional: validated.optional,
    cwd: validated.cwd,
    status: validated.requiresApproval ? 'PROPOSED' : 'APPROVED'
  });

  run.stepCount = stepIndex;
  run.currentStepId = step._id;

  if (validated.requiresApproval) {
    run.status = 'AWAITING_APPROVAL';
    say(run, `Step ${stepIndex} needs your approval: ${validated.reason}.`);
    await run.save();
  } else {
    run.status = 'RUNNING';
    await run.save();
    setImmediate(() => executeStep(run._id, step._id).catch(err => logger.error({ err, runId: String(run._id) }, 'Agent step execution failed')));
  }
}

async function executeStep(runId, stepId) {
  const run = await AgentRun.findById(runId);
  const step = await AgentStep.findById(stepId);
  if (!run || !step || TERMINAL.includes(run.status)) return;

  if (hashSpec(step.execSpec, step.command, step.cwd) !== step.commandHash) {
    step.status = 'FAILED';
    step.outputTail = 'Security check failed: the stored command was modified after it was proposed. Not executed.';
    await step.save();
    run.status = 'FAILED';
    run.error = step.outputTail;
    say(run, step.outputTail);
    await run.save();
    return;
  }

  step.status = 'RUNNING';
  step.startedAt = new Date();
  await step.save();
  run.status = 'RUNNING';
  await run.save();

  let result;
  try {
    result = await executeTool({ tool: step.tool, args: step.args, execSpec: step.execSpec, context: contextFor(run), stepRecord: step });
  } catch (err) {
    result = { exitCode: 1, outputTail: err.message };
  }

  // The run may have been cancelled while the tool was running.
  const fresh = await AgentRun.findById(runId);
  if (!fresh) return;

  step.status = result.exitCode === 0 ? 'SUCCEEDED' : 'FAILED';
  step.exitCode = result.exitCode;
  step.outputTail = (result.outputTail || '').slice(-4000);
  step.endedAt = new Date();
  if (result.artifacts?.length) step.artifacts = result.artifacts;
  await step.save();

  const mo = fresh.modelOutput?.toObject ? fresh.modelOutput.toObject() : (fresh.modelOutput || {});
  if (result.glbUrl) mo.glbUrl = result.glbUrl;
  if (result.data) {
    for (const k of ['unityMode', 'prefabPath', 'scenePath', 'assetFolder']) if (result.data[k]) mo[k] = result.data[k];
    if (result.data.provider) { fresh.providerUsed = result.data.provider; fresh.modelUsed = result.data.model; }
  }
  fresh.modelOutput = mo;

  if (fresh.status === 'CANCELLED') {
    await fresh.save();
    return;
  }

  if (step.status === 'FAILED') {
    fresh.status = 'FAILED';
    fresh.error = `Step ${step.index} (${step.tool}) failed: ${step.outputTail}`;
    say(fresh, fresh.error);
    await fresh.save();
    return;
  }

  say(fresh, `Step ${step.index} (${step.tool}) done. ${step.outputTail}`);
  await fresh.save();
  await advanceRun(runId);
}

async function handleDecision({ runId, stepId, decision, note }) {
  const run = await AgentRun.findById(runId);
  if (!run) throw Object.assign(new Error('Agent run not found'), { status: 404, code: 'NOT_FOUND' });

  // Atomic transition: only one request can move a step out of PROPOSED.
  const step = await AgentStep.findOneAndUpdate(
    { _id: stepId, runId, status: 'PROPOSED' },
    { status: decision === 'allow' ? 'APPROVED' : 'DENIED', decidedAt: new Date(), decisionNote: note || '' },
    { returnDocument: 'after' }
  );
  if (!step) {
    throw Object.assign(new Error('This step is not waiting for approval any more.'), { status: 409, code: 'CONFLICT' });
  }

  if (decision === 'deny') {
    say(run, `Denied step ${step.index} (${step.tool})${note ? `: ${note}` : ''}.`, 'user');
    if (step.optional) {
      await run.save();
      await advanceRun(run._id); // skip it and finish
    } else {
      run.status = 'CANCELLED';
      run.error = `Stopped: you denied the required step "${step.tool}".`;
      say(run, `${run.error} Start a new prompt or click Retry to propose it again.`);
      await run.save();
    }
  } else {
    run.status = 'RUNNING';
    await run.save();
    setImmediate(() => executeStep(run._id, step._id).catch(err => logger.error({ err, runId: String(run._id) }, 'Agent step execution failed')));
  }

  return { run: await AgentRun.findById(runId), step };
}

async function retryRun(runId) {
  const run = await AgentRun.findById(runId);
  if (!run) throw Object.assign(new Error('Agent run not found'), { status: 404, code: 'NOT_FOUND' });
  if (!['FAILED', 'CANCELLED'].includes(run.status)) {
    throw Object.assign(new Error(`Run is ${run.status}; only failed or cancelled runs can be retried.`), { status: 409, code: 'CONFLICT' });
  }
  // Expire any leftover proposals, then propose the first unfinished step again.
  await AgentStep.updateMany({ runId, status: { $in: ['PROPOSED', 'APPROVED'] } }, { status: 'EXPIRED' });
  run.status = 'RUNNING';
  run.error = null;
  say(run, 'Retrying from the first unfinished step.', 'user');
  await run.save();
  await advanceRun(run._id);
  return AgentRun.findById(runId);
}

async function cancelRun(runId) {
  cancelRunProcess(runId.toString());
  await AgentStep.updateMany({ runId, status: { $in: ['PROPOSED', 'APPROVED', 'RUNNING'] } }, { status: 'EXPIRED', endedAt: new Date() });
  return AgentRun.findByIdAndUpdate(
    runId,
    { status: 'CANCELLED', error: 'Cancelled by user.', currentStepId: null },
    { returnDocument: 'after' }
  );
}

/** Called once at startup: nothing can still be running after a restart. */
async function recoverInterruptedRuns() {
  const stuck = await AgentStep.find({ status: { $in: ['RUNNING', 'APPROVED'] } }).select('runId');
  if (!stuck.length) return;
  await AgentStep.updateMany({ _id: { $in: stuck.map(s => s._id) } }, { status: 'FAILED', outputTail: 'Interrupted: the server restarted while this step was running.', endedAt: new Date() });
  await AgentRun.updateMany(
    { _id: { $in: stuck.map(s => s.runId) }, status: { $nin: TERMINAL } },
    { status: 'FAILED', error: 'Interrupted: the server restarted while a step was running. Click Retry.' }
  );
  logger.info({ count: stuck.length }, 'Marked interrupted agent steps as failed');
}

module.exports = { startRun, advanceRun, handleDecision, retryRun, cancelRun, recoverInterruptedRuns, getJobDir };
