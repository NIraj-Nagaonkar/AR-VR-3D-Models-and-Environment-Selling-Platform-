// Aether3D – builds a 3D model in Unity from manifest.json.
//
// Batch mode (Unity closed), called by the Node backend:
//   Unity.exe -batchmode -nographics -projectPath <project> -executeMethod Aether3D.ModelBuilder.ExecuteBuild
//             -aetherManifest <job>/manifest.json -aetherOutputDir <job> -aetherJobId <jobId> -logFile <job>/unity_build.log
//
// Live mode (Unity open): LiveBridge.cs picks jobs from <project>/Aether3DInbox and calls BuildAndReport().
//
// Output, in Assets/Generated/<jobId>/ :
//   <Asset>.prefab, Materials/*.mat, <Asset>_Idle.anim + <Asset>.controller (if animated),
//   <Asset>.unity (batch mode: a ready-to-open scene), manifest.json
// Then writes <outputDir>/unity_result.json so the backend knows what happened.
//
// Hierarchy (identical to the browser preview .glb):
//   <Asset>
//     └─ <part>            pivot: position + rotation
//          └─ <part>_motion  animated, identity at rest
//               ├─ <part>_mesh   primitive with the part's scale
//               └─ <child part pivots>
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace Aether3D
{
    public static class ModelBuilder
    {
        const string Tag = "[Aether3D]";

        // ------------------------------------------------------------------ entry points

        /// <summary>Batch-mode entry point (-executeMethod Aether3D.ModelBuilder.ExecuteBuild).</summary>
        public static void ExecuteBuild()
        {
            string manifestPath = GetArg("-aetherManifest") ?? GetArg("-manifest");
            string outputDir = GetArg("-aetherOutputDir") ?? GetArg("-outputDir");
            string jobId = GetArg("-aetherJobId") ?? (outputDir != null ? new DirectoryInfo(outputDir).Name : null);

            var result = BuildAndReport(manifestPath, outputDir, jobId, false);
            EditorApplication.Exit(result.success ? 0 : 1);
        }

        /// <summary>Build, never throw, and always write unity_result.json when possible.</summary>
        public static BuildResult BuildAndReport(string manifestPath, string outputDir, string jobId, bool live)
        {
            BuildResult result;
            try
            {
                result = Build(manifestPath, jobId, live);
            }
            catch (Exception ex)
            {
                Debug.LogError($"{Tag} Build failed: {ex}");
                result = new BuildResult { success = false, message = ex.Message };
            }
            result.mode = live ? "live" : "batch";
            result.jobId = jobId;
            result.unityVersion = Application.unityVersion;

            if (!string.IsNullOrEmpty(outputDir))
            {
                try
                {
                    Directory.CreateDirectory(outputDir);
                    File.WriteAllText(Path.Combine(outputDir, "unity_result.json"), JsonUtility.ToJson(result, true));
                }
                catch (Exception ex)
                {
                    Debug.LogError($"{Tag} Could not write unity_result.json: {ex.Message}");
                }
            }
            if (result.success) Debug.Log($"{Tag} {result.message}");
            return result;
        }

        [MenuItem("Tools/Aether3D/Build From Manifest...")]
        static void BuildFromMenu()
        {
            string path = EditorUtility.OpenFilePanel("Choose an Aether3D manifest.json", "", "json");
            if (string.IsNullOrEmpty(path)) return;
            string jobId = "manual_" + DateTime.Now.ToString("yyyyMMdd_HHmmss");
            var r = BuildAndReport(path, Path.GetDirectoryName(path), jobId, true);
            EditorUtility.DisplayDialog("Aether3D", r.message, "OK");
        }

        // ------------------------------------------------------------------ build

        static BuildResult Build(string manifestPath, string jobId, bool live)
        {
            if (string.IsNullOrEmpty(manifestPath) || !File.Exists(manifestPath))
                throw new FileNotFoundException("Manifest not found: " + manifestPath);

            string json = File.ReadAllText(manifestPath);
            Manifest m = JsonUtility.FromJson<Manifest>(json);
            if (m == null || m.parts == null || m.parts.Length == 0)
                throw new Exception("Manifest has no parts.");

            string assetName = SafeName(string.IsNullOrEmpty(m.assetName) ? "GeneratedModel" : m.assetName);
            string folder = "Assets/Generated/" + SafeName(string.IsNullOrEmpty(jobId) ? assetName : jobId);
            string matFolder = folder + "/Materials";
            Directory.CreateDirectory(ToFullPath(matFolder));
            AssetDatabase.Refresh();
            File.Copy(manifestPath, ToFullPath(folder + "/manifest.json"), true);

            Debug.Log($"{Tag} Building '{assetName}' ({m.parts.Length} parts) into {folder}");

            GameObject root = new GameObject(assetName);
            var pivots = new Dictionary<string, Transform>();
            var motions = new Dictionary<string, Transform>();
            Shader shader = FindLitShader();

            try
            {
                // Pass 1: every part as pivot -> motion -> mesh, placed in world space under the root.
                foreach (Part p in m.parts)
                {
                    if (p == null || string.IsNullOrEmpty(p.id) || pivots.ContainsKey(p.id)) continue;
                    TransformData t = p.transform ?? new TransformData();

                    var pivot = new GameObject(p.id).transform;
                    pivot.SetParent(root.transform, false);
                    pivot.position = V3(t.position, Vector3.zero);
                    pivot.rotation = Quaternion.Euler(V3(t.rotation, Vector3.zero));

                    var motion = new GameObject(p.id + "_motion").transform;
                    motion.SetParent(pivot, false);

                    string shape = (p.shape ?? "box").ToLowerInvariant();
                    GameObject mesh = GameObject.CreatePrimitive(PrimitiveFor(shape));
                    mesh.name = p.id + "_mesh";
                    UnityEngine.Object.DestroyImmediate(mesh.GetComponent<Collider>());
                    mesh.transform.SetParent(motion, false);
                    Vector3 s = V3(t.scale, Vector3.one);
                    if (shape == "cylinder" || shape == "capsule") s.y *= 0.5f; // Unity primitives are 2 units tall
                    mesh.transform.localScale = s;
                    mesh.GetComponent<MeshRenderer>().sharedMaterial = CreateMaterial(shader, p.material, matFolder + "/" + SafeName(p.id) + ".mat");

                    pivots[p.id] = pivot;
                    motions[p.id] = motion;
                }

                // Pass 2: hierarchy. Pivots have unit scale, so world placement is preserved exactly.
                foreach (Part p in m.parts)
                {
                    if (p == null || string.IsNullOrEmpty(p.parent) || !pivots.ContainsKey(p.id) || !motions.ContainsKey(p.parent)) continue;
                    if (IsAncestor(pivots[p.id], motions[p.parent])) continue; // guard against cycles
                    pivots[p.id].SetParent(motions[p.parent], true);
                }

                // Animation
                string animPath = null;
                if (m.animations != null && m.animations.Length > 0)
                    animPath = BuildAnimation(m, root, motions, folder, assetName);

                // Prefab
                string prefabPath = folder + "/" + assetName + ".prefab";
                bool ok;
                GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, prefabPath, out ok);
                if (!ok || prefab == null) throw new Exception("Saving the prefab failed: " + prefabPath);

                string scenePath = null;
                if (live)
                    PlaceInOpenScene(prefab);
                else
                    scenePath = CreatePreviewScene(prefab, folder, assetName);

                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh();

                return new BuildResult
                {
                    success = true,
                    message = $"Built '{assetName}' with {pivots.Count} parts in {folder}" + (live ? " and added it to the open scene." : "."),
                    assetFolder = folder,
                    prefabPath = prefabPath,
                    scenePath = scenePath,
                    animationPath = animPath,
                    partCount = pivots.Count
                };
            }
            finally
            {
                if (root != null) UnityEngine.Object.DestroyImmediate(root);
            }
        }

        // ------------------------------------------------------------------ materials

        static Shader FindLitShader()
        {
            RenderPipelineAsset rp = GraphicsSettings.currentRenderPipeline;
            string rpName = rp != null ? rp.GetType().Name : "";
            string[] candidates = rpName.Contains("Universal") ? new[] { "Universal Render Pipeline/Lit" }
                : rpName.Contains("HD") ? new[] { "HDRP/Lit" }
                : new[] { "Standard" };
            foreach (string n in candidates.Concat(new[] { "Universal Render Pipeline/Lit", "HDRP/Lit", "Standard" }))
            {
                Shader s = Shader.Find(n);
                if (s != null) return s;
            }
            throw new Exception("No lit shader found (tried URP/Lit, HDRP/Lit, Standard).");
        }

        static Material CreateMaterial(Shader shader, MaterialData md, string assetPath)
        {
            md = md ?? new MaterialData();
            var mat = new Material(shader);
            Color c = ParseColor(md.color, new Color(0.6f, 0.6f, 0.65f));
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", c);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", c);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", Mathf.Clamp01(md.metallic));
            float smooth = 1f - Mathf.Clamp01(md.roughness);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smooth);
            if (mat.HasProperty("_Glossiness")) mat.SetFloat("_Glossiness", smooth);

            if (!string.IsNullOrEmpty(md.emission))
            {
                Color e = ParseColor(md.emission, Color.black);
                if (mat.HasProperty("_EmissionColor"))
                {
                    mat.EnableKeyword("_EMISSION");
                    mat.SetColor("_EmissionColor", e * 2f);
                    mat.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
                }
                if (mat.HasProperty("_EmissiveColor")) mat.SetColor("_EmissiveColor", e * 2f);
            }

            AssetDatabase.DeleteAsset(assetPath);
            AssetDatabase.CreateAsset(mat, assetPath);
            return mat;
        }

        // ------------------------------------------------------------------ animation

        static string BuildAnimation(Manifest m, GameObject root, Dictionary<string, Transform> motions, string folder, string assetName)
        {
            var clip = new AnimationClip { name = assetName + "_Idle", frameRate = 30 };
            int channels = 0;

            foreach (Anim a in m.animations)
            {
                if (a == null || a.targets == null) continue;
                float T = Mathf.Clamp(a.secondsPerTurn <= 0 ? 2f : a.secondsPerTurn, 0.05f, 60f);
                string axis = string.IsNullOrEmpty(a.axis) ? "y" : a.axis.ToLowerInvariant();
                if (axis != "x" && axis != "y" && axis != "z") axis = "y";

                foreach (string target in a.targets)
                {
                    Transform tr = target == "root" ? root.transform : (motions.ContainsKey(target ?? "") ? motions[target] : null);
                    if (tr == null) continue;
                    string path = AnimationUtility.CalculateTransformPath(tr, root.transform);

                    switch (a.preset)
                    {
                        case "spin":
                            SetAxisCurves(clip, path, "localEulerAnglesRaw", axis, LinearCurve(T, 360f));
                            break;
                        case "swing":
                            SetAxisCurves(clip, path, "localEulerAnglesRaw", axis, SineCurve(T, a.amplitude < 0 ? 15f : a.amplitude));
                            break;
                        case "bob":
                            SetAxisCurves(clip, path, "m_LocalPosition", axis, SineCurve(T, a.amplitude < 0 ? 0.15f : a.amplitude));
                            break;
                        case "slide":
                            SetAxisCurves(clip, path, "m_LocalPosition", axis, SineCurve(T, a.amplitude < 0 ? 0.3f : a.amplitude));
                            break;
                        default:
                            continue;
                    }
                    channels++;
                }
            }
            if (channels == 0) return null;

            var settings = AnimationUtility.GetAnimationClipSettings(clip);
            settings.loopTime = true;
            AnimationUtility.SetAnimationClipSettings(clip, settings);

            string clipPath = folder + "/" + assetName + "_Idle.anim";
            string ctrlPath = folder + "/" + assetName + ".controller";
            AssetDatabase.DeleteAsset(clipPath);
            AssetDatabase.DeleteAsset(ctrlPath);
            AssetDatabase.CreateAsset(clip, clipPath);
            AnimatorController controller = AnimatorController.CreateAnimatorControllerAtPathWithClip(ctrlPath, clip);

            Animator animator = root.AddComponent<Animator>();
            animator.runtimeAnimatorController = controller;
            animator.applyRootMotion = false;
            return clipPath;
        }

        /// <summary>Animate one axis; the other two stay at 0 (motion nodes are identity at rest).</summary>
        static void SetAxisCurves(AnimationClip clip, string path, string property, string axis, AnimationCurve curve)
        {
            foreach (string c in new[] { "x", "y", "z" })
            {
                AnimationCurve cv = c == axis ? curve : AnimationCurve.Constant(0f, curve.keys[curve.length - 1].time, 0f);
                clip.SetCurve(path, typeof(Transform), property + "." + c, cv);
            }
        }

        static AnimationCurve LinearCurve(float T, float total)
        {
            float slope = total / T;
            return new AnimationCurve(new Keyframe(0f, 0f, slope, slope), new Keyframe(T, total, slope, slope));
        }

        static AnimationCurve SineCurve(float T, float amplitude)
        {
            const int n = 24;
            var keys = new Keyframe[n + 1];
            for (int i = 0; i <= n; i++)
            {
                float t = T * i / n;
                float w = 2f * Mathf.PI / T;
                float v = amplitude * Mathf.Sin(w * t);
                float d = amplitude * w * Mathf.Cos(w * t);
                keys[i] = new Keyframe(t, v, d, d);
            }
            return new AnimationCurve(keys);
        }

        // ------------------------------------------------------------------ scenes

        static string CreatePreviewScene(GameObject prefab, string folder, string assetName)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            var instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab, scene);
            Bounds b = GetBounds(instance);

            Camera cam = Camera.main != null ? Camera.main : UnityEngine.Object.FindFirstObjectByType<Camera>();
            if (cam != null)
            {
                float radius = Mathf.Max(b.extents.magnitude, 0.5f);
                cam.transform.position = b.center + new Vector3(radius * 1.2f, radius * 0.9f, -radius * 2.2f);
                cam.transform.LookAt(b.center);
                cam.nearClipPlane = 0.01f;
            }

            string scenePath = folder + "/" + assetName + ".unity";
            if (!EditorSceneManager.SaveScene(scene, scenePath))
                throw new Exception("Saving the preview scene failed: " + scenePath);
            return scenePath;
        }

        static void PlaceInOpenScene(GameObject prefab)
        {
            var instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
            Undo.RegisterCreatedObjectUndo(instance, "Aether3D generated model");
            EditorSceneManager.MarkSceneDirty(instance.scene);
            Selection.activeGameObject = instance;
            EditorGUIUtility.PingObject(prefab);
            if (SceneView.lastActiveSceneView != null) SceneView.lastActiveSceneView.FrameSelected();
        }

        // ------------------------------------------------------------------ helpers

        static Bounds GetBounds(GameObject go)
        {
            Renderer[] rs = go.GetComponentsInChildren<Renderer>();
            if (rs.Length == 0) return new Bounds(go.transform.position, Vector3.one);
            Bounds b = rs[0].bounds;
            foreach (Renderer r in rs) b.Encapsulate(r.bounds);
            return b;
        }

        static bool IsAncestor(Transform candidateAncestor, Transform node)
        {
            for (Transform t = node; t != null; t = t.parent) if (t == candidateAncestor) return true;
            return false;
        }

        static PrimitiveType PrimitiveFor(string shape)
        {
            switch (shape)
            {
                case "sphere": return PrimitiveType.Sphere;
                case "cylinder": return PrimitiveType.Cylinder;
                case "capsule": return PrimitiveType.Capsule;
                default: return PrimitiveType.Cube;
            }
        }

        static Vector3 V3(float[] a, Vector3 fallback)
        {
            if (a == null || a.Length < 3) return fallback;
            return new Vector3(a[0], a[1], a[2]);
        }

        static Color ParseColor(string hex, Color fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            Color c;
            return ColorUtility.TryParseHtmlString(hex.StartsWith("#") ? hex : "#" + hex, out c) ? c : fallback;
        }

        static string SafeName(string s)
        {
            var chars = s.Select(ch => char.IsLetterOrDigit(ch) || ch == '_' || ch == '-' ? ch : '_').ToArray();
            string r = new string(chars).Trim('_');
            return string.IsNullOrEmpty(r) ? "Generated" : (r.Length > 60 ? r.Substring(0, 60) : r);
        }

        static string ToFullPath(string assetPath)
        {
            // "Assets/..." -> absolute path on disk
            return Path.GetFullPath(Path.Combine(Application.dataPath, "..", assetPath));
        }

        static string GetArg(string name)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
            return null;
        }

        internal static string GetCommandLineArg(string name) => GetArg(name);
    }
}
