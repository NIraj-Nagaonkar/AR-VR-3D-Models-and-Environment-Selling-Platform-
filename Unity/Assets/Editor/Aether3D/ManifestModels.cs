// Aether3D – data classes for manifest.json (written by the Node backend's AI planner).
// Keep in sync with Backend/src/Modules/Agent/tools/aiPlanner.js -> normalizeManifest().
using System;

namespace Aether3D
{
    [Serializable]
    public class Manifest
    {
        public int schemaVersion;
        public string assetName;
        public string prompt;
        public Part[] parts;
        public Anim[] animations;
    }

    [Serializable]
    public class Part
    {
        public string id;
        public string parent;          // null/empty = attached to the root
        public string shape;           // box | sphere | cylinder | capsule
        public TransformData transform;
        public MaterialData material;
    }

    [Serializable]
    public class TransformData
    {
        public float[] position;       // world space, meters
        public float[] rotation;       // world Euler degrees (Unity order)
        public float[] scale;          // full size of the part in meters
    }

    [Serializable]
    public class MaterialData
    {
        public string color = "#9ca3af";
        public float metallic = 0.2f;
        public float roughness = 0.6f;
        public string emission;        // optional "#rrggbb"
    }

    [Serializable]
    public class Anim
    {
        public string preset;          // spin | bob | swing | slide
        public string[] targets;       // part ids, or "root"
        public string axis = "y";      // in the part's own local frame
        public float secondsPerTurn = 2f;
        public float amplitude = -1f;  // meters (bob/slide) or degrees (swing); -1 = default
        public bool loop = true;
    }

    /// <summary>Job file dropped into &lt;project&gt;/Aether3DInbox by the backend (live mode).</summary>
    [Serializable]
    public class LiveJob
    {
        public string jobId;
        public string manifestPath;
        public string outputDir;
    }

    /// <summary>Written to &lt;outputDir&gt;/unity_result.json for the backend to read.</summary>
    [Serializable]
    public class BuildResult
    {
        public bool success;
        public string message;
        public string mode;
        public string jobId;
        public string assetFolder;
        public string prefabPath;
        public string scenePath;
        public string animationPath;
        public int partCount;
        public string unityVersion;
    }
}
