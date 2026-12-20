/**
 * agent.policy.js
 * The tools the agent may run, whether each needs a human "Allow", and the exact command
 * the user is shown. The command shown IS the command that runs: we store an execSpec on the
 * step, hash it, and re-check the hash right before execution.
 */
const crypto = require('crypto');
const path = require('path');
const { logger } = require('../../config/logger');
const { planBuild, getUnityConfig } = require('./unityBridge');

function isAutoApproveEnabled() {
  const requested = process.env.AGENT_AUTO_APPROVE === 'true';
  if (requested && process.env.NODE_ENV === 'production') {
    throw new Error('AGENT_AUTO_APPROVE=true is forbidden when NODE_ENV=production.');
  }
  return requested;
}

const AUTO_APPROVE_ALL = isAutoApproveEnabled();
if (AUTO_APPROVE_ALL) {
  logger.warn('AGENT_AUTO_APPROVE=true is enabled; human approval gates are bypassed in this non-production environment.');
}

const TOOL_CATALOGUE = {
  plan_model: {
    risk: 'LOW',
    // Only calls the AI provider and writes manifest.json into the job folder – no local commands.
    requiresApproval: process.env.AGENT_APPROVE_PLANNING === 'true',
    buildSpec(args, context) {
      return {
        spec: { type: 'ai', provider: args.provider, model: args.model || null },
        display: `AI planner: ${args.provider}${args.model ? ` / ${args.model}` : ''} -> ${path.join(context.jobDir, 'manifest.json')}`,
        cwd: context.jobDir,
        reason: `Ask ${args.providerLabel || args.provider} to design the 3D model as a parts manifest`
      };
    }
  },

  build_model_unity: {
    risk: 'MEDIUM',
    requiresApproval: true,
    buildSpec(args, context) {
      const spec = planBuild({ jobId: context.jobId, jobDir: context.jobDir });
      return {
        spec,
        display: spec.display,
        cwd: spec.mode === 'live' ? getUnityConfig().projectPath : context.jobDir,
        reason: spec.mode === 'live'
          ? 'Build the model inside your open Unity Editor (prefab, materials, animation in Assets/Generated)'
          : 'Run Unity in batch mode to build the model (prefab, materials, animation, scene in Assets/Generated)'
      };
    }
  },

  open_in_unity: {
    risk: 'MEDIUM',
    requiresApproval: true,
    optional: true, // denying it just finishes the run
    buildSpec(args, context) {
      const cfg = getUnityConfig();
      return {
        spec: { type: 'unity-open', scenePath: args.scenePath || null },
        display: `"${cfg.editorPath}" -projectPath "${cfg.projectPath}"${args.scenePath ? ` -aetherOpenScene "${args.scenePath}"` : ''}`,
        cwd: cfg.projectPath,
        reason: 'Open the Unity Editor on your project with the generated model scene'
      };
    }
  }
};

function hashSpec(spec, display, cwd) {
  return crypto.createHash('sha256').update(JSON.stringify({ spec, display: (display || '').trim(), cwd: cwd || '' })).digest('hex');
}

function validateToolCall(toolName, rawArgs, context) {
  const def = TOOL_CATALOGUE[toolName];
  if (!def) throw new Error(`Tool "${toolName}" is not registered in the Aether3D agent catalogue.`);
  const args = rawArgs || {};
  const built = def.buildSpec(args, context);
  return {
    tool: toolName,
    args,
    reason: built.reason,
    risk: def.risk,
    execSpec: built.spec,
    displayCommand: built.display,
    cwd: built.cwd,
    commandHash: hashSpec(built.spec, built.display, built.cwd),
    requiresApproval: (AUTO_APPROVE_ALL && process.env.NODE_ENV !== 'production') ? false : def.requiresApproval,
    optional: !!def.optional
  };
}

module.exports = { TOOL_CATALOGUE, validateToolCall, hashSpec, isAutoApproveEnabled };
