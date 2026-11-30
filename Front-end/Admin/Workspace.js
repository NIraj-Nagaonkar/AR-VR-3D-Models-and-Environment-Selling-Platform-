document.addEventListener('DOMContentLoaded', () => {

  // --- Authentication Helpers & Admin Guard ---
  function getAuthToken() {
    try {
      const raw = localStorage.getItem('ather_session');
      if (raw) {
        const sess = JSON.parse(raw);
        if (sess && sess.token) return sess.token;
      }
    } catch (e) {}
    return (localStorage.getItem('aether_auth_token') || localStorage.getItem('ather_auth_token') || '');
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
    const token = getAuthToken();
    const headers = { ...extraHeaders };
    if (token) headers['Authorization'] = `Bearer ${token}`;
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

  // Admin Guard: must have valid admin token
  const currentToken = getAuthToken();
  const currentUser = getAuthUser();
  if (!currentToken || currentUser?.role !== 'admin') {
    const next = encodeURIComponent(window.location.pathname || '/Admin/Workspace.html');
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
    { text: "Generate real-time PBR shaders and texture maps for AR models", icon: "fa-wand-magic-sparkles" },
    { text: "Optimize 3D polygon budget & LOD for WebXR performance", icon: "fa-gauge-high" },
    { text: "Construct spatial VR environment lighting and skybox scenes", icon: "fa-sun" },
    { text: "Inspect GLTF/GLB model hierarchy and spatial collider mesh", icon: "fa-layer-group" }
  ];

  const LUMA_SUGGESTIONS = [
    { text: "Futuristic cyberpunk AR showroom with holographic neon pedestals", icon: "fa-cube" },
    { text: "Cinematic 3D camera flythrough of an ancient sci-fi temple for VR", icon: "fa-video" },
    { text: "Photorealistic procedural terrain biome with realistic atmospheric fog", icon: "fa-mountain-sun" },
    { text: "Ultra-detailed sci-fi mecha cockpit with glowing holographic panels", icon: "fa-microchip" }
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
      
      const iconClass = session.engine === 'luma' ? 'fa-wand-magic-sparkles' : 'fa-message';
      titleSpan.innerHTML = `<i class="fa-regular ${iconClass}" style="margin-right: 6px; font-size: 11px; opacity: 0.7;"></i>${escapeHtml(session.title)}`;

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
          <div class="bot-avatar-col">
            <div class="bot-avatar-icon" title="Aether3D AI Core">
              <i class="fa-solid fa-cube"></i>
            </div>
          </div>
          <div class="bot-content-col">
            <div class="bot-meta-header">
              <span class="bot-meta-name">Aether3D</span>
              <span class="bot-meta-tag">AI Assistant</span>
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
            <i class="fa-solid fa-wand-magic-sparkles"></i>
            <span>Luma AI Asset (${escapeHtml(msg.model || 'uni-1')})</span>
          </div>
          <span class="luma-state-pill completed">
            <i class="fa-solid fa-check"></i> Completed
          </span>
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
    { text: 'Build a low-poly tree with foliage sway animation in Unity', icon: 'fa-tree' },
    { text: 'Build a sci-fi cyber drone with hover animation in Unity', icon: 'fa-cube' },
    { text: 'Build a scout rover with rotating wheels in Unity', icon: 'fa-car' },
    { text: 'Compile a sci-fi energy blade with metallic PBR shader', icon: 'fa-wand-magic-sparkles' }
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
      if (activeEngineChip) activeEngineChip.textContent = '3D Agent';
      if (lumaControlsBar) lumaControlsBar.style.display = 'none';
      if (promptInput) promptInput.placeholder = 'Describe a 3D model or environment for AI Agent to build in Unity...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = 'Creator';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'Autonomous AI Agent with human-approved CLI commands and Unity 3D compilation.';
      if (inputDisclaimer) inputDisclaimer.textContent = 'AI Agent commands run in your isolated Unity project. You review and approve each CLI action.';
      renderSuggestionCards(AGENT_SUGGESTIONS);
    } else if (mode === 'gemini') {
      engineGeminiBtn?.classList.add('active');
      engineLumaBtn?.classList.remove('active');
      if (activeEngineChip) activeEngineChip.textContent = 'Gemini';
      if (lumaControlsBar) lumaControlsBar.style.display = 'none';
      if (promptInput) promptInput.placeholder = 'Ask Aether3D about 3D models, shaders, or environments...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = 'Creator';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'How can Aether3D assist your 3D models and spatial environments today?';
      if (inputDisclaimer) inputDisclaimer.textContent = 'Aether3D AI helps optimize 3D assets. Please verify polygon counts, transforms, and spatial scale.';
      renderSuggestionCards(GEMINI_SUGGESTIONS);
    } else {
      engineLumaBtn?.classList.add('active');
      engineGeminiBtn?.classList.remove('active');
      if (activeEngineChip) activeEngineChip.textContent = 'Luma AI';
      if (lumaControlsBar) lumaControlsBar.style.display = 'flex';
      if (promptInput) promptInput.placeholder = 'Describe a 3D visual, texture, or spatial scene to generate with Luma AI...';
      if (welcomeGreetingSubject) welcomeGreetingSubject.textContent = '3D Artist';
      if (welcomeSubtitle) welcomeSubtitle.textContent = 'Synthesize generative 3D assets, PBR textures, and spatial video with Luma AI.';
      if (inputDisclaimer) inputDisclaimer.textContent = 'Luma AI generates generative 3D visual concepts & video scenes powered by Ray & Uni.';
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
      btn.innerHTML = `
        <span class="card-text">${escapeHtml(item.text)}</span>
        <div class="card-icon-wrapper">
          <i class="fa-solid ${item.icon}"></i>
        </div>
      `;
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
        window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/Workspace.html')}`;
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
          window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/Workspace.html')}`;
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
        <i class="fa-solid fa-gear fa-spin"></i><span>Working...${used}</span>
        <button type="button" class="btn-agent-link" onclick="window.cancelAgentRun('${runId}')">Cancel</button></div>`;
    } else if (run.status === 'AWAITING_APPROVAL') {
      bubble.innerHTML = `<div style="color:#d97706;font-size:13px;font-weight:500;">
        <i class="fa-solid fa-shield-halved"></i>
        <span>Approval needed: review the command below and click Allow.${used}</span>
        <button type="button" class="btn-agent-link" onclick="window.cancelAgentRun('${runId}')">Cancel run</button></div>`;
    } else if (run.status === 'COMPLETED') {
      const where = run.modelOutput?.prefabPath || run.modelOutput?.assetFolder || '';
      bubble.innerHTML = `<div style="color:#059669;font-size:13px;font-weight:600;">
        <i class="fa-solid fa-circle-check"></i>
        <span>Model generated in Unity${where ? `: <code>${escapeHtml(where)}</code>` : ''}${used}</span></div>`;
    } else if (run.status === 'FAILED' || run.status === 'CANCELLED') {
      bubble.innerHTML = `<div style="color:#dc2626;font-size:13px;line-height:1.5;">
        <i class="fa-solid fa-circle-xmark"></i>
        <strong>Run ${run.status.toLowerCase()}.</strong>
        <pre class="agent-error-pre">${escapeHtml(run.error || 'Execution stopped')}</pre>
        <button type="button" class="btn-agent-allow" style="margin-top:6px" onclick="window.retryAgentRun('${runId}')">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button></div>`;
    }
  }

  function updateStepCardContent(card, runId, step) {
    const risk = (step.risk || 'medium').toLowerCase();
    let actionsHtml = '';

    if (step.status === 'PROPOSED') {
      actionsHtml = `
        <div class="agent-card-actions">
          <button type="button" class="btn-agent-allow" onclick="window.submitAgentDecision(this, '${runId}', '${step._id}', 'allow')">
            <i class="fa-solid fa-terminal"></i> Allow
          </button>
          <button type="button" class="btn-agent-deny" onclick="window.submitAgentDecision(this, '${runId}', '${step._id}', 'deny')">
            <i class="fa-solid fa-ban"></i> ${step.optional ? 'Skip' : 'Deny'}
          </button>
        </div>`;
    } else if (step.status === 'RUNNING' || step.status === 'APPROVED') {
      const labels = {
        plan_model: 'AI is designing the model (this can take up to a minute)...',
        build_model_unity: 'Unity is building the model (batch mode can take a few minutes on first run)...',
        open_in_unity: 'Launching Unity Editor...'
      };
      actionsHtml = `<div class="agent-status-pill running"><i class="fa-solid fa-gear fa-spin"></i> ${escapeHtml(labels[step.tool] || 'Running...')}</div>`;
    } else if (step.status === 'SUCCEEDED') {
      actionsHtml = `<div class="agent-status-pill completed"><i class="fa-solid fa-check"></i> Done</div>`;
    } else if (step.status === 'DENIED') {
      actionsHtml = `<div class="agent-status-pill denied"><i class="fa-solid fa-ban"></i> ${step.optional ? 'Skipped' : 'Denied'}</div>`;
    } else if (step.status === 'FAILED' || step.status === 'TIMED_OUT') {
      actionsHtml = `<div class="agent-status-pill denied"><i class="fa-solid fa-circle-xmark"></i> Failed</div>`;
    }

    const output = step.outputTail && ['SUCCEEDED', 'FAILED', 'TIMED_OUT'].includes(step.status)
      ? `<details class="agent-output" ${step.status !== 'SUCCEEDED' ? 'open' : ''}><summary>Output</summary><pre>${escapeHtml(step.outputTail)}</pre></details>`
      : '';

    card.innerHTML = `
      <div class="agent-card-header">
        <div class="agent-card-title">
          <i class="fa-solid fa-cube"></i>
          <span>Step ${step.index || 1}: ${escapeHtml(STEP_LABELS[step.tool] || step.tool)}</span>
          <span class="agent-step-pill">${escapeHtml(step.status)}</span>
        </div>
        <span class="risk-badge ${risk}"><i class="fa-solid fa-shield-halved"></i> ${risk} risk</span>
      </div>
      <div class="agent-reason-quote">${escapeHtml(step.reason || '')}</div>
      ${step.cwd ? `<div class="agent-cwd-row"><i class="fa-regular fa-folder-open"></i><span>Working Dir: ${escapeHtml(step.cwd)}</span></div>` : ''}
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
          <i class="fa-solid fa-cubes" style="color: #0284c7;"></i>
          <span>3D preview: ${escapeHtml(run?.modelOutput?.prefabPath ? run.modelOutput.prefabPath.split('/').pop() : art.fileName)}</span>
        </div>
        <span class="agent-step-pill" style="background: #e0f2fe; color: #0284c7;">${(art.fileSize / 1024).toFixed(1)} KB</span>
      </div>
      <div class="agent-3d-canvas-wrap">
        <canvas id="${canvasId}" class="agent-3d-canvas"></canvas>
        <div class="agent-3d-overlay-badge">Same model as in Unity · drag to orbit</div>
        <div class="agent-3d-controls-bar">
          <button type="button" class="btn-viewport-ctrl" id="btn-wf-${canvasId}" title="Toggle Wireframe"><i class="fa-solid fa-border-none"></i></button>
          <button type="button" class="btn-viewport-ctrl" id="btn-rot-${canvasId}" title="Toggle Auto-Rotate"><i class="fa-solid fa-rotate"></i></button>
          <button type="button" class="btn-viewport-ctrl" id="btn-rst-${canvasId}" title="Reset Camera"><i class="fa-solid fa-arrows-to-dot"></i></button>
        </div>
      </div>
      <div class="agent-3d-toolbar">
        <div class="agent-3d-actions-group">
          <button type="button" class="btn-3d-download" onclick="window.downloadAgentArtifact('${art._id}', '${escapeHtml((run?.modelOutput?.prefabPath || 'model').split('/').pop().replace('.prefab', '') + '.glb')}')">
            <i class="fa-solid fa-download"></i> Download .GLB
          </button>
          ${inUnity ? `<button type="button" class="btn-unity-open" onclick="window.openInUnity('${runId}')"><i class="fa-brands fa-unity"></i> Open in Unity</button>` : ''}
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
        window.location.href = `/Login/login.html?next=${encodeURIComponent('/Admin/Workspace.html')}`;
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
            <i class="fa-solid fa-wand-magic-sparkles"></i>
            <span>Luma Generative Studio (${escapeHtml(activeModel)})</span>
          </div>
          <span class="luma-state-pill queued" id="${cardId}_pill">
            <i class="fa-solid fa-circle-notch fa-spin"></i> Queued
          </span>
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
          pill.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Failed';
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
        pill.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles fa-spin"></i> Dreaming...';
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
        pill.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Error';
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
          pill.innerHTML = '<i class="fa-solid fa-clock"></i> Timed Out';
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
            pill.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Dreaming...';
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
            pill.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Failed';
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
        <div class="bot-avatar-col">
          <div class="bot-avatar-icon" title="Aether3D AI Core">
            <i class="fa-solid fa-cube"></i>
          </div>
        </div>
        <div class="bot-content-col">
          <div class="bot-meta-header">
            <span class="bot-meta-name">Aether3D</span>
            <span class="bot-meta-tag">AI Assistant</span>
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

  function getStoredUser() {
    try {
      const raw = (localStorage.getItem('aether_user_data') || localStorage.getItem('ather_user_data'));
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function getStoredToken() {
    return (localStorage.getItem('aether_auth_token') || localStorage.getItem('ather_auth_token') || '');
  }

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

    const avatarUrl = (user && user.avatar) ? user.avatar : '../../Assets/admin-avatar.png';

    const modalAvatar = document.getElementById('modalProfileAvatar');
    const modalName = document.getElementById('modalProfileName');
    const modalRoleBadge = document.getElementById('modalProfileRoleBadge');
    const modalEmail = document.getElementById('modalProfileEmail');
    const modalId = document.getElementById('modalProfileId');
    const detailName = document.getElementById('detailModalName');
    const detailEmail = document.getElementById('detailModalEmail');
    const detailRole = document.getElementById('detailModalRole');
    const detailCreated = document.getElementById('detailModalCreated');
    const privilegeAdmin = document.getElementById('privilegeAdminDashboard');

    if (modalAvatar) modalAvatar.src = avatarUrl;
    if (modalName) modalName.textContent = cleanName;
    if (modalEmail) modalEmail.textContent = email;
    if (modalId) modalId.textContent = userId;
    if (detailName) detailName.textContent = cleanName;
    if (detailEmail) detailEmail.textContent = email;
    if (detailCreated) detailCreated.textContent = createdDateStr;

    if (modalRoleBadge) {
      modalRoleBadge.innerHTML = isAdmin 
        ? '<i class="fa-solid fa-shield-halved"></i> Administrator' 
        : '<i class="fa-solid fa-user-astronaut"></i> Customer Member';
      modalRoleBadge.className = isAdmin ? 'profile-badge-role admin' : 'profile-badge-role customer';
    }

    if (detailRole) {
      detailRole.textContent = isAdmin ? 'System Administrator (Full Privileges)' : 'Customer Creator (Standard Privileges)';
    }

    if (privilegeAdmin) {
      privilegeAdmin.style.opacity = isAdmin ? '1' : '0.4';
      privilegeAdmin.title = isAdmin ? 'Full Admin Queue Access' : 'Admin Queue Restricted to Administrators';
    }

    if (modalLinkAdminDashboard) {
      if (isAdmin) {
        modalLinkAdminDashboard.href = 'Admin.html';
        modalLinkAdminDashboard.innerHTML = '<i class="fa-solid fa-arrow-up-right-from-square"></i> <span>Admin Dashboard</span>';
      } else {
        modalLinkAdminDashboard.href = '../Customer/Customer.html';
        modalLinkAdminDashboard.innerHTML = '<i class="fa-solid fa-arrow-up-right-from-square"></i> <span>Customer Portal</span>';
      }
    }
  }

  async function openProfileModal() {
    if (!userProfileModal) return;

    let user = getStoredUser();
    const token = getStoredToken();

    renderProfileDetails(user);
    userProfileModal.style.display = 'flex';

    if (token) {
      try {
        const res = await fetch('/api/users/me', {
          headers: { 'Authorization': `Bearer ${token}` }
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
        btnCopyUserId.innerHTML = '<i class="fa-solid fa-check" style="color: #4ade80;"></i>';
        setTimeout(() => {
          btnCopyUserId.innerHTML = '<i class="fa-regular fa-copy"></i>';
        }, 2000);
      }).catch(() => {
        if (typeof showToast === 'function') {
          showToast('Could not copy User ID');
        }
      });
    }
  });

  // End Session & Log Out
  btnProfileLogout?.addEventListener('click', () => {
    if (confirm('Are you sure you want to end your session and log out?')) {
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
      lumaStatusBadge.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles" style="font-size: 8px; color: #38bdf8; margin-right: 5px;"></i>Luma Ready`;
    }

    closeSettingsModal();
  });

  // ==========================================================================
  // Visual Studio Controller: Image Generation & 3D Vision Analysis
  // ==========================================================================
  function initVisualStudio() {
    const viewStudioPane = document.getElementById('viewStudioPane');
    if (!viewStudioPane) return;
    // --- Navigation Elements ---
    const tabViewChat = document.getElementById('tabViewChat');
    const tabViewStudio = document.getElementById('tabViewStudio');
    const viewChatPane = document.getElementById('viewChatPane');
    const sideNavChatBtn = document.getElementById('sideNavChatBtn');
    const sideNavGenerateBtn = document.getElementById('sideNavGenerateBtn');
    const sideNavAnalyzeBtn = document.getElementById('sideNavAnalyzeBtn');
    const btnQuickSwitchStudio = document.getElementById('btnQuickSwitchStudio');

    // --- Studio Sub-Tab Elements ---
    const studioTabGenBtn = document.getElementById('studioTabGenBtn');
    const studioTabAnalyzeBtn = document.getElementById('studioTabAnalyzeBtn');
    const studioGenView = document.getElementById('studioGenView');
    const studioAnalyzeView = document.getElementById('studioAnalyzeView');
    const studioActiveEngineBadge = document.getElementById('studioActiveEngineBadge');

    // --- Generator Elements ---
    const genPromptInput = document.getElementById('genPromptInput');
    const genNegativeInput = document.getElementById('genNegativeInput');
    const genEngineSelect = document.getElementById('genEngineSelect');
    const btnRunGenerate = document.getElementById('btnRunGenerate');
    const btnRunGenerateText = document.getElementById('btnRunGenerateText');
    const canvasPlaceholder = document.getElementById('canvasPlaceholder');
    const canvasLoading = document.getElementById('canvasLoading');
    const canvasLoadingLabel = document.getElementById('canvasLoadingLabel');
    const canvasResult = document.getElementById('canvasResult');
    const generatedImageEl = document.getElementById('generatedImageEl');
    const canvasActions = document.getElementById('canvasActions');
    const btnInspectGenerated = document.getElementById('btnInspectGenerated');
    const btnDownloadGenerated = document.getElementById('btnDownloadGenerated');
    const btnCopyGenPrompt = document.getElementById('btnCopyGenPrompt');
    const shelfCount = document.getElementById('shelfCount');
    const shelfThumbnails = document.getElementById('shelfThumbnails');

    // --- Vision Analysis Elements ---
    const analyzeDropZone = document.getElementById('analyzeDropZone');
    const analyzeFileInput = document.getElementById('analyzeFileInput');
    const dropZoneEmpty = document.getElementById('dropZoneEmpty');
    const dropZoneLoaded = document.getElementById('dropZoneLoaded');
    const btnBrowseFile = document.getElementById('btnBrowseFile');
    const btnUseLastGenerated = document.getElementById('btnUseLastGenerated');
    const analyzeThumbEl = document.getElementById('analyzeThumbEl');
    const analyzeFilename = document.getElementById('analyzeFilename');
    const analyzeDimensions = document.getElementById('analyzeDimensions');
    const btnRemoveAnalyzedImage = document.getElementById('btnRemoveAnalyzedImage');
    const analyzeCustomPrompt = document.getElementById('analyzeCustomPrompt');
    const btnRunAnalysis = document.getElementById('btnRunAnalysis');
    const btnRunAnalysisText = document.getElementById('btnRunAnalysisText');
    const reportPlaceholder = document.getElementById('reportPlaceholder');
    const reportLoading = document.getElementById('reportLoading');
    const reportOutput = document.getElementById('reportOutput');
    const reportActions = document.getElementById('reportActions');
    const reportTaskBadge = document.getElementById('reportTaskBadge');
    const reportModelBadge = document.getElementById('reportModelBadge');
    const reportTimeBadge = document.getElementById('reportTimeBadge');
    const reportMarkdownBody = document.getElementById('reportMarkdownBody');
    const btnCopyAnalysisReport = document.getElementById('btnCopyAnalysisReport');
    const btnDiscussInChat = document.getElementById('btnDiscussInChat');

    // --- Studio State ---
    let selectedStylePreset = 'pbr';
    let selectedGenRatio = '16:9';
    let lastGeneratedData = null; // { url, prompt, base64 }
    let currentInspectionImage = null; // { base64, mimeType, filename, dimensions }
    let selectedAnalysisTask = 'topology';
    let lastAnalysisMarkdown = '';

    const STYLE_PRESETS = {
      pbr: "3D model render, PBR textures, 8k resolution, photorealistic, cinematic studio lighting, octane render, Unreal Engine 5, raytraced reflections",
      cyberpunk: "cyberpunk 3D asset, neon volumetric lighting, high tech hard-surface mechanical detailing, futuristic sci-fi aesthetic, 8k render",
      isometric: "isometric 3D diorama, low poly stylized 3D model, vibrant colorful lighting, clean edges, Blender Cycles render",
      texture: "seamless tiling PBR texture map, high detail surface material, albedo and normal depth, orthogonal flat studio lighting, 4k texture",
      gameprop: "game ready 3D prop asset, clean quad topology, neutral backdrop, PBR material maps, stylized realism",
      archviz: "photorealistic architectural interior, modern spatial design, natural daylighting, luxury materials, v-ray render"
    };

    const RATIO_DIMS = {
      '16:9': { width: 1280, height: 720 },
      '1:1': { width: 1024, height: 1024 },
      '9:16': { width: 720, height: 1280 },
      '4:3': { width: 1024, height: 768 }
    };

    const TASK_TITLES = {
      topology: '<i class="fa-solid fa-draw-polygon"></i> Topology Audit',
      materials: '<i class="fa-solid fa-gem"></i> PBR Material Breakdown',
      lighting: '<i class="fa-solid fa-sun"></i> Lighting & Atmosphere',
      prompt_extract: '<i class="fa-solid fa-wand-magic-sparkles"></i> Prompt Extraction',
      game_engine: '<i class="fa-solid fa-cubes-stacked"></i> Engine Viability',
      general: '<i class="fa-solid fa-circle-question"></i> Custom 3D Audit'
    };

    // --- Switch Workspace View (Chat vs Studio) ---
    function switchWorkspaceView(view) {
      if (view === 'chat') {
        viewChatPane.style.display = 'flex';
        viewStudioPane.style.display = 'none';
        tabViewChat?.classList.add('active');
        tabViewStudio?.classList.remove('active');
        sideNavChatBtn?.classList.add('active');
        sideNavGenerateBtn?.classList.remove('active');
        sideNavAnalyzeBtn?.classList.remove('active');
      } else {
        viewChatPane.style.display = 'none';
        viewStudioPane.style.display = 'flex';
        tabViewChat?.classList.remove('active');
        tabViewStudio?.classList.add('active');
        sideNavChatBtn?.classList.remove('active');
      }
    }

    // --- Switch Studio Sub-Tabs (Generate vs Analyze) ---
    function switchStudioSubTab(tab) {
      if (tab === 'generate') {
        studioTabGenBtn?.classList.add('active');
        studioTabAnalyzeBtn?.classList.remove('active');
        studioGenView.style.display = 'flex';
        studioAnalyzeView.style.display = 'none';
        sideNavGenerateBtn?.classList.add('active');
        sideNavAnalyzeBtn?.classList.remove('active');
        if (studioActiveEngineBadge) {
          studioActiveEngineBadge.innerHTML = '<i class="fa-solid fa-bolt" style="color: #c084fc;"></i> Flux 3D Realism + Luma Engine';
        }
      } else {
        studioTabGenBtn?.classList.remove('active');
        studioTabAnalyzeBtn?.classList.add('active');
        studioGenView.style.display = 'none';
        studioAnalyzeView.style.display = 'flex';
        sideNavGenerateBtn?.classList.remove('active');
        sideNavAnalyzeBtn?.classList.add('active');
        if (studioActiveEngineBadge) {
          studioActiveEngineBadge.innerHTML = '<i class="fa-solid fa-microscope" style="color: #4ade80;"></i> Gemini Spatial Vision Intelligence';
        }
      }
    }

    // Header Module Switcher Listeners
    tabViewChat?.addEventListener('click', () => switchWorkspaceView('chat'));
    tabViewStudio?.addEventListener('click', () => {
      switchWorkspaceView('studio');
      switchStudioSubTab('generate');
    });

    // Sidebar Modes Listeners
    sideNavChatBtn?.addEventListener('click', () => switchWorkspaceView('chat'));
    sideNavGenerateBtn?.addEventListener('click', () => {
      switchWorkspaceView('studio');
      switchStudioSubTab('generate');
    });
    sideNavAnalyzeBtn?.addEventListener('click', () => {
      switchWorkspaceView('studio');
      switchStudioSubTab('analyze');
    });
    btnQuickSwitchStudio?.addEventListener('click', () => {
      switchWorkspaceView('studio');
      switchStudioSubTab('generate');
    });

    // Studio Sub-Tabs Listeners
    studioTabGenBtn?.addEventListener('click', () => switchStudioSubTab('generate'));
    studioTabAnalyzeBtn?.addEventListener('click', () => switchStudioSubTab('analyze'));

    // --- Inspiration Chips in Generator ---
    document.querySelectorAll('.gen-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        if (genPromptInput) {
          genPromptInput.value = chip.getAttribute('data-prompt') || '';
          genPromptInput.focus();
        }
      });
    });

    // --- Style Preset Buttons ---
    document.querySelectorAll('.style-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.style-preset-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedStylePreset = btn.getAttribute('data-preset') || 'pbr';
      });
    });

    // --- Aspect Ratio Chips in Generator ---
    document.querySelectorAll('#genRatioChips .ratio-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#genRatioChips .ratio-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        selectedGenRatio = chip.getAttribute('data-ratio') || '16:9';
      });
    });

    // --- Recent Creations Storage ---
    function getStoredCreations() {
      try {
        const stored = (localStorage.getItem('aether_recent_creations') || localStorage.getItem('ather_recent_creations'));
        return stored ? JSON.parse(stored) : [];
      } catch (e) {
        return [];
      }
    }

    function saveStoredCreations(list) {
      try {
        localStorage.setItem('aether_recent_creations', JSON.stringify(list.slice(0, 15)));
      } catch (e) {}
    }

    function renderCreationsShelf() {
      const creations = getStoredCreations();
      if (shelfCount) shelfCount.textContent = `${creations.length} asset${creations.length === 1 ? '' : 's'}`;
      if (!shelfThumbnails) return;

      shelfThumbnails.innerHTML = '';
      if (creations.length === 0) {
        shelfThumbnails.innerHTML = '<span style="font-size: 11px; color: var(--text-muted); align-self: center;">No creations saved yet</span>';
        return;
      }

      creations.forEach((item, idx) => {
        const thumb = document.createElement('div');
        thumb.className = `shelf-thumb-item ${idx === 0 ? 'active' : ''}`;
        thumb.title = item.prompt || 'Generated Asset';
        thumb.innerHTML = `<img src="${item.url}" alt="Thumbnail" />`;
        thumb.addEventListener('click', () => {
          document.querySelectorAll('.shelf-thumb-item').forEach(t => t.classList.remove('active'));
          thumb.classList.add('active');
          displayGeneratedResult(item.url, item.prompt);
        });
        shelfThumbnails.appendChild(thumb);
      });
    }

    function displayGeneratedResult(url, prompt) {
      canvasPlaceholder.style.display = 'none';
      canvasLoading.style.display = 'none';
      canvasResult.style.display = 'flex';
      canvasActions.style.display = 'flex';
      generatedImageEl.src = url;
      lastGeneratedData = { url, prompt };

      if (btnUseLastGenerated) {
        btnUseLastGenerated.style.display = 'inline-flex';
      }
    }

    // --- Image Generator Action ---
    btnRunGenerate?.addEventListener('click', async () => {
      const userPrompt = genPromptInput?.value?.trim();
      if (!userPrompt) {
        showWorkspaceToast('Please enter a description for the 3D model or texture you want to generate.', 'warning');
        genPromptInput?.focus();
        return;
      }

      const engine = genEngineSelect?.value || 'flux';
      const presetAddon = STYLE_PRESETS[selectedStylePreset] || '';
      const fullPrompt = `${userPrompt}, ${presetAddon}`.trim();
      const dims = RATIO_DIMS[selectedGenRatio] || { width: 1280, height: 720 };

      // Set Loading State
      canvasPlaceholder.style.display = 'none';
      canvasResult.style.display = 'none';
      canvasActions.style.display = 'none';
      canvasLoading.style.display = 'flex';
      btnRunGenerate.disabled = true;
      btnRunGenerateText.textContent = 'Generating 3D Asset...';

      if (canvasLoadingLabel) {
        canvasLoadingLabel.textContent = engine === 'luma' 
          ? 'Rendering 3D visual via Luma Dream Machine...' 
          : 'Synthesizing PBR textures & spatial lighting with Flux...';
      }

      try {
        let finalUrl = '';

        if (engine === 'luma') {
          // Request via Luma Generations Backend API
          const response = await fetch('/api/luma/generations', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              prompt: fullPrompt,
              model: 'uni-1',
              aspect_ratio: selectedGenRatio
            })
          });

          const data = await response.json();
          if (!response.ok || !data.success) {
            throw new Error(data.message || 'Luma API generation failed');
          }

          const genId = data.data?.id;
          if (!genId) throw new Error('No generation ID returned from Luma');

          // Poll for completion (up to 45s)
          let polls = 0;
          while (polls < 30) {
            await new Promise(r => setTimeout(r, 2000));
            polls++;

            const pollRes = await fetch(`/api/luma/generations/${genId}`, {
              headers: authHeaders()
            });
            const pollData = await pollRes.json();
            const state = pollData.data?.state;

            if (state === 'completed') {
              finalUrl = pollData.data?.normalizedAssetUrl;
              break;
            } else if (state === 'failed') {
              throw new Error(pollData.data?.failure_reason || 'Luma generation failed');
            }
          }

          if (!finalUrl) {
            throw new Error('Generation took longer than expected. Please retry.');
          }

        } else {
          // Ultra-Fast High-Res Flux 3D Realism
          const seed = Math.floor(Math.random() * 1000000);
          const encodedPrompt = encodeURIComponent(fullPrompt);
          finalUrl = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${dims.width}&height=${dims.height}&nologo=true&enhance=true&seed=${seed}`;

          // Preload to ensure smooth display
          await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('Failed to load generated visual'));
            img.src = finalUrl;
          });
        }

        // Display Result
        displayGeneratedResult(finalUrl, userPrompt);

        // Save to creations history
        const creations = getStoredCreations();
        creations.unshift({
          url: finalUrl,
          prompt: userPrompt,
          timestamp: new Date().toISOString()
        });
        saveStoredCreations(creations);
        renderCreationsShelf();

      } catch (err) {
        console.error('Generation Error:', err);
        canvasLoading.style.display = 'none';
        canvasPlaceholder.style.display = 'block';
        showWorkspaceToast(`Generation Error: ${err.message}`, 'error');
      } finally {
        btnRunGenerate.disabled = false;
        btnRunGenerateText.textContent = 'Generate 3D Asset';
      }
    });

    // Copy Prompt Button
    btnCopyGenPrompt?.addEventListener('click', () => {
      if (lastGeneratedData?.prompt) {
        navigator.clipboard.writeText(lastGeneratedData.prompt);
        btnCopyGenPrompt.innerHTML = '<i class="fa-solid fa-check" style="color: #4ade80;"></i>';
        setTimeout(() => {
          btnCopyGenPrompt.innerHTML = '<i class="fa-regular fa-copy"></i>';
        }, 1500);
      }
    });

    // Download Generated Asset Button
    btnDownloadGenerated?.addEventListener('click', async () => {
      if (!lastGeneratedData?.url) return;
      try {
        const link = document.createElement('a');
        link.href = lastGeneratedData.url;
        link.download = `Aether3D_Asset_${Date.now()}.png`;
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch (e) {
        window.open(lastGeneratedData.url, '_blank');
      }
    });

    // Send Generated Image to Vision Inspector
    btnInspectGenerated?.addEventListener('click', async () => {
      if (!lastGeneratedData?.url) return;

      // Switch to Analysis Tab
      switchStudioSubTab('analyze');

      // Convert URL to Base64 via backend proxy to eliminate CORS
      try {
        const proxyRes = await fetch('/api/chat/proxy-image', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ url: lastGeneratedData.url })
        });
        const proxyData = await proxyRes.json();

        if (proxyData.success && proxyData.dataUrl) {
          loadImageForInspection(proxyData.dataUrl, 'generated_3d_asset.png');
        } else {
          loadImageForInspection(lastGeneratedData.url, 'generated_3d_asset.png');
        }
      } catch (e) {
        loadImageForInspection(lastGeneratedData.url, 'generated_3d_asset.png');
      }
    });

    // --- Vision 3D Inspector Logic ---

    // Select Task Cards
    document.querySelectorAll('.task-card').forEach(card => {
      card.addEventListener('click', () => {
        document.querySelectorAll('.task-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        selectedAnalysisTask = card.getAttribute('data-task') || 'topology';
      });
    });

    // Helper: Load Image into Dropzone State
    function loadImageForInspection(dataUrl, filename = 'asset.png') {
      currentInspectionImage = {
        dataUrl,
        filename,
        base64: dataUrl
      };

      if (analyzeThumbEl) analyzeThumbEl.src = dataUrl;
      if (analyzeFilename) analyzeFilename.textContent = filename;

      // Calculate dimensions
      const img = new Image();
      img.onload = () => {
        if (analyzeDimensions) {
          analyzeDimensions.textContent = `${img.width} × ${img.height} px • Ready for Audit`;
        }
      };
      img.src = dataUrl;

      dropZoneEmpty.style.display = 'none';
      dropZoneLoaded.style.display = 'flex';
      analyzeDropZone?.classList.remove('dragover');
    }

    // Remove Loaded Image
    btnRemoveAnalyzedImage?.addEventListener('click', (e) => {
      e.stopPropagation();
      currentInspectionImage = null;
      dropZoneLoaded.style.display = 'none';
      dropZoneEmpty.style.display = 'flex';
      if (analyzeFileInput) analyzeFileInput.value = '';
    });

    // File Browse
    btnBrowseFile?.addEventListener('click', () => {
      analyzeFileInput?.click();
    });

    analyzeFileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        loadImageForInspection(event.target.result, file.name);
      };
      reader.readAsDataURL(file);
    });

    // Use Last Generated Image in Analysis Dropzone
    btnUseLastGenerated?.addEventListener('click', async () => {
      if (!lastGeneratedData?.url) return;
      try {
        const proxyRes = await fetch('/api/chat/proxy-image', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ url: lastGeneratedData.url })
        });
        const proxyData = await proxyRes.json();
        if (proxyData.success && proxyData.dataUrl) {
          loadImageForInspection(proxyData.dataUrl, 'last_generated_asset.png');
        } else {
          loadImageForInspection(lastGeneratedData.url, 'last_generated_asset.png');
        }
      } catch (err) {
        loadImageForInspection(lastGeneratedData.url, 'last_generated_asset.png');
      }
    });

    // Drag and Drop Events
    analyzeDropZone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      analyzeDropZone.classList.add('dragover');
    });

    analyzeDropZone?.addEventListener('dragleave', () => {
      analyzeDropZone.classList.remove('dragover');
    });

    analyzeDropZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      analyzeDropZone.classList.remove('dragover');
      const file = e.dataTransfer.files?.[0];
      if (file && file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          loadImageForInspection(ev.target.result, file.name);
        };
        reader.readAsDataURL(file);
      }
    });

    // Window Paste Listener for Ctrl+V Image
    window.addEventListener('paste', (e) => {
      if (viewStudioPane.style.display === 'none' || studioAnalyzeView.style.display === 'none') {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          const reader = new FileReader();
          reader.onload = (ev) => {
            loadImageForInspection(ev.target.result, 'clipboard_capture.png');
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    });

    // Markdown Formatter for Inspection Report
    function renderMarkdownToHtml(markdownText) {
      if (!markdownText) return '';
      let html = escapeHtml(markdownText);

      // Headers
      html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
      html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
      html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

      // Bold & Italic
      html = html.replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>');
      html = html.replace(/\*(.*?)\*/gim, '<em>$1</em>');

      // Code blocks
      html = html.replace(/```([\s\S]*?)```/gim, '<pre><code>$1</code></pre>');
      html = html.replace(/`([^`]+)`/gim, '<code>$1</code>');

      // Unordered List Items
      html = html.replace(/^\* (.*$)/gim, '<li>$1</li>');
      html = html.replace(/^- (.*$)/gim, '<li>$1</li>');
      html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

      // Numbered List Items
      html = html.replace(/^\d+\.\s+(.*$)/gim, '<li>$1</li>');

      // Horizontal Rules
      html = html.replace(/^---$/gim, '<hr />');

      // Line breaks
      html = html.replace(/\n\n/gim, '<p></p>');
      html = html.replace(/\n/gim, '<br />');

      return html;
    }

    // --- Run Vision Analysis ---
    btnRunAnalysis?.addEventListener('click', async () => {
      if (!currentInspectionImage?.dataUrl) {
        showWorkspaceToast('Please upload, drag & drop, or paste a 3D model render or texture to inspect.', 'warning');
        return;
      }

      const customPrompt = analyzeCustomPrompt?.value?.trim() || '';

      // Set Loading State
      reportPlaceholder.style.display = 'none';
      reportOutput.style.display = 'none';
      reportActions.style.display = 'none';
      reportLoading.style.display = 'flex';
      btnRunAnalysis.disabled = true;
      btnRunAnalysisText.textContent = 'Auditing Asset...';

      try {
        const response = await fetch('/api/chat/analyze-image', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            image: currentInspectionImage.dataUrl,
            task: selectedAnalysisTask,
            prompt: customPrompt
          })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.message || data.error?.message || 'Vision analysis failed');
        }

        lastAnalysisMarkdown = data.analysis || '';

        // Update Badges
        if (reportTaskBadge) {
          reportTaskBadge.innerHTML = TASK_TITLES[selectedAnalysisTask] || '<i class="fa-solid fa-microscope"></i> 3D Audit';
        }
        if (reportModelBadge) {
          reportModelBadge.innerHTML = `<i class="fa-solid fa-microchip"></i> ${data.modelUsed || 'gemini-flash-latest'}`;
        }
        if (reportTimeBadge) {
          reportTimeBadge.innerHTML = `<i class="fa-regular fa-clock"></i> ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        }

        // Render Markdown Body
        if (reportMarkdownBody) {
          reportMarkdownBody.innerHTML = renderMarkdownToHtml(lastAnalysisMarkdown);
        }

        // Show Output
        reportLoading.style.display = 'none';
        reportOutput.style.display = 'flex';
        reportActions.style.display = 'flex';

      } catch (err) {
        console.error('Vision Analysis Error:', err);
        reportLoading.style.display = 'none';
        reportPlaceholder.style.display = 'block';
        showWorkspaceToast(`Vision Analysis Error: ${err.message}`, 'error');
      } finally {
        btnRunAnalysis.disabled = false;
        btnRunAnalysisText.textContent = 'Run 3D Vision Analysis';
      }
    });

    // Copy Analysis Report (Markdown)
    btnCopyAnalysisReport?.addEventListener('click', () => {
      if (lastAnalysisMarkdown) {
        navigator.clipboard.writeText(lastAnalysisMarkdown);
        btnCopyAnalysisReport.innerHTML = '<i class="fa-solid fa-check" style="color: #4ade80;"></i> <span>Copied!</span>';
        setTimeout(() => {
          btnCopyAnalysisReport.innerHTML = '<i class="fa-regular fa-copy"></i> <span>Copy Report</span>';
        }, 1800);
      }
    });

    // Discuss in Spatial Chat
    btnDiscussInChat?.addEventListener('click', () => {
      if (!lastAnalysisMarkdown) return;

      // Switch to Chat View
      switchWorkspaceView('chat');

      // Pre-fill prompt with audit context
      if (promptInput) {
        const shortSummary = lastAnalysisMarkdown.split('\n').slice(0, 8).join(' ');
        promptInput.value = `I just ran a 3D Vision Audit on my asset. Key findings: "${shortSummary.substring(0, 180)}..."\n\nCan you give me actionable code / Blender steps to implement these optimizations?`;
        promptInput.focus();
        promptInput.dispatchEvent(new Event('input'));
      }
    });

    // Initial render of creations shelf
    renderCreationsShelf();
  }


  // ==========================================================================
  // Figma AI Chat Workspace UI Enhancements
  // - Interactive Three.js 3D Cyber Helmet Scene in Live Viewport & Inspector
  // - Collapsible 3D Asset Inspector Panel & Tab System
  // - Suggestion Chips, Quick Actions & GLB Exporters
  // ==========================================================================
  function initFigmaWorkspaceUI() {
    // --- 1. Three.js 3D Cyber Helmet Engine ---
    let helmetGroup = null;
    let mainRenderer = null;
    let mainCamera = null;
    let mainScene = null;
    let mainControls = null;
    let inspectorRenderer = null;
    let inspectorCamera = null;
    let carbonMat = null;
    let metalAccentMat = null;
    let visorMat = null;
    let keyLight = null;
    let limeRimLight = null;
    let isWireframe = false;
    let autoRotate = true;

    function init3DScene() {
      const mainCanvas = document.getElementById('main3dCanvas');
      const container = document.getElementById('main3dContainer');
      const inspectorCanvas = document.getElementById('inspector3dCanvas');

      if ((!mainCanvas && !inspectorCanvas) || typeof THREE === 'undefined') {
        console.warn('Three.js or 3D Canvas element not found');
        return;
      }

      // Main Scene
      mainScene = new THREE.Scene();

      if (mainCanvas && container) {
        mainCamera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 100);
        mainCamera.position.set(0, 0.5, 4.3);

        mainRenderer = new THREE.WebGLRenderer({ canvas: mainCanvas, antialias: true, alpha: true });
        mainRenderer.setSize(container.clientWidth, container.clientHeight);
        mainRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        mainRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        mainRenderer.toneMappingExposure = 1.25;
      }

      // Inspector Mini Viewport (if present)
      if (inspectorCanvas && inspectorCanvas.parentElement) {
        const inspWrap = inspectorCanvas.parentElement;
        const w = (inspWrap.clientWidth > 0) ? inspWrap.clientWidth : 296;
        const h = (inspWrap.clientHeight > 0) ? inspWrap.clientHeight : 140;
        const aspect = (h > 0) ? (w / h) : (16 / 9);

        inspectorCamera = new THREE.PerspectiveCamera(45, aspect, 0.1, 100);
        inspectorCamera.position.set(0, 0.5, 4.5);
        inspectorRenderer = new THREE.WebGLRenderer({ canvas: inspectorCanvas, antialias: true, alpha: true });
        inspectorRenderer.setSize(w, h);
        inspectorRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

        // Use ResizeObserver for instant, seamless aspect ratio updates
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(() => {
            if (inspWrap.clientWidth > 0 && inspWrap.clientHeight > 0 && inspectorCamera && inspectorRenderer) {
              inspectorCamera.aspect = inspWrap.clientWidth / inspWrap.clientHeight;
              inspectorCamera.updateProjectionMatrix();
              inspectorRenderer.setSize(inspWrap.clientWidth, inspWrap.clientHeight);
            }
          });
          ro.observe(inspWrap);
        }
      }

      // OrbitControls for Live Viewport
      if (typeof THREE.OrbitControls !== 'undefined') {
        mainControls = new THREE.OrbitControls(mainCamera, mainRenderer.domElement);
        mainControls.enableDamping = true;
        mainControls.dampingFactor = 0.05;
        mainControls.maxDistance = 8;
        mainControls.minDistance = 1.6;
        mainControls.target.set(0, 0, 0);
      }

      // Lighting System
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
      mainScene.add(ambientLight);

      keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
      keyLight.position.set(4, 5, 4);
      mainScene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0x64748b, 0.6);
      fillLight.position.set(-4, 2, -3);
      mainScene.add(fillLight);

      limeRimLight = new THREE.DirectionalLight(0xc084fc, 2.0);
      limeRimLight.position.set(0, -1, 3.5);
      mainScene.add(limeRimLight);

      // Cybernetic Visor Helmet Geometry Group
      helmetGroup = new THREE.Group();

      // PBR Materials matching Figma specifications
      carbonMat = new THREE.MeshStandardMaterial({
        color: 0x141819,
        roughness: 0.25,
        metalness: 0.85,
      });

      metalAccentMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.18,
        metalness: 0.92,
      });

      visorMat = new THREE.MeshStandardMaterial({
        color: 0xc084fc,
        emissive: 0xc084fc,
        emissiveIntensity: 1.7,
        roughness: 0.08,
        metalness: 0.15,
        transparent: true,
        opacity: 0.94,
      });

      // 1. Helmet Dome (Sculpted Head Shell)
      const domeGeo = new THREE.SphereGeometry(1.2, 40, 32);
      domeGeo.scale(0.96, 1.06, 1.16);
      const domeMesh = new THREE.Mesh(domeGeo, carbonMat);
      domeMesh.position.set(0, 0.1, 0);
      helmetGroup.add(domeMesh);

      // 2. Visor (Curved Panoramic Neon Lime Shield)
      const visorGeo = new THREE.CylinderGeometry(1.06, 1.09, 0.46, 36, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
      const visorMesh = new THREE.Mesh(visorGeo, visorMat);
      visorMesh.position.set(0, 0.12, 0.24);
      helmetGroup.add(visorMesh);

      // 3. Visor Rim Trims (Titanium Torus Accents)
      const visorTrimGeo = new THREE.TorusGeometry(1.07, 0.032, 16, 32, Math.PI * 0.84);
      const visorTrimTop = new THREE.Mesh(visorTrimGeo, metalAccentMat);
      visorTrimTop.rotation.x = Math.PI / 2;
      visorTrimTop.rotation.z = Math.PI * 0.08;
      visorTrimTop.position.set(0, 0.35, 0.24);
      helmetGroup.add(visorTrimTop);

      const visorTrimBottom = new THREE.Mesh(visorTrimGeo, metalAccentMat);
      visorTrimBottom.rotation.x = Math.PI / 2;
      visorTrimBottom.rotation.z = Math.PI * 0.08;
      visorTrimBottom.position.set(0, -0.11, 0.24);
      helmetGroup.add(visorTrimBottom);

      // 4. Side Audio / Power Canisters with Lime Glow Rings
      const canGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.24, 32);
      const ringGeo = new THREE.TorusGeometry(0.36, 0.024, 16, 32);
      const limeRingMat = new THREE.MeshBasicMaterial({ color: 0xc084fc });

      [-1, 1].forEach((side) => {
        const can = new THREE.Mesh(canGeo, metalAccentMat);
        can.rotation.z = Math.PI / 2;
        can.position.set(side * 1.05, 0.05, -0.05);
        helmetGroup.add(can);

        const ring = new THREE.Mesh(ringGeo, limeRingMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(side * 1.18, 0.05, -0.05);
        helmetGroup.add(ring);
      });

      // 5. Chin Guard & Tapered Jawpiece
      const chinGeo = new THREE.BoxGeometry(0.86, 0.44, 0.82);
      const chinMesh = new THREE.Mesh(chinGeo, carbonMat);
      chinMesh.position.set(0, -0.66, 0.54);
      chinMesh.rotation.x = -0.32;
      helmetGroup.add(chinMesh);

      // 6. Top Aerodynamic Spine / Fin
      const finGeo = new THREE.BoxGeometry(0.08, 0.2, 1.45);
      const finMesh = new THREE.Mesh(finGeo, metalAccentMat);
      finMesh.position.set(0, 1.26, -0.08);
      helmetGroup.add(finMesh);

      // 7. Base Collar Ring
      const collarGeo = new THREE.TorusGeometry(0.9, 0.1, 16, 36);
      const collarMesh = new THREE.Mesh(collarGeo, carbonMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.position.set(0, -1.05, 0);
      helmetGroup.add(collarMesh);

      // 8. Perspective Wireframe Grid Floor (Matching Figma)
      const grid = new THREE.GridHelper(8, 16, 0xc084fc, 0x261d33);
      grid.position.y = -1.35;
      mainScene.add(grid);

      // 9. Coordinate Ring
      const orbitRingGeo = new THREE.RingGeometry(2.3, 2.33, 64);
      const orbitRingMat = new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide
      });
      const orbitRing = new THREE.Mesh(orbitRingGeo, orbitRingMat);
      orbitRing.rotation.x = Math.PI / 2;
      orbitRing.position.y = -0.4;
      mainScene.add(orbitRing);

      mainScene.add(helmetGroup);

      // Animation Loop
      function render3D() {
        requestAnimationFrame(render3D);

        if (autoRotate && helmetGroup) {
          helmetGroup.rotation.y += 0.006;
        }

        if (orbitRing) {
          orbitRing.rotation.z -= 0.002;
        }

        if (mainControls) mainControls.update();

        if (mainRenderer && mainCamera) mainRenderer.render(mainScene, mainCamera);

        if (inspectorRenderer && inspectorCamera) {
          inspectorRenderer.render(mainScene, inspectorCamera);
        }
      }
      render3D();

      // Interaction Feedback
      const hint = document.querySelector('.canvas-3d-hint');
      mainCanvas.addEventListener('pointerdown', () => {
        autoRotate = false;
        if (hint) hint.style.opacity = '0';
      });

      // Resize Listener
      window.addEventListener('resize', () => {
        if (container && mainRenderer && mainCamera) {
          const width = container.clientWidth;
          const height = container.clientHeight;
          if (width > 0 && height > 0) {
            mainCamera.aspect = width / height;
            mainCamera.updateProjectionMatrix();
            mainRenderer.setSize(width, height);
          }
        }

        if (inspectorCanvas && inspectorRenderer && inspectorCamera && inspectorCanvas.parentElement) {
          const p = inspectorCanvas.parentElement;
          if (p.clientWidth > 0 && p.clientHeight > 0) {
            inspectorCamera.aspect = p.clientWidth / p.clientHeight;
            inspectorCamera.updateProjectionMatrix();
            inspectorRenderer.setSize(p.clientWidth, p.clientHeight);
          }
        }
      });

      // Viewport Control Buttons
      document.getElementById('btnReset3DCamera')?.addEventListener('click', () => {
        mainCamera.position.set(0, 0.5, 4.3);
        if (mainControls) mainControls.target.set(0, 0, 0);
        helmetGroup.rotation.set(0, 0, 0);
        autoRotate = true;
      });

      const toggleWireframe = () => {
        isWireframe = !isWireframe;
        [carbonMat, metalAccentMat, visorMat].forEach((m) => {
          if (m) m.wireframe = isWireframe;
        });
        document.getElementById('btnToolWireframe')?.classList.toggle('active', isWireframe);
        document.getElementById('btnToggle3DWireframe')?.classList.toggle('active', isWireframe);
      };

      document.getElementById('btnToggle3DWireframe')?.addEventListener('click', toggleWireframe);
      document.getElementById('btnToolWireframe')?.addEventListener('click', toggleWireframe);

      document.getElementById('btnToolOrbit')?.addEventListener('click', (e) => {
        autoRotate = !autoRotate;
        e.currentTarget.classList.toggle('active', autoRotate);
      });

      let studioLighting = true;
      document.getElementById('btnToolLighting')?.addEventListener('click', (e) => {
        studioLighting = !studioLighting;
        if (keyLight) keyLight.intensity = studioLighting ? 1.4 : 0.4;
        if (limeRimLight) limeRimLight.intensity = studioLighting ? 2.0 : 3.4;
        e.currentTarget.classList.toggle('active', studioLighting);
      });

      document.getElementById('btnToggle3DFullscreen')?.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          container.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      });
    }

    // --- 2. Toast Notifications ---
    function showToast(message) {
      const existing = document.querySelector('.aether-toast-notification');
      if (existing) existing.remove();

      const toast = document.createElement('div');
      toast.className = 'aether-toast-notification';
      toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        background: #0e1110;
        color: #ffffff;
        border: 1px solid #c084fc;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5), 0 0 20px rgba(192, 132, 252, 0.25);
        padding: 12px 20px;
        border-radius: 12px;
        font-size: 13px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 10px;
        z-index: 99999;
        animation: fadeIn 0.2s ease-out;
      `;
      toast.innerHTML = `<i class="fa-solid fa-cube" style="color: #c084fc; font-size: 15px;"></i> <span>${escapeHtml(message)}</span>`;
      document.body.appendChild(toast);

      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 320);
      }, 3000);
    }

    // --- 3. Export GLB Buttons ---
    const handleExport = () => {
      showToast('Exporting Cybernetic Visor Helmet (.GLB Draco Compressed)... Download started!');
    };
    document.getElementById('btnViewportExport')?.addEventListener('click', handleExport);
    document.getElementById('btnDownloadGLB')?.addEventListener('click', handleExport);
    document.getElementById('btnTopExport')?.addEventListener('click', handleExport);

    document.getElementById('btnOpenWebXRStudio')?.addEventListener('click', () => {
      const viewStudio = document.getElementById('viewStudioPane');
      const viewChat = document.getElementById('viewChatPane');
      if (viewStudio && viewChat) {
        if (viewStudio.classList.contains('active')) {
          viewStudio.classList.remove('active');
          viewChat.classList.add('active');
          showToast('Returned to AI Spatial Chat', 'info');
        } else {
          viewChat.classList.remove('active');
          viewStudio.classList.add('active');
          showToast('Switched to 3D Visual Studio & WebXR View', 'success');
        }
      } else {
        showToast('3D WebXR Studio Engine Active', 'info');
      }
    });

    
    // --- 4. Interactive 3D Engine Inspector Controls ---
    const inspectorPanel = document.getElementById('inspectorPanel');
    const btnToggleInspector = document.getElementById('btnToggleInspector');
    const closeInspectorBtn = document.getElementById('closeInspectorBtn');

    function expandInspector() {
      inspectorPanel?.classList.remove('collapsed');
      btnToggleInspector?.classList.add('active');
      setTimeout(() => window.dispatchEvent(new Event('resize')), 250);
    }

    function collapseInspector() {
      inspectorPanel?.classList.add('collapsed');
      btnToggleInspector?.classList.remove('active');
      setTimeout(() => window.dispatchEvent(new Event('resize')), 250);
    }

    btnToggleInspector?.addEventListener('click', () => {
      if (inspectorPanel?.classList.contains('collapsed')) {
        expandInspector();
      } else {
        collapseInspector();
      }
    });

    closeInspectorBtn?.addEventListener('click', collapseInspector);

    // Minimized rail buttons expand the inspector
    document.getElementById('btnExpandInspector')?.addEventListener('click', expandInspector);
    document.querySelectorAll('.rail-icon-btn').forEach(btn => {
      btn.addEventListener('click', expandInspector);
    });

    // Transform Interactive Inputs -> Live Three.js Model Manipulation
    function updateModelTransform() {
      if (!helmetGroup) return;
      const px = parseFloat(document.getElementById('posX')?.value || 0);
      const py = parseFloat(document.getElementById('posY')?.value || 0);
      const pz = parseFloat(document.getElementById('posZ')?.value || 0);
      helmetGroup.position.set(px, py, pz);

      const rx = parseFloat(document.getElementById('rotX')?.value || 0);
      const ry = parseFloat(document.getElementById('rotY')?.value || 0);
      const rz = parseFloat(document.getElementById('rotZ')?.value || 0);
      helmetGroup.rotation.set((rx * Math.PI) / 180, (ry * Math.PI) / 180, (rz * Math.PI) / 180);

      const sx = parseFloat(document.getElementById('scaleX')?.value || 1);
      const sy = parseFloat(document.getElementById('scaleY')?.value || 1);
      const sz = parseFloat(document.getElementById('scaleZ')?.value || 1);
      helmetGroup.scale.set(sx, sy, sz);
    }

    let isScaleLinked = true;
    const btnScaleLink = document.getElementById('btnScaleLink');
    const scaleLinkIcon = document.getElementById('scaleLinkIcon');
    if (btnScaleLink && scaleLinkIcon) {
      btnScaleLink.classList.add('active');
      scaleLinkIcon.className = 'fa-solid fa-link';
    }

    btnScaleLink?.addEventListener('click', () => {
      isScaleLinked = !isScaleLinked;
      btnScaleLink.classList.toggle('active', isScaleLinked);
      if (scaleLinkIcon) {
        scaleLinkIcon.className = isScaleLinked ? 'fa-solid fa-link' : 'fa-solid fa-link-slash';
      }
      showToast(isScaleLinked ? 'Transform: Proportional scale locked' : 'Transform: Proportional scale unlocked');
    });

    ['posX', 'posY', 'posZ', 'rotX', 'rotY', 'rotZ', 'scaleX', 'scaleY', 'scaleZ'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if (isScaleLinked && id.startsWith('scale')) {
          const val = el.value;
          ['scaleX', 'scaleY', 'scaleZ'].forEach((sid) => {
            const sEl = document.getElementById(sid);
            if (sEl && sEl !== el) sEl.value = val;
          });
        }
        updateModelTransform();
      });
    });

    // Inspector Component Collapsible Sections
    document.querySelectorAll('.comp-collapse-icon').forEach((icon) => {
      icon.addEventListener('click', () => {
        const targetId = icon.getAttribute('data-target');
        const targetBody = document.getElementById(targetId);
        if (targetBody) {
          targetBody.classList.toggle('is-hidden');
          icon.classList.toggle('collapsed-arrow');
        }
      });
    });

    // Lock Inspector Toggle
    const btnLockInspector = document.getElementById('btnLockInspector');
    let isInspectorLocked = false;
    btnLockInspector?.addEventListener('click', () => {
      isInspectorLocked = !isInspectorLocked;
      btnLockInspector.classList.toggle('active', isInspectorLocked);
      const lockIcon = btnLockInspector.querySelector('i');
      if (lockIcon) {
        lockIcon.className = isInspectorLocked ? 'fa-solid fa-lock' : 'fa-solid fa-lock-open';
      }
      showToast(isInspectorLocked ? 'Inspector: Locked to Breeze Simulation' : 'Inspector: Unlocked');
    });

    // Script Picker Button
    document.getElementById('btnScriptPicker')?.addEventListener('click', () => {
      showToast('Script Asset: BreezeSimulationManager.cs (Active)');
    });

    // Add Component Button
    document.getElementById('btnAddEngineComponent')?.addEventListener('click', () => {
      showToast('Add Component: Physics, Audio, Mesh, and WebXR components available');
    });

    // --- 5. Code Snippet Copy ---
    document.getElementById('btnCopySnippet')?.addEventListener('click', (e) => {
      const codeEl = document.querySelector('.code-pre code');
      if (codeEl) {
        navigator.clipboard.writeText(codeEl.innerText);
        const btn = e.currentTarget;
        btn.innerHTML = '<i class="fa-solid fa-check" style="color: #c084fc;"></i> <span>Copied!</span>';
        setTimeout(() => {
          btn.innerHTML = '<i class="fa-regular fa-copy"></i> <span>Copy Code</span>';
        }, 2000);
      }
    });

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

    // --- 9. Pre-populate Sample Recent Chats if Storage Empty ---
    const existingSessions = getStoredSessions();
    if (existingSessions.length === 0) {
      const sampleSessions = [
        { id: 'session_cyber_helmet', title: 'Cyber Helmet v2', engine: 'gemini', updatedAt: Date.now() },
        { id: 'session_scifi_corridor', title: 'Sci-Fi Corridor PBR', engine: 'gemini', updatedAt: Date.now() - 3600000 },
        { id: 'session_lowpoly_island', title: 'Low-Poly Island Asset', engine: 'luma', updatedAt: Date.now() - 7200000 },
        { id: 'session_threejs_shader', title: 'Three.js Shader Config', engine: 'gemini', updatedAt: Date.now() - 86400000 },
      ];
      saveStoredSessions(sampleSessions);
      renderChatHistoryList();
    }

    // Initialize 3D Scene
    init3DScene();
  }

  // Initial Setup
  if (lumaModelSelect) {
    lumaModelSelect.value = getActiveLumaModel();
  }
  setEngine('agent');
  renderChatHistoryList();
  initVisualStudio();
  loadUserProfile();
  initFigmaWorkspaceUI();
});