/**
 * unityBridge.js
 * Everything that talks to Unity lives here.
 *
 * Two ways to build a model:
 *   batch  Unity is CLOSED  -> spawn Unity.exe -batchmode -executeMethod Aether3D.ModelBuilder.ExecuteBuild
 *   live   Unity is OPEN    -> drop a job file into <project>/Aether3DInbox/. The Aether3D LiveBridge
 *                              editor script (Unity/Assets/Editor/Aether3D/) picks it up and builds the
 *                              model inside the open Editor, so it appears in your scene immediately.
 *
 * Unity refuses to open the same project twice, so batch mode can never work while the Editor has
 * the project open. That is why live mode exists. UNITY_MODE=auto (default) picks for you.
 *
 * Both modes end with Unity writing <jobDir>/unity_result.json.
 */
const fs = require('fs');
const path = require('path');
const { logger } = require('../../config/logger');
const { spawn } = require('child_process');
const { runCommandSafe, registerCancel, unregisterCancel } = require('./agent.runner');

const DEFAULT_EDITOR = process.platform === 'win32'
  ? 'C:\\Program Files\\Unity\\Hub\\Editor\\6000.0.0f1\\Editor\\Unity.exe'
  : process.platform === 'darwin'
    ? '/Applications/Unity/Hub/Editor/6000.0.0f1/Unity.app/Contents/MacOS/Unity'
    : '/opt/unity/Editor/Unity';

function getUnityConfig() {
  return {
    editorPath: process.env.UNITY_EDITOR_PATH || DEFAULT_EDITOR,
    projectPath: process.env.UNITY_PROJECT_PATH || '',
    mode: (process.env.UNITY_MODE || 'auto').toLowerCase(),
    timeoutMs: parseInt(process.env.UNITY_JOB_TIMEOUT_MS, 10) || 600000,
    livePickupMs: parseInt(process.env.UNITY_LIVE_PICKUP_MS, 10) || 30000
  };
}

/** True when a Unity Editor currently has the project open. */
function isEditorOpen(projectPath) {
  if (!projectPath) return false;
  const lock = path.join(projectPath, 'Temp', 'UnityLockfile');
  if (!fs.existsSync(lock)) return false;
  if (process.platform !== 'win32') return true; // Temp/ is deleted when Unity closes cleanly
  // On Windows the open Editor holds an exclusive lock; a stale file after a crash can be opened.
  try {
    const fd = fs.openSync(lock, 'r+');
    fs.closeSync(fd);
    return false;
  } catch (e) {
    return e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES';
  }
}

function hasBuilderScripts(projectPath) {
  return fs.existsSync(path.join(projectPath, 'Assets', 'Editor', 'Aether3D', 'ModelBuilder.cs'));
}

function quote(s) {
  return /[\s"]/.test(s) ? `"${String(s).replace(/"/g, '\\"')}"` : String(s);
}

/** Check the setup and explain exactly what is wrong, in plain words. */
function checkUnitySetup() {
  const cfg = getUnityConfig();
  const problems = [];
  if (!cfg.projectPath) problems.push('UNITY_PROJECT_PATH is not set in .env');
  else if (!fs.existsSync(path.join(cfg.projectPath, 'Assets'))) problems.push(`UNITY_PROJECT_PATH "${cfg.projectPath}" is not a Unity project (no Assets folder)`);
  else if (!hasBuilderScripts(cfg.projectPath)) problems.push(`Aether3D builder scripts are missing: copy the Unity/Assets/Editor/Aether3D folder into "${path.join(cfg.projectPath, 'Assets', 'Editor')}"`);
  const editorOpen = !!cfg.projectPath && isEditorOpen(cfg.projectPath);
  if (!fs.existsSync(cfg.editorPath) && !editorOpen) problems.push(`Unity Editor not found at UNITY_EDITOR_PATH "${cfg.editorPath}"`);
  return { ...cfg, editorOpen, editorFound: fs.existsSync(cfg.editorPath), scriptsInstalled: !!cfg.projectPath && hasBuilderScripts(cfg.projectPath), problems, ok: problems.length === 0 };
}

/** Decide how the build will run. Called when the step is PROPOSED so the user approves the real command. */
function planBuild({ jobId, jobDir }) {
  const cfg = getUnityConfig();
  const manifestPath = path.join(jobDir, 'manifest.json');
  const logPath = path.join(jobDir, 'unity_build.log');
  let mode = cfg.mode;
  if (mode !== 'batch' && mode !== 'live') mode = isEditorOpen(cfg.projectPath) ? 'live' : 'batch';

  if (mode === 'live') {
    const inbox = path.join(cfg.projectPath, 'Aether3DInbox', `${jobId}.json`);
    return {
      type: 'unity-live',
      mode,
      inboxFile: inbox,
      manifestPath,
      outputDir: jobDir,
      jobId,
      display: `Unity Editor is open -> send job to live bridge: ${inbox}`
    };
  }

  const args = [
    '-batchmode', '-nographics',
    '-projectPath', cfg.projectPath,
    '-executeMethod', 'Aether3D.ModelBuilder.ExecuteBuild',
    '-aetherManifest', manifestPath,
    '-aetherOutputDir', jobDir,
    '-aetherJobId', jobId,
    '-logFile', logPath
  ];
  return {
    type: 'unity-batch',
    mode,
    executable: cfg.editorPath,
    args,
    display: [cfg.editorPath, ...args].map(quote).join(' ')
  };
}

function readResult(jobDir) {
  const file = path.join(jobDir, 'unity_result.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    return { success: false, message: `unity_result.json is not valid JSON: ${e.message}` };
  }
}

function tailOfLog(jobDir, maxChars = 1500) {
  const logPath = path.join(jobDir, 'unity_build.log');
  if (!fs.existsSync(logPath)) return '';
  const text = fs.readFileSync(logPath, 'utf8');
  // Prefer our own log lines and errors; Unity logs are huge.
  const interesting = text.split(/\r?\n/).filter(l => /\[Aether3D\]|error|exception|another unity instance|multiple unity instances/i.test(l));
  return (interesting.length ? interesting.join('\n') : text).slice(-maxChars);
}

function explainLog(log) {
  if (/multiple unity instances|another unity instance/i.test(log)) {
    return 'Unity says the project is already open in another Editor. Retry (it will use live mode) or close that Editor.';
  }
  if (/executeMethod.*could not be found|could not find method/i.test(log)) {
    return 'Unity could not find Aether3D.ModelBuilder.ExecuteBuild. Copy Unity/Assets/Editor/Aether3D into your project and fix any compile errors in the Unity console.';
  }
  if (/compilation errors|error CS\d+/i.test(log)) {
    return 'The Unity project has C# compile errors, so the builder script could not run. Open Unity and fix the errors in the Console.';
  }
  if (/no valid unity editor license|license/i.test(log)) {
    return 'Unity has no valid license for batch mode. Sign in to Unity Hub once, or keep the Editor open (live mode).';
  }
  return '';
}

async function runBatch(spec, { jobDir, runId }) {
  const cfg = getUnityConfig();
  const res = await runCommandSafe({
    executable: spec.executable,
    args: spec.args,
    cwd: jobDir,
    timeoutMs: cfg.timeoutMs,
    runId
  });
  const result = readResult(jobDir);
  const log = tailOfLog(jobDir);
  if (res.exitCode === 0 && result && result.success) {
    return { ok: true, result, outputTail: result.message || 'Unity build finished.' };
  }
  const hint = explainLog(log + '\n' + res.outputTail);
  return {
    ok: false,
    result,
    exitCode: res.exitCode || 1,
    outputTail: [
      res.timedOut ? `Unity timed out after ${cfg.timeoutMs / 1000}s.` : `Unity exited with code ${res.exitCode}.`,
      result && result.message ? `Builder said: ${result.message}` : 'No unity_result.json was written.',
      hint,
      log ? `--- unity_build.log (filtered) ---\n${log}` : res.outputTail
    ].filter(Boolean).join('\n')
  };
}

function runLive(spec, { jobDir, runId }) {
  const cfg = getUnityConfig();
  return new Promise((resolve) => {
    fs.mkdirSync(path.dirname(spec.inboxFile), { recursive: true });
    const resultFile = path.join(jobDir, 'unity_result.json');
    if (fs.existsSync(resultFile)) fs.unlinkSync(resultFile);

    // Write atomically so Unity never reads a half-written file.
    const tmp = spec.inboxFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ jobId: spec.jobId, manifestPath: spec.manifestPath, outputDir: spec.outputDir }, null, 2));
    fs.renameSync(tmp, spec.inboxFile);

    const started = Date.now();
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      unregisterCancel(runId);
      resolve(value);
    };

    registerCancel(runId, () => {
      try { fs.unlinkSync(spec.inboxFile); } catch (e) {}
      finish({ ok: false, exitCode: 130, outputTail: 'Cancelled.' });
    });

    const timer = setInterval(() => {
      const result = readResult(jobDir);
      if (result) {
        return finish(result.success
          ? { ok: true, result, outputTail: result.message || 'Model built in the open Unity Editor.' }
          : { ok: false, result, exitCode: 1, outputTail: `Unity live build failed: ${result.message || 'unknown error'}` });
      }
      const elapsed = Date.now() - started;
      if (fs.existsSync(spec.inboxFile) && elapsed > cfg.livePickupMs) {
        try { fs.unlinkSync(spec.inboxFile); } catch (e) {}
        return finish({
          ok: false, exitCode: 1,
          outputTail: `Unity is open but did not pick up the job within ${cfg.livePickupMs / 1000}s. ` +
            'Check that Assets/Editor/Aether3D/ is in the project, the Unity Console has no compile errors, ' +
            'and the Editor is not stuck in a modal dialog (or in Play mode). Then click Retry.'
        });
      }
      if (elapsed > cfg.timeoutMs) {
        return finish({ ok: false, exitCode: 124, outputTail: `Unity live build timed out after ${cfg.timeoutMs / 1000}s.` });
      }
    }, 1000);
  });
}

/** Launch the Unity Editor GUI on the project (and open the generated scene). */
function openEditor({ scenePath }) {
  const cfg = getUnityConfig();
  if (!fs.existsSync(cfg.editorPath)) {
    return { ok: false, outputTail: `Unity Editor not found at ${cfg.editorPath}. Set UNITY_EDITOR_PATH in .env.` };
  }
  if (isEditorOpen(cfg.projectPath)) {
    return { ok: true, outputTail: 'Unity is already open with this project; the model is in Assets/Generated.' };
  }
  const args = ['-projectPath', cfg.projectPath];
  if (scenePath) args.push('-aetherOpenScene', scenePath);
  const child = spawn(cfg.editorPath, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', (e) => logger.warn({ err: e }, 'Unity launch error'));
  child.unref();
  return { ok: true, outputTail: `Unity Editor is starting with ${cfg.projectPath}${scenePath ? ` and will open ${scenePath}` : ''}.` };
}

module.exports = { getUnityConfig, isEditorOpen, checkUnitySetup, planBuild, runBatch, runLive, openEditor };
