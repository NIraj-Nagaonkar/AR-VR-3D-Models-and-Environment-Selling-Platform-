document.addEventListener('DOMContentLoaded', () => {

  // --- Authentication Helpers & Admin Guard (httpOnly cookie + CSRF double-submit) ---
  function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)ather_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function getAuthUser() {
    try {
      const raw = localStorage.getItem('ather_session');
      if (raw) {
        const sess = JSON.parse(raw);
        if (sess && sess.user) return sess.user;
      }
      const rawOld = (localStorage.getItem('aether_user_data') || localStorage.getItem('ather_user_data'));
      return rawOld ? JSON.parse(rawOld) : null;
    } catch (e) {}
    return null;
  }

  function authHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
  }

  function showWorkspaceToast(msg, type = 'info') {
    let c = document.getElementById('workspace-toast-container');
    if (!c) {
      c = document.createElement('div');
      c.id = 'workspace-toast-container';
      c.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:99999;display:flex;flex-direction:column;gap:8px;';
      document.body.appendChild(c);
    }
    const t = document.createElement('div');
    t.style.cssText = 'padding:10px 16px;border-radius:8px;color:#fff;font-family:Inter,sans-serif;font-size:13px;display:flex;align-items:center;gap:8px;box-shadow:0 4px 12px rgba(0,0,0,0.3);';
    t.style.background = type === 'success' ? '#16A34A' : type === 'error' ? '#DC2626' : type === 'warning' ? '#D97706' : '#9333ea';
    const icon = document.createElement('i');
    icon.className = `fa-solid ${type === 'success' ? 'fa-check' : type === 'error' ? 'fa-circle-exclamation' : type === 'warning' ? 'fa-triangle-exclamation' : 'fa-circle-info'}`;
    const span = document.createElement('span');
    span.textContent = msg;
    t.appendChild(icon);
    t.appendChild(span);
    c.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  window.copyLumaAssetLink = function(url) {
    if (!url) return;
    navigator.clipboard.writeText(url);
    showWorkspaceToast('Asset link copied to clipboard!', 'success');
  };

  // Admin Guard: JWT lives in httpOnly cookie; localStorage caches user profile metadata
  const currentUser = getAuthUser();
  if (!currentUser || currentUser.role !== 'admin') {
    const next = encodeURIComponent(window.location.pathname || '/Admin/AiAgent.html');
    window.location.href = `/Login/login.html?next=${next}`;
    return;
  }

  // --- Load Logged-in User Profile ---
  function loadUserProfile() {
    try {
      const user = getAuthUser();
      const nameEl = document.getElementById('sidebarUserName') || document.querySelector('.user-name');
      const roleEl = document.getElementById('sidebarUserRole') || document.querySelector('.user-role');
      const welcomeSubject = document.getElementById('welcomeGreetingSubject');
      const userImg = document.querySelector('.user-avatar-img');
      const navImg = document.querySelector('.nav-user-avatar img');

      const defaultAvatar = '../../Assets/admin-avatar.png';
      if (user && user.name) {
        const cleanName = user.name.replace(/Ather/gi, 'Aether');
        if (nameEl) nameEl.textContent = cleanName;
        if (roleEl) roleEl.textContent = user.role === 'admin' ? 'Administrator' : 'Creator Member';
        if (welcomeSubject) {
          if (/ather|aether|3d/i.test(cleanName)) {
            welcomeSubject.textContent = 'Creator';
          } else {
            welcomeSubject.textContent = cleanName.split(' ')[0] || cleanName;
          }
        }
        const avatarUrl = user.avatar || defaultAvatar;
        if (userImg) userImg.src = avatarUrl;
        if (navImg) navImg.src = avatarUrl;
      } else {
        if (nameEl) nameEl.textContent = 'Aether3D Admin';
        if (roleEl) roleEl.textContent = 'Administrator';
        if (welcomeSubject) welcomeSubject.textContent = 'Creator';
        if (userImg) userImg.src = defaultAvatar;
        if (navImg) navImg.src = defaultAvatar;
      }
    } catch (err) {
      console.warn('Could not load user profile from storage', err);
    }
  }

  // --- DOM Elements ---
  const sidebar = document.getElementById('sidebar');
  const menuBtn = document.getElementById('menuBtn');
  const promptInput = document.getElementById('promptInput');
  const sendBtn = document.getElementById('sendBtn');
  const chatContainer = document.getElementById('chatContainer');
  const welcomeBox = document.getElementById('welcomeBox');
  const messagesList = document.getElementById('messagesList');
  const newChatBtn = document.getElementById('newChatBtn');
  const recentList = document.getElementById('recentList');
  const welcomeGreetingSubject = document.getElementById('welcomeGreetingSubject');
  const welcomeSubtitle = document.getElementById('welcomeSubtitle');
  const cardsGrid = document.getElementById('cardsGrid');
  const inputDisclaimer = document.getElementById('inputDisclaimer');
  
  // Dual Engine Controls
  const engineGeminiBtn = document.getElementById('engineGeminiBtn');
  const engineLumaBtn = document.getElementById('engineLumaBtn');
  const modeSwitchBtn = document.getElementById('modeSwitchBtn');
  const activeEngineChip = document.getElementById('activeEngineChip');
  const lumaControlsBar = document.getElementById('lumaControlsBar');
  const lumaModelSelect = document.getElementById('lumaModelSelect');
  const ratioBtns = document.querySelectorAll('.ratio-btn');

  // Status Badges
  const aiStatusBadge = document.getElementById('aiStatusBadge');
  const lumaStatusBadge = document.getElementById('lumaStatusBadge');

  // Settings Modal Elements
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsModal = document.getElementById('settingsModal');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');
  
  // Settings Tabs
  const tabGeminiBtn = document.getElementById('tabGeminiBtn');
  const tabLumaBtn = document.getElementById('tabLumaBtn');
  const geminiTabPane = document.getElementById('geminiTabPane');
  const lumaTabPane = document.getElementById('lumaTabPane');

  // Gemini Settings Inputs
  const apiKeyInput = document.getElementById('apiKeyInput');
  const modelSelect = document.getElementById('modelSelect');
  const toggleKeyVisibility = document.getElementById('toggleKeyVisibility');
  const modalConnectionStatus = document.getElementById('modalConnectionStatus');

  // Luma Settings Inputs
  const lumaApiKeyInput = document.getElementById('lumaApiKeyInput');
  const modalLumaModelSelect = document.getElementById('modalLumaModelSelect');
  const toggleLumaKeyVisibility = document.getElementById('toggleLumaKeyVisibility');
  const testLumaBtn = document.getElementById('testLumaBtn');
  const modalLumaConnectionStatus = document.getElementById('modalLumaConnectionStatus');

  // --- Configuration ---
  const DEFAULT_GEMINI_KEY = "";
  const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
  const DEFAULT_LUMA_KEY = "";
  const DEFAULT_LUMA_MODEL = "uni-1";
  const SESSIONS_STORAGE_KEY = "aether_chat_sessions";
  
  const SYSTEM_INSTRUCTION = `You are the Aether3D AI Assistant, an advanced spatial artificial intelligence integrated directly into the Aether3D Workspace.
Aether3D is a next-generation platform for AR/VR 3D models, digital twins, real-time WebGL rendering (Three.js), and spatial immersive environments.
Your responsibilities:
- Provide concise, practical, technical assistance on 3D modeling, asset topology, and polygon budgeting.
- Help optimize WebGL shaders, Three.js scenes, PBR texture maps (Albedo, Normal, Roughness, Metalness, ORM), and WebXR setups.
- Guide users on GLTF/GLB inspection, Draco geometry compression, and spatial scene hierarchy.
- Maintain an encouraging, futuristic, and expert engineering tone.
- Format responses cleanly with bullet points, bold highlights, and code blocks where helpful.`;

  // Pre-configured Prompt Suggestions
  const GEMINI_SUGGESTIONS = [
    { text: "Generate real-time PBR shaders and texture maps for AR models" },
    { text: "Optimize 3D polygon budget & LOD for WebXR performance" },
    { text: "Construct spatial VR environment lighting and skybox scenes" },
    { text: "Inspect GLTF/GLB model hierarchy and spatial collider mesh" }
  ];

  const LUMA_SUGGESTIONS = [
    { text: "Futuristic cyberpunk AR showroom with holographic neon pedestals" },
    { text: "Cinematic 3D camera flythrough of an ancient sci-fi temple for VR" },
    { text: "Photorealistic procedural terrain biome with realistic atmospheric fog" },
    { text: "Ultra-detailed sci-fi mecha cockpit with glowing holographic panels" }
  ];

  // --- State Variables ---
  let conversationHistory = [];
  let isGenerating = false;
  let currentSessionId = null;
  let currentEngine = 'agent'; // 'agent' | 'gemini' | 'luma'
  let selectedLumaRatio = '16:9';

  // --- Key & Model Accessors ---
  function getActiveApiKey() {
    return (localStorage.getItem('aether_gemini_api_key') || localStorage.getItem('ather_gemini_api_key')) || DEFAULT_GEMINI_KEY;
  }

  function getActiveModel() {
    const saved = (localStorage.getItem('aether_gemini_model') || localStorage.getItem('ather_gemini_model'));
    if (!saved || saved.includes('2.5') || saved.includes('1.5')) {
      localStorage.setItem('aether_gemini_model', DEFAULT_GEMINI_MODEL);
      return DEFAULT_GEMINI_MODEL;
    }
    return saved;
  }

  function getActiveLumaKey() {
    return (localStorage.getItem('aether_luma_api_key') || localStorage.getItem('ather_luma_api_key')) || DEFAULT_LUMA_KEY;
  }

  function getActiveLumaModel() {
    return (localStorage.getItem('aether_luma_model') || localStorage.getItem('ather_luma_model')) || DEFAULT_LUMA_MODEL;
  }

  // --- Persistent Chat History Storage ---
  function getStoredSessions() {
    try {
      const data = localStorage.getItem(SESSIONS_STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error("Error reading sessions from localStorage:", e);
      return [];
    }
  }

  function saveStoredSessions(sessions) {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    } catch (e) {
      console.error("Error saving sessions to localStorage:", e);
    }
  }

  function generateSessionTitle(promptText) {
    const cleaned = promptText.trim().replace(/\s+/g, ' ');
    if (cleaned.length <= 28) return cleaned;
    return cleaned.slice(0, 28) + '...';
  }

  // Render the Chat History list in sidebar
  function renderChatHistoryList() {
    const sessions = getStoredSessions();
    recentList.innerHTML = '';

    if (sessions.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'empty-history-text';
      emptyLi.textContent = 'No previous chats';
      recentList.appendChild(emptyLi);
      return;
    }

    sessions.forEach((session) => {
      const li = document.createElement('li');
      li.className = `chat-item ${session.id === currentSessionId ? 'active' : ''}`;
      li.setAttribute('data-id', session.id);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'chat-title';
      
      titleSpan.textContent = session.title;

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'delete-chat-btn';
      deleteBtn.title = 'Delete Session';
      deleteBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';

      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSession(session.id);
      });

      li.appendChild(titleSpan);
      li.appendChild(deleteBtn);

      li.addEventListener('click', () => {
        loadSession(session.id);
      });

      recentList.appendChild(li);
    });
  }

  // Load a session from history
  function loadSession(sessionId) {
    if (isGenerating) return;

    const sessions = getStoredSessions();
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;

    currentSessionId = sessionId;
    conversationHistory = [];
    messagesList.innerHTML = '';
    welcomeBox.style.display = 'none';

    // Set engine based on session
    if (session.engine === 'luma') {
      setEngine('luma');
    } else if (session.engine === 'gemini') {
      setEngine('gemini');
    } else {
      setEngine('agent');
    }

    // Highlight active sidebar item
    document.querySelectorAll('.chat-item').forEach((item) => {
      item.classList.toggle('active', item.getAttribute('data-id') === sessionId);
    });

    // Populate conversation stream
    session.messages.forEach((msg) => {
      const messageEl = document.createElement('div');

      if (msg.role === 'user') {
        messageEl.classList.add('chat-message-row', 'user-message-row');
        messageEl.innerHTML = `
          <div class="user-bubble-wrap">
            <div class="bubble user-bubble">${escapeHtml(msg.text)}</div>
          </div>
        `;
        conversationHistory.push({ role: 'user', parts: [{ text: msg.text }] });
      } else if (msg.role === 'luma') {
        messageEl.classList.add('chat-message-row', 'bot-message-row');
        messageEl.innerHTML = renderCompletedLumaCardHtml(msg);
      } else {
        messageEl.classList.add('chat-message-row', 'bot-message-row');
        messageEl.innerHTML = `
          <div class="bot-content-col">
            <div class="bot-meta-header">
              <span class="bot-meta-name">Aether3D</span>
            </div>
            <div class="bubble bot-bubble">${formatMarkdown(msg.text)}</div>
          </div>
        `;
        conversationHistory.push({ role: 'model', parts: [{ text: msg.text }] });
      }

      messagesList.appendChild(messageEl);
    });

    scrollToBottom();
  }

  // Helper to render completed Luma generation card
  function renderCompletedLumaCardHtml(msg) {
    const isVideo = msg.assetType === 'video' || (msg.assetUrl && msg.assetUrl.endsWith('.mp4'));
    const mediaHtml = isVideo
      ? `<video src="${escapeHtml(msg.assetUrl)}" controls autoplay loop muted playsinline></video>`
      : `<img src="${escapeHtml(msg.assetUrl)}" alt="Generated 3D Asset" loading="lazy" />`;

    return `
      <div class="luma-card-container">
        <div class="luma-card-header">
          <div class="luma-card-title">
            <span>Luma 3D (${escapeHtml(msg.model || 'uni-1')})</span>
          </div>
          <span class="luma-state-pill completed">Completed</span>
        </div>
        <div class="luma-prompt-quote">
          "${escapeHtml(msg.prompt || msg.text || '')}"
        </div>
        <div class="luma-media-container">
          ${mediaHtml}
        </div>
        <div class="luma-media-toolbar">
          <a href="${escapeHtml(msg.assetUrl)}" target="_blank" download class="luma-action-btn">
            <i class="fa-solid fa-download"></i> Download Asset
          </a>
          <button type="button" class="luma-action-btn" onclick="window.copyLumaAssetLink('${escapeHtml(msg.assetUrl)}')">
            <i class="fa-regular fa-copy"></i> Copy Link
          </button>
        </div>
      </div>
    `;
  }

  // Delete session from history
  function deleteSession(sessionId) {
    let sessions = getStoredSessions();
    sessions = sessions.filter((s) => s.id !== sessionId);
    saveStoredSessions(sessions);

    if (currentSessionId === sessionId) {
      startNewChat();
    } else {
      renderChatHistoryList();
    }
  }

  // Start a fresh new chat session
  function startNewChat() {
    if (isGenerating) return;
    currentSessionId = null;
    conversationHistory = [];
    messagesList.innerHTML = '';
    welcomeBox.style.display = 'block';
    promptInput.value = '';
    promptInput.style.height = 'auto';
    sendBtn.disabled = true;

    document.querySelectorAll('.chat-item').forEach((item) => item.classList.remove('active'));
    renderChatHistoryList();
    promptInput.focus();
  }

  const AGENT_SUGGESTIONS = [
    { text: 'Build a low-poly tree with foliage sway animation in Unity' },
    { text: 'Build a sci-fi cyber drone with hover animation in Unity' },
    { text: 'Build a scout rover with rotating wheels in Unity' },
    { text: 'Compile a sci-fi energy blade with metallic PBR shader' }
  ];

  // --- Engine Switching (3D Agent vs Gemini vs Luma) ---
  function setEngine(mode) {
    currentEngine = mode;
    const agentModelPicker = document.getElementById('agentModelPicker');
    if (agentModelPicker) agentModelPicker.style.display = mode === 'agent' ? 'flex' : 'none';

    document.querySelectorAll('.mode-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
    });

    if (mode === 'agent') {
      engineGeminiBtn?.classList.remove('active');
      engineLumaBtn?.classList.remove('active');
      if (activeEngineChip) activeEngineChip.textContent = '3D Builder';
      if (lumaControlsBar) lumaControlsBar.style.display = 'none';
      if (promptInput) promptInput.placeholder = 'Describe the 3D model you want to build in Unity...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = 'Creator';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'Describe a 3D model to generate a live preview and Unity build steps.';
      if (inputDisclaimer) inputDisclaimer.textContent = 'You review and approve each Unity build command before it runs.';
      renderSuggestionCards(AGENT_SUGGESTIONS);
    } else if (mode === 'gemini') {
      engineGeminiBtn?.classList.add('active');
      engineLumaBtn?.classList.remove('active');
      if (activeEngineChip) activeEngineChip.textContent = 'Gemini';
      if (lumaControlsBar) lumaControlsBar.style.display = 'none';
      if (promptInput) promptInput.placeholder = 'Ask Gemini about 3D models, shaders, or environments...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = 'Creator';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'Ask questions about 3D modeling, shaders, lighting, and optimization.';
      if (inputDisclaimer) inputDisclaimer.textContent = 'Review generated code and verify polygon counts and scale before publishing.';
      renderSuggestionCards(GEMINI_SUGGESTIONS);
    } else {
      engineLumaBtn?.classList.add('active');
      engineGeminiBtn?.classList.remove('active');
      if (activeEngineChip) activeEngineChip.textContent = 'Luma 3D';
      if (lumaControlsBar) lumaControlsBar.style.display = 'flex';
      if (promptInput) promptInput.placeholder = 'Describe a 3D concept image or video for Luma...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = 'Creator';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'Generate 3D concept visuals and videos with Luma.';
      if (inputDisclaimer) inputDisclaimer.textContent = 'Generated media is fetched via Luma API and can be previewed directly here.';
      renderSuggestionCards(LUMA_SUGGESTIONS);
    }
  }

  function renderSuggestionCards(suggestions) {
    if (!cardsGrid) return;
    cardsGrid.innerHTML = '';
    suggestions.forEach((item) => {
      const btn = document.createElement('button');
      btn.className = 'card';
      btn.setAttribute('data-prompt', item.text);
      btn.innerHTML = `<span class="card-text">${escapeHtml(item.text)}</span>`;
      btn.addEventListener('click', () => {
        if (!isGenerating) handleSend(item.text);
      });
      cardsGrid.appendChild(btn);
    });
  }

  // Wire up Top Mode Tabs
  document.querySelectorAll('.mode-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-mode');
      if (mode) setEngine(mode);
    });
  });

  engineGeminiBtn?.addEventListener('click', () => setEngine('gemini'));
  engineLumaBtn?.addEventListener('click', () => setEngine('luma'));
  modeSwitchBtn?.addEventListener('click', () => {
    if (currentEngine === 'agent') setEngine('gemini');
    else if (currentEngine === 'gemini') setEngine('luma');
    else setEngine('agent');
  });

  // Aspect Ratio Selection
  ratioBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      ratioBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedLumaRatio = btn.getAttribute('data-ratio') || '16:9';
    });
  });

  // Model change in controls bar syncs with default
  lumaModelSelect?.addEventListener('change', () => {
    localStorage.setItem('aether_luma_model', lumaModelSelect.value);
  });

  // --- Sidebar Collapse / Expand ---
  const topNavMenuBtn = document.getElementById('topNavMenuBtn');
  const sidebarToggleIcon = document.getElementById('sidebarToggleIcon');

  function toggleSidebar(forceState) {
    if (!sidebar) return;
    const shouldCollapse = forceState !== undefined ? forceState : !sidebar.classList.contains('collapsed');
    sidebar.classList.toggle('collapsed', shouldCollapse);
    if (sidebarToggleIcon) {
      sidebarToggleIcon.className = shouldCollapse ? 'fa-solid fa-angles-right' : 'fa-solid fa-angles-left';
    }
    localStorage.setItem('aether_sidebar_collapsed', shouldCollapse);
    window.dispatchEvent(new Event('resize'));
  }

  // Restore saved collapse state
  if ((localStorage.getItem('aether_sidebar_collapsed') || localStorage.getItem('ather_sidebar_collapsed')) === 'true') {
    toggleSidebar(true);
  }

  menuBtn?.addEventListener('click', () => toggleSidebar());
  topNavMenuBtn?.addEventListener('click', () => toggleSidebar());

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      toggleSidebar();
    }
  });

  // --- Auto-resize input & toggle send button ---
  promptInput?.addEventListener('input', () => {
    promptInput.style.height = 'auto';
    promptInput.style.height = `${Math.min(promptInput.scrollHeight, 160)}px`;
    sendBtn.disabled = promptInput.value.trim() === '' || isGenerating;
  });

  // --- Handle Enter Key ---
  promptInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!sendBtn.disabled) {
        handleSend();
      }
    }
  });

  sendBtn?.addEventListener('click', () => {
    if (!sendBtn.disabled) {
      handleSend();
    }
  });

  newChatBtn?.addEventListener('click', startNewChat);

  // --- Main Dispatcher for Sending Prompts ---
  async function handleSend(overrideText) {
    const text = overrideText || promptInput.value.trim();
    if (!text || isGenerating) return;

    // Check if user explicitly typed /luma prefix
    if (text.startsWith('/luma ')) {
      const cleanPrompt = text.replace('/luma ', '').trim();
      setEngine('luma');
      handleLumaSend(cleanPrompt);
      return;
    }

    // Check if user explicitly typed /gemini or /chat prefix
    if (text.startsWith('/gemini ') || text.startsWith('/chat ')) {
      const cleanPrompt = text.replace(/^\/(gemini|chat)\s+/, '').trim();
      setEngine('gemini');
      handleGeminiSend(cleanPrompt);
      return;
    }

    // Check if user explicitly typed /agent or /unity prefix
    if (text.startsWith('/agent ') || text.startsWith('/unity ')) {
      const cleanPrompt = text.replace(/^\/(agent|unity)\s+/, '').trim();
      setEngine('agent');
      handleAgentSend(cleanPrompt);
      return;
    }

    // Route by the selected tab only. (The old keyword regex hijacked normal Gemini chat
    // messages such as "make a shader" into the Unity agent.) Use /agent or /unity to force it.
    if (currentEngine === 'luma') {
      handleLumaSend(text);
    } else if (currentEngine === 'agent') {
      handleAgentSend(text);
    } else {
      handleGeminiSend(text);
    }
  }

  // --- Autonomous AI Agent: prompt -> any AI model -> manifest -> Unity build ---------------------
  // Backend: /api/agent/*  (Backend/src/Modules/Agent)

  const AGENT_PROVIDER_KEY = 'aether_agent_provider';
  const AGENT_MODEL_KEY = 'aether_agent_model';
  let agentProviders = [];
  let agentHealth = null;

  async function loadAgentProviders() {
    const select = document.getElementById('agentProviderSelect');
    const modelInput = document.getElementById('agentModelInput');
    if (!select) return;
    try {
      const res = await fetch('/api/agent/providers', { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`);
      agentProviders = data.data.providers || [];
      const saved = localStorage.getItem(AGENT_PROVIDER_KEY);
      select.innerHTML = agentProviders.map(p =>
        `<option value="${escapeHtml(p.id)}" ${p.configured ? '' : 'disabled'}>${escapeHtml(p.label)}${p.configured ? '' : ' (no API key)'}</option>`
      ).join('');
      const usable = agentProviders.filter(p => p.configured).map(p => p.id);
      select.value = usable.includes(saved) ? saved : data.data.defaultProvider;
      if (modelInput) modelInput.value = localStorage.getItem(AGENT_MODEL_KEY + ':' + select.value) || '';
      updateModelPlaceholder();
    } catch (err) {
      console.warn('Could not load AI providers:', err);
      select.innerHTML = '<option value="">Server default</option>';
    }
  }

  function updateModelPlaceholder() {
    const select = document.getElementById('agentProviderSelect');
    const modelInput = document.getElementById('agentModelInput');
    if (!select || !modelInput) return;
    const p = agentProviders.find(x => x.id === select.value);
    modelInput.placeholder = p ? p.model : 'model';
    modelInput.disabled = !p || p.id === 'offline';
  }

  document.getElementById('agentProviderSelect')?.addEventListener('change', (e) => {
    localStorage.setItem(AGENT_PROVIDER_KEY, e.target.value);
    const modelInput = document.getElementById('agentModelInput');
    if (modelInput) modelInput.value = localStorage.getItem(AGENT_MODEL_KEY + ':' + e.target.value) || '';
    updateModelPlaceholder();
  });
  document.getElementById('agentModelInput')?.addEventListener('change', (e) => {
    const provider = document.getElementById('agentProviderSelect')?.value || '';
    localStorage.setItem(AGENT_MODEL_KEY + ':' + provider, e.target.value.trim());
  });

  async function loadAgentHealth() {
    try {
      const res = await fetch('/api/agent/health', { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && data.success) agentHealth = data.data;
    } catch (err) {
      console.warn('Agent health check failed:', err);
    }
    return agentHealth;
  }

  loadAgentProviders();
  loadAgentHealth();

  async function handleAgentSend(text) {
    isGenerating = true;
    welcomeBox.style.display = 'none';

    let sessions = getStoredSessions();
    if (!currentSessionId) {
      currentSessionId = 'session_' + Date.now();
      sessions.unshift({
        id: currentSessionId,
        title: generateSessionTitle(text),
        createdAt: new Date().toISOString(),
        engine: 'agent',
        messages: []
      });
      saveStoredSessions(sessions);
      renderChatHistoryList();
    }

    appendMessage(text, 'user');
    promptInput.value = '';
    promptInput.style.height = 'auto';
    sendBtn.disabled = true;

    const botMsg = appendMessage('', 'bot');
    const bubble = botMsg.querySelector('.bubble');
    bubble.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px; color: #0284c7; font-weight: 500; font-size: 13px;">
        <i class="fa-solid fa-spinner fa-spin"></i>
        <span>Sending your prompt to the AI model...</span>
      </div>`;
    scrollToBottom();

    const provider = document.getElementById('agentProviderSelect')?.value || undefined;
    const model = document.getElementById('agentModelInput')?.value.trim() || undefined;

    try {
      // Tell the user up front if Unity is not set up (the browser preview still works).
      const health = await loadAgentHealth();
      if (health && health.unity && !health.unity.ok) {
        const warn = document.createElement('div');
        warn.className = 'agent-setup-warning';
        warn.innerHTML = `<strong><i class="fa-solid fa-triangle-exclamation"></i> Unity is not ready:</strong>
          <ul>${health.unity.problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
          <span>The AI design and the 3D preview will still work; the Unity build step will fail until this is fixed.</span>`;
        botMsg.appendChild(warn);
      }

      const runRes = await fetch('/api/agent/runs', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prompt: text, provider, model })
      });

      if (runRes.status === 401) {
        localStorage.removeItem('ather_session');
        window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/AiAgent.html')}`;
        return;
      }

      const runData = await runRes.json();
      if (!runRes.ok || !runData.success) throw new Error(runData.message || 'Failed to start AI Agent run');

      const runId = runData.data?.runId;
      if (!runId) throw new Error('No run ID returned from backend');

      // The run continues in the background; the user can start another prompt right away.
      isGenerating = false;
      sendBtn.disabled = promptInput.value.trim() === '';
      pollAgentRun(runId, botMsg);
    } catch (err) {
      console.error('Agent pipeline error:', err);
      bubble.innerHTML = `
        <div style="color: #dc2626; font-size: 13px; line-height: 1.5;">
          <i class="fa-solid fa-circle-exclamation"></i>
          <strong>AI Agent Error:</strong> ${escapeHtml(err.message)}
        </div>`;
    } finally {
      isGenerating = false;
      sendBtn.disabled = promptInput.value.trim() === '';
    }
  }

  // Poll Agent Run State ---------------------------------------------------------------------------
  window.agentRunPollers = window.agentRunPollers || {};

  const STEP_LABELS = {
    plan_model: 'AI designs the model',
    build_model_unity: 'Build in Unity',
    open_in_unity: 'Open Unity Editor'
  };

  async function pollAgentRun(runId, botMsg) {
    const bubble = botMsg.querySelector('.bubble');
    const renderedArtifacts = new Map(); // artifactId -> version key
    let stopped = false;
    let timer = null;
    let errorsInARow = 0;

    const doPoll = async () => {
      if (stopped) return;
      try {
        const res = await fetch(`/api/agent/runs/${runId}`, { headers: authHeaders() });
        if (res.status === 401) {
          stopped = true;
          window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/AiAgent.html')}`;
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        errorsInARow = 0;
        const run = data.data?.run;
        const steps = data.data?.steps || [];
        const artifacts = (data.data?.artifacts || []).filter(a => a.kind === 'glb');
        if (!run) return;

        for (const step of steps) {
          if (step.status === 'EXPIRED') continue;
          let stepEl = document.getElementById(`step-card-${step._id}`);
          if (!stepEl) {
            stepEl = document.createElement('div');
            stepEl.id = `step-card-${step._id}`;
            stepEl.className = 'agent-card-container';
            botMsg.appendChild(stepEl);
            scrollToBottom();
          }
          updateStepCardContent(stepEl, runId, step);
        }

        for (const art of artifacts) {
          const version = `${art.fileSize}-${art.updatedAt}`;
          if (renderedArtifacts.get(art._id) === version) continue;
          renderedArtifacts.set(art._id, version);
          document.getElementById(`art-card-${art._id}`)?.remove();
          const artEl = render3DArtifactCard(runId, art, run);
          botMsg.appendChild(artEl);
          scrollToBottom();
        }

        renderRunStatus(bubble, runId, run);

        if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(run.status)) {
          stopped = true;
          delete window.agentRunPollers[runId];
        }
      } catch (err) {
        errorsInARow++;
        console.warn('Agent poll error:', err);
        if (errorsInARow >= 5) {
          bubble.innerHTML = `<div style="color:#dc2626;font-size:13px;"><i class="fa-solid fa-plug-circle-xmark"></i>
            Lost connection to the server. <button type="button" class="btn-agent-link" onclick="window.agentRunPollers['${runId}']?.(true)">Reconnect</button></div>`;
          stopped = true;
        }
      }
    };

    const loop = async () => {
      await doPoll();
      if (!stopped) timer = setTimeout(loop, 1500);
    };

    // Called after Allow/Deny/Retry to refresh at once (restart = resume a stopped poller)
    window.agentRunPollers[runId] = async (restart = false) => {
      clearTimeout(timer);
      if (restart) { stopped = false; errorsInARow = 0; }
      if (!stopped) loop();
    };

    loop();
  }

  function renderRunStatus(bubble, runId, run) {
    const used = run.providerUsed ? ` · designed by ${escapeHtml(run.providerUsed)}${run.modelUsed ? ' / ' + escapeHtml(run.modelUsed) : ''}` : '';
    if (run.status === 'RUNNING') {
      bubble.innerHTML = `<div style="display:flex;align-items:center;gap:8px;color:#0284c7;font-size:13px;">
        <span>Working...${used}</span>
        <button type="button" class="btn-agent-link" onclick="window.cancelAgentRun('${runId}')">Cancel</button></div>`;
    } else if (run.status === 'AWAITING_APPROVAL') {
      bubble.innerHTML = `<div style="color:#d97706;font-size:13px;font-weight:500;">
        <span>Approval needed: review the step below and click Allow.${used}</span>
        <button type="button" class="btn-agent-link" onclick="window.cancelAgentRun('${runId}')">Cancel run</button></div>`;
    } else if (run.status === 'COMPLETED') {
      const where = run.modelOutput?.prefabPath || run.modelOutput?.assetFolder || '';
      bubble.innerHTML = `<div style="color:#059669;font-size:13px;font-weight:600;">
        <span>Model generated in Unity${where ? `: <code>${escapeHtml(where)}</code>` : ''}${used}</span></div>`;
    } else if (run.status === 'FAILED' || run.status === 'CANCELLED') {
      bubble.innerHTML = `<div style="color:#dc2626;font-size:13px;line-height:1.5;">
        <strong>Run ${run.status.toLowerCase()}.</strong>
        <pre class="agent-error-pre">${escapeHtml(run.error || 'Execution stopped')}</pre>
        <button type="button" class="btn-agent-allow" style="margin-top:6px" onclick="window.retryAgentRun('${runId}')">Retry</button></div>`;
    }
  }

  function updateStepCardContent(card, runId, step) {
    const risk = (step.risk || 'medium').toLowerCase();
    let actionsHtml = '';

    if (step.status === 'PROPOSED') {
      actionsHtml = `
        <div class="agent-card-actions">
          <button type="button" class="btn-agent-allow" onclick="window.submitAgentDecision(this, '${runId}', '${step._id}', 'allow')">Allow</button>
          <button type="button" class="btn-agent-deny" onclick="window.submitAgentDecision(this, '${runId}', '${step._id}', 'deny')">${step.optional ? 'Skip' : 'Deny'}</button>
        </div>`;
    } else if (step.status === 'RUNNING' || step.status === 'APPROVED') {
      const labels = {
        plan_model: 'AI is designing the model (this can take up to a minute)...',
        build_model_unity: 'Unity is building the model (batch mode can take a few minutes on first run)...',
        open_in_unity: 'Launching Unity Editor...'
      };
      actionsHtml = `<div class="agent-status-pill running">${escapeHtml(labels[step.tool] || 'Running...')}</div>`;
    } else if (step.status === 'SUCCEEDED') {
      actionsHtml = `<div class="agent-status-pill completed">Done</div>`;
    } else if (step.status === 'DENIED') {
      actionsHtml = `<div class="agent-status-pill denied">${step.optional ? 'Skipped' : 'Denied'}</div>`;
    } else if (step.status === 'FAILED' || step.status === 'TIMED_OUT') {
      actionsHtml = `<div class="agent-status-pill denied">Failed</div>`;
    }

    const output = step.outputTail && ['SUCCEEDED', 'FAILED', 'TIMED_OUT'].includes(step.status)
      ? `<details class="agent-output" ${step.status !== 'SUCCEEDED' ? 'open' : ''}><summary>Output</summary><pre>${escapeHtml(step.outputTail)}</pre></details>`
      : '';

    card.innerHTML = `
      <div class="agent-card-header">
        <div class="agent-card-title">
          <span>Step ${step.index || 1}: ${escapeHtml(STEP_LABELS[step.tool] || step.tool)}</span>
          <span class="agent-step-pill">${escapeHtml(step.status)}</span>
        </div>
        <span class="risk-badge ${risk}">${risk} risk</span>
      </div>
      <div class="agent-reason-quote">${escapeHtml(step.reason || '')}</div>
      ${step.cwd ? `<div class="agent-cwd-row"><span>Working Dir: ${escapeHtml(step.cwd)}</span></div>` : ''}
      ${step.command ? `<div class="agent-cmd-box"><code>${escapeHtml(step.command)}</code></div>` : ''}
      ${actionsHtml}
      ${output}`;
  }

  async function agentPost(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  }

  // Human-in-the-loop approval
  window.submitAgentDecision = async function(btn, runId, stepId, decision) {
    const box = btn?.closest('.agent-card-actions');
    box?.querySelectorAll('button').forEach(b => { b.disabled = true; });
    try {
      await agentPost(`/api/agent/runs/${runId}/steps/${stepId}/decision`, { decision });
      showWorkspaceToast(decision === 'allow' ? 'Approved – running...' : 'Step denied.', 'info');
    } catch (err) {
      showWorkspaceToast(err.message, 'error');
      box?.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
    window.agentRunPollers?.[runId]?.(true);
  };

  window.retryAgentRun = async function(runId) {
    try {
      await agentPost(`/api/agent/runs/${runId}/retry`);
      showWorkspaceToast('Retrying...', 'info');
      window.agentRunPollers?.[runId]?.(true);
    } catch (err) {
      showWorkspaceToast('Retry failed: ' + err.message, 'error');
    }
  };

  window.cancelAgentRun = async function(runId) {
    try {
      await agentPost(`/api/agent/runs/${runId}/cancel`);
      showWorkspaceToast('Run cancelled.', 'info');
      window.agentRunPollers?.[runId]?.(true);
    } catch (err) {
      showWorkspaceToast('Cancel failed: ' + err.message, 'error');
    }
  };

  window.openInUnity = async function(runId) {
    try {
      const data = await agentPost(`/api/agent/runs/${runId}/open-unity`);
      showWorkspaceToast(data.message || 'Unity Editor is starting...', 'success');
    } catch (err) {
      showWorkspaceToast('Could not open Unity: ' + err.message, 'error');
    }
  };

  // Artifacts need the auth header, so download through fetch instead of a plain link.
  window.downloadAgentArtifact = async function(artifactId, fileName) {
    try {
      const res = await fetch(`/api/agent/artifacts/${artifactId}`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'model.glb';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      showWorkspaceToast('Download failed: ' + err.message, 'error');
    }
  };

  // Render 3D Asset Viewport with Three.js & GLTFLoader
  function render3DArtifactCard(runId, art, run) {
    const card = document.createElement('div');
    card.className = 'agent-3d-card';
    card.id = `art-card-${art._id}`;
    const canvasId = 'canvas_3d_' + art._id + '_' + Date.now();
    const artUrl = `/api/agent/artifacts/${art._id}`;
    const inUnity = run?.modelOutput?.prefabPath;

    card.innerHTML = `
      <div class="agent-3d-header">
        <div class="agent-3d-title">
          <span>3D Preview: ${escapeHtml(run?.modelOutput?.prefabPath ? run.modelOutput.prefabPath.split('/').pop() : art.fileName)}</span>
        </div>
        <span class="agent-step-pill" style="background: #e0f2fe; color: #0284c7;">${(art.fileSize / 1024).toFixed(1)} KB</span>
      </div>
      <div class="agent-3d-canvas-wrap">
        <canvas id="${canvasId}" class="agent-3d-canvas"></canvas>
        <div class="agent-3d-overlay-badge">Drag to orbit</div>
        <div class="agent-3d-controls-bar">
          <button type="button" class="btn-viewport-ctrl" id="btn-wf-${canvasId}" title="Toggle Wireframe">Wireframe</button>
          <button type="button" class="btn-viewport-ctrl" id="btn-rot-${canvasId}" title="Toggle Auto-Rotate">Rotate</button>
          <button type="button" class="btn-viewport-ctrl" id="btn-rst-${canvasId}" title="Reset Camera">Reset</button>
        </div>
      </div>
      <div class="agent-3d-toolbar">
        <div class="agent-3d-actions-group">
          <button type="button" class="btn-3d-download" onclick="window.downloadAgentArtifact('${art._id}', '${escapeHtml((run?.modelOutput?.prefabPath || 'model').split('/').pop().replace('.prefab', '') + '.glb')}')">Download .GLB</button>
          ${inUnity ? `<button type="button" class="btn-unity-open" onclick="window.openInUnity('${runId}')">Open in Unity</button>` : ''}
        </div>
      </div>`;

    setTimeout(() => initArtifactThreeScene(canvasId, artUrl), 100);
    return card;
  }

  // Interactive Three.js Scene Loader for Generated 3D Asset (plays the baked animations)
  function initArtifactThreeScene(canvasId, glbUrl) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof THREE === 'undefined') return;

    const wrap = canvas.parentElement;
    const width = wrap.clientWidth || 600;
    const height = wrap.clientHeight || 380;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 1000);
    camera.position.set(2.2, 1.6, 3.2);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.5;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(5, 10, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x93c5fd, 0.6);
    rim.position.set(-5, 3, -5);
    scene.add(rim);

    const grid = new THREE.GridHelper(10, 20, 0x0284c7, 0x1e293b);
    scene.add(grid);

    let loadedModel = null;
    let mixer = null;
    let isWireframe = false;
    const clock = new THREE.Clock();

    const showFallback = (msg) => {
      const geom = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ color: 0xef4444, wireframe: true });
      loadedModel = new THREE.Mesh(geom, mat);
      scene.add(loadedModel);
      const badge = wrap.querySelector('.agent-3d-overlay-badge');
      if (badge) badge.textContent = msg;
    };

    if (typeof THREE.GLTFLoader !== 'undefined') {
      const loader = new THREE.GLTFLoader();
      loader.setRequestHeader(authHeaders()); // artifacts are protected by the admin token
      loader.load(
        glbUrl,
        (gltf) => {
          loadedModel = gltf.scene;
          // Fit: scale to ~2 units, stand on the grid, centre horizontally
          const box = new THREE.Box3().setFromObject(loadedModel);
          const size = box.getSize(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const s = 2 / maxDim;
          loadedModel.scale.setScalar(s);
          const center = box.getCenter(new THREE.Vector3());
          loadedModel.position.set(-center.x * s, -box.min.y * s, -center.z * s);
          scene.add(loadedModel);
          controls.target.set(0, (size.y * s) / 2, 0);
          controls.update();

          if (gltf.animations && gltf.animations.length) {
            mixer = new THREE.AnimationMixer(loadedModel);
            gltf.animations.forEach(clip => mixer.clipAction(clip).play());
          }
        },
        undefined,
        (err) => {
          console.warn('GLTFLoader error:', err);
          showFallback('Could not load the model file (see browser console)');
        }
      );
    } else {
      showFallback('GLTFLoader script did not load');
    }

    document.getElementById(`btn-wf-${canvasId}`)?.addEventListener('click', () => {
      isWireframe = !isWireframe;
      loadedModel?.traverse((child) => {
        if (child.isMesh && child.material) child.material.wireframe = isWireframe;
      });
    });
    document.getElementById(`btn-rot-${canvasId}`)?.addEventListener('click', () => {
      controls.autoRotate = !controls.autoRotate;
    });
    document.getElementById(`btn-rst-${canvasId}`)?.addEventListener('click', () => {
      camera.position.set(2.2, 1.6, 3.2);
      controls.update();
    });

    function animate() {
      if (!document.body.contains(canvas)) { renderer.dispose(); return; } // card removed
      requestAnimationFrame(animate);
      const dt = clock.getDelta();
      if (mixer) mixer.update(dt);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    window.addEventListener('resize', () => {
      if (wrap.clientWidth > 0 && wrap.clientHeight > 0) {
        camera.aspect = wrap.clientWidth / wrap.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(wrap.clientWidth, wrap.clientHeight);
      }
    });
  }

  // --- Gemini AI Request Handler ---
  async function handleGeminiSend(text) {
    isGenerating = true;
    welcomeBox.style.display = 'none';

    // 1. Session Initialization
    let sessions = getStoredSessions();
    if (!currentSessionId) {
      currentSessionId = 'session_' + Date.now();
      const newSession = {
        id: currentSessionId,
        title: generateSessionTitle(text),
        createdAt: new Date().toISOString(),
        engine: 'gemini',
        messages: []
      };
      sessions.unshift(newSession);
      saveStoredSessions(sessions);
      renderChatHistoryList();
    }

    // 2. Render User Message
    appendMessage(text, 'user');

    const currentSession = sessions.find((s) => s.id === currentSessionId);
    if (currentSession) {
      currentSession.messages.push({ role: 'user', text });
      saveStoredSessions(sessions);
    }

    // Reset input
    promptInput.value = '';
    promptInput.style.height = 'auto';
    sendBtn.disabled = true;

    // 3. Append to Gemini context
    conversationHistory.push({
      role: 'user',
      parts: [{ text }]
    });

    // 4. Render Initial Bot Loading Bubble
    const botMessageEl = appendMessage('', 'bot');
    const bubble = botMessageEl.querySelector('.bubble');
    bubble.innerHTML = '<span style="color: var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Aether3D is reasoning about 3D topology & shaders...</span>';
    scrollToBottom();

    // 5. Request backend proxy /api/chat with admin token (Gemini key stored securely in backend .env)
    const preferredModel = getActiveModel();

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          contents: conversationHistory,
          system_instruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
          model: preferredModel
        })
      });

      if (response.status === 401) {
        localStorage.removeItem('ather_session');
        window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/AiAgent.html')}`;
        return;
      }

      const data = await response.json();

      if (!response.ok || (data.success === false && !data.candidates && !data.reply)) {
        const errorMsg = data.error?.message || data.message || `HTTP ${response.status} ${response.statusText}`;
        const isHighDemand = errorMsg.toLowerCase().includes('high demand') || response.status === 503;
        
        const helpNote = isHighDemand
          ? "Google Gemini servers are experiencing temporary regional traffic. You can retry immediately with the resilient fallback model below."
          : "Configure your API key in <a href='#' id='errorSettingsLink' style='color: var(--accent-purple);'>Settings</a> or Backend/.env.";

        bubble.innerHTML = `
          <span style="color: #f87171;">
            <i class="fa-solid fa-triangle-exclamation"></i> <strong>AI Assistant Notice:</strong> ${escapeHtml(errorMsg)}<br/>
            <small style="color: var(--text-muted); margin-top: 4px; display: block;">${helpNote}</small>
            <button id="quickRetryPromptBtn" style="margin-top: 8px; padding: 4px 12px; background: rgba(192, 132, 252, 0.15); border: 1px solid rgba(192, 132, 252, 0.4); border-radius: 6px; color: #c084fc; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s;">
              <i class="fa-solid fa-rotate-right"></i> Retry Prompt
            </button>
          </span>
        `;
        
        document.getElementById('errorSettingsLink')?.addEventListener('click', (e) => {
          e.preventDefault();
          openSettingsModal();
        });

        document.getElementById('quickRetryPromptBtn')?.addEventListener('click', () => {
          localStorage.setItem('aether_gemini_model', 'gemini-flash-latest');
          if (promptInput) {
            promptInput.value = text;
            handleSendMessage();
          }
        });
        
        conversationHistory.pop();
        if (currentSession) {
          currentSession.messages.pop();
          saveStoredSessions(sessions);
        }
        return;
      }

      const replyText = data.reply || data.candidates?.[0]?.content?.parts?.[0]?.text || "No response received from Gemini.";

      conversationHistory.push({
        role: 'model',
        parts: [{ text: replyText }]
      });

      if (currentSession) {
        currentSession.messages.push({ role: 'model', text: replyText });
        saveStoredSessions(sessions);
      }

      await typeOutResponse(bubble, replyText);

    } catch (err) {
      console.error('Gemini API Fetch Error:', err);
      bubble.innerHTML = `<span style="color: #f87171;"><i class="fa-solid fa-triangle-exclamation"></i> Network error connecting to Gemini API. Please check your network connection or verify your API key in Settings.</span>`;
      conversationHistory.pop();
      if (currentSession) {
        currentSession.messages.pop();
        saveStoredSessions(sessions);
      }
    } finally {
      isGenerating = false;
      sendBtn.disabled = promptInput.value.trim() === '';
    }
  }

  // --- Luma AI Generative Request Handler ---
  async function handleLumaSend(promptText) {
    isGenerating = true;
    welcomeBox.style.display = 'none';

    // 1. Session Initialization
    let sessions = getStoredSessions();
    if (!currentSessionId) {
      currentSessionId = 'session_' + Date.now();
      const newSession = {
        id: currentSessionId,
        title: generateSessionTitle(promptText),
        createdAt: new Date().toISOString(),
        engine: 'luma',
        messages: []
      };
      sessions.unshift(newSession);
      saveStoredSessions(sessions);
      renderChatHistoryList();
    }

    // 2. Render User Message
    appendMessage(promptText, 'user');

    const currentSession = sessions.find((s) => s.id === currentSessionId);
    if (currentSession) {
      currentSession.messages.push({ role: 'user', text: promptText });
      saveStoredSessions(sessions);
    }

    promptInput.value = '';
    promptInput.style.height = 'auto';
    sendBtn.disabled = true;

    // 3. Render Initial Luma Generation Card
    const lumaMessageEl = document.createElement('div');
    lumaMessageEl.classList.add('message', 'luma-message');
    
    const cardId = 'luma_card_' + Date.now();
    const activeModel = lumaModelSelect?.value || getActiveLumaModel();
    const activeRatio = selectedLumaRatio;

    lumaMessageEl.innerHTML = `
      <div class="luma-card-container" id="${cardId}">
        <div class="luma-card-header">
          <div class="luma-card-title">
            <span>Luma 3D (${escapeHtml(activeModel)})</span>
          </div>
          <span class="luma-state-pill queued" id="${cardId}_pill">Queued</span>
        </div>
        <div class="luma-prompt-quote">
          "${escapeHtml(promptText)}"
        </div>
        <div class="luma-progress-wrapper" id="${cardId}_progress">
          <div class="luma-progress-bar">
            <div class="luma-progress-fill" style="width: 30%;"></div>
          </div>
          <div class="luma-progress-hint">
            <span id="${cardId}_hint">Contacting Luma Agents API...</span>
            <span id="${cardId}_ratio">Ratio: ${escapeHtml(activeRatio)}</span>
          </div>
        </div>
        <div id="${cardId}_content"></div>
      </div>
    `;

    messagesList.appendChild(lumaMessageEl);
    scrollToBottom();

    // 4. Submit to Backend /api/luma/generations
    try {
      const response = await fetch('/api/luma/generations', {
        method: 'POST',
        headers: authHeaders({
          'Content-Type': 'application/json'
        }),
        body: JSON.stringify({
          prompt: promptText,
          model: activeModel,
          aspect_ratio: activeRatio
        })
      });

      const resData = await response.json();

      if (!response.ok || !resData.success) {
        const errorMsg = resData.error?.message || resData.message || (typeof resData.error === 'string' ? resData.error : 'Generation request failed');
        const pill = document.getElementById(`${cardId}_pill`);
        if (pill) {
          pill.className = 'luma-state-pill failed';
          pill.innerHTML = 'Failed';
        }
        const hint = document.getElementById(`${cardId}_hint`);
        if (hint) {
          hint.innerHTML = `<span style="color: #f87171;">${escapeHtml(errorMsg)}</span>`;
        }
        isGenerating = false;
        sendBtn.disabled = promptInput.value.trim() === '';
        return;
      }

      const generation = resData.data;
      const genId = generation.id;

      // Update Card State to Dreaming
      const pill = document.getElementById(`${cardId}_pill`);
      if (pill) {
        pill.className = 'luma-state-pill dreaming';
        pill.innerHTML = 'Generating...';
      }
      const hint = document.getElementById(`${cardId}_hint`);
      if (hint) {
        hint.textContent = 'Synthesizing 3D generative diffusion...';
      }

      // 5. Start Polling Loop
      pollLumaGeneration(genId, cardId, promptText, activeModel, currentSession, sessions);

    } catch (err) {
      console.error('Luma generation error:', err);
      const pill = document.getElementById(`${cardId}_pill`);
      if (pill) {
        pill.className = 'luma-state-pill failed';
        pill.innerHTML = 'Error';
      }
      const hint = document.getElementById(`${cardId}_hint`);
      if (hint) {
        hint.innerHTML = `<span style="color: #f87171;">Connection error. Please verify your Luma API Key in Settings.</span>`;
      }
      isGenerating = false;
      sendBtn.disabled = promptInput.value.trim() === '';
    }
  }

  // --- Polling Luma Generation Progress ---
  function pollLumaGeneration(genId, cardId, promptText, model, currentSession, sessions) {
    const maxAttempts = 60; // 60 * 3s = 3 minutes
    let attempts = 0;

    const interval = setInterval(async () => {
      attempts++;
      if (attempts > maxAttempts) {
        clearInterval(interval);
        isGenerating = false;
        sendBtn.disabled = promptInput.value.trim() === '';
        const pill = document.getElementById(`${cardId}_pill`);
        if (pill) {
          pill.className = 'luma-state-pill failed';
          pill.innerHTML = 'Timed Out';
        }
        return;
      }

      try {
        const res = await fetch(`/api/luma/generations/${genId}`, {
          headers: authHeaders()
        });
        const json = await res.json();

        if (!res.ok || !json.success) return;

        const data = json.data;
        const state = data.state; // 'queued' | 'dreaming' | 'completed' | 'failed'

        const pill = document.getElementById(`${cardId}_pill`);
        const hint = document.getElementById(`${cardId}_hint`);
        const progressWrapper = document.getElementById(`${cardId}_progress`);
        const contentDiv = document.getElementById(`${cardId}_content`);

        if (state === 'dreaming') {
          if (pill) {
            pill.className = 'luma-state-pill dreaming';
            pill.innerHTML = 'Generating...';
          }
          if (hint) {
            hint.textContent = `Rendering high-detail assets (${attempts * 3}s elapsed)...`;
          }
        } else if (state === 'completed') {
          clearInterval(interval);
          isGenerating = false;
          sendBtn.disabled = promptInput.value.trim() === '';

          const assetUrl = data.normalizedAssetUrl || data.assets?.video || data.assets?.image || '';
          const assetType = data.normalizedAssetType || (assetUrl.endsWith('.mp4') ? 'video' : 'image');

          if (pill) {
            pill.className = 'luma-state-pill completed';
            pill.innerHTML = '<i class="fa-solid fa-check"></i> Completed';
          }

          if (progressWrapper) {
            progressWrapper.style.display = 'none';
          }

          if (contentDiv && assetUrl) {
            const isVideo = assetType === 'video' || assetUrl.endsWith('.mp4');
            const mediaHtml = isVideo
              ? `<video src="${escapeHtml(assetUrl)}" controls autoplay loop muted playsinline></video>`
              : `<img src="${escapeHtml(assetUrl)}" alt="Generated 3D Asset" loading="lazy" />`;

            contentDiv.innerHTML = `
              <div class="luma-media-container" style="margin-top: 10px;">
                ${mediaHtml}
              </div>
              <div class="luma-media-toolbar">
                <a href="${escapeHtml(assetUrl)}" target="_blank" download="aether3d-luma-asset" class="luma-action-btn">
                  <i class="fa-solid fa-download"></i> Download Asset
                </a>
                <button type="button" class="luma-action-btn" id="${cardId}_copyBtn">
                  <i class="fa-regular fa-copy"></i> Copy Link
                </button>
              </div>
            `;

            document.getElementById(`${cardId}_copyBtn`)?.addEventListener('click', () => {
              window.copyLumaAssetLink(assetUrl);
            });
          }

          if (currentSession) {
            currentSession.messages.push({
              role: 'luma',
              prompt: promptText,
              assetUrl,
              assetType,
              model
            });
            saveStoredSessions(sessions);
          }

          scrollToBottom();

        } else if (state === 'failed') {
          clearInterval(interval);
          isGenerating = false;
          sendBtn.disabled = promptInput.value.trim() === '';

          if (pill) {
            pill.className = 'luma-state-pill failed';
            pill.innerHTML = 'Failed';
          }
          if (hint) {
            hint.innerHTML = `<span style="color: #f87171;">Generation failed: ${escapeHtml(data.failure_reason || 'Diffusion error')}</span>`;
          }
        }
      } catch (e) {
        console.error('Luma poll loop error:', e);
      }
    }, 3000);
  }

  // --- Type-out Streaming Effect ---
  function typeOutResponse(bubbleElement, fullText) {
    return new Promise((resolve) => {
      bubbleElement.innerHTML = '';
      let index = 0;
      const step = Math.max(4, Math.ceil(fullText.length / 90));
      
      const interval = setInterval(() => {
        if (index < fullText.length) {
          index = Math.min(index + step, fullText.length);
          const chunk = fullText.slice(0, index);
          bubbleElement.innerHTML = formatMarkdown(chunk);
          scrollToBottom();
        } else {
          bubbleElement.innerHTML = formatMarkdown(fullText);
          clearInterval(interval);
          scrollToBottom();
          resolve();
        }
      }, 12);
    });
  }

  // --- Format Markdown Text to High-Quality Clean HTML ---
  function formatMarkdown(text) {
    if (!text) return '';

    // Extract and protect code blocks
    const codeBlocks = [];
    let processed = text.replace(/```([a-zA-Z0-9_\-\+]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
      const id = '@@@BLOCK' + codeBlocks.length + '@@@';
      codeBlocks.push({ lang: lang || 'text', code: code.trim() });
      return id;
    });

    // Extract and protect inline code
    const inlineCodes = [];
    processed = processed.replace(/`([^`\n]+)`/g, (match, code) => {
      const id = '@@@INLINE' + inlineCodes.length + '@@@';
      inlineCodes.push(code);
      return id;
    });

    // Horizontal Rule (--- or ***)
    processed = processed.replace(/^[\-\*]{3,}$/gm, '<hr class="md-hr" />');

    // Headings (#, ##, ###, ####)
    processed = processed.replace(/^####[ \t]+(.*$)/gm, '<h4 class="md-h4">$1</h4>');
    processed = processed.replace(/^###[ \t]+(.*$)/gm, '<h3 class="md-h3">$1</h3>');
    processed = processed.replace(/^##[ \t]+(.*$)/gm, '<h2 class="md-h2">$1</h2>');
    processed = processed.replace(/^#[ \t]+(.*$)/gm, '<h1 class="md-h1">$1</h1>');

    // Blockquotes
    processed = processed.replace(/^>[ \t]+(.*$)/gm, '<blockquote class="md-quote">$1</blockquote>');

    // Bold (**text** or __text__)
    processed = processed.replace(/\*\*([^*]+)\*\*/g, '<strong class="md-bold">$1</strong>');
    processed = processed.replace(/__([^_]+)__/g, '<strong class="md-bold">$1</strong>');

    // Italic (*text* or _text_)
    processed = processed.replace(/\*([^*]+)\*/g, '<em class="md-em">$1</em>');
    processed = processed.replace(/\b_([^_]+)_\b/g, '<em class="md-em">$1</em>');

    // Numbered list items: 1. Item
    processed = processed.replace(/^([0-9]+)\.[ \t]+(.*)$/gm, '<div class="md-list-item md-ol-item"><span class="md-list-num">$1.</span><div class="md-list-content">$2</div></div>');

    // Bullet list items: - Item or * Item
    processed = processed.replace(/^[\*\-][ \t]+(.*)$/gm, '<div class="md-list-item md-ul-item"><span class="md-list-bullet">•</span><div class="md-list-content">$1</div></div>');

    // Paragraph gaps & line breaks
    processed = processed.replace(/\n\n+/g, '<div class="md-p-gap"></div>');
    processed = processed.replace(/\n/g, '<br />');

    // Clean redundant breaks following headers and block elements
    processed = processed.replace(/(<\/(?:h[1-4]|blockquote)>|<hr[^>]*>|<\/div>)<br \/>/gi, '$1');

    // Restore inline code
    inlineCodes.forEach((code, idx) => {
      const safe = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      processed = processed.replace('@@@INLINE' + idx + '@@@', '<code class="md-code">' + safe + '</code>');
    });

    // Restore code blocks
    codeBlocks.forEach((block, idx) => {
      const safe = block.code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const blockHtml = [
        '<div class="md-code-block">',
        '  <div class="md-code-header">',
        '    <span class="md-code-lang">' + (block.lang || 'code') + '</span>',
        '    <button type="button" class="btn-copy-code" onclick="window.copyCodeSnippet(this)"><i class="fa-regular fa-copy"></i> Copy</button>',
        '  </div>',
        '  <pre class="md-code-pre"><code>' + safe + '</code></pre>',
        '</div>'
      ].join('\n');
      processed = processed.replace('@@@BLOCK' + idx + '@@@', blockHtml);
    });

    return processed;
  }

  // Global Code Copy Helper
  window.copyCodeSnippet = function(btn) {
    const block = btn.closest('.md-code-block');
    const code = block ? block.querySelector('code')?.innerText || '' : '';
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
      btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
      setTimeout(() => {
        btn.innerHTML = '<i class="fa-regular fa-copy"></i> Copy';
      }, 2000);
    });
  };

  function appendMessage(text, sender) {
    const messageEl = document.createElement('div');
    messageEl.classList.add('chat-message-row', sender === 'user' ? 'user-message-row' : 'bot-message-row');

    if (sender === 'user') {
      messageEl.innerHTML = `
        <div class="user-bubble-wrap">
          <div class="bubble user-bubble">${escapeHtml(text)}</div>
        </div>
      `;
    } else {
      messageEl.innerHTML = `
        <div class="bot-content-col">
          <div class="bot-meta-header">
            <span class="bot-meta-name">Aether3D</span>
          </div>
          <div class="bubble bot-bubble"></div>
        </div>
      `;
    }

    messagesList.appendChild(messageEl);
    scrollToBottom();
    return messageEl;
  }

  function scrollToBottom() {
    chatContainer.scrollTop = chatContainer.scrollHeight;
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // --- Settings Modal Logic ---
  function openSettingsModal(defaultTab = 'gemini') {
    // Populate Gemini fields
    apiKeyInput.value = getActiveApiKey();
    modelSelect.value = getActiveModel();

    // Populate Luma fields
    lumaApiKeyInput.value = getActiveLumaKey();
    modalLumaModelSelect.value = getActiveLumaModel();

    // Set active tab
    switchSettingsTab(defaultTab);

    settingsModal.style.display = 'flex';
  }

  function closeSettingsModal() {
    settingsModal.style.display = 'none';
  }

  function switchSettingsTab(tabName) {
    if (tabName === 'gemini') {
      tabGeminiBtn?.classList.add('active');
      tabLumaBtn?.classList.remove('active');
      geminiTabPane.style.display = 'block';
      lumaTabPane.style.display = 'none';
    } else {
      tabLumaBtn?.classList.add('active');
      tabGeminiBtn?.classList.remove('active');
      lumaTabPane.style.display = 'block';
      geminiTabPane.style.display = 'none';
    }
  }

  tabGeminiBtn?.addEventListener('click', () => switchSettingsTab('gemini'));
  tabLumaBtn?.addEventListener('click', () => switchSettingsTab('luma'));

  settingsBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    openSettingsModal('gemini');
  });

  aiStatusBadge?.addEventListener('click', () => {
    openSettingsModal('gemini');
  });

  lumaStatusBadge?.addEventListener('click', () => {
    openSettingsModal('luma');
  });

  closeSettingsBtn?.addEventListener('click', closeSettingsModal);
  cancelSettingsBtn?.addEventListener('click', closeSettingsModal);

  settingsModal?.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      closeSettingsModal();
    }
  });

  // ==========================================================================
  // User Profile Modal Controller (Display all details about logged-in user)
  // ==========================================================================
  const userProfileModal = document.getElementById('userProfileModal');
  const closeProfileModalBtn = document.getElementById('closeProfileModalBtn');
  const closeProfileFooterBtn = document.getElementById('closeProfileFooterBtn');
  const userCard = document.getElementById('userCard');
  const navUserAvatar = document.getElementById('navUserAvatar');
  const sideNavProfileBtn = document.getElementById('sideNavProfileBtn');
  const btnCopyUserId = document.getElementById('btnCopyUserId');
  const btnProfileLogout = document.getElementById('btnProfileLogout');
  const modalLinkAdminDashboard = document.getElementById('modalLinkAdminDashboard');

  function renderProfileDetails(user) {
    const rawName = (user && user.name) ? user.name : 'Niraj Nagaonkar';
    const cleanName = rawName.replace(/Ather/gi, 'Aether');
    const email = (user && user.email) ? user.email : 'niraj@aether3d.dev';
    const role = (user && user.role) ? user.role.toLowerCase() : 'admin';
    const isAdmin = role === 'admin';
    const userId = (user && (user._id || user.id)) ? (user._id || user.id) : 'USR-89214-AETHER';

    let createdDateStr = 'September 2026';
    if (user && user.createdAt) {
      try {
        const d = new Date(user.createdAt);
        createdDateStr = d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      } catch (e) {}
    }

    const avatarUrl = (user && user.avatar) ? user.avatar : '';
    const initials = cleanName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'U';

    const modalAvatar = document.getElementById('modalProfileAvatar');
    const modalInitials = document.getElementById('modalProfileInitials');
    const modalName = document.getElementById('modalProfileName');
    const modalRoleBadge = document.getElementById('modalProfileRoleBadge');
    const modalEmail = document.getElementById('modalProfileEmail');
    const modalId = document.getElementById('modalProfileId');
    const detailName = document.getElementById('detailModalName');
    const detailEmail = document.getElementById('detailModalEmail');
    const detailRole = document.getElementById('detailModalRole');
    const detailCreated = document.getElementById('detailModalCreated');
    const privilegeAdmin = document.getElementById('privilegeAdminDashboard');

    if (modalAvatar && modalInitials) {
      if (avatarUrl) {
        modalAvatar.src = avatarUrl;
        modalAvatar.hidden = false;
        modalInitials.hidden = true;
      } else {
        modalAvatar.hidden = true;
        modalInitials.hidden = false;
        modalInitials.textContent = initials;
      }
    } else if (modalAvatar && avatarUrl) {
      modalAvatar.src = avatarUrl;
    }
    if (modalName) modalName.textContent = cleanName;
    if (modalEmail) modalEmail.textContent = email;
    if (modalId) modalId.textContent = userId;
    if (detailName) detailName.textContent = cleanName;
    if (detailEmail) detailEmail.textContent = email;
    if (detailCreated) detailCreated.textContent = createdDateStr;

    if (modalRoleBadge) {
      modalRoleBadge.textContent = isAdmin ? 'Admin' : 'Member';
      modalRoleBadge.className = isAdmin ? 'profile-badge-role admin' : 'profile-badge-role customer';
    }

    if (detailRole) {
      detailRole.textContent = isAdmin ? 'Administrator' : 'Member';
    }

    if (privilegeAdmin) {
      privilegeAdmin.style.opacity = isAdmin ? '1' : '0.4';
      privilegeAdmin.title = isAdmin ? 'Full Admin Queue Access' : 'Admin Queue Restricted to Administrators';
    }

    if (modalLinkAdminDashboard) {
      if (isAdmin) {
        modalLinkAdminDashboard.href = 'Admin.html';
        modalLinkAdminDashboard.textContent = 'Admin Dashboard';
      } else {
        modalLinkAdminDashboard.href = '../Customer/Customer.html';
        modalLinkAdminDashboard.textContent = 'Customer Portal';
      }
    }
  }

  async function openProfileModal() {
    if (!userProfileModal) return;

    let user = getAuthUser();

    renderProfileDetails(user);
    userProfileModal.style.display = 'flex';

    if (user) {
      try {
        const res = await fetch('/api/users/me', {
          credentials: 'same-origin',
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.user) {
            user = data.user;
            try {
              localStorage.setItem('aether_user_data', JSON.stringify(user));
              localStorage.setItem('ather_user_data', JSON.stringify(user));
            } catch (err) {}
            renderProfileDetails(user);
          }
        }
      } catch (err) {
        console.warn('Could not refresh user details from /api/users/me:', err);
      }
    }
  }

  function closeProfileModal() {
    if (userProfileModal) {
      userProfileModal.style.display = 'none';
    }
  }

  // Trigger bindings for Profile Modal
  userCard?.addEventListener('click', (e) => {
    e.preventDefault();
    openProfileModal();
  });

  navUserAvatar?.addEventListener('click', (e) => {
    e.preventDefault();
    openProfileModal();
  });

  sideNavProfileBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    openProfileModal();
  });

  closeProfileModalBtn?.addEventListener('click', closeProfileModal);
  closeProfileFooterBtn?.addEventListener('click', closeProfileModal);

  userProfileModal?.addEventListener('click', (e) => {
    if (e.target === userProfileModal) {
      closeProfileModal();
    }
  });

  // Copy User ID
  btnCopyUserId?.addEventListener('click', () => {
    const idEl = document.getElementById('modalProfileId');
    if (idEl) {
      const textToCopy = idEl.textContent.trim();
      navigator.clipboard.writeText(textToCopy).then(() => {
        if (typeof showToast === 'function') {
          showToast('User ID copied to clipboard!');
        }
        btnCopyUserId.textContent = 'Copied';
        setTimeout(() => {
          btnCopyUserId.textContent = 'Copy';
        }, 1800);
      }).catch(() => {
        if (typeof showToast === 'function') {
          showToast('Could not copy User ID');
        }
      });
    }
  });

  // End Session & Log Out
  btnProfileLogout?.addEventListener('click', async () => {
    if (confirm('Are you sure you want to end your session and log out?')) {
      try {
        await fetch('/api/users/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders(),
        });
      } catch (e) { /* proceed with local redirect */ }
      localStorage.removeItem('ather_session');
      localStorage.removeItem('aether_auth_token');
      localStorage.removeItem('ather_auth_token');
      localStorage.removeItem('aether_user_data');
      localStorage.removeItem('ather_user_data');
      window.location.href = '../Login/login.html';
    }
  });

  // Global ESC key listener to dismiss open modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeProfileModal();
      closeSettingsModal();
    }
  });

  // Toggle API Key visibility
  toggleKeyVisibility?.addEventListener('click', () => {
    const isPassword = apiKeyInput.type === 'password';
    apiKeyInput.type = isPassword ? 'text' : 'password';
    toggleKeyVisibility.innerHTML = isPassword 
      ? '<i class="fa-solid fa-eye-slash"></i>' 
      : '<i class="fa-solid fa-eye"></i>';
  });

  toggleLumaKeyVisibility?.addEventListener('click', () => {
    const isPassword = lumaApiKeyInput.type === 'password';
    lumaApiKeyInput.type = isPassword ? 'text' : 'password';
    toggleLumaKeyVisibility.innerHTML = isPassword 
      ? '<i class="fa-solid fa-eye-slash"></i>' 
      : '<i class="fa-solid fa-eye"></i>';
  });

  // Test Luma API Connection
  testLumaBtn?.addEventListener('click', async () => {
    const testKey = lumaApiKeyInput.value.trim() || getActiveLumaKey();
    modalLumaConnectionStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="color: #c084fc;"></i> <span>Verifying Luma API connectivity...</span>';

    try {
      const res = await fetch('/api/luma/status', {
        headers: authHeaders()
      });
      const data = await res.json();

      if (data.connected) {
        modalLumaConnectionStatus.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #4ade80;"></i> <span>Luma AI API: Connected & Ready</span>';
      } else {
        modalLumaConnectionStatus.innerHTML = `<i class="fa-solid fa-circle-xmark" style="color: #f87171;"></i> <span>${escapeHtml(data.message || 'Authentication failed')}</span>`;
      }
    } catch (e) {
      modalLumaConnectionStatus.innerHTML = '<i class="fa-solid fa-circle-xmark" style="color: #f87171;"></i> <span>Backend unreachable</span>';
    }
  });

  // Save Settings
  saveSettingsBtn?.addEventListener('click', () => {
    const newKey = apiKeyInput.value.trim();
    const newModel = modelSelect.value;
    const newLumaKey = lumaApiKeyInput.value.trim();
    const newLumaModel = modalLumaModelSelect.value;

    if (newKey) localStorage.setItem('aether_gemini_api_key', newKey);
    if (newModel) localStorage.setItem('aether_gemini_model', newModel);
    if (newLumaKey) localStorage.setItem('aether_luma_api_key', newLumaKey);
    if (newLumaModel) {
      localStorage.setItem('aether_luma_model', newLumaModel);
      if (lumaModelSelect) lumaModelSelect.value = newLumaModel;
    }

    if (aiStatusBadge) {
      aiStatusBadge.innerHTML = `<i class="fa-solid fa-circle" style="font-size: 7px; color: #4ade80; margin-right: 5px;"></i>Gemini Flash`;
    }

    if (lumaStatusBadge) {
      lumaStatusBadge.textContent = 'Luma Ready';
    }

    closeSettingsModal();
  });

  // --- Toast helper (used by profile ID copy & attachment trigger) ---
  function showToast(message) {
    showWorkspaceToast(message, "info");
  }

  // --- Live Workspace UI Wiring (chips, Ctrl+K, file attach) ---
  function initWorkspaceUI() {
    // --- 6. Prompt Suggestion Chips ---
    document.querySelectorAll('.suggestion-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const prompt = chip.getAttribute('data-prompt');
        if (prompt && promptInput) {
          promptInput.value = prompt;
          promptInput.dispatchEvent(new Event('input'));
          handleSend(prompt);
        }
      });
    });

    // --- 7. Global Keyboard Shortcut: Ctrl+K / Cmd+K ---
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        startNewChat();
      }
    });

    // --- 8. File Attachment Trigger ---
    const btnAttachPrompt = document.getElementById('btnAttachPrompt');
    const promptAttachmentInput = document.getElementById('promptAttachmentInput');
    btnAttachPrompt?.addEventListener('click', () => {
      promptAttachmentInput?.click();
    });
    promptAttachmentInput?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        const file = e.target.files[0];
        showToast(`Asset attached: ${file.name}`);
        if (promptInput) {
          promptInput.value += ` [Attached 3D Asset: ${file.name}]`;
          promptInput.dispatchEvent(new Event('input'));
          promptInput.focus();
        }
      }
    });

    // Clean empty recents until user creates a session
  }

  // Initial Setup
  if (lumaModelSelect) {
    lumaModelSelect.value = getActiveLumaModel();
  }
  setEngine("agent");
  renderChatHistoryList();
  loadUserProfile();
  initWorkspaceUI();
});
