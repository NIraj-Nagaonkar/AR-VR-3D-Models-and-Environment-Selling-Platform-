/**
 * agent.tools.js
 * Executes one approved step. Every tool returns:
 *   { exitCode, outputTail, artifacts?, glbUrl?, data? }
 * exitCode !== 0 means the step FAILED – nothing is reported as success unless it really worked.
 */
const fs = require('fs');
const path = require('path');
const { generateProceduralGlb } = require('./tools/proceduralGlb');
const { planManifest, providerCatalogue } = require('./tools/aiPlanner');
const unity = require('./unityBridge');
const Artifact = require('./artifact.model');

async function upsertArtifact({ runId, stepId, kind, fileName, filePath, mimeType }) {
  const fileSize = fs.statSync(filePath).size;
  return Artifact.findOneAndUpdate(
    { runId, kind, fileName },
    { runId, stepId, kind, fileName, filePath, fileSize, mimeType },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );
}

async function executeTool({ tool, args, execSpec, context, stepRecord }) {
  const jobDir = context.jobDir;
  fs.mkdirSync(jobDir, { recursive: true });

  switch (tool) {
    case 'plan_model': {
      const prompt = args.prompt || context.initialPrompt || '3D asset';
      const { manifest, provider, model, fallbackReason } = await planManifest(prompt, { provider: args.provider, model: args.model });
      const manifestPath = path.join(jobDir, 'manifest.json');
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

      const art = await upsertArtifact({ runId: context.runId, stepId: stepRecord._id, kind: 'manifest', fileName: 'manifest.json', filePath: manifestPath, mimeType: 'application/json' });
      const label = (providerCatalogue().find(p => p.id === provider) || {}).label || provider;
      const anims = manifest.animations.length ? `, ${manifest.animations.length} animation(s)` : '';
      return {
        exitCode: 0,
        outputTail: `${label} (${model}) designed "${manifest.assetName}": ${manifest.parts.length} parts${anims}.` +
          (fallbackReason ? `\nNote: used offline templates because ${fallbackReason}` : ''),
        artifacts: [art._id],
        data: { provider, model, fallbackReason, assetName: manifest.assetName }
      };
    }

    case 'build_model_unity': {
      const manifestPath = path.join(jobDir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        return { exitCode: 1, outputTail: 'manifest.json is missing – the planning step did not finish.' };
      }
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

      // 1. Browser preview (same geometry/hierarchy/animation Unity builds). Always produced,
      //    so you can see the model even if Unity fails.
      const glbPath = path.join(jobDir, 'model.glb');
      fs.writeFileSync(glbPath, generateProceduralGlb(manifest));
      const glbArt = await upsertArtifact({ runId: context.runId, stepId: stepRecord._id, kind: 'glb', fileName: 'model.glb', filePath: glbPath, mimeType: 'model/gltf-binary' });
      const glbUrl = `/api/agent/artifacts/${glbArt._id}`;

      // 2. Real build in Unity
      const setup = unity.checkUnitySetup();
      if (!setup.ok) {
        return {
          exitCode: 1,
          outputTail: `Unity build not started:\n- ${setup.problems.join('\n- ')}\nThe browser preview was still generated.`,
          artifacts: [glbArt._id],
          glbUrl
        };
      }

      const runId = context.runId.toString();
      const res = execSpec.type === 'unity-live'
        ? await unity.runLive(execSpec, { jobDir, runId })
        : await unity.runBatch(execSpec, { jobDir, runId });

      if (!res.ok) {
        return { exitCode: res.exitCode || 1, outputTail: res.outputTail, artifacts: [glbArt._id], glbUrl };
      }
      const r = res.result || {};
      return {
        exitCode: 0,
        outputTail: `${r.message || 'Unity build finished.'}${r.prefabPath ? `\nPrefab: ${r.prefabPath}` : ''}${r.scenePath ? `\nScene: ${r.scenePath}` : ''}`,
        artifacts: [glbArt._id],
        glbUrl,
        data: { unityMode: execSpec.mode, prefabPath: r.prefabPath, scenePath: r.scenePath, assetFolder: r.assetFolder }
      };
    }

    case 'open_in_unity': {
      const res = unity.openEditor({ scenePath: execSpec.scenePath });
      return { exitCode: res.ok ? 0 : 1, outputTail: res.outputTail };
    }

    default:
      throw new Error(`Tool executor for ${tool} is not implemented.`);
  }
}

module.exports = { executeTool };
