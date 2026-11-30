// Aether3D – live bridge for when the Unity Editor is already open.
//
// Unity will not let a second (batch-mode) Unity open a project that is already open, so when
// the Editor is running the backend drops a small job file into <project>/Aether3DInbox/ instead.
// This script polls that folder once per second and builds the model right inside the open
// Editor; the result shows up in your scene and in Assets/Generated/<jobId>/.
//
// It also handles "-aetherOpenScene <Assets/...unity>" when the backend launches the Editor.
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Aether3D
{
    [InitializeOnLoad]
    public static class LiveBridge
    {
        static double nextCheck;
        static bool busy;

        static LiveBridge()
        {
            if (Application.isBatchMode) return;
            EditorApplication.update += Poll;
            EditorApplication.delayCall += OpenSceneFromCommandLine;
        }

        public static string InboxDir
        {
            get { return Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Aether3DInbox")); }
        }

        static void Poll()
        {
            if (busy || EditorApplication.timeSinceStartup < nextCheck) return;
            nextCheck = EditorApplication.timeSinceStartup + 1.0;

            // Wait while Unity is busy; the backend reports a clear error if we never pick the job up.
            if (EditorApplication.isCompiling || EditorApplication.isUpdating || EditorApplication.isPlayingOrWillChangePlaymode) return;
            if (!Directory.Exists(InboxDir)) return;

            foreach (string file in Directory.GetFiles(InboxDir, "*.json"))
            {
                LiveJob job;
                try
                {
                    job = JsonUtility.FromJson<LiveJob>(File.ReadAllText(file));
                    File.Delete(file); // claim the job so it is never built twice
                }
                catch (IOException)
                {
                    continue; // still being written – try again next tick
                }
                catch (System.Exception ex)
                {
                    Debug.LogWarning("[Aether3D] Ignoring bad job file " + file + ": " + ex.Message);
                    try { File.Delete(file); } catch (System.Exception) { }
                    continue;
                }
                if (job == null || string.IsNullOrEmpty(job.manifestPath)) continue;

                busy = true;
                try
                {
                    Debug.Log("[Aether3D] Live job received: " + job.jobId);
                    ModelBuilder.BuildAndReport(job.manifestPath, job.outputDir, job.jobId, true);
                }
                finally
                {
                    busy = false;
                }
            }
        }

        static void OpenSceneFromCommandLine()
        {
            string scene = ModelBuilder.GetCommandLineArg("-aetherOpenScene");
            if (string.IsNullOrEmpty(scene) || SessionState.GetBool("Aether3D.SceneOpened", false)) return;
            SessionState.SetBool("Aether3D.SceneOpened", true);
            if (!File.Exists(Path.Combine(Application.dataPath, "..", scene)))
            {
                Debug.LogWarning("[Aether3D] Scene to open was not found: " + scene);
                return;
            }
            if (EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())
                EditorSceneManager.OpenScene(scene, OpenSceneMode.Single);
        }
    }
}
